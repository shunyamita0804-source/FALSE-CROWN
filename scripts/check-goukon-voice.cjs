// 合コンの夜を最後まで進め、台詞の頭に「聞いてほしいことが」「ねえねえ」などの切り出しの声が鳴らないかを見る（2026-12-24 本人の指摘）。
// 席替えと指名の札を 21 秒ながめてから選ぶ（間が空くと「話し始め」と数えていたのが、合わない声の原因）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-goukon-voice.cjs
const { chromium, devices } = require('playwright');
const HK = require('../src/data/hitokoto.json').characters, VL = require('../src/data/voice_lines.json').characters;
const COCO = 'npc_03_kurose', LINE = '……え、両思い……？ ど、どうしよう、顔あつい……！';
const said = (url) => {
  // 鍵の名前は全員で同じなので、必ず話した人の文を引く
  const [, id, f] = /\/(npc_[^/]+)\/hitokoto\/([^/?]+)\.mp3/.exec(url) ?? [];
  for (const [k, e] of Object.entries(VL[id]?.hitokoto ?? {})) if (e.file.includes(`/${f}.`)) return { id, k, t: HK[id][k]?.t ?? k };
  return null;
};
// 台詞そのものが同じ言葉で始まる時（「ねえ。」と「ねえ、このワイン」）は、切り出しではない
const isOpener = (v, line) => /^(start|call|tag|cue_call)/.test(v.k) && !line.replace(/^\S+ …*/, '').startsWith(v.t.replace(/^…+|[。、！？!?…〜♡]+$/g, '').replace(/^(ねえ|ねぇ)\1$/, '$1'));
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await (await browser.newContext({ ...devices['iPhone 13 landscape'] })).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('fc_dev_cast', 'npc_02_kanzaki,npc_03_kurose,npc_04_mido,npc_05_shiraishi,npc_06_kiryu,npc_09_asahina,npc_11_kisaragi,npc_16_yulia,npc_17_allen,npc_18_lance,npc_19_celine'));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '合コンの夜（夕食）' }).tap();
  await page.waitForFunction(() => window.__fc?.Sound && window.__fc.G.state, null, { timeout: 30000 });
  await page.evaluate(() => { const S = window.__fc.Sound, o = S.voice.bind(S); window.__v = []; // 場面の最初の台詞は、声を鳴らした後に画面へ出る：一拍おいてから読む
    S.voice = (u, ...a) => { const row = [u, '']; window.__v.push(row); setTimeout(() => { const b = [...document.querySelectorAll('.dlg-screen, .gk-ov')].pop(); row[1] = b ? b.innerText.replace(/\s+/g, ' ') : ''; }, 60); return o(u, ...a); }; });
  const slept = new Set(); let done = false;
  for (let i = 0; i < 900 && !done; i++) {
    await page.waitForTimeout(180);
    const k = await page.evaluate(() => {
      const q = (x) => document.querySelector(x);
      if (!q('.layer:not(.layer-passive)') && window.__fc.G.state.tv?.goukon) return 'end';
      return ['.gk-answer', '.gk-cmd', '.gk-topic-stage', '.gk-king', '.gk-drinks', '.gk-seats', '.gk-cards', '.gk-reveal', '.choose-dlg'].find(q) ?? (q('.dlg-screen .dlg-box') ? 'story' : '');
    });
    if (k === 'end') { done = true; break; }
    if ((k === '.gk-seats' || k === '.gk-cards') && !slept.has(k)) { slept.add(k); await page.waitForTimeout(21000); }
    await page.evaluate((k) => {
      const c = (x) => { const e = document.querySelector(x); if (e) e.click(); return !!e; };
      const coco = (x) => { const e = [...document.querySelectorAll(x)].find((y) => /ココ/.test(y.textContent)); if (e) e.click(); return !!e; };
      if (k === '.gk-answer') c('.gk-ans'); else if (k === '.gk-cmd') c('.gk-cmd'); else if (k === '.gk-topic-stage' || k === '.gk-king' || k === '.gk-reveal') c('.gk-ov');
      else if (k === '.gk-drinks') c('.gk-drink'); else if (k === '.gk-seats') coco('.gk-slot:not(.me)') || c('.gk-slot:not(.me)');
      else if (k === '.gk-cards') coco('.gk-card:not(.off)') || c('.gk-card:not(.off)') || c('.gk-none'); else if (k === '.choose-dlg') c('.choose-dlg .btn');
      else if (k === 'story') [...document.querySelectorAll('.dlg-screen .dlg-box')].pop().click();
    }, k);
  }
  const night = await page.evaluate(() => window.__v);
  // 本人が見た台詞そのもの。だれも話さない時間をあけてから（いちばん切り出しになりやすい形で）出す
  await page.waitForTimeout(21000);
  await page.evaluate(([id, text]) => { window.__v = []; void window.__fc.G.ui.playStory([{ speaker: id, text, expr: 'sp_shy' }]); }, [COCO, LINE]);
  await page.waitForTimeout(1500);
  const shown = await page.evaluate(() => document.body.innerText.includes('両思い'));
  const rows = [...night, ...(await page.evaluate(() => window.__v))].map(([u, line]) => ({ v: said(u), line })).filter((r) => r.v);
  for (const r of rows) console.log(`${isOpener(r.v, r.line) ? 'NG  ' : 'OK  '}【${r.v.t}】${r.v.id.slice(7)} ${r.line.slice(0, 60)}`);
  const ng = rows.filter((r) => isOpener(r.v, r.line)).length;
  console.log(`合コンを最後まで通った ${done}・長く待った画面 ${slept.size}・一言が鳴った ${rows.length}・切り出しの声 ${ng}・ココの台詞が出た ${shown}・ページのエラー ${errs.length}`, errs.slice(0, 3).join(' / '));
  await browser.close();
  process.exit(done && slept.size === 2 && rows.length && !ng && shown && !errs.length ? 0 : 1);
})();
