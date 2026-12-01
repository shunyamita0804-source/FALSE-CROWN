// 受付室の照明の点け消し（個人用 3、2026-12-01）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// 受付が開いている時間（10:30）は照明が点き、休止中（8:00、受付は 9:00 から）は照明を消した背景が重なる。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-reception-lights.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway');
    s.phase = 'morning'; s.phaseLeft = (720 - 630) * 1000;
    sim.placeIn(s, 'hero', 'reception', { x: 10, y: 7 });
  });
  await page.waitForTimeout(1500);
  const off = () => page.evaluate(() => { const im = window.__fc.field().children.list.find((o) => o.type === 'Image' && o.texture.key === 'asset:maps/1f/reception_off'); return im ? im.alpha : null; });
  const a1 = await off();
  check('受付が開いている 10:30：照明は点いている（消した絵は見せない）', a1 === 0, String(a1));
  await shot('reception_on');
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = (720 - 480) * 1000; });
  await page.waitForTimeout(900);
  const a2 = await off();
  check('休止中の 8:00：照明を消した絵になる', a2 === 1, String(a2));
  await shot('reception_off');
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = (720 - 630) * 1000; });
  await page.waitForTimeout(900);
  const a3 = await off();
  check('開くとまた照明が点く', a3 === 0, String(a3));
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
