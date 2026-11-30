// 扉の開け閉めの光（FieldScene の doorglow）が扉の絵の大きさ・位置に合っているかの写真を撮る。iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-door-glow.cjs [写真の保存先] [部屋 id,...]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const only = process.argv[3] ? process.argv[3].split(',') : null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
  });
  const rooms = await page.evaluate(() => { const R = window.__fc.rooms; const s = window.__fc.G.state; return Object.keys(R).filter((id) => R[id].doors.some((d) => !['open', 'stairs_up', 'stairs_down'].includes(d.kind))).map((id) => ({ id, doors: R[id].doors.filter((d) => !['open', 'stairs_up', 'stairs_down'].includes(d.kind)).map((d) => d.id) })); });
  let n = 0;
  for (const r of rooms) {
    if (only && !only.includes(r.id)) continue;
    if (!only && !['dining', 'living_hallway', 'bedroom_hero', 'talk_room', 'study', 'toilet_vestibule', 'toilet_male', 'shower_vestibule', 'shower_male', 'main_arena', 'meeting_a', 'meeting_b', 'reception', 'prison_cells', 'prison_arena', 'prison_toilet', 'prison_shower', 'secret_vault', 'game_room'].includes(r.id)) continue;
    for (const did of r.doors) {
      const info = await page.evaluate(([rid, did]) => {
        const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms[rid].doors.find((x) => x.id === did);
        s.actors.hero.alive = true;
        try { sim.placeIn(s, 'hero', rid, { x: d.tiles[0].x, y: d.tiles[0].y }); } catch (e) { return String(e); }
        G.hero && 0;
        return { tiles: d.tiles, dir: d.dir, size: d.size, kind: d.kind };
      }, [r.id, did]);
      await W(900);
      const ok = await page.evaluate(([rid, did]) => {
        const { G, rooms } = window.__fc; const F = G.field; const d = rooms[rid].doors.find((x) => x.id === did);
        if (F.roomId !== rid) return 'room ' + F.roomId;
        G.camFocus = { x: d.tiles[0].x + 0.5, y: d.tiles[0].y + 0.5 };
        F.openDoor(d, 'npc_x');
        const fx = F.doorFx.get(d.id); if (fx) fx.until = F.time.now + 1e9;
        return 'ok';
      }, [r.id, did]);
      await W(700);
      const clip = await page.evaluate(([rid, did]) => {
        const { G, rooms } = window.__fc; const F = G.field; const d = rooms[rid].doors.find((x) => x.id === did); const cam = F.cameras.main; const c = F.game.canvas.getBoundingClientRect();
        const sx = c.width / F.game.scale.width, sy = c.height / F.game.scale.height;
        const xs = d.tiles.map((t) => t.x), ys = d.tiles.map((t) => t.y);
        const x0 = (Math.min(...xs) - 3) * 64, x1 = (Math.max(...xs) + 4) * 64, y0 = (Math.min(...ys) - 4) * 64, y1 = (Math.max(...ys) + 3) * 64;
        const P = (x, y) => [c.left + (cam.x + (x - cam.worldView.x) * cam.zoom) * sx, c.top + (cam.y + (y - cam.worldView.y) * cam.zoom) * sy];
        const a = P(x0, y0), b = P(x1, y1);
        const L = Math.max(0, a[0]), T = Math.max(0, a[1]), R = Math.min(innerWidth, b[0]), B = Math.min(innerHeight, b[1]);
        return { x: L, y: T, width: Math.max(10, R - L), height: Math.max(10, B - T) };
      }, [r.id, did]);
      if (out) await page.screenshot({ path: `${out}/${String(n).padStart(2, '0')}_${r.id}_${did}.png`, clip });
      console.log(r.id, did, JSON.stringify(info), ok);
      await page.evaluate(([rid, did]) => { const { G } = window.__fc; const F = G.field; const fx = F.doorFx.get(did); if (fx) { fx.img.destroy(); F.doorFx.delete(did); } G.camFocus = null; }, [r.id, did]);
      n++;
    }
  }
  console.log(errs.length ? `ERR ${errs.join('\n')}` : 'no page errors');
  await browser.close();
})();
