// 全部の部屋の席に人を座らせて、席ごとに切り抜いた一覧を作る（座り方の点検。2026-12-26 本人「座る箇所にお尻、足が地面に付くように」）。
// npm run build の後、sh scripts/with-preview.sh node scripts/shot-seats.cjs <保存先> [部屋の id…]。IDS=npc_…,… で座る人を選ぶ
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
const ROOMS = ['dining', 'talk_room', 'study', 'secret_vault', 'game_room', 'bedroom_hero', 'main_arena', 'meeting_a', 'prison_cells', 'prison_arena', 'cell_zero'];
(async () => {
  const out = process.argv[2]; fs.mkdirSync(out, { recursive: true }); const rooms = process.argv.slice(3).length ? process.argv.slice(3) : ROOMS;
  const b = await chromium.launch(); const ctx = await newPhoneContext(b); const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('ERR', String(e)));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  await page.addStyleTag({ content: '#ui{display:none!important}' });
  // NPC の考えを止める（座ったまま動かない）
  await page.evaluate(() => { const s = window.__fc.G.state; for (const a of Object.values(s.actors)) { a.goal = undefined; a.busyUntil = s.simTime + 1e9; a.sceneUntil = s.simTime + 1e9; } });
  for (const room of rooms) {
    const seats = await page.evaluate(async (room) => { const { G, sim } = window.__fc; await G.warpHero(room); return sim.furnitureOf(room).seats.map((q) => ({ id: q.id, hip: q.hip, f: q.facing })); }, room);
    for (let i = 0; i < seats.length; i += 11) {
      const part = seats.slice(i, i + 11);
      await page.evaluate(([room, part, want]) => { const { G, sim } = window.__fc; const s = G.state; sim.standAll(s); const ids = want.length ? want : Object.keys(s.actors).filter((p) => p !== 'hero' && s.actors[p].alive); part.forEach((q, k) => { const id = ids[k]; if (!id) return; s.actors[id].alive = true; if (!sim.seatActor(s, id, room, q.id)) console.log('no', q.id); s.actors[id].bubble = undefined; }); }, [room, part, (process.env.IDS ?? '').split(',').filter(Boolean)]);
      for (const q of part) {
        await page.evaluate((h) => { window.__fc.G.camFocus = { x: h[0] / 64, y: h[1] / 64 }; }, q.hip); await page.waitForTimeout(650);
        const c = await page.evaluate((h) => { const f = window.__fc.field(), w = f.cameras.main.worldView, r = f.game.canvas.getBoundingClientRect(); const k = r.width / w.width; return { x: r.left + (h[0] - w.x) * k, y: r.top + (h[1] - w.y) * k, k }; }, q.hip);
        const W = 210 * c.k, H = 230 * c.k; const x = Math.max(0, Math.min(932 - W, c.x - W / 2)), y = Math.max(0, Math.min((await page.evaluate(() => innerHeight)) - H, c.y - H * 0.55));
        await page.screenshot({ path: `${out}/${room}__${q.id}__${q.f}.png`, clip: { x, y, width: Math.min(W, (await page.evaluate(() => innerWidth)) - x), height: H } });
      }
    }
  }
  await b.close();
})();
