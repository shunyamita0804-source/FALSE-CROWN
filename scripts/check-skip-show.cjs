// 「時間を進める」で朝の番組（8:00）を飛ばさない（2026-12-10 本人「時間飛ばすのにテレビの番組が入ってない」）。Playwright の Chromium、実機 iPhone ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-skip-show.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(450); return true; } return false; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
  // DAY2 の 7:03（番組の前）にする
  await page.evaluate(() => { const s = window.__fc.G.state; s.day = 2; s.phase = 'morning'; s.phaseLeft = (12 * 60 - (7 * 60 + 3)) * 1000; s.flags.phaseKey = '2:morning'; });
  await W(400);
  // 時間を進める の行き先
  await page.locator('.hud-skip').first().tap(); await W(500);
  const labels = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .choices button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
  check('行き先に 08:00 朝の番組まで', labels.some((l) => l.includes('08:00') && l.includes('朝の番組')), labels.join(' / '));
  if (out) await page.screenshot({ path: `${out}/skip_list.png` });
  // 09:00 自由行動まで を選ぶ → 8:00 で止まる
  await page.locator('.choose-dlg .choices button', { hasText: '09:00' }).first().tap(); await W(300);
  const clk = await page.evaluate(() => document.querySelector('.hud-timer')?.textContent);
  check('09:00 を選んでも 8:00 で止まる', clk === '08:00', clk);
  // 番組が始まる（スタジオの画面）
  let started = false;
  for (let i = 0; i < 40 && !started; i++) { await W(250); started = await page.evaluate(() => !!document.querySelector('.tv-stage')); }
  check('番組が始まる', started);
  if (out) await page.screenshot({ path: `${out}/show_started.png` });
  const shown = await page.evaluate(() => (window.__fc.G.state.tv?.shown ?? []).includes(2));
  check('番組を見逃した扱いにならない（まだ放送中）', !shown || started);
  // 番組を飛ばし、そのあとの一言も進める → 選んでいた 09:00 まで続けて進む
  for (let i = 0; i < 120; i++) {
    const done = await page.evaluate(() => {
      const sk = document.querySelector('.tv-skip'); if (sk) { sk.click(); return false; }
      const st = document.querySelector('.tv-stage'); if (st) { st.click(); return false; }
      const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) { b.click(); return false; }
      const c = document.querySelector('.choose-dlg .choices button'); if (c) { c.click(); return false; }
      return true;
    });
    await W(400);
    if (done && i > 5) { await W(1500); if (await page.evaluate(() => !document.querySelector('.tv-stage, .dlg-screen .dlg-box, .choose-dlg'))) break; }
  }
  const clk2 = await page.evaluate(() => document.querySelector('.hud-timer')?.textContent);
  check('番組のあと 09:00 まで進む', clk2 >= '09:00', clk2);
  if (out) await page.screenshot({ path: `${out}/after_show.png` });
  check('画面のエラーなし', !errs.length, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
