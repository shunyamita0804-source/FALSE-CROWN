// 確認用：正面（S・SE・SW）を向いて座る席で、足が家具の前の絵に隠れていないか、写真で見る（2026-12-03 本人：ゲームホールのソファーで足が切れていた）。
// npm run build の後に：IPHONE=1 sh scripts/with-preview.sh node scripts/check-seated-legs.cjs /tmp/legs [部屋…]
// FACING=N で、背を向けて座る席（背もたれの前の絵で体が隠れ、頭だけが出ているか）を撮る
// 席ごとに、座った人のまわりを切り抜いた写真を残す。実機ではない。
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
const URL = 'http://localhost:4173/FALSE-CROWN/';
const out = process.argv[2] || '/tmp/legs';
const only = process.argv.slice(3);
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(URL); await page.waitForTimeout(1400);
  await page.getByRole('button', { name: /開発者|Developer/ }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /生活棟 廊下|Living hallway/ }).first().tap(); await page.waitForTimeout(2200);
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); if (await page.evaluate(() => !!window.__fc?.G?.fieldActive && !window.__fc.layer().modal).catch(() => false)) break; const b = page.getByRole('button', { name: /^(スキップ|Skip|OK|閉じる|Close)$/ }); if (await b.count()) await b.last().tap().catch(() => {}); }
  const rooms = await page.evaluate((facing) => {
    const { sim } = window.__fc; const res = {};
    for (const id of Object.keys(window.__fc.rooms)) {
      const f = sim.furnitureOf(id); if (!f) continue;
      const seats = (f.seats ?? []).filter((s) => new RegExp(`^${facing}`).test(s.facing) && f.props.find((p) => p.id === s.prop)?.fg);
      if (seats.length) res[id] = seats.map((s) => ({ id: s.id, prop: s.prop, hip: s.hip }));
    }
    return res;
  }, process.env.FACING || 'S');
  for (const [room, seats] of Object.entries(rooms)) {
    if (only.length && !only.includes(room)) continue;
    const ids = await page.evaluate(([room, seats]) => {
      const { G, sim } = window.__fc; const s = G.state;
      sim.standAll(s);
      const npcs = Object.keys(s.actors).filter((id) => id !== 'hero' && s.actors[id].alive);
      for (const id of npcs) { const a = s.actors[id]; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; a.busyUntil = 1e15; sim.placeIn(s, id, 'dining'); }
      const used = [];
      seats.forEach((st, i) => { const id = npcs[i % npcs.length]; if (sim.seatActor(s, id, room, st.id)) used.push([id, st.id]); });
      const h = s.actors.hero; h.path = []; h.step = undefined;
      const hip = seats[0].hip; sim.placeIn(s, 'hero', room, { x: Math.floor(hip[0] / 64), y: Math.min(window.__fc.rooms[room].h - 1, Math.floor(hip[1] / 64) + 2) });
      return used;
    }, [room, seats]);
    await page.waitForTimeout(1500);
    for (const st of seats) {
      // 席ごとに主人公をそばへ動かして、画面をその席に寄せる
      await page.evaluate(([room, hip]) => { const { G, sim } = window.__fc; const h = G.state.actors.hero; h.path = []; h.step = undefined; sim.placeIn(G.state, 'hero', room, { x: Math.floor(hip[0] / 64), y: Math.min(window.__fc.rooms[room].h - 1, Math.floor(hip[1] / 64) + 2) }); }, [room, st.hip]);
      await page.waitForTimeout(900);
      const box = await page.evaluate((hip) => {
        const f = window.__fc.field(); const cam = f.cameras.main;
        const p = cam.getWorldPoint ? null : null;
        const x = (hip[0] - cam.worldView.x) * cam.zoom, y = (hip[1] - cam.worldView.y) * cam.zoom;
        const r = f.game.canvas.getBoundingClientRect(); const k = r.width / f.game.canvas.width * (f.game.canvas.width / f.scale.width);
        return { x: r.left + x * k, y: r.top + y * k, z: cam.zoom * k };
      }, st.hip);
      const w = 120 * box.z, hgt = 150 * box.z;
      const clip = { x: Math.max(0, box.x - w / 2), y: Math.max(0, box.y - hgt * 0.6), width: w, height: hgt };
      if (clip.x + clip.width > 932 || clip.y + clip.height > 430 || box.x < 0 || box.y < 0) { console.log(`${room} ${st.id}: 画面外`); continue; }
      await page.screenshot({ path: `${out}/${room}_${st.id}.png`, clip });
    }
    console.log(room, ids.length, '席');
  }
  await browser.close();
  console.log(errs.length ? errs.join('\n') : 'no page errors');
})();
