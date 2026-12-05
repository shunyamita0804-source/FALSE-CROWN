// 自己紹介のアップ絵の後ろに黒い四角が出ないか（2026-12-05 本人の指摘）と、ロザリーの反応の回数を見る。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-portrait-box.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^開会式から/ }).tap(); await page.waitForTimeout(1500);
  for (let i = 0; i < 40; i++) {
    const end = page.getByRole('button', { name: '開会式を終える' });
    if (await end.count()) { await end.tap(); break; }
    if (i === 3 && out) await page.screenshot({ path: out + '/ceremony.png' });
    await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(120);
  }
  for (let i = 0; i < 20 && !(await page.locator('.intro').count()); i++) { const b = page.getByRole('button', { name: /受け取りました|ホールへ|次へ|進む/ }); if (await b.count()) await b.first().tap().catch(() => {}); await page.waitForTimeout(400); }
  await page.waitForTimeout(800);
  let rosa = 0, rosaAll = [], shots = 0, styles = new Set(), beats = 0;
  for (let i = 0; i < 200; i++) {
    if (!(await page.locator('.intro-card').count())) break;
    const st = await page.evaluate(() => { const b = document.querySelector('.intro-profile .intro-bust'); if (!b) return null; const c = getComputedStyle(b); return `${c.filter}|${c.maskImage || c.webkitMaskImage}`; });
    if (st) styles.add(st.split('|')[0]);
    if (await page.locator('.intro-card.react').count()) {
      const name = (await page.locator('.intro-tab').innerText()).trim();
      const text = (await page.locator('.intro-card .intro-text').innerText()).trim();
      if (name.includes('ロザリー')) rosaAll.push(text);
      if (out && shots < 4) { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/react_${shots++}.png` }); }
    }
    beats++;
    await page.locator('.intro-card').tap().catch(() => {}); await page.waitForTimeout(160);
  }
  console.log('反応のロザリー：', rosaAll);
  check('自己紹介の絵に影（drop-shadow）が付いていない', [...styles].every((f) => !f.includes('drop-shadow')), [...styles].join(' / '));
  check('自己紹介を最後まで送れた', beats > 12, String(beats));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
