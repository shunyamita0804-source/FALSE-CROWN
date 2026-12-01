// ゲームホール完成素材 v1（2026-11-29）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 背景 1 枚、ベンチの後ろ・前 2 枚、鉄格子の左右の扉 2 枚だけを描く（旧競技場の絵と家具、全体の絵は描かない）
// - リビングの扉から入り、リビングへ戻る（往復）
// - 6 入口：リビング・受付室・監獄棟・会議室 A・B・C の扉を通って引き返す（会議室と受付室の中は check-meeting.cjs）
// - 12 人の集合（納品の集合位置）、人物の大きさがそろう。スクリーンを調べる。ベンチ 2 席に座って立つ
// - 鉄格子：閉まる途中・閉じた・開く途中・開いた の絵、閉じている時は通れず、開くと監獄棟へ通れる
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hall.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const R = 'main_arena';
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  const dismiss = async () => { for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } } };
  await dismiss();
  const freeze = () => page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
  });
  await freeze();
  // NPC は自室へ。主人公はリビングのゲームホールの扉の前から入る
  const enter = await page.evaluate(([R]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 });
    const d = rooms.dining.doors.find((x) => x.id === 'to_arena');
    sim.placeIn(s, 'hero', 'dining', d.tiles[1]);
    const a = s.actors.hero; a.pos.dir = 'up';
    const ok = sim.enterDoor(s, a, d);
    return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y, toDoor: d.toDoor };
  }, [R]);
  check('リビングのゲームホールの扉から、ゲームホールのリビング扉の前に出る', enter.ok && enter.room === R && enter.y === 13 && enter.x >= 13 && enter.x <= 16, JSON.stringify(enter));
  await page.waitForTimeout(1800);
  const info = await page.evaluate(([R]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const F = G.field;
    const layer = F.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key);
    const f = sim.furnitureOf(R);
    return { layer, seats: f.seats, doors: rooms[R].doors.map((d) => ({ id: d.id, to: d.to, toDoor: d.toDoor, tiles: d.tiles, dir: d.dir })), inspects: rooms[R].inspects, bench: f.props.find((p) => p.id === 'bench_01'), props: f.props, gate: f.gate };
  }, [R]);
  const bg = info.layer.filter((k) => k.includes('maps/'));
  // v2（2026-11-30）の壇・スクリーンの枠・王冠・影・審判台・扉 2 枚は別に数える
  const V2 = ['stage', 'stage_shadow', 'screen_frame', 'screen_crown', 'referee_podium', 'referee_podium_shadow', 'door_reception_closed', 'door_living_closed', 'door_meeting_a_closed', 'door_meeting_b_closed', 'door_meeting_c_closed'];
  const hall = info.layer.filter((k) => k.includes('props/hall/') && !k.endsWith('front_wall_foreground') && !V2.some((v) => k.endsWith('/' + v)));
  check('v2 の部品 8 枚（壇・影 2・スクリーンの枠・王冠・審判台・扉 2）と会議室の扉 3 枚を 1 枚ずつ', V2.every((v) => info.layer.filter((k) => k === 'asset:props/hall/' + v).length === 1), JSON.stringify(info.layer.filter((k) => V2.some((v) => k.endsWith('/' + v)))));
  // 手前の壁・柱・リビング側の扉の前景（2026-11-30 建物担当の納品）。1 枚だけ、人物より上・鉄格子より下
  check('手前の壁・柱の前景 1 枚（props/hall/front_wall_foreground）', info.layer.filter((k) => k === 'asset:props/hall/front_wall_foreground').length === 1, '');
  // 背景の絵は 1 種類だけ。同じ絵の切り出し 3 枚（監獄棟の門の梁と左右の柱の前景、maps.ts の fore）を足して 4 枚
  check('背景はゲームホールの絵 1 種類だけ（旧競技場の絵は描かない。門の梁・柱の前景は同じ絵の切り出し 3 枚）', bg.length === 4 && new Set(bg).size === 1 && bg[0] === 'asset:maps/1f/game_hall', JSON.stringify(bg));
  // 待合 v1（2026-12-01）：肘掛け椅子 4 脚（後ろ・前・影）と鉢植え 2（絵と影）は別に数える
  const lounge = hall.filter((k) => /lounge_chair_south_|plant_large_0|lounge_table|floor_lamp_|water_station|sign_stand/.test(k));
  check('待合：肘掛け椅子 4 脚・鉢植え 2（16 枚）と、v2 の机 2・灯り 2・給水台・立て看板（16 枚）', lounge.length === 32, String(lounge.length));
  check('ベンチの後ろと前、鉄格子の左右の扉の 4 枚だけ（待合のほか）', hall.length - lounge.length === 4 && hall.includes('asset:props/hall/bench_rear') && hall.includes('asset:props/hall/bench_foreground') && hall.includes('asset:props/hall/gate_left_open') && hall.includes('asset:props/hall/gate_right_open'), JSON.stringify(hall));
  check('旧競技場の家具（props/redesign/main_arena_*）と全体の絵（*_full）を描かない', !info.layer.some((k) => k.includes('main_arena_') || k.endsWith('_full')), '');
  await shot('01_enter_from_living');
  const cam = (x, y) => page.evaluate(([x, y]) => { window.__fc.G.camFocus = { x, y }; }, [x, y]);

  const walkTo = async (tx, ty, from) => {
    await page.evaluate(([R, from, tx, ty]) => {
      const { G, sim } = window.__fc; const s = G.state; const a = s.actors.hero;
      if (from) { a.pos = { room: R, x: from.x, y: from.y, dir: 'up' }; a.step = undefined; a.path = []; a.route = []; }
      sim.setPathTo(s, a, tx, ty);
    }, [R, from, tx, ty]);
    for (let i = 0; i < 240; i++) {
      await page.waitForTimeout(250);
      const p = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; });
      if (!p.moving) return p;
    }
    return null;
  };
  const sprite = (who) => page.evaluate(([who]) => { const v = window.__fc.G.field.actors.get(who); return v ? { key: v.sprite.texture.key, depth: v.sprite.depth, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), w: Math.round(v.sprite.displayWidth), h: Math.round(v.sprite.displayHeight) } : null; }, [who]);
  // 主人公の前の「調べる・座る・扉」の相手（画面の行動ボタンと同じ決め方。FieldScene.findTarget）
  const act = () => page.evaluate(() => { const a = window.__fc.G.field.findTarget(); return a ? { kind: a.kind, id: a.ins?.id ?? a.seat?.id ?? a.door?.id ?? a.id } : null; });

  // 1. 左右の画面（カメラは全体を縮めない）
  await cam(1024 / 64, 640 / 64); await page.waitForTimeout(1200); await shot('02_left_view');
  await cam(3072 / 64, 640 / 64); await page.waitForTimeout(1200); await shot('03_right_view');
  await page.evaluate(() => { window.__fc.G.camFocus = null; });

  // 2. スクリーン：調べる位置へ歩き、北を向くと「調べる」
  const sc = info.inspects.find((i) => i.id === 'arena_screen');
  let p = await walkTo(sc.x, sc.y + 2, null);
  p = await walkTo(sc.x, sc.y, null);
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(300);
  let a = await act();
  check('スクリーン：調べる位置まで歩けて、上を向くとスクリーンを調べられる', p && p.x === sc.x && p.y === sc.y && a && a.kind === 'inspect' && a.id === 'arena_screen', JSON.stringify(p) + JSON.stringify(a));
  await shot('04_screen');

  // 3. ベンチ 2 席と待合の肘掛け椅子 4 席（2026-12-01）：座って立つ。後ろの絵 < 人 < 前の絵
  for (const q of info.seats) {
    const seatProp = info.props.find((x) => x.id === q.prop);
    const tx = Math.floor(q.a[0] / 64), ty = Math.floor(q.a[1] / 64);
    p = await walkTo(tx, ty, null);
    a = await act();
    check(`ベンチ ${q.id}：立つ位置へ歩けて「座る」が出る`, p && p.x === tx && p.y === ty && a && a.kind === 'sit' && a.id === q.id, JSON.stringify(p) + JSON.stringify(a));
    await page.evaluate(([R, id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(R).seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [R, q.id]);
    await page.waitForTimeout(600);
    const sp = await sprite('hero');
    check(`ベンチ ${q.id}：着席の絵、腰が席の位置、後ろの絵 < 人 < 前の絵`, sp && sp.key.includes('sit') && Math.abs(sp.x - q.hip[0]) <= 1 && Math.abs(sp.y - q.hip[1]) <= 1 && sp.depth > seatProp.depth && sp.depth < seatProp.fg.depth, JSON.stringify(sp));
    await shot(`05_bench_${q.id}`);
    await page.evaluate(() => window.__fc.G.interact({ kind: 'stand' }));
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { seat: a.seat || null, x: a.pos.x, y: a.pos.y }; });
    check(`ベンチ ${q.id}：立つと立つ位置へ`, !st.seat && st.x === tx && st.y === ty, JSON.stringify(st));
  }
  // NPC も座らせて、2 人並びの写真
  await page.evaluate(([R]) => { const { G, sim } = window.__fc; const s = G.state; sim.seatActor(s, 'npc_02_kanzaki', R, 'bench_1'); sim.seatActor(s, 'npc_05_shiraishi', R, 'bench_2'); sim.placeIn(s, 'hero', R, { x: 38, y: 11 }); s.actors.hero.pos.dir = 'down'; }, [R]);
  await page.waitForTimeout(1200);
  await shot('06_bench_two_npcs');
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); });

  // 4. 出入口（扉 3）：扉の前まで歩いて通り、引き返す
  for (const d of info.doors) {
    const t0 = d.tiles[Math.floor(d.tiles.length / 2)];
    p = await walkTo(t0.x, t0.y, null);
    check(`出入口 ${d.id}：扉の前まで歩いて行ける`, p && p.x === t0.x && p.y === t0.y, JSON.stringify(p));
    if (d.id === 'to_prison') await shot('07_gate_walk_through_open');
    const r = await page.evaluate(([R, id]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
      const door = rooms[R].doors.find((x) => x.id === id); a.pos.dir = door.dir;
      const ok = sim.enterDoor(s, a, door);
      return { ok, room: a.pos.room };
    }, [R, d.id]);
    await page.waitForTimeout(1300);
    check(`出入口 ${d.id}：通ると ${d.to} に出る`, r.ok && r.room === d.to, JSON.stringify(r));
    await shot(`08_door_${d.id}_arrive`);
    const back = await page.evaluate(([to, toDoor]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
      const door = rooms[to].doors.find((x) => x.id === toDoor);
      a.pos = { room: to, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = [];
      const ok = sim.enterDoor(s, a, door);
      return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y, via: door.to };
    }, [d.to, d.toDoor]);
    await page.waitForTimeout(1300);
    check(`出入口 ${d.id}：引き返すとゲームホールの同じ扉の前に出る`, back.ok && back.room === R && d.tiles.some((t) => t.x === back.x && t.y === back.y), JSON.stringify(back));
  }
  // 会議室 A・B・C・受付室は、上の扉の往復で確かめた（中は scripts/check-meeting.cjs）

  // 5. 12 人の集合（集合位置へ並べる）。人物の大きさがそろう
  await page.evaluate(([R]) => {
    const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
    sim.gatherAt(s, R);
    G.camFocus = { x: 1180 / 64, y: 620 / 64 };
  }, [R]);
  await page.waitForTimeout(1600);
  const lineup = await page.evaluate(([R]) => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.alive && a.pos.room === R).map((a) => [a.id, a.pos.x, a.pos.y, a.pos.dir]); }, [R]);
  check('12 人が集合位置に立つ（上の列 6・下の列 6）', lineup.length === 12 && lineup.filter((x) => x[2] === 9).length === 6 && lineup.filter((x) => x[2] === 12).length === 6, JSON.stringify(lineup));
  const sizes = await page.evaluate(() => { const F = window.__fc.G.field; return [...F.actors.entries()].map(([id, v]) => [id, Math.round(v.sprite.displayWidth), Math.round(v.sprite.displayHeight)]); });
  check('人物の表示の大きさは 12 人とも同じ（他の部屋と同じ倍率。丸めの 1px は許す）', Math.max(...sizes.map((x) => x[2])) - Math.min(...sizes.map((x) => x[2])) <= 1, JSON.stringify(sizes));
  await shot('10_assembly_12');
  await page.evaluate(() => { window.__fc.G.camFocus = null; const { G, sim } = window.__fc; sim.standAll(G.state); });

  // 6. 鉄格子：生活棟の参加者になると閉まる（途中と閉じた絵）、通れない。戻すと開く
  await page.evaluate(([R]) => { const { G, sim } = window.__fc; const s = G.state; for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 }); sim.placeIn(s, 'hero', R, { x: 53, y: 12 }); s.actors.hero.pos.dir = 'down'; G.camFocus = { x: 3438 / 64, y: 860 / 64 }; }, [R]);
  await page.waitForTimeout(1200);
  await shot('11_gate_open');
  await page.evaluate(() => { const s = window.__fc.G.state; s.actors.hero.house = 'living'; });
  await page.waitForTimeout(280);
  const midKeys = await page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key).filter((k) => k.includes('gate')));
  check('閉まる途中：原画を傾けた途中の絵', midKeys.some((k) => k.startsWith('hallgate:')), JSON.stringify(midKeys) + ' ' + JSON.stringify(await page.evaluate(() => window.__fc.G.state.hallGate)));
  await shot('12_gate_closing');
  await page.waitForTimeout(900);
  const closed = await page.evaluate(([R]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
    const keys = G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key).filter((k) => k.includes('gate'));
    const d = rooms[R].doors.find((x) => x.id === 'to_prison');
    const ok = sim.setPathTo(s, a, d.tiles[2].x, d.tiles[2].y);
    const reach = ok && a.path.length && a.path[a.path.length - 1].y === d.tiles[2].y;
    a.path = [];
    return { mode: s.hallGate && s.hallGate.mode, keys, reach };
  }, [R]);
  check('閉じた：閉じた扉の絵 2 枚、監獄棟の扉へ歩いて行けない', closed.mode === 'closed' && closed.keys.includes('asset:props/hall/gate_left_closed') && closed.keys.includes('asset:props/hall/gate_right_closed') && !closed.reach, JSON.stringify(closed));
  await shot('13_gate_closed');
  // 門を調べると、入れない理由
  p = await walkTo(53, 13, null);
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'down'; });
  await page.waitForTimeout(300);
  a = await act();
  check('閉じた門の前で、門を調べられる', a && a.kind === 'inspect' && a.id === 'hall_gate', JSON.stringify(a));
  await page.evaluate(() => { window.__fc.G.state.actors.hero.house = undefined; });
  await page.waitForTimeout(300);
  await shot('14_gate_opening');
  await page.waitForTimeout(900);
  const opened = await page.evaluate(() => { const s = window.__fc.G.state; return s.hallGate && s.hallGate.mode; });
  check('開く：開き切る', opened === 'open', String(opened));
  p = await walkTo(53, 17, null);
  check('開いた門を通って、監獄棟の扉の前まで歩ける', p && p.x === 53 && p.y === 17, JSON.stringify(p));
  await shot('15_gate_passed');

  // 扉の開いた絵（受付室・リビング：2026-11-30 建物担当の追加 v3、会議室 A・B・C：12-01 個人用の依頼）：人が通った 0.65 秒だけ開き、そのあと閉じた絵に戻る
  for (const [door, prop, cx, cy] of [['to_reception', 'door_reception', 3059 / 64, 300 / 64], ['to_living', 'door_living', 977 / 64, 1000 / 64], ['to_meeting_a', 'door_meeting_a', 400 / 64, 450 / 64], ['to_meeting_b', 'door_meeting_b', 3700 / 64, 430 / 64], ['to_meeting_c', 'door_meeting_c', 3700 / 64, 660 / 64]]) {
    await page.evaluate(([cx, cy]) => { window.__fc.G.camFocus = { x: cx, y: cy }; }, [cx, cy]);
    await page.waitForTimeout(500);
    await page.evaluate(([R, door]) => { const F = window.__fc.G.field; F.openDoor(window.__fc.rooms[R].doors.find((d) => d.id === door), 'hero'); }, [R, door]);
    await page.waitForTimeout(300);
    const keys = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key));
    const k1 = await keys();
    check(`${prop}：人が通る間は開いた絵`, k1.includes(`asset:props/hall/${prop}_open`) && !k1.includes(`asset:props/hall/${prop}_closed`), JSON.stringify(k1.filter((k) => k.includes(prop))));
    // 写真を撮る間に閉じないよう、もう一度通す（開いている間に通ると閉じる時刻が延びるだけ）
    await page.evaluate(([R, door]) => { const F = window.__fc.G.field; F.openDoor(window.__fc.rooms[R].doors.find((d) => d.id === door), 'hero'); }, [R, door]);
    await shot(`16_${prop}_open`);
    await page.waitForTimeout(1200);
    const k2 = await keys();
    check(`${prop}：通ったあとは閉じた絵に戻る`, k2.includes(`asset:props/hall/${prop}_closed`) && !k2.includes(`asset:props/hall/${prop}_open`), JSON.stringify(k2.filter((k) => k.includes(prop))));
    await shot(`17_${prop}_closed`);
  }
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
