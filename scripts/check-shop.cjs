// 確認用：ワゴン（リビング）と看守の窓口（共同牢）の買う窓を開いて写す（2026-12-06）。
// sh scripts/with-preview.sh node scripts/check-shop.cjs 保存先
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.actors.hero.pieces = 9; for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; } sim.standAll(s); });
  for (const [rid, x, y, tag] of [['dining', 24, 8, 'wagon'], ['prison_cells', 32, 9, 'canteen']]) {
    await page.evaluate(([rid, x, y]) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'hero', rid, { x, y }); s.actors.hero.pos.dir = 'up'; }, [rid, x, y]);
    await W(1800);
    await page.evaluate((tag) => { const { G, rooms } = window.__fc; const r = rooms[G.state.actors.hero.pos.room]; const ins = r.inspects.find((i) => i.event === tag); G.interact({ kind: 'inspect', ins }); }, tag); await W(1400);
    await page.screenshot({ path: `${out}/${tag}_1.png` });
    // 看守の台詞を送る
    for (let i = 0; i < 3; i++) { if (await page.locator('.fridge-dlg').count()) break; await page.mouse.click(420, 300); await W(600); }
    await page.screenshot({ path: `${out}/${tag}_2.png` });
    const slot = page.locator('.fr-slot').first();
    if (await slot.count()) { await slot.tap(); await W(700); await page.screenshot({ path: `${out}/${tag}_3.png` }); const b = page.getByRole('button', { name: /買う/ }); if (await b.count()) { await b.first().tap(); await W(900); } await page.screenshot({ path: `${out}/${tag}_4.png` }); }
  }
  console.log(await page.evaluate(() => JSON.stringify({ bag: window.__fc.G.state.life.bag, pieces: window.__fc.G.state.actors.hero.pieces })));
  await browser.close();
})();
