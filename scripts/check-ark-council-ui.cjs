// ARK 会議の試作（開発者メニュー【DAY2】）を通しで開き、段ごとの画面を撮る（2026-12-11 デザイン組み込みの確認用）。
// 使い方：npm run build && npx vite preview --port 4173 & node scripts/check-ark-council-ui.cjs <出力フォルダ>
// 場面：自分が議題（市民）→ 庇ってもらう、庇ってと頼まれる（感染者）。iPhone のノッチ再現は IPHONE=1
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const fs = require('node:fs');
(async () => {
  const out = process.argv[2] || '/tmp/akc_shots';
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const tapText = async (t, exact = true) => { await page.getByRole('button', { name: t, exact }).first().tap(); await page.waitForTimeout(350); };
  const next = async (n = 1) => { for (let i = 0; i < n; i++) { await page.locator('.akc-dev .btn', { hasText: '次へ' }).tap(); await page.waitForTimeout(250); } };
  const phase = () => page.evaluate(() => document.querySelector('.akc-screen')?.className.match(/phase-(\w+)/)?.[1]);
  const waitFor = async (sel, ms = 20000) => page.locator(sel).first().waitFor({ state: 'visible', timeout: ms });
  const bad = [];
  const fit = async (n) => { const b = await offscreen(page, '.akc-screen .btn, .akc-sheet, .akc-topic, .akc-person'); if (b.length) bad.push(`${n}: ${b.slice(0, 3).join(' / ')}`); };
  try {
    await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /ARK 新しい会議の試作/ }).tap();
    await page.waitForTimeout(500);
    await shot('00_setup');
    // 1) 市民・自分が議題
    await tapText('×1', true).catch(() => {});
    await tapText('始める');
    await page.locator('.akc-dev .btn', { hasText: /^×/ }).tap(); await page.locator('.akc-dev .btn', { hasText: /^×/ }).tap();
    await page.waitForTimeout(600);
    await shot('01_situation'); await fit('situation');
    await next();
    await waitFor('.akc-sheet.akc-ask');
    await page.waitForTimeout(400);
    await shot('02_defense'); await fit('defense');
    await tapText(/庇ってもらう/, false);
    await shot('03_cover_pick'); await fit('cover_pick');
    await page.locator('.akc-sheet .btn').nth(1).tap();
    await page.waitForTimeout(6000);
    await shot('04_agenda_feed'); await fit('agenda');
    // 反応する
    const r = page.locator('.akc-act', { hasText: '反応する' });
    if (await r.isEnabled()) { await r.tap(); await page.waitForTimeout(300); await shot('05_react'); await page.locator('.akc-sheet .btn').nth(1).tap(); }
    for (let i = 0; i < 40 && (await phase()) === 'agenda'; i++) await next();
    await page.waitForTimeout(400);
    await shot('06_nema'); await fit('nema');
    await page.locator('.akc-act', { hasText: '根回し' }).tap(); await page.waitForTimeout(300);
    await shot('07_nema_kind');
    await page.locator('.akc-sheet .btn').nth(2).tap(); await page.waitForTimeout(300);
    await page.locator('.akc-sheet .btn').nth(1).tap(); await page.waitForTimeout(300);
    await page.locator('.akc-sheet .btn').nth(1).tap(); await page.waitForTimeout(600);
    await shot('08_nema_after');
    for (let i = 0; i < 10 && (await phase()) === 'nemawashi'; i++) { const ask = page.locator('.akc-sheet.akc-ask .btn').first(); if (await ask.isVisible().catch(() => false)) { await shot('08b_deal_ask'); await ask.tap(); } await next(); }
    await page.waitForTimeout(500);
    await shot('09_vote'); await fit('vote');
    await page.locator('.akc-ballot .btn:not([disabled])').nth(1).tap(); await page.waitForTimeout(120);
    await shot('10_vote_stamp');
    await page.waitForTimeout(600);
    await next();
    await page.waitForTimeout(1500);
    await shot('11_result'); await fit('result');
    // 2) 感染者・庇ってと頼まれる
    await tapText('最初から');
    await tapText('感染者'); await tapText('庇ってと頼まれる');
    await tapText('始める');
    await next();
    await waitFor('.akc-sheet.akc-ask', 30000);
    await shot('12_cover_ask');
    await page.locator('.akc-sheet.akc-ask .btn').first().tap(); await page.waitForTimeout(300);
    await shot('13_cover_ground');
    await page.locator('.akc-sheet .btn').nth(1).tap();
    for (let i = 0; i < 40 && (await phase()) === 'agenda'; i++) await next();
    await page.waitForTimeout(400);
    await shot('14_nema_red');
  } catch (e) {
    errors.push('script: ' + e.message.split('\n')[0]);
    await shot('zz_error');
  }
  console.log('errors:', errors.length ? errors.join('\n') : 'なし');
  console.log('はみ出し:', bad.length ? bad.join('\n') : 'なし');
  await browser.close();
})();
