// 友達用のすっきりしたタイトル（FRIEND_TITLE）：2 ボタン・左上の歯車・設定は言語＋クレジット・ロゴ長押しで開発者メニュー
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-title.cjs [保存先]
const { chromium, devices } = require('playwright');
const out = process.argv[2] || '/tmp';
(async () => {
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  for (const dev of ['iPhone 13 landscape', 'iPhone 15 Pro Max landscape', 'iPhone SE landscape']) {
    if (!devices[dev]) { console.log('no device', dev); continue; }
    const ctx = await browser.newContext({ ...devices[dev] });
    await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/?nosplash'); await page.waitForTimeout(2500);
    const tag = dev.replace(/ /g, '_');
    await page.screenshot({ path: `${out}/${tag}_title.png` });
    const labels = await page.locator('.title-menu .btn').allInnerTexts();
    check(`${dev} 中央は2つ以内`, labels.length <= 2 && !labels.some((l) => l.includes('開発者')), JSON.stringify(labels));
    const gear = page.locator('.title-gear'); const gb = await gear.boundingBox(); const vp = page.viewportSize();
    check(`${dev} 歯車が左上`, gb && gb.x < vp.width / 3 && gb.y < vp.height / 4, JSON.stringify(gb));
    // overlap check: menu vs foot vs gear
    const mb = await page.locator('.title-menu').boundingBox(); const fb = await page.locator('.title-foot').boundingBox();
    check(`${dev} ボタンと版表示が重ならない`, mb.y + mb.height <= fb.y, JSON.stringify({ mb, fb }));
    await gear.tap(); await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/${tag}_settings.png` });
    const body = page.locator('.panel-body');
    const txt = await body.innerText();
    check(`${dev} 設定に言語とクレジット、音量なし`, txt.includes('言語') && txt.includes('クレジット') && !txt.includes('BGM 音量'), txt.slice(0, 60).replace(/\n/g, ' '));
    await body.evaluate((e) => e.scrollTo(0, e.scrollHeight)); await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${tag}_settings_scrolled.png` });
    await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${tag}_title_en.png` });
    await page.locator('.title-gear').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '日本語' }).tap(); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(300);
    // long-press logo
    const logo = page.locator('.title-logo-img, .title-emblem').first(); const lb = await logo.boundingBox();
    await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2); await page.mouse.down(); await page.waitForTimeout(1800); await page.mouse.up(); await page.waitForTimeout(700);
    check(`${dev} ロゴ長押しで開発者メニュー`, (await page.locator('.dev-sec').count()) > 0);
    // セーブがある時：つづきから・はじめからの 2 つ
    await page.getByRole('button', { name: '2人で話す：生活棟廊下（信頼のある相手が隣に）' }).tap();
    for (let i = 0; i < 30; i++) { await page.waitForTimeout(400); for (const n of ['スキップ', 'OK', '閉じる']) { const bb = page.getByRole('button', { name: n, exact: true }); if (await bb.count()) await bb.first().tap().catch(() => {}); } if (await page.evaluate(() => !!window.__fc?.G?.fieldActive)) break; }
    await page.evaluate(() => window.__fc?.G?.save?.()); await page.waitForTimeout(800);
    { await page.goto('http://localhost:4173/FALSE-CROWN/?nosplash'); await page.waitForTimeout(2000); const l2 = await page.locator('.title-menu .btn').allInnerTexts(); await page.screenshot({ path: `${out}/${tag}_title_saved.png` }); check(`${dev} セーブあり：2 つ`, JSON.stringify(l2) === JSON.stringify(['つづきから', 'はじめから']), JSON.stringify(l2)); }
    check(`${dev} エラーなし`, errs.length === 0, errs.join('|'));
    await ctx.close();
  }
  console.log(res.every(Boolean) ? 'ALL OK' : 'FAILED');
  await browser.close();
})();
