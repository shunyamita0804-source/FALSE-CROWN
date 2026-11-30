// 新 3 人（ユリウス・ココ・ダニー）の着席の直しと斜めの着席（2026-11-30 夜の納品）を、見本のマイクと並べて座らせて撮る。
// 向き（S・N・E・W・SE・SW・NE・NW）ごとに、その向きの席が 4 つ以上ある部屋で 4 人を座らせる。iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-new3-seated.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const WHO = ['npc_04_mido', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_07_tachibana'];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const plan = await page.evaluate(() => {
    const { G, sim, rooms } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    const by = {};
    for (const room of Object.keys(rooms)) {
      const seats = sim.furnitureOf(room)?.seats ?? [];
      const g = {}; for (const q of seats) (g[q.facing] ??= []).push(q.id);
      // 監獄より生活棟の部屋を先に。席の多い部屋を選ぶ（斜めの席は 4 つに満たない部屋が多い）
      const score = (n, r) => Math.min(n, 4) * 10 - (r.startsWith('prison') ? 5 : 0);
      for (const [f, ids] of Object.entries(g)) if (!by[f] || score(by[f].ids.length, by[f].room) < score(ids.length, room)) by[f] = { room, ids };
    }
    return by;
  });
  const runs = [];
  for (const [facing, v] of Object.entries(plan)) { runs.push([facing, v, WHO]); if (v.ids.length < 4) runs.push([`${facing}b`, v, WHO.slice(1)]); }
  for (const [facing, { room, ids }, who] of runs) {
    const r = await page.evaluate(([room, ids, who]) => {
      const { G, sim } = window.__fc; const s = G.state;
      sim.standAll(s);
      for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
      let sat = 0; const used = [];
      who.slice(0, ids.length).forEach((w, i) => { sim.placeIn(s, w, room); if (sim.seatActor(s, w, room, ids[i])) { sat++; used.push(ids[i]); } });
      sim.placeIn(s, 'hero', room);
      const f = sim.furnitureOf(room); const ss = f.seats.filter((q) => used.includes(q.id));
      G.camFocus = { x: ss.reduce((n, q) => n + q.hip[0], 0) / ss.length / 64, y: ss.reduce((n, q) => n + q.hip[1], 0) / ss.length / 64 };
      const hips = used.map((id) => f.seats.find((q) => q.id === id).hip);
      return { hips, sat, want: Math.min(ids.length, who.length), who: who.slice(0, ids.length) };
    }, [room, ids, who]);
    await W(1600);
    check(`${facing}（${room}）：${r.want} 人が座れる`, r.sat === r.want, r.who.join(' '));
    if (out) await page.screenshot({ path: `${out}/seat_${facing}_${room}.png` });
    // 1 人ずつ、絵の腰のまわりを切り出して撮る（カメラの位置から画面上の座標を出す）
    if (out) for (let i = 0; i < r.who.length; i++) {
      // 主人公をその人の右下へ動かして、カメラをそこへ寄せる
      await page.evaluate(([h]) => { const a = window.__fc.G.state.actors.hero; a.pos.x = Math.floor(h[0] / 64) + 2; a.pos.y = Math.floor(h[1] / 64) + 2; }, [r.hips[i]]);
      await W(700);
      const box = await page.evaluate((id) => {
        const sc = window.__fc.field(); const cam = sc.cameras.main; const v = sc.actors.get(id); if (!v) return null;
        const c = sc.game.canvas.getBoundingClientRect(); const sx = c.width / sc.scale.width;
        const x = (v.sprite.x - cam.worldView.x) * cam.zoom * sx + c.left, y = (v.sprite.y - cam.worldView.y) * cam.zoom * sx + c.top;
        return { x, y, s: cam.zoom * sx };
      }, r.who[i]);
      const vp = page.viewportSize();
      if (!box || box.x < 0 || box.y < 0 || box.x > vp.width || box.y > vp.height) { console.log(`  （${r.who[i]} は画面の外）`); continue; }
      const w = 110 * box.s, h = 150 * box.s;
      await page.screenshot({ path: `${out}/one_${facing}_${r.who[i]}.png`, clip: { x: Math.max(0, box.x - w / 2), y: Math.max(0, box.y - h * 0.75), width: w, height: h } });
    }
  }
  check('画面のエラーが無い', errs.length === 0, errs.join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
