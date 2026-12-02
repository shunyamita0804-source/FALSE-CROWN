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
  await page.getByRole('button', { name: 'クラウン・アウトブレイク', exact: true }).tap(); await W(1500);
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
  check('ココ（npc_03_kurose）は 0.9 倍', by.npc_03_kurose === Math.round(128 * 1.3 * 0.9), String(by.npc_03_kurose));
  check('ロザリー（npc_11_kisaragi）は等倍（12-02 描き直し後）', by.npc_11_kisaragi === Math.round(128 * 1.3), String(by.npc_11_kisaragi));
  if (out) await page.screenshot({ path: `${out}/body_scale_hallway.png` });
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
