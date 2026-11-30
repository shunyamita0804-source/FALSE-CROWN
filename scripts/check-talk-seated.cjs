// 座っている人に話しかける位置（2026-11-30 本人の実機の画像：リビングの食卓で、離れた所で「話す」が出て、すぐ前では出なかった）
// と、リビングのソファ（背を向けて座る）の座り方の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-talk-seated.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
    sim.placeIn(s, 'hero', 'dining');
    sim.placeIn(s, 'npc_08_dojima', 'dining'); sim.seatActor(s, 'npc_08_dojima', 'dining', 'dining_N2');
    sim.placeIn(s, 'npc_05_shiraishi', 'dining'); sim.seatActor(s, 'npc_05_shiraishi', 'dining', 'dining_W');
    sim.placeIn(s, 'npc_10_kujo', 'dining'); sim.seatActor(s, 'npc_10_kujo', 'dining', 'sofa_1_3');
  });
  const at = async (x, y, dir) => {
    await page.evaluate(([x, y, dir]) => { const h = window.__fc.G.state.actors.hero; h.pos.x = x; h.pos.y = y; h.pos.dir = dir; h.step = undefined; }, [x, y, dir]);
    await W(500);
    return (await page.getByText(/と話す$/).allTextContents()).join(' ');
  };
  // 食卓の奥の列（N2、腰 975,559）：椅子の斜め後ろ（16,7）では出ない。真後ろ（15,7）では出る
  let t = await at(16, 7, 'right'); check('食卓の奥：椅子の斜め後ろでは話す が出ない', !/ヴィクター/.test(t), t);
  t = await at(15, 7, 'down'); check('食卓の奥：椅子の真後ろで話せる', /ヴィクター/.test(t), t);
  if (out) await page.screenshot({ path: `${out}/talk_N2.png` });
  // 食卓の左端の席（dining_W、腰 672,720 ＝ マス 10,11）：すぐ下（10,12）に立てば話せる
  t = await at(10, 12, 'up'); check('食卓の左端：すぐ前で話せる', t.length > 0, t);
  if (out) await page.screenshot({ path: `${out}/talk_W.png` });
  // ソファ：前（38,9）から下を向いて話せる
  t = await at(38, 9, 'down'); check('ソファ：前から話せる', t.length > 0, t);
  await at(40, 13, 'up');
  if (out) await page.screenshot({ path: `${out}/sofa_sit.png` });
  check('画面のエラーが無い', errs.length === 0, errs.join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
