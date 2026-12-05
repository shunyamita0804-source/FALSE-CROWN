// 「時間を進める」を大きな区切りから選ぶ（2026-12-05 本人）と、生活棟から 1F へ下りられない時間の確認。
// iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-skip-time.cjs [写真の保存先]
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
  const clock = () => page.evaluate(() => document.querySelector('.hud-timer')?.textContent || document.querySelector('.hud-day')?.parentElement?.textContent || '');
  await page.evaluate(() => { const { G } = window.__fc; const s = G.state; s.day = 2; s.phase = 'night'; s.phaseLeft = 300000; s.actors.hero.house = 'living'; });
  await W(500);
  await page.locator('.hud-skip').first().tap(); await W(600);
  const labels = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .choices button')].map((b) => b.textContent.trim()));
  check('夜は 夕食・入浴・部屋着の時間・消灯 から選べる', ['夕食まで', '入浴まで', '部屋着の時間まで', '消灯まで'].every((w) => labels.some((l) => l.includes(w))), labels.join(' / '));
  if (out) await page.screenshot({ path: `${out}/skip_time.png` });
  await page.locator('.choose-dlg .choices button', { hasText: '入浴まで' }).first().tap(); await W(900);
  const after = await page.evaluate(() => { const { G } = window.__fc; const s = G.state; return { phase: s.phase, left: s.phaseLeft }; });
  check('入浴まで進めると 20:30、自由時間は続く', after.phase === 'night' && Math.abs(after.left - 210000) < 3000, JSON.stringify(after));
  // 生活棟から 1F のゲームホールへ：夜は下りられない
  const can = await page.evaluate(() => { const { G, rooms } = window.__fc; const s = G.state; const d = Object.values(rooms).flatMap((r) => r.doors.map((x) => ({ from: r.id, ...x }))).find((x) => rooms[x.from].area === 'living' && rooms[x.to]?.area === 'ground'); return d ? { from: d.from, to: d.to } : null; });
  check('生活棟から 1F への扉がある', !!can, JSON.stringify(can));
  if (can) {
    const r = await page.evaluate((c) => { const { G, sim, rooms } = window.__fc; const s = G.state; for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.busyUntil = s.simTime + 1e9; a.talkCd = { hero: s.simTime + 1e9 }; } const d = rooms[c.from].doors.find((x) => x.to === c.to); sim.placeIn(s, 'hero', c.from, d.tiles[0]); G.interact({ kind: 'door', door: d }); return null; }, can);
    await W(2500);
    const where = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
    const say = await page.evaluate(() => (window.__fc.G.state.flags['wingWarn:2'] ? '注意された 1F ' : '') + [...document.querySelectorAll('.toast')].map((x) => x.textContent).join('|'));
    check('夜は 1F へ下りられず、注意される', where === can.from && /明日の朝まで|1F/.test(say), `${where} ${say.slice(0, 80)}`);
    if (out) await page.screenshot({ path: `${out}/skip_ground_block.png` });
  }
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
