/**
 * クラウン・バンク：金庫を開けた後の反応と、中継の中の台詞が、押すまで残るか（docs/cbank.md）。
 * IPHONE=1 sh scripts/with-preview.sh node scripts/check-cbank-read.cjs
 */
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const OUT = process.env.OUT || '/tmp';
(async () => {
  const browser = await chromium.launch(), ctx = await newPhoneContext(browser, { deviceScaleFactor: 1, serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(String(e.stack || e).slice(0, 400)));
  await page.goto('http://localhost:4173/FALSE-CROWN/');
  await page.waitForFunction(() => !!window.__fc?.audit);
  await page.evaluate(() => { void window.__fc.audit().then((A) => A.tryMatch('cbank', 6, { rules: false })); });
  await page.waitForFunction(() => !!window.__cbk, null, { timeout: 60000 });
  const seen = { vault: 0, live: 0, ng: 0 };
  const box = () => page.evaluate(() => {
    const vis = (q) => [...document.querySelectorAll(q)].find((e) => e.offsetParent !== null && !e.hidden);
    const nx = vis('.cbk-nx.live'); if (!nx) return null;
    const e = vis('.cbk-vault .faces i') || vis('.cbk-vault .msg') || vis('.cbk-cutsay') || vis('.cbk-mono') || vis('.cbk-telop');
    return { where: nx.closest('.cbk-vault') ? 'vault' : 'live', text: e ? e.textContent : '' };
  });
  const end = Date.now() + 240000;
  while (Date.now() < end && (seen.vault < 4 || seen.live < 4)) {
    await page.evaluate(() => {
      window.__cbkRate = document.querySelector('.cbk-vault, .cbk-live.air:not([hidden])') ? 1 : 10;
      const v = window.__cbk.view(), open = (x) => { const e = document.querySelector(x); return !!e && !e.hidden; };
      if (v.phase === 'plan' && v.cur === 'hero') window.__cbk.send({ t: 'act', door: 'A', time: 25 });
      else if (open('.cbk-modal')) document.querySelector('.cbk-modal .main')?.click();
      else if (open('.cbk-cmd')) (document.querySelector('.cbk-cmd [data-v="y"], .cbk-cmd [data-v="ok"], .cbk-cmd button'))?.click();
      else if (open('.cbk-nx')) window.__cbk.next();
    });
    const a = await box();
    if (a && !(await page.evaluate(() => window.__cbkRate > 1))) {
      await page.waitForTimeout(5000);
      const b = await box(), kept = !!b && b.text === a.text;
      if (seen[a.where] < 2) await page.screenshot({ path: `${OUT}/cbk_${a.where}_${seen[a.where]}.png` });
      await page.mouse.click(420, 60); await page.waitForTimeout(500);
      const c = await box(), gone = !c || c.text !== a.text;
      if (!kept || !gone) seen.ng++;
      seen[a.where]++; console.log(kept && gone ? 'OK' : 'NG', a.where, a.text);
    }
    await page.waitForTimeout(120);
  }
  console.log(JSON.stringify({ ...seen, errs }));
  await browser.close();
  process.exit(seen.ng || errs.length || !seen.vault || !seen.live ? 1 : 0);
})();
