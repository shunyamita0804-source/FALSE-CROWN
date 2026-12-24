// 競技の会場の待ち時間に、同じ人へ続けて話しかけた時の声の点検（2026-12-24 本人：DAY2 の会場のモニカ「さっき聞いたよー」に「あのね、見ちゃったの」）。
// 本物の会場（DAY2 の受付）で全員に3回ずつ話しかけ、画面の台詞と鳴った声の文を並べて書き出す。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-hall-voice.cjs
//   ほかの版と比べる時は PREVIEW_URL、顔ぶれは CAST=npc_…,npc_…、画面の保存先は1つ目の引数
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
const HK = require('../src/data/hitokoto.json').characters, VL = require('../src/data/voice_lines.json').characters;
const out = process.argv[2], TIMES = 3;
const CASTS = process.env.CAST ? [process.env.CAST] : [
  'npc_26_monica,npc_16_yulia,npc_17_allen,npc_18_lance,npc_02_kanzaki,npc_03_kurose,npc_04_mido,npc_05_shiraishi,npc_06_kiryu,npc_07_tachibana,npc_09_asahina',
  'npc_10_kudo,npc_11_kisaragi,npc_15_helena,npc_19_celine,npc_20_marlene,npc_24_watt,npc_25_rex,npc_26_monica,npc_16_yulia,npc_17_allen,npc_18_lance',
];
// 主人公が声を掛けて返ってきた一言なので、呼びかけ・噂話・内緒話の切り出しは合わない
const OPENER = /見ちゃった|聞いた[？?]|知って|気になる|聞いて|ここだけ|内緒|実は|にだけ|(ちょっと|少し|今)、?いい|^…*(ねえ|ねぇ|なあ|あの|あのさ|あのね|あのですね|おい|えっとね)[、。！…〜]/;
const said = (id, url) => {
  const file = /hitokoto\/([^/?]+)\.mp3/.exec(url)?.[1], key = Object.entries(VL[id]?.hitokoto ?? {}).find(([, e]) => file && e.file.includes(`/${file}.`))?.[0];
  return key ? HK[id][key].t : url ? `（${url.split('/').slice(-2).join('/')}）` : '';
};
(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(); let all = 0, bad = 0, heard = 0; const errs = [];
  await Promise.all(CASTS.map(async (cast, k) => {
    const page = await (await newPhoneContext(browser)).newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), cast);
    await page.goto(process.env.PREVIEW_URL || 'http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /^パンデミック・アーク新/ }).tap();
    for (let i = 0; i < 400; i++) {
      if (await page.evaluate(() => { const G = window.__fc.G; return !!document.querySelector('.hall-hud, [class*=hall]') && G.state?.match?.id === 'ark' && G.state.phase === 'rules' && G.fieldActive; }).catch(() => false)) break;
      const skip = page.locator('.vt-skipall').first(), dlg = page.locator('.dlg-box').first(), b = page.getByRole('button', { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first();
      if (await skip.isVisible().catch(() => false)) await skip.tap().catch(() => 0);
      else if (await dlg.isVisible().catch(() => false)) await dlg.tap().catch(() => 0);
      else if (await b.isVisible().catch(() => false)) await b.tap().catch(() => 0);
      await page.waitForTimeout(100);
    }
    await page.evaluate(() => { const S = window.__fc.Sound, o = S.voice.bind(S); window.__v = []; S.voice = (u, ...a) => { window.__v.push(u); return o(u, ...a); }; });
    const ids = await page.evaluate(() => window.__fc.G.state.match.players.filter((x) => x !== 'hero'));
    for (let n = 1; n <= TIMES; n++) for (const id of ids) {
      await page.evaluate((id) => { window.__v = []; window.__d = false; const G = window.__fc.G; void G.ui.talkTo(id, { match: G.state.match }).then(() => { window.__d = true; }); }, id);
      const ok = await page.waitForFunction(() => (document.querySelector('.dlg-screen .dlg-text')?.textContent ?? '').trim(), null, { timeout: 5000 }).then((h) => h.jsonValue()).catch(() => '');
      await page.waitForTimeout(250);
      const voice = said(id, await page.evaluate(() => window.__v.at(-1) ?? '')), ng = !ok || OPENER.test(voice);
      all++; if (voice) heard++; if (ng) bad++;
      console.log(`${ng ? 'NG  ' : 'OK  '}${n}回目 ${id}【${voice || '鳴らさない'}】${ok || '（台詞が出ない）'}`);
      if (out && id === 'npc_26_monica' && n === 2) await page.screenshot({ path: `${out}/monica-again-${k}.png` });
      for (let i = 0; i < 15 && !(await page.evaluate(() => window.__d)); i++) {
        const x = page.locator('.talk-x').first(); if (await x.isVisible().catch(() => false)) await x.tap().catch(() => 0); else await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
      }
    }
  }));
  console.log(`${all} 件・声が鳴った ${heard}・合わない切り出し ${bad}・ページのエラー ${errs.length} ${errs[0] ?? ''}`);
  await browser.close(); process.exit(bad || errs.length ? 1 : 0);
})();
