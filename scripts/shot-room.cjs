// 確認用：部屋とマスを指定して 1 枚写す（開発者メニューの「生活棟 廊下」から始めて主人公を置く）。
// sh scripts/with-preview.sh node scripts/shot-room.cjs 保存先 部屋:x,y[:座らせる席,…] …   （VIEW=932x430 LANG=en も可）
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2]; const jobs = process.argv.slice(3);
  const [vw, vh] = (process.env.VIEW || '844x390').split('x').map(Number);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: Number(process.env.DPR || 1), hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; } sim.standAll(s); });
  for (const j of jobs) {
    const [rid, xy, seats] = j.split(':'); const [x, y] = xy.split(',').map(Number);
    await page.evaluate(([rid, x, y, seats]) => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; sim.standAll(s); sim.placeIn(s, 'hero', rid, { x, y }); const ids = Object.keys(s.actors).filter((i) => i !== 'hero'); (seats ? seats.split(',') : []).forEach((q, i) => { sim.placeIn(s, ids[i], rid); sim.seatActor(s, ids[i], rid, q); }); }, [rid, x, y, seats]);
    await W(2500);
    await page.screenshot({ path: `${out}/${rid}_${x}_${y}.png` });
  }
  await browser.close();
})();
