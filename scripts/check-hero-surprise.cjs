// 主人公の驚き顔（職業別 24 枚、12-05 差し替え）の画面確認。iPhone 横画面相当（Playwright）。実機ではない。
// 物語の会話で主人公の驚き顔を出し、絵が読めて表示される・黒い四角がないかを写真で見る。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hero-surprise.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const CASES = [['f', 'artist'], ['f', 'elite'], ['m', 'actor'], ['m', 'sales']];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  let ok = true;
  for (const [g, job] of CASES) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const W = (ms) => page.waitForTimeout(ms);
    await page.addInitScript(([g, job]) => { localStorage.setItem('fc.devGender', g); localStorage.setItem('fc.devJob', job); }, [g, job]);
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: 'DAY1 アセンブルパズルから', exact: true }).tap(); await W(2000);
    await page.evaluate(() => { document.querySelectorAll('.overlay,.modal,.screen').forEach((e) => e.remove()); });
    // 会話の立ち絵と同じ部品（art.bust）で主人公の驚き顔を出す
    await page.evaluate(() => { const el = window.__fc.art.bust('hero', 'surprise'); el.id = 'hs'; el.style.cssText += ';position:fixed;right:0;bottom:0;width:34vw;height:86vh;z-index:99999;background-color:#1c2340'; document.body.append(el); });
    await W(1500);
    const src = await page.evaluate(() => [...document.querySelectorAll('#hs img, #hs')].map((i) => ({ s: i.currentSrc || i.src || i.style.backgroundImage, ok: i.tagName !== 'IMG' || (i.complete && i.naturalWidth > 0) })).filter((i) => /portrait_surprise/.test(i.s)));
    const want = job === 'sales' ? `hero_${g}/` : `hero_${g}_${job}/`;
    const hit = src.find((i) => i.s.includes(want));
    const pass = !!(hit && hit.ok) && errs.length === 0;
    if (!pass) ok = false;
    console.log(`${pass ? 'OK  ' : 'FAIL'} ${g}_${job} 驚き顔 ${hit ? hit.s.split('/characters/')[1] : JSON.stringify(src)} ${errs.join(' ')}`);
    if (out) await page.screenshot({ path: `${out}/hero_surprise_${g}_${job}.png` });
    await ctx.close();
  }
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
