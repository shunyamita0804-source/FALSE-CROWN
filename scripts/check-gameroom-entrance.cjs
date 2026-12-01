// 遊戯室 v1・玄関ホール v1（2026-12-01、docs/game_room.md・docs/entrance_side.md）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - リビングから入る（遊戯室＝下の開口部 to_game、玄関ホール＝下の中央 stairs）→ 背景 1 枚と部品
// - 遊戯室：全 4 席に歩いて座る（奥の席：椅子 < 人 < 卓、手前の席：卓 < 人 < 椅子の背）→ 立つ。調べる所へ歩ける。NPC を全席に
// - 玄関ホール：正面玄関の前へ歩けて調べられる。上の扉を通ると開いた絵
// - どちらもリビングへ戻ると、同じ開口部の前に出る
// npm run build の後、sh scripts/with-preview.sh node scripts/check-gameroom-entrance.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const T = 64;
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
  });
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, seat: a.seat || null, moving: !!a.step || (a.path || []).length > 0 }; });
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 200; i++) { await W(200); const p = await hero(); if (!p.moving) return p; }
    return null;
  };
  const sprite = (who) => page.evaluate(([who]) => { const v = window.__fc.G.field.actors.get(who); return v ? { key: v.sprite.texture.key, depth: v.sprite.depth, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y) } : null; }, [who]);
  const layers = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key));
  const goThrough = async (room, doorId) => page.evaluate(([room, doorId]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
    const door = rooms[room].doors.find((x) => x.id === doorId);
    a.pos = { room, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = [];
    const ok = sim.enterDoor(s, a, door);
    return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
  }, [room, doorId]);

  // ---------- 遊戯室 ----------
  let r1 = await goThrough('dining', 'to_game'); await W(1500);
  check('遊戯室：リビングの下の開口部から入れる（左上の扉の前に出る）', r1.ok && r1.room === 'game_room' && r1.y === 6 && r1.x >= 3 && r1.x <= 6, JSON.stringify(r1));
  let L = await layers();
  check('遊戯室：背景は新しい 1 枚（手前の壁の前景も同じ絵）', [...new Set(L.filter((k) => k.includes('maps/')))].join() === 'asset:maps/3f/game_room', JSON.stringify(L.filter((k) => k.includes('maps/'))));
  check('遊戯室：家具の部品を描く', L.filter((k) => k.includes('props/gameroom/')).length >= 15, String(L.filter((k) => k.includes('props/gameroom/')).length));
  await shot('game_01_enter');
  const info = await page.evaluate(() => {
    const { sim, rooms } = window.__fc; const f = sim.furnitureOf('game_room');
    return { seats: f.seats.map((q) => ({ id: q.id, prop: q.prop, hip: q.hip, a: q.a, depth: q.depth })), props: Object.fromEntries(f.props.map((p) => [p.id, p.depth])), inspects: rooms.game_room.inspects.map((i) => ({ id: i.id, x: i.x, y: i.y })) };
  });
  for (const q of info.seats) {
    const tx = Math.floor(q.a[0] / T), ty = Math.floor(q.a[1] / T);
    const p = await walkTo(tx, ty);
    check(`遊戯室 ${q.id}：立つ位置へ歩ける`, p && p.x === tx && p.y === ty, JSON.stringify(p));
    const act = await page.evaluate(() => { const { G, sim } = window.__fc; return sim.nearbyAction(G.state); });
    check(`遊戯室 ${q.id}：「座る」が出る`, act && act.kind === 'sit' && act.seat.id === q.id, act ? `${act.kind} ${act.seat && act.seat.id}` : 'null');
    await page.evaluate(([id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf('game_room').seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [q.id]);
    await W(500);
    const sp = await sprite('hero');
    const s = q.id.slice(1, 2).toLowerCase();
    const north = q.id.endsWith('1');
    const lo = north ? info.props[`chair_n_${s}`] : info.props[`table_${s}`];
    const hi = north ? info.props[`table_${s}`] : info.props[`chair_s_${s}`];
    check(`遊戯室 ${q.id}：着席の絵、腰が席の位置、${north ? '椅子 < 人 < 卓' : '卓 < 人 < 椅子の背'}`, sp && sp.key.includes('sit') && Math.abs(sp.x - q.hip[0]) <= 1 && Math.abs(sp.y - q.hip[1]) <= 1 && sp.depth > lo && sp.depth < hi, JSON.stringify(sp) + ` ${lo}/${hi}`);
    await shot(`game_02_sit_${q.id}`);
    await page.evaluate(() => window.__fc.G.interact({ kind: 'stand' }));
    await W(400);
    const st = await hero();
    check(`遊戯室 ${q.id}：立つと立つ位置に戻る`, !st.seat && st.x === tx && st.y === ty, JSON.stringify(st));
  }
  for (const i of info.inspects) {
    const p = await walkTo(i.x, i.y);
    check(`遊戯室 調べる所 ${i.id} へ歩ける`, p && p.x === i.x && p.y === i.y, JSON.stringify(p));
  }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors).filter((x) => x !== 'hero');
    sim.furnitureOf('game_room').seats.forEach((q, i) => sim.seatActor(s, ids[i], 'game_room', q.id));
    sim.placeIn(s, ids[5], 'game_room', { x: 17, y: 8 }); sim.placeIn(s, ids[6], 'game_room', { x: 12, y: 14 }); sim.placeIn(s, ids[7], 'game_room', { x: 15, y: 7 });
    sim.placeIn(s, 'hero', 'game_room', { x: 16, y: 10 });
  });
  await W(1500);
  const seated = await page.evaluate(() => Object.values(window.__fc.G.state.actors).filter((a) => a.seat && a.seat.room === 'game_room').length);
  check('遊戯室：NPC が全 4 席に座る', seated === info.seats.length, String(seated));
  await shot('game_03_npcs');
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; sim.standAll(s, 'game_room'); for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`); });
  // 扉を通る時の開いた絵
  await walkTo(4, 7); await W(300);
  await walkTo(4, 6); await W(200);
  await shot('game_04_door');
  let back = await goThrough('game_room', 'to_hall'); await W(900);
  check('遊戯室：リビングへ戻ると、下の開口部の前に出る', back.ok && back.room === 'dining' && back.y === 15 && [48, 49].includes(back.x), JSON.stringify(back));

  // ---------- 玄関ホール ----------
  r1 = await goThrough('dining', 'stairs'); await W(1500);
  check('玄関ホール：リビングの下の中央から入れる（上の扉の前に出る）', r1.ok && r1.room === 'entrance_side' && r1.y === 8 && r1.x >= 16 && r1.x <= 19, JSON.stringify(r1));
  L = await layers();
  check('玄関ホール：背景は新しい 1 枚（柱と手前の壁の前景も同じ絵）', [...new Set(L.filter((k) => k.includes('maps/')))].join() === 'asset:maps/3f/entrance_side', JSON.stringify(L.filter((k) => k.includes('maps/'))));
  await shot('entrance_01_enter');
  const ins = await page.evaluate(() => window.__fc.rooms.entrance_side.inspects[0]);
  let p = await walkTo(ins.x, ins.y);
  check('玄関ホール：正面玄関の前へ歩ける（くぼみの中）', p && p.x === ins.x && p.y === ins.y, JSON.stringify(p));
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; });
  await page.evaluate(() => { const { G, rooms } = window.__fc; G.interact({ kind: 'inspect', ins: rooms.entrance_side.inspects[0] }); });
  await W(700);
  const txt = await page.locator('body').innerText();
  check('玄関ホール：正面玄関を調べると「施錠されている」', txt.includes('施錠'), '');
  await shot('entrance_02_front_door');
  for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(200); } else { await page.touchscreen.tap(422, 300); await W(200); } }
  p = await walkTo(28, 12);
  check('玄関ホール：右の奥まで歩ける', p && p.x === 28 && p.y === 12, JSON.stringify(p));
  await walkTo(17, 9); await walkTo(17, 8); await W(200);
  await shot('entrance_03_door');
  back = await goThrough('entrance_side', 'to_living'); await W(900);
  check('玄関ホール：リビングへ戻ると、下の中央の開口部の前に出る', back.ok && back.room === 'dining' && back.y === 15 && back.x >= 31 && back.x <= 33, JSON.stringify(back));

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
