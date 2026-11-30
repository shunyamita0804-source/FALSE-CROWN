// 本人の実機（iPhone 852×393、左右 59 の余白）の廊下の写真の再現：主人公の下半身・上の帯の文字切れ・ベルと手帳の重なり
const { chromium } = require('playwright');
// 別の機種：VW=932 VH=430 PAD=59（Pro Max）、VW=667 VH=375 PAD=0（SE）
const PAD = Number(process.env.PAD ?? 59);
(async () => {
  const out = process.argv[2] || '/tmp';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: Number(process.env.VW || 852), height: Number(process.env.VH || 393) }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addInitScript((PAD) => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = `#safe-probe{padding:0 ${PAD}px 21px ${PAD}px !important}`; document.head.append(st); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }); }, PAD);
  const page = await ctx.newPage();
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; } sim.standAll(s); for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`); sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 }); });
  await W(1200);
  await page.screenshot({ path: `${out}/hud_a.png` });
  const grid = await page.evaluate(() => { const r = window.__fc.rooms.living_hallway; return { w: r.w, h: r.h, walk: (r.walk||r.tiles||[]).length }; }); console.log(JSON.stringify(grid));
  for (const y of [7, 8, 9, 10]) { await page.evaluate((y) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'living_hallway', { x: 15, y }); }, y); await W(800); await page.screenshot({ path: `${out}/hud_y${y}.png` }); }
  const r = await page.evaluate(() => [...document.querySelectorAll('.hud-menu > *')].map((e) => { const b = e.getBoundingClientRect(); return `${e.className} ${Math.round(b.left)}-${Math.round(b.right)} sw=${e.scrollWidth} cw=${e.clientWidth}`; }));
  console.log(r.join('\n'));
  await browser.close();
})();
