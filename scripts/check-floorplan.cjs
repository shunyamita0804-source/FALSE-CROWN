// 手帳の館内図（2026-12-04 本人「配置が違う。建物通りに」）。3 つの階の図面を撮り、扉の印の数・文字のはみ出し・部屋の重なりを見る。実機ではない。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-floorplan.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(1500);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => { const { G, sim } = window.__fc; G.state.phaseLeft = 400000; sim.placeIn(G.state, 'hero', 'dining', { x: 8, y: 8 }); });
  await page.evaluate(() => window.__fc.ui.openMenu('relations')); await page.waitForTimeout(600);
  await page.locator('.tab', { hasText: '館内図' }).tap(); await page.waitForTimeout(400);
  const want = { '3F': 14, '1F': 6, 'B1': 6 };
  for (const [i, f] of ['3F', '1F', 'B1'].entries()) {
    await page.locator('.fp-floors .nb-sub').nth(i).tap(); await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const rooms = [...document.querySelectorAll('.fp-room')];
      const over = rooms.filter((el) => el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2).map((el) => el.innerText.replace(/\s+/g, ' '));
      const rs = rooms.map((el) => el.getBoundingClientRect());
      let overlap = 0;
      for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++) { const A = rs[a], B = rs[b]; if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 1 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 1) overlap++; }
      return { rooms: rooms.length, doors: document.querySelectorAll('.fp-door').length, over, overlap };
    });
    check(`${f}：扉の印 ${r.doors}（${want[f]} 以上）・はみ出し無し・重なり無し`, r.doors >= want[f] && !r.over.length && !r.overlap, JSON.stringify(r));
    if (out) await page.screenshot({ path: `${out}/floorplan_${f}.png` });
  }
  check('ページのエラーなし', !errs.length, errs.join(' | '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
