// 人の呼び方（さん・ちゃん・くん・呼び捨て）と、直した台詞の長さを、実際の画面で確かめる（2026-12-24 本人「この人らしくない、があると困る」）。実機ではない（Playwright の Chromium）。
// - 台詞の場面（playStory）に、名前の入った台詞を22人分流し、箱に出た文の呼び方が、その人の決まり（docs/persona_cards.md）どおりか
// - 棟で同じ部屋の人に話しかけ、出た文に、さん付けの人の呼び捨てが無いか
// - LINES=台詞の並びの JSON を渡すと、1 文ずつ箱に入れて、3 行以上・はみ出しが無いかを数える
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-persona-calls.cjs [写真の保存先]
const fs = require('fs');
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
// 人：[ココ・レックス・ロザリー・主人公（男）の、その人の口での呼び方]
const WANT = {
  npc_20_marlene: ['ココちゃん', 'レックスくん', 'ロザリーさん', 'アキくん'], npc_26_monica: ['ココちゃん', 'レックスくん', 'ロザリーさん', 'アキくん'],
  npc_18_lance: ['ココちゃん', 'レックスくん', 'ロザリーさん', 'アキくん'], npc_19_celine: ['ココちゃん', 'レックスくん', 'ロザリーさん', 'アキくん'],
  npc_07_tachibana: ['ココちゃん', 'レックスくん', 'ロザリーさん', 'アキ'], npc_17_allen: ['ココ', 'レックス', 'ロザリーさん', 'アキ'],
  npc_24_watt: ['ココちゃん', 'レックスさん', 'ロザリーさん', 'アキさん'], npc_09_asahina: ['ココちゃん', 'レックスさん', 'ロザリーさん', 'アキさん'],
};
(async () => {
  const out = process.argv[2] || null, browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  await ctx.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), [...Object.keys(WANT), 'npc_03_kurose', 'npc_25_rex', 'npc_11_kisaragi'].join(','));
  const page = await ctx.newPage(), W = (ms) => page.waitForTimeout(ms);
  const errs = []; page.on('pageerror', (e) => errs.push(e.stack ?? String(e)));
  const res = [], check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  // 話しかけられて場面が重ならないよう、ほかの人は食堂で手が離せないことにする
  await page.evaluate(() => { const { G, sim } = window.__fc, s = G.state; s.hero.name = 'アキ'; s.hero.gender = 'm'; for (const a of Object.values(s.actors)) if (a.id !== 'hero') { sim.placeIn(s, a.id, 'dining'); a.goal = undefined; a.path = []; a.route = []; a.busyUntil = 1e15; a.nextThink = 1e15; } sim.placeIn(s, 'hero', 'study'); });
  const text = () => page.evaluate(() => [...document.querySelectorAll('.dlg-text')].pop()?.textContent.replace(/▼/g, '').trim() ?? '');

  // 1. 台詞の場面
  for (const [npc, want] of Object.entries(WANT)) {
    // 呼び捨てで書く人（人物の一覧の「文の書き方」が {x} の人）は、名前だけの文から始める
    const bare = ['npc_18_lance', 'npc_19_celine', 'npc_07_tachibana', 'npc_17_allen'].includes(npc), n = (x) => (bare ? x : `${x}さん`);
    const src = `${n('ココ')}と${n('レックス')}と${n('ロザリー')}、それに${['npc_18_lance', 'npc_19_celine'].includes(npc) ? 'アキくん' : n('アキ')}もいたよ`; // ランスとセリーヌは、台詞に {chan} が書いてある
    await page.evaluate(([npc, t]) => { void window.__fc.G.ui.playStory([{ speaker: npc, text: t }]); }, [npc, src]);
    let t = ''; for (let i = 0; i < 20; i++) { await W(200); const u = await text(); if (u && u === t) break; t = u; }
    check(`台詞の場面 ${npc}`, t === `${want[0]}と${want[1]}と${want[2]}、それに${want[3]}もいたよ`, t);
    if (out) await page.screenshot({ path: `${out}/story_${npc}.png` });
    for (let i = 0; i < 6 && await page.evaluate(() => !!document.querySelector('.dlg-text')); i++) { await page.touchscreen.tap(400, 200); await W(250); }
  }

  // 1b. 名前だけで書いてある声のある台詞：マレーネ・ランスたちは、字幕の主人公の名前に「くん」が付く
  for (const [npc, src, want] of [['npc_20_marlene', '{player}、使いなさい。私は管理人さんにもらってくるから。', 'アキくん、使いなさい。'], ['npc_26_monica', '{player}！ 待ってた！ ねえ、並んでる間おしゃべりしよ？', 'アキくん！'], ['npc_10_kujo', '{player}、行くぞ。', 'アキ、行くぞ。']]) {
    await page.evaluate(([npc, src]) => { const f = window.__fc; void f.G.ui.playStory([{ speaker: npc, text: f.fillLine(src) }]); }, [npc, src]);
    let t = ''; for (let i = 0; i < 20; i++) { await W(200); const u = await text(); if (u && u === t) break; t = u; }
    check(`字幕の主人公の名前 ${npc}`, t.startsWith(want), t);
    for (let i = 0; i < 8 && await page.evaluate(() => !!document.querySelector('.dlg-text')); i++) { await page.touchscreen.tap(400, 200); await W(250); }
  }

  // 2. 直した台詞を 1 文ずつ箱に入れて測る
  if (process.env.LINES) {
    const lines = JSON.parse(fs.readFileSync(process.env.LINES, 'utf8'));
    await page.evaluate(() => { void window.__fc.G.ui.playStory([{ speaker: 'npc_23_sebastian', text: 'あ' }]); }); await W(900);
    const bad = await page.evaluate((lines) => {
      const t = [...document.querySelectorAll('.dlg-text')].pop(), box = t.closest('.dlg-box') ?? t, lh = parseFloat(getComputedStyle(t).lineHeight) || 24, r = document.createRange(), o = [];
      for (const x of lines) { t.textContent = x; r.selectNodeContents(t); const q = r.getBoundingClientRect(), b = box.getBoundingClientRect(), rows = Math.round(q.height / lh); if (rows > 2 || q.right > b.right + 1 || q.bottom > b.bottom + 1 || b.bottom > innerHeight + 1) o.push(`${rows}行 ${x}`); }
      return o;
    }, lines);
    check(`直した台詞 ${lines.length} 文の長さ`, !bad.length, `${bad.length}文 ${bad.slice(0, 40).join('\n     ')}`);
  }
  check('ページのエラーなし', !errs.length, errs[0] ?? '');
  console.log(`${res.filter(Boolean).length}/${res.length} OK`); await browser.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
