// ゲームホール v4（建物 1203_5、2026-12-03、横 2240）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 背景 1 枚、前景 1 枚、壇・スクリーンの枠・王冠、扉 5 枚、鉄格子の左右の扉、観葉植物 2、ラウンジ（ソファー 4・ローテーブル 2・敷物）、ハイテーブル 3。審判台は無い
// - リビングの扉から入り、リビングへ戻る（往復）
// - 6 入口：リビング・受付室・監獄棟・会議室 A・B・C の扉を通って引き返す（会議室と受付室の中は check-meeting.cjs）
// - 12 人の集合（スクリーンの前に 4 人ずつ 3 列）、人物の大きさがそろう。スクリーンを調べる。ソファー 8 席に座って立つ
// - ソファーに座った 8 人の誰にでも、すぐ脇まで歩いて話しかけられる。家具に向かって歩いても、すり抜けない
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
  // 開発者メニューの部屋から始める項目は無くなったので、パズルの後のホール待機（check-hall-lounge.cjs と同じ道筋）から始め、待機を外す
  const slot = () => page.evaluate(() => { const sl = window.__fcSlot; return sl ? { id: sl.id, phase: sl.state.phase } : null; });
  const tapIf = async (re) => {
    const b = page.getByRole('button', { name: re });
    const n = await b.count();
    for (let i = 0; i < n; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible()) || !(await v.isEnabled())) continue;
      await v.tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); return true;
    }
    return false;
  };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap(); await page.waitForTimeout(1500);
  for (let i = 0; i < 40 && !(await page.locator('.vt').count()); i++) {
    if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {});
    else await tapIf(/^(次へ|OK|閉じる)$/);
    await page.waitForTimeout(400);
  }
  await page.locator('.vt-skipall').first().tap().catch(() => {});
  await page.waitForTimeout(1400);
  for (let i = 0; i < 20 && !(await slot()); i++) await page.waitForTimeout(300);
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 30 && !(await page.getByRole('button', { name: '始める', exact: true }).count()); i++) await page.waitForTimeout(300);
    await tapIf(/^始める$/); await page.waitForTimeout(800);
    for (let i = 0; i < 20 && !(await page.locator('.pb-board').count()); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(1200);
    // パズルの中身は check-day1proto.cjs で確かめる。ここでは時間切れで先へ（開発版でステージの残り時間を縮める）
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600; });
    for (let i = 0; i < 60 && !['result', 'done'].includes((await slot())?.phase); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(600);
    if (r < 2) await tapIf(new RegExp(`^ラウンド ${r + 2} へ$`));
    else for (let i = 0; i < 10 && !(await page.getByText('最終順位').count()); i++) { await tapIf(/^(最終結果へ|次へ|最終順位へ)$/); await page.waitForTimeout(400); }
  }
  for (let i = 0; i < 12 && !(await page.locator('.rank-list').count()); i++) { await tapIf(/^(結果へ進む|結果へ|閉じる|次へ|OK)$/); await page.waitForTimeout(500); }
  await tapIf(/^次へ$/);
  for (let i = 0; i < 30 && !(await page.getByText('メインマッチまで待機').count()); i++) await page.waitForTimeout(300);
  await page.waitForTimeout(500);
  await tapIf(/^次へ$/); await page.waitForTimeout(600);
  for (let i = 0; i < 8; i++) { if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {}); else await tapIf(/^(断る|会話を終える|聞き流す|次へ|OK|閉じる)$/); await page.waitForTimeout(300); }
  await page.evaluate(() => { const s = window.__fc.G.state; delete s.flags.hallWait; s.actors.hero.house = undefined; });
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
  check('リビングのゲームホールの扉から、ゲームホールのリビング扉の前に出る', enter.ok && enter.room === R && enter.y === 13 && enter.x >= 6 && enter.x <= 9, JSON.stringify(enter));
  await page.waitForTimeout(1800);
  const info = await page.evaluate(([R]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const F = G.field;
    const layer = F.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key);
    const f = sim.furnitureOf(R);
    return { layer, seats: f.seats, doors: rooms[R].doors.map((d) => ({ id: d.id, to: d.to, toDoor: d.toDoor, tiles: d.tiles, dir: d.dir })), inspects: rooms[R].inspects, bench: f.props.find((p) => p.id === 'bench_01'), props: f.props, gate: f.gate };
  }, [R]);
  const bg = info.layer.filter((k) => k.includes('maps/'));
  // 壇・スクリーンの枠・王冠・影・扉 5 枚（会議室 A は上の壁の扉）
  // 会議室 B・C は右の壁の扉＝全棟共通の「扉の厚みの板」（2026-12-13、props/sidedoor/hall_meeting_*、tools/sidedoor）
  const V2 = ['stage', 'stage_shadow', 'screen_frame', 'screen_crown', 'door_reception_closed', 'door_living_closed', 'door_meeting_a_top_closed'];
  check('会議室 B・C の扉（横の壁の板）を 1 枚ずつ', ['hall_meeting_b', 'hall_meeting_c'].every((k) => info.layer.filter((x) => x === `asset:props/sidedoor/${k}_closed`).length === 1), JSON.stringify(info.layer.filter((k) => k.includes('sidedoor'))));
  const hall = info.layer.filter((k) => k.includes('props/hall/') && !k.endsWith('front_wall_foreground') && !V2.some((v) => k.endsWith('/' + v)));
  check('壇・影・スクリーンの枠・王冠と扉 5 枚を 1 枚ずつ', V2.every((v) => info.layer.filter((k) => k === 'asset:props/hall/' + v).length === 1), JSON.stringify(info.layer.filter((k) => V2.some((v) => k.endsWith('/' + v)))));
  check('手前の壁・柱の前景 1 枚（props/hall/front_wall_foreground）', info.layer.filter((k) => k === 'asset:props/hall/front_wall_foreground').length === 1, '');
  check('背景はゲームホールの絵 1 枚だけ', bg.length === 1 && bg[0] === 'asset:maps/1f/game_hall', JSON.stringify(bg));
  const count = (re) => hall.filter((k) => re.test(k)).length;
  // ソファーは奥・手前の絵と影（4 脚 × 3 枚）、ローテーブル 2（絵・影・小物）、敷物 1、ハイテーブル 3（絵・影・グラス）、観葉植物 2（絵・影）、鉄格子 2
  check('ラウンジ：ソファー 4 脚（後ろ・前・影）・ローテーブル 2・敷物 1', count(/sofa2_/) === 12 && count(/lounge_table_small/) === 6 && count(/lounge_rug/) === 1, JSON.stringify(hall.filter((k) => /sofa2_|lounge_/.test(k))));
  check('ハイテーブル 3（絵・影・グラス）と観葉植物 2（絵・影）', count(/high_table/) === 9 && count(/plant_large_0/) === 4, JSON.stringify(hall.filter((k) => /high_table|plant_large/.test(k))));
  check('鉄格子の左右の扉 2 枚。審判台・古い待合の家具は描かない', hall.includes('asset:props/hall/gate_left_open') && hall.includes('asset:props/hall/gate_right_open') && !hall.some((k) => /referee|podium|bench_|floor_lamp|lounge_chair|water_station|sign_stand/.test(k)), JSON.stringify(hall));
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
  await cam(560 / 64, 640 / 64); await page.waitForTimeout(1200); await shot('02_left_view');
  await cam(1680 / 64, 640 / 64); await page.waitForTimeout(1200); await shot('03_right_view');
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

  // 3. ラウンジのソファー 8 席：座って立つ。後ろの絵 < 人 < 前の絵
  for (const q of info.seats) {
    const seatProp = info.props.find((x) => x.id === q.prop);
    const tx = Math.floor(q.a[0] / 64), ty = Math.floor(q.a[1] / 64);
    p = await walkTo(tx, ty, null);
    a = await act();
    check(`席 ${q.id}：立つ位置へ歩けて「座る」が出る`, p && p.x === tx && p.y === ty && a && a.kind === 'sit' && a.id === q.id, JSON.stringify(p) + JSON.stringify(a));
    await page.evaluate(([R, id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(R).seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [R, q.id]);
    await page.waitForTimeout(600);
    const sp = await sprite('hero');
    check(`席 ${q.id}：着席の絵、腰が席の位置、後ろの絵 < 人 < 前の絵`, sp && sp.key.includes('sit') && Math.abs(sp.x - q.hip[0]) <= 1 && Math.abs(sp.y - q.hip[1]) <= 1 && sp.depth > seatProp.depth && sp.depth < seatProp.fg.depth, JSON.stringify(sp));
    if (q.id.endsWith('1')) await shot(`05_seat_${q.id}`);
    await page.evaluate(() => window.__fc.G.interact({ kind: 'stand' }));
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { seat: a.seat || null, x: a.pos.x, y: a.pos.y }; });
    check(`席 ${q.id}：立つと立つ位置へ`, !st.seat && st.x === tx && st.y === ty, JSON.stringify(st));
  }
  // NPC を 8 席に座らせ、誰にでもすぐ脇まで歩いて話しかけられるか（2026-12-03 本人「イスとテーブルの間が狭くて話しかけられない、とならないように」）
  const sitters = await page.evaluate(([R]) => {
    const { G, sim } = window.__fc; const s = G.state; const ids = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive).slice(0, 8);
    const seats = sim.furnitureOf(R).seats;
    ids.forEach((id, i) => { sim.placeIn(s, id, R, { x: 12, y: 8 }); sim.seatActor(s, id, R, seats[i].id); });
    return ids.map((id, i) => ({ id, seat: seats[i].id, hip: seats[i].hip, facing: seats[i].facing, sat: !!s.actors[id].seat }));
  }, [R]);
  check('8 人がソファーに座る', sitters.length === 8 && sitters.every((x) => x.sat), JSON.stringify(sitters.map((x) => [x.id, x.seat, x.sat])));
  await page.evaluate(([R]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', R, { x: 13, y: 11 }); G.camFocus = { x: 1145 / 64, y: 720 / 64 }; }, [R]);
  await page.waitForTimeout(1400);
  await shot('06_lounge_8_seated');
  for (const q of sitters) {
    const hx = Math.floor(q.hip[0] / 64), hy = Math.floor(q.hip[1] / 64);
    // 正面向きの人は後ろ（上）から、背中向きの人は後ろ（下）から。主人公は腰のマスの隣に立って、そちらを向く
    const [tx, ty, dir] = q.facing === 'S' ? [hx, hy - 1, 'down'] : [hx, hy + 1, 'up'];
    p = await walkTo(tx, ty, null);
    await page.evaluate(([dir]) => { window.__fc.G.state.actors.hero.pos.dir = dir; }, [dir]);
    await page.waitForTimeout(200);
    a = await act();
    check(`座っている ${q.id}（${q.seat}）：すぐ脇まで歩けて「話す」の相手になる`, p && p.x === tx && p.y === ty && a && a.kind === 'npc' && a.id === q.id, JSON.stringify(p) + JSON.stringify(a));
  }
  // すり抜けない：家具に向かって方向キーを押しても、家具のマスへ入らない（足元が家具の接地範囲に掛かるマス）
  const push = async (x, y, key, want) => {
    await page.evaluate(([R, x, y]) => { const { G, sim } = window.__fc; const a = G.state.actors.hero; sim.placeIn(G.state, 'hero', R, { x, y }); a.path = []; a.step = undefined; }, [R, x, y]);
    await page.waitForTimeout(150);
    await page.keyboard.down(key); await page.waitForTimeout(700); await page.keyboard.up(key); await page.waitForTimeout(500);
    const q = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return [a.pos.x, a.pos.y]; });
    check(`すり抜けない：(${x},${y}) から ${key} → ${want}`, q[0] === x && q[1] === y, JSON.stringify(q));
  };
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); G.camFocus = null; });
  await push(17, 9, 'ArrowDown', '手前向きのソファー');
  await push(17, 13, 'ArrowUp', '背中向きのソファー');
  await push(14, 11, 'ArrowRight', 'ローテーブル');
  await push(28, 9, 'ArrowDown', '門の右のハイテーブル（上）');
  await push(28, 11, 'ArrowDown', '門の右のハイテーブル（下）');
  await push(15, 7, 'ArrowDown', '広場とラウンジの間のハイテーブル');
  await push(23, 7, 'ArrowDown', '受付室と会議室 A の間の観葉植物');
  await push(3, 11, 'ArrowDown', '左下の観葉植物');
  // 何も無い所は通れる（ローテーブルの左の端、ソファーの組の間の上の列）
  await page.evaluate(([R]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', R, { x: 13, y: 11 }); }, [R]);
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(420); await page.keyboard.up('ArrowRight'); await page.waitForTimeout(500);
  const freeStep = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return [a.pos.x, a.pos.y]; });
  check('何も無い所は通れる：(13,11) から右へ 1 マス（ローテーブルの左の端）', freeStep[0] === 14 && freeStep[1] === 11, JSON.stringify(freeStep));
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
    G.camFocus = { x: 512 / 64, y: 620 / 64 };
  }, [R]);
  await page.waitForTimeout(1600);
  const lineup = await page.evaluate(([R]) => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.alive && a.pos.room === R).map((a) => [a.id, a.pos.x, a.pos.y, a.pos.dir]); }, [R]);
  check('12 人がスクリーンの前に 4 人ずつ 3 列で立つ', lineup.length === 12 && [7, 9, 11].every((y) => lineup.filter((x) => x[2] === y).length === 4) && lineup.every((x) => x[3] === 'up'), JSON.stringify(lineup));
  const sizes = await page.evaluate(() => { const F = window.__fc.G.field; return [...F.actors.entries()].map(([id, v]) => [id, Math.round(v.sprite.displayWidth), Math.round(v.sprite.displayHeight)]); });
  // 頭の大きさをそろえる表示倍率（assets/registry.ts の BODY_SCALE）は 12-05 から誰にも掛けていないので全員で比べる
  const plain = sizes;
  check('人物の表示の大きさは 12 人とも同じ（表示倍率を決めた人を除く。丸めの 1px は許す）', Math.max(...plain.map((x) => x[2])) - Math.min(...plain.map((x) => x[2])) <= 1, JSON.stringify(sizes));
  await shot('10_assembly_12');
  await page.evaluate(() => { window.__fc.G.camFocus = null; const { G, sim } = window.__fc; sim.standAll(G.state); });

  // 6. 鉄格子：生活棟の参加者になると閉まる（途中と閉じた絵）、通れない。戻すと開く
  await page.evaluate(([R]) => { const { G, sim } = window.__fc; const s = G.state; for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 }); sim.placeIn(s, 'hero', R, { x: 24, y: 12 }); s.actors.hero.pos.dir = 'down'; G.camFocus = { x: 1568 / 64, y: 860 / 64 }; }, [R]);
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
    const ok = sim.setPathTo(s, a, d.tiles[1].x, d.tiles[1].y);
    const reach = ok && a.path.length && a.path[a.path.length - 1].y === d.tiles[1].y;
    a.path = [];
    return { mode: s.hallGate && s.hallGate.mode, keys, reach };
  }, [R]);
  check('閉じた：閉じた扉の絵 2 枚、監獄棟の扉へ歩いて行けない', closed.mode === 'closed' && closed.keys.includes('asset:props/hall/gate_left_closed') && closed.keys.includes('asset:props/hall/gate_right_closed') && !closed.reach, JSON.stringify(closed));
  await shot('13_gate_closed');
  // 門を調べると、入れない理由
  p = await walkTo(24, 13, null);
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
  p = await walkTo(24, 17, null);
  check('開いた門を通って、監獄棟の扉の前まで歩ける', p && p.x === 24 && p.y === 17, JSON.stringify(p));
  await shot('15_gate_passed');

  // 扉の開いた絵（受付室・リビング：2026-11-30 建物担当の追加 v3、会議室 A・B・C：12-01 個人用の依頼）：人が通った 0.65 秒だけ開き、そのあと閉じた絵に戻る
  for (const [door, prop, cx, cy] of [['to_reception', 'door_reception', 1216 / 64, 300 / 64], ['to_living', 'door_living', 512 / 64, 1000 / 64], ['to_meeting_a', 'door_meeting_a_top', 1792 / 64, 300 / 64], ['to_meeting_b', 'door_meeting_b', 2000 / 64, 430 / 64], ['to_meeting_c', 'door_meeting_c', 2000 / 64, 660 / 64]]) {
    await page.evaluate(([cx, cy]) => { window.__fc.G.camFocus = { x: cx, y: cy }; }, [cx, cy]);
    await page.waitForTimeout(500);
    await page.evaluate(([R, door]) => { const F = window.__fc.G.field; F.openDoor(window.__fc.rooms[R].doors.find((d) => d.id === door), 'hero'); }, [R, door]);
    await page.waitForTimeout(300);
    const keys = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key));
    const k1 = await keys();
    const art = prop === 'door_meeting_b' || prop === 'door_meeting_c' ? `props/sidedoor/hall_${prop.slice(5)}` : `props/hall/${prop}`;
    check(`${prop}：人が通る間は開いた絵`, k1.includes(`asset:${art}_open`) && !k1.includes(`asset:${art}_closed`), JSON.stringify(k1.filter((k) => k.includes(prop) || k.includes(art))));
    // 写真を撮る間に閉じないよう、もう一度通す（開いている間に通ると閉じる時刻が延びるだけ）
    await page.evaluate(([R, door]) => { const F = window.__fc.G.field; F.openDoor(window.__fc.rooms[R].doors.find((d) => d.id === door), 'hero'); }, [R, door]);
    await shot(`16_${prop}_open`);
    await page.waitForTimeout(1200);
    const k2 = await keys();
    check(`${prop}：通ったあとは閉じた絵に戻る`, k2.includes(`asset:${art}_closed`) && !k2.includes(`asset:${art}_open`), JSON.stringify(k2.filter((k) => k.includes(prop) || k.includes(art))));
    await shot(`17_${prop}_closed`);
  }
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
