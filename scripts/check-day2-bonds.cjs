// 開発者メニュー「同盟・借り（今日が期限）・依頼・噂がある DAY2 朝」の画面（本人の実機に近い 852×393、左右 59 の余白）
// 物語の「スキップ」が上の帯（ベル・手帳）に重ならないか、お知らせの短い知らせが帯に重ならないか、噂の部屋の名前
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2] || '/tmp';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#safe-probe{padding:0 59px 21px 59px !important}'; document.head.append(st); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }); });
  const page = await ctx.newPage();
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '同盟・借り（今日が期限）・依頼・噂がある DAY2 朝', exact: true }).tap();
  const rect = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent || e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom), (e.textContent || '').slice(0, 30)]; }), sel);
  const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  let bad = 0;
  for (let i = 0; i < 10; i++) {
    await W(700);
    await page.screenshot({ path: `${out}/bonds_${i}.png` });
    const hud = await rect('.hud-menu > .btn');
    const others = [...await rect('.dlg-skip .btn'), ...await rect('#toasts > *')];
    for (const o of others) for (const hb of hud) if (hit(o, hb)) { bad++; console.log('FAIL 重なり', JSON.stringify(o), JSON.stringify(hb)); }
    const txt = await page.evaluate(() => document.body.innerText);
    if (/ラウンジ|図書室|展望室|食堂/.test(txt)) { bad++; console.log('FAIL 廃止した部屋の名前', txt.match(/.{0,20}(ラウンジ|図書室|展望室|食堂).{0,20}/)[0]); }
    const skip = page.locator('.dlg-skip .btn');
    if (i > 3 && await skip.count()) { await skip.first().tap(); }
  }
  console.log(bad ? `FAIL ${bad}` : 'OK 重なり・部屋の名前');
  await browser.close();
})();
