// 図鑑の部屋着の印（2026-12-06 本人「部屋着も見た後でないと見られないように、黒い影に」）：
// 夜に部屋着の人を見ると wear:<人>:<服> が付き、図鑑でその服が開く。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-zukan-wear.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.evaluate(() => { window.__fc.G.meta.zukan = []; });
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: 'DAY2 21:40 の食堂（全員部屋着。見た服が図鑑で開く）', exact: true }).tap();
  for (let i = 0; i < 60; i++) { await W(500); if (await page.evaluate(() => !!window.__fc?.G?.state && !document.querySelector('.overlay.solid'))) break; }
  await W(2500);
  const z = await page.evaluate(() => (window.__fc.G.meta.zukan || []).filter((k) => k.startsWith('wear:')));
  check('食堂で見た部屋着に印が付く（クロエ B・ダニー A）', z.includes('wear:npc_05_shiraishi:b') && z.includes('wear:npc_07_tachibana:a'), z.join(','));
  check('見ていない服には付かない（ダニー B）', !z.includes('wear:npc_07_tachibana:b'));
  if (out) await page.screenshot({ path: `${out}/zw_dining.png` });
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
