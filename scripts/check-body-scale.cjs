// 人ごとの表示倍率（registry の BODY_SCALE）の画面確認。生活棟の廊下に全員を一列に並べて写す。iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-body-scale.cjs [写真の保存先]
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
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(1500);
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phase = 'free'; s.match = undefined; sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 7 }); });
  await page.evaluate(() => { document.querySelectorAll('.overlay,.modal,.screen').forEach((e) => e.remove()); });
  await W(1500);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const ids = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    const ids = Object.keys(s.actors);
    ids.forEach((id, i) => { sim.placeIn(s, id, 'living_hallway', { x: 2 + i * 1.5 | 0, y: 7 + (i % 2) }); s.actors[id].pos.dir = 'down'; });
    return ids;
  });
  await W(1500);
  const h = await page.evaluate(() => [...window.__fc.G.field.children.list].filter((o) => o.type === 'Sprite' && o.visible).map((o) => ({ k: o.texture.key, h: Math.round(o.displayHeight) })));
  const by = Object.fromEntries(h.map((x) => [x.k.split(':')[1], x.h]));
  console.log(JSON.stringify(by));
  // 12-05：ココの 0.9 倍は外した（絵の方で頭を小さく・胴と脚を伸ばした）。全員等倍
  check('ココ（npc_03_kurose）は等倍（12-05 絵の頭身を直した後）', by.npc_03_kurose === Math.round(128 * 1.3), String(by.npc_03_kurose));
  check('ロザリー（npc_11_kisaragi）は等倍（12-02 描き直し後）', by.npc_11_kisaragi === Math.round(128 * 1.3), String(by.npc_11_kisaragi));
  if (out) await page.screenshot({ path: `${out}/body_scale_hallway.png` });
  // ゲームホールのラウンジのソファにロザリー・ココ・エミリーを座らせて並べる（12-05 本人の実機の場面）
  const sofa = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const want = ['npc_11_kisaragi', 'npc_03_kurose', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_15_helena', 'npc_13_marta'].filter((id) => s.actors[id]);
    const seats = ['hall_lounge_1_s1', 'hall_lounge_1_s2', 'hall_lounge_2_s1', 'hall_lounge_2_s2'];
    sim.placeIn(s, 'hero', 'main_arena', { x: 17, y: 13 });
    const used = [];
    seats.forEach((q, i) => { const id = want[i]; if (!id) return; sim.placeIn(s, id, 'main_arena'); if (sim.seatActor(s, id, 'main_arena', q)) used.push([id, q]); });
    // 立っている人も並べる（ソファの前）
    const stand = Object.keys(s.actors).filter((id) => id !== 'hero' && !want.slice(0, 4).includes(id)).slice(0, 3);
    stand.forEach((id, i) => { sim.placeIn(s, id, 'main_arena', { x: 15 + i * 2, y: 12 }); s.actors[id].pos.dir = 'down'; });
    G.camFocus = { x: 1150 / 64, y: 700 / 64 };
    return used;
  });
  console.log('sofa', JSON.stringify(sofa));
  await W(1800);
  if (out) await page.screenshot({ path: `${out}/body_scale_hall_sofa.png` });
  // リビングの食卓（12-05 本人の実機の場面）：奥の列 4 人と手前の列 4 人
  const dine = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const ids = ['npc_03_kurose', 'npc_11_kisaragi', 'npc_06_kiryu', 'npc_02_kanzaki', 'npc_07_tachibana', 'npc_05_shiraishi', 'npc_15_helena', 'npc_14_nora', 'npc_04_mido', 'npc_09_asahina'].filter((id) => s.actors[id]);
    const seats = ['dining_N1', 'dining_N2', 'dining_N4', 'dining_N5', 'dining_S1', 'dining_S2', 'dining_S4', 'dining_S5'];
    sim.placeIn(s, 'hero', 'dining', { x: 8, y: 12 });
    const used = [];
    seats.forEach((q, i) => { const id = ids[i]; if (!id) return; sim.placeIn(s, id, 'dining'); if (sim.seatActor(s, id, 'dining', q)) used.push([id, q]); });
    const q0 = sim.furnitureOf('dining').seats.find((q) => q.id === 'dining_N2');
    G.camFocus = { x: q0.hip[0] / 64 + 1.5, y: q0.hip[1] / 64 + 1.5 };
    return used;
  });
  console.log('dining', JSON.stringify(dine));
  await W(1800);
  if (out) await page.screenshot({ path: `${out}/body_scale_dining.png` });
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
