// 受付室・会議室 A・B・C の横長の左右の続き（建物担当 v3、2026-12-01）の画面確認。iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wide-1f.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  for (const [room, x, y] of [['reception', 10, 7], ['meeting_a', 9, 6], ['meeting_b', 9, 6], ['meeting_c', 9, 6]]) {
    await page.evaluate(([room, x, y]) => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
      for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.busyUntil = 1e15; a.nextThink = 1e15; }
      for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 });
      sim.placeIn(s, 'hero', room, { x, y });
    }, [room, x, y]);
    await page.waitForTimeout(1500);
    const side = await page.evaluate(() => {
      const F = window.__fc.G.field;
      return F.children.list.filter((o) => o.type === 'Image' && /_wide$/.test(o.texture.key)).map((o) => o.texture.key);
    }).catch((e) => [String(e)]);
    check(`${room}：横長の左右の続きを描く`, side.some((k) => k.endsWith('_wide')), JSON.stringify(side));
    if (out) await page.screenshot({ path: `${out}/wide_${room}.png` });
  }
  check('画面のエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
