// 主人公の職業で変わる自己紹介の反応（2026-12-04）。npm run build の後に sh scripts/with-preview.sh node scripts/check-job-react.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const ev = (f) => page.evaluate(f);
  setTimeout(async () => { console.log('TIMEOUT'); if (out) await page.screenshot({ path: out + '/job_timeout.png' }).catch(() => {}); console.log(await page.locator('.layer').last().innerText().catch(() => '')); process.exit(1); }, 280000);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^開会式から/ }).tap(); await page.waitForTimeout(1500);
  await ev(() => { window.__fc.G.state.flags.heroJob = 'stylist'; });
  for (let i = 0; i < 40; i++) {
    const end = page.getByRole('button', { name: '開会式を終える' });
    if (await end.count()) { await end.tap(); break; }
    await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(120);
  }
  await page.waitForTimeout(600); console.log('step: opening done');
  // 支給品の受け取り（押して進める）→ 自己紹介の案内
  const hall = page.getByRole('button', { name: /(ゲーム|中央)ホールへ/ });
  for (let i = 0; i < 30 && !(await hall.count()); i++) { const b = page.locator('.layer button').last(); if (await b.count()) await b.tap().catch(() => {}); else await page.locator('.layer').last().tap().catch(() => {}); await page.waitForTimeout(400); }
  console.log('step: hall', await hall.count()); if (out) await page.screenshot({ path: out + '/job_before_hall.png' });
  await hall.tap({ timeout: 5000 }); await page.waitForTimeout(1200);
  for (let i = 0; i < 40 && !(await page.locator('.intro-name').count()); i++) await page.waitForTimeout(500);
  let afterHero = false; const heroReacts = []; let shot = false;
  for (let i = 0; i < 400; i++) {
    if (!(await page.locator('.intro-name').count())) break;
    const name = await page.locator('.intro-name').innerText().catch(() => '');
    const meta = await page.locator('.intro-meta').innerText().catch(() => '');
    const isReact = await page.locator('.intro-card.react').count();
    if (!isReact) afterHero = meta.includes('あなた');
    else if (afterHero) { heroReacts.push(`${name}:${(await page.locator('.intro-card .intro-text').innerText()).trim()}`); if (out && !shot) { shot = true; await page.screenshot({ path: out + '/job_intro_react.png' }); } }
    await ev(() => { const c = document.querySelector('.intro-card.talk'); if (c) c.click(); });
    await page.waitForTimeout(150);
  }
  check('主人公（美容師）の後に、職業への反応が出る', heroReacts.length >= 1 && heroReacts.length <= 3 && heroReacts.some((r) => /美容師|前髪|撮影/.test(r)), heroReacts.join(' / '));
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await browser.close();
})();
