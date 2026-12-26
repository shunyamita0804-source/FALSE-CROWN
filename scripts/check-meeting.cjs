// 会議室 A・B・C と受付室の完成素材 v1（2026-11-29）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 4 室とも 1280×720 の背景 1 枚（縦に伸ばさない）、家具は rear／foreground と円卓・室名札だけ（全体の絵は描かない）
// - ホールの扉から入り、ホールへ戻る。室名札（A 青・B 青緑・C 紫）
// - 会議室：主人公が入口から 4 席それぞれへ歩いて座って立つ。NPC 4 人が座り 2 人が立つ（前後の重なり）。NPC 11 人の表示
// - 受付室：受付係（専用の待機の絵 reception_clerk）が受付台の rear と foreground の間。営業中／対応中／休止中の表示と操作
//   待機 3 枠が埋まると主人公は並ばない。主人公が待機枠から順番が来て受付する
// - 作戦時間（DAY1 M01）：組の会議室の扉を通って入ると相談メニュー。NPC が部屋に入って座る。閉じても部屋に残る。部屋を出ると相談から外れる
// - HUD・行動ボタン・スティックが画面に収まる（ノッチの再現は IPHONE=1）
// - 保存・再開：受付室にいるまま保存して読み直す
// npm run build の後、sh scripts/with-preview.sh node scripts/check-meeting.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${ok ? '' : d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const tapBtn = async (name, exact = true) => { const b = page.getByRole('button', { name, exact }); if (!(await b.count())) return false; await b.first().tap(); await page.waitForTimeout(350); return true; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(1500);
  const dismiss = async () => {
    for (let i = 0; i < 6; i++) { const box = page.locator('.dlg-box:has(.dlg-next)'); if (!(await box.count()) || !(await box.last().isVisible())) break; await box.last().tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(300); }
    for (const n of ['断る', '会話を終える', 'OK', '閉じる', 'やめる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  };
  await dismiss();
  // 自由時間の 10:00。NPC は止める
  const freeze = () => page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phase = 'morning'; s.phaseLeft = 120 * 1000;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
  });
  await freeze();
  const NPCS = await page.evaluate(() => Object.keys(window.__fc.G.state.actors).filter((x) => x !== 'hero'));
  const layer = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => ({ key: o.texture.key, depth: o.depth, w: Math.round(o.displayWidth), h: Math.round(o.displayHeight), x: Math.round(o.x), y: Math.round(o.y) })));
  const enterBy = (from, doorId) => page.evaluate(([from, doorId]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
    const d = rooms[from].doors.find((x) => x.id === doorId);
    a.pos = { room: from, x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir }; a.step = undefined; a.path = []; a.route = [];
    const ok = sim.enterDoor(s, a, d);
    return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
  }, [from, doorId]);
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 200; i++) {
      await page.waitForTimeout(200);
      const p = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; });
      if (!p.moving) return p;
    }
    return null;
  };
  const act = () => page.evaluate(() => { const a = window.__fc.G.field.findTarget(); return a ? { kind: a.kind, id: a.ins?.id ?? a.seat?.id ?? a.door?.id ?? a.id } : null; });
  const hud = async (tag) => {
    const bad = await offscreen(page, '.hud-box, .ctl-stick, .ctl-act, .btn-act, .strat-panel');
    check(`${tag}：HUD・操作ボタンが画面に収まる`, bad.length === 0, bad.join(' / '));
  };

  // ---------- 会議室 A・B・C ----------
  const plates = { meeting_a: 'meeting_A_nameplate', meeting_b: 'meeting_B_nameplate', meeting_c: 'meeting_C_nameplate' };
  const doorOf = { meeting_a: 'to_meeting_a', meeting_b: 'to_meeting_b', meeting_c: 'to_meeting_c' };
  for (const room of ['meeting_a', 'meeting_b', 'meeting_c']) {
    await page.evaluate(() => { const { G, sim } = window.__fc; for (const id of Object.keys(G.state.actors)) if (id !== 'hero') sim.placeIn(G.state, id, 'living_hallway', { x: 20, y: 5 }); });
    const e = await enterBy('main_arena', doorOf[room]);
    await page.waitForTimeout(1500);
    check(`${room}：ゲームホールの扉から入る`, e.ok && e.room === room, JSON.stringify(e));
    const L = await layer();
    const bg = L.filter((x) => x.key.includes('maps/'));
    const props = L.filter((x) => x.key.includes('props/meeting/'));
    check(`${room}：背景 1 枚を原寸 1280×720 で描く`, bg.length === 1 && bg[0].w === 1280 && bg[0].h === 720 && bg[0].key === `asset:maps/1f/${room === 'meeting_a' ? 'meeting_a' : 'meeting_bc'}`, JSON.stringify(bg));
    check(`${room}：家具は椅子 4 脚の rear と foreground・円卓・室名札の 10 枚（全体の絵は描かない）`, props.length === 10 && props.filter((x) => x.key.endsWith('_rear')).length === 4 && props.filter((x) => x.key.endsWith('_foreground')).length === 4 && !props.some((x) => x.key.includes('chair') && x.key.endsWith('_full')) && props.some((x) => x.key.endsWith(plates[room])), JSON.stringify(props.map((x) => x.key)));
    const plate = props.find((x) => x.key.endsWith(plates[room]));
    check(`${room}：室名札は人物より奥（背景のすぐ上）`, plate && plate.depth < 1, JSON.stringify(plate));
    const cam = await page.evaluate(() => { const c = window.__fc.G.field.cameras.main; const v = c.worldView; return { x: Math.round(v.x), y: Math.round(v.y), w: Math.round(v.width), h: Math.round(v.height) }; });
    check(`${room}：1 画面に部屋全体（縦 720 が画面の高さ）`, cam.h === 720 && cam.y === 0 && cam.x <= 0 && cam.x + cam.w >= 1280, JSON.stringify(cam));
    if (room !== 'meeting_a') { await shot(`m_${room}_empty`); continue; }
    await shot('m_a_enter');
    // 主人公：入口から 4 席それぞれへ歩いて座り、立つ
    const seats = await page.evaluate(([room]) => { const { G, sim } = window.__fc; return sim.furnitureOf(room).seats.map((q) => q.id); }, [room]);
    for (const sid of seats) {
      await enterBy('main_arena', doorOf[room]);
      await page.waitForTimeout(400);
      const t = await page.evaluate(([room, sid]) => {
        const { G, sim } = window.__fc; const f = sim.furnitureOf(room); const seat = f.seats.find((q) => q.id === sid);
        const a = G.state.actors.hero; const x = Math.floor(seat.a[0] / 64), y = Math.floor(seat.a[1] / 64);
        return { x, y };
      }, [room, sid]);
      const p = await walkTo(t.x, t.y);
      const near = await page.evaluate(() => { const n = window.__fc.sim.nearbyAction(window.__fc.G.state); return n ? { kind: n.kind, id: n.seat?.id } : null; });
      await page.evaluate(([room, sid]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(room).seats.find((q) => q.id === sid); G.interact({ kind: 'sit', seat }); }, [room, sid]);
      await page.waitForTimeout(500);
      const sat = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return a.seat ? a.seat.id : null; });
      const v = await page.evaluate(([room, sid]) => {
        const { G, sim } = window.__fc; const f = sim.furnitureOf(room); const seat = f.seats.find((q) => q.id === sid); const pr = f.props.find((q) => q.id === seat.prop);
        const sp = G.field.actors.get('hero').sprite; return { d: sp.depth, rear: pr.depth, fg: pr.fg.depth, x: Math.round(sp.x), y: Math.round(sp.y), hip: seat.hip, edge: seat.edge };
      }, [room, sid]);
      if (sid === 'seat_west') await shot('m_a_hero_sit_west');
      await page.evaluate(() => { window.__fc.G.interact({ kind: 'stand' }); });
      await page.waitForTimeout(300);
      const stood = await page.evaluate(() => !window.__fc.G.state.actors.hero.seat);
      check(`会議室 A ${sid}：入口から接近位置へ歩き、座って立てる（腰の位置、rear と foreground の間）`, p && p.room === room && p.x === t.x && p.y === t.y && near?.kind === 'sit' && sat === sid && v.d > v.rear && v.d < v.fg && Math.abs(v.x - v.hip[0]) <= (v.edge ? 20 : 0) && v.y >= v.hip[1] && v.y - v.hip[1] <= (v.edge ? 13 : 0) && stood, JSON.stringify({ p, near, sat, v, stood }));
    }
    // NPC 6 人：4 人が座り、2 人が立ち位置へ（walkToMeeting）
    await page.evaluate(([room]) => {
      const { G, sim } = window.__fc; const s = G.state;
      const npcs = Object.keys(s.actors).filter((x) => x !== 'hero').slice(0, 6);
      npcs.forEach((id, i) => { sim.placeIn(s, id, 'main_arena', { x: 6 + i * 2, y: 9 }); s.actors[id].busyUntil = 0; });
      sim.placeIn(s, 'hero', room, { x: 17, y: 8 });
      window.__mtg = npcs;
      G.cutscene = (dt) => { for (const id of npcs) window.__fc.meeting.walkToMeeting(s, s.actors[id], 'A', dt); window.__fc.sim.moveActorHero?.(dt); };
    }, [room]);
    let settled = false;
    for (let i = 0; i < 150 && !settled; i++) { await page.waitForTimeout(200); settled = await page.evaluate(() => window.__mtg.every((id) => window.__fc.meeting.settled(window.__fc.G.state, id, 'A'))); }
    const six = await page.evaluate(() => { const s = window.__fc.G.state; return window.__mtg.map((id) => ({ id, seat: s.actors[id].seat?.id ?? null, x: s.actors[id].pos.x, y: s.actors[id].pos.y })); });
    await page.evaluate(() => { const s = window.__fc.G.state; for (const id of window.__mtg) s.actors[id].busyUntil = 1e15; window.__fc.G.cutscene = null; });
    await page.waitForTimeout(500);
    check('会議室 A：NPC 6 人がホールから歩いて入り、4 人が座り 2 人が立ち位置に立つ', settled && six.filter((x) => x.seat).length === 4 && six.filter((x) => !x.seat).map((x) => `${x.x},${x.y}`).sort().join(' ') === '15,3 4,3', JSON.stringify(six));
    const sizes = await page.evaluate(() => [...window.__fc.G.field.actors.entries()].map(([id, v]) => [id, Math.round(v.sprite.displayWidth), Math.round(v.sprite.displayHeight)]));
    check('会議室 A：人物の表示の大きさは他の部屋と同じ倍率 124.8×166.4（待機の絵の位置合わせ STAND_ALIGN の数 % を除く）', sizes.every((x) => Math.abs(x[1] - 125) <= 4 && Math.abs(x[2] - 166) <= 4), JSON.stringify(sizes));
    await shot('m_a_six');
    await hud('会議室 A');
    const out1 = await enterBy(room, 'to_hall');
    await page.waitForTimeout(800);
    check('会議室 A：入口からゲームホールへ戻る', out1.ok && out1.room === 'main_arena', JSON.stringify(out1));
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); for (const id of window.__mtg) sim.placeIn(G.state, id, 'living_hallway', { x: 20, y: 5 }); });
  }

  // NPC 11 人の表示（会議室 B に入れて、画像の読み込み・大きさ）
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const npcs = Object.keys(s.actors).filter((x) => x !== 'hero');
    const spots = [[2, 3], [5, 3], [8, 3], [12, 3], [15, 3], [17, 4], [2, 8], [6, 8], [13, 8], [17, 8], [9, 9]];
    npcs.forEach((id, i) => sim.placeIn(s, id, 'meeting_b', { x: spots[i][0], y: spots[i][1] }));
    sim.placeIn(s, 'hero', 'meeting_b', { x: 1, y: 6 });
  });
  await page.waitForTimeout(1500);
  const eleven = await page.evaluate(() => [...window.__fc.G.field.actors.entries()].map(([id, v]) => ({ id, key: v.sprite.texture.key, w: Math.round(v.sprite.displayWidth), h: Math.round(v.sprite.displayHeight), vis: v.sprite.visible })));
  check('NPC 11 人と主人公が正式の絵で描かれ、大きさがそろう', eleven.length === 12 && eleven.every((x) => x.vis && /^(stand|char):/.test(x.key) && Math.abs(x.h - 166) <= 4), JSON.stringify(eleven));
  await shot('m_b_eleven');
  await page.evaluate(() => { const { G, sim } = window.__fc; for (const id of Object.keys(G.state.actors)) if (id !== 'hero') sim.placeIn(G.state, id, 'living_hallway', { x: 20, y: 5 }); });

  // ---------- 受付室 ----------
  const r1 = await enterBy('main_arena', 'to_reception');
  await page.waitForTimeout(1500);
  check('受付室：ゲームホールの上の扉から入り、下の中央の入口に出る', r1.ok && r1.room === 'reception' && r1.y === 8 && (r1.x === 9 || r1.x === 10), JSON.stringify(r1));
  let L = await layer();
  const rp = L.filter((x) => x.key.includes('props/meeting/') || x.key.includes('reception_clerk') || x.key.includes('maps/'));
  const clerk = L.find((x) => x.key === 'stand:reception_clerk');
  const rear = L.find((x) => x.key.endsWith('reception_counter_rear'));
  const fg = L.find((x) => x.key.endsWith('reception_counter_foreground'));
  check('受付室：背景 1 枚（1280×720）、受付台の rear と foreground、受付係（全体の絵は描かない）', rp.length === 4 && L.some((x) => x.key === 'asset:maps/1f/reception' && x.w === 1280 && x.h === 720) && rear && fg && !L.some((x) => x.key.endsWith('_full')), JSON.stringify(rp.map((x) => x.key)));
  check('受付室：受付係は専用の待機の絵で、受付台の rear と foreground の間（足元 640,340）', clerk && clerk.depth > rear.depth && clerk.depth < fg.depth && clerk.x === 640 && clerk.y === 340 && Math.abs(clerk.h - 166) <= 1, JSON.stringify({ clerk, rear: rear?.depth, fg: fg?.depth }));
  const txt = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Text' && o.visible && o.x > 400 && o.y < 140).map((o) => o.text));
  check('受付室：営業状態の面に「営業中」', (await txt()).includes('営業中'), JSON.stringify(await txt()));
  await shot('r_open');
  // 受付台へ：誰も待っていなければすぐ受付（大会の掲示を見る）
  let p = await walkTo(10, 6);
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(300);
  const a1 = await act();
  check('受付室：受付位置まで歩き、受付台を調べられる', p && p.x === 10 && p.y === 6 && a1?.kind === 'inspect' && a1.id === 'reception_desk', JSON.stringify({ p, a1 }));
  await page.evaluate(() => { const f = window.__fc.G.field.findTarget(); window.__fc.G.interact(f); });
  await page.waitForTimeout(700);
  const menu = await page.locator('.overlay').last().innerText().catch(() => '');
  check('受付室：受付のメニュー（大会の掲示を見る・用はない）', menu.includes('大会の掲示を見る') && menu.includes('用はない'), menu.slice(0, 120));
  check('受付室：受付中は「対応中」', (await txt()).includes('対応中'), JSON.stringify(await txt()));
  await shot('r_hero_service');
  await tapBtn('用はない');
  await page.waitForTimeout(400);
  check('受付室：受付を終えると「営業中」に戻る', (await txt()).includes('営業中'), JSON.stringify(await txt()));
  // NPC 3 人が待機枠に並び、1 人が受付中 → 主人公は 4 人目として並ばない
  await page.evaluate(() => {
    const { G, sim, reception } = window.__fc; const s = G.state; const npcs = Object.keys(s.actors).filter((x) => x !== 'hero');
    const r = reception.recState(s);
    sim.placeIn(s, npcs[3], 'reception', reception.SERVICE_TILE); r.serving = npcs[3]; r.until = 1e15;
    s.actors[npcs[3]].goal = { kind: 'goto', room: 'reception', note: 'reception', until: 1e15 };
    for (let i = 0; i < 3; i++) { reception.reserveQueue(s, npcs[i]); sim.placeIn(s, npcs[i], 'reception', reception.QUEUE_TILES[i]); s.actors[npcs[i]].pos.dir = 'up'; s.actors[npcs[i]].goal = { kind: 'goto', room: 'reception', note: 'reception', until: 1e15 }; s.actors[npcs[i]].busyUntil = 0; }
    sim.placeIn(s, 'hero', 'reception', { x: 12, y: 7 }); s.actors.hero.pos.dir = 'up';
  });
  await page.waitForTimeout(900);
  check('受付室：誰かの受付中は「対応中」', (await txt()).includes('対応中'), JSON.stringify(await txt()));
  await shot('r_queue_full');
  p = await walkTo(11, 6);
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(300);
  await page.evaluate(() => { const f = window.__fc.G.field.findTarget(); if (f) window.__fc.G.interact(f); });
  await page.waitForTimeout(600);
  await page.waitForTimeout(1);
  const full = await page.locator('.overlay').last().innerText().catch(() => '');
  const heroQ = await page.evaluate(() => window.__fc.reception.queueIndex(window.__fc.G.state, 'hero'));
  check('受付室：待機 3 枠が埋まっている時、主人公は並ばない（4 番目の枠は作らない）', full.includes('満員') && heroQ === -1, full.slice(0, 80) + ' q=' + heroQ);
  await dismiss();
  // 受付中の人が終わり、先頭が受付位置へ。主人公が空いた枠に並び、順番が来て受付する
  await page.evaluate(() => { const { G, reception } = window.__fc; reception.recState(G.state).until = G.state.simTime; for (const a of Object.values(G.state.actors)) if (a.id !== 'hero') a.busyUntil = 0; });
  let served = false;
  for (let i = 0; i < 60 && !served; i++) { await page.waitForTimeout(250); served = await page.evaluate(() => { const r = window.__fc.reception.recState(window.__fc.G.state); return r.queue.filter(Boolean).length < 3; }); }
  await page.evaluate(() => { const f = window.__fc.G.field.findTarget(); if (f) window.__fc.G.interact(f); });
  await page.waitForTimeout(500);
  const queued = await page.locator('.overlay').last().innerText().catch(() => '');
  const q2 = await page.evaluate(() => window.__fc.reception.queueIndex(window.__fc.G.state, 'hero'));
  check('受付室：枠が空くと、主人公は左の待機列に並ぶ', served && q2 >= 0 && queued.includes('待機列'), queued.slice(0, 80) + ' q=' + q2);
  await dismiss();
  let turn = false;
  for (let i = 0; i < 400 && !turn; i++) { await page.waitForTimeout(250); turn = await page.evaluate(() => window.__fc.reception.recState(window.__fc.G.state).serving === 'hero'); }
  await shot('r_queue_moving');
  const heroAt = await walkTo(10, 6);
  check('受付室：主人公の順番が来て、受付位置へ歩く', turn && heroAt && heroAt.x === 10 && heroAt.y === 6, JSON.stringify(heroAt));
  const exitSeen = await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.id !== 'hero' && (s.flags[`rcp:${s.day}:${a.id}`])).length; });
  check('受付室：受付を終えた NPC は右側の退出の道から出る（受付済み）', exitSeen >= 1, String(exitSeen));
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; const f = window.__fc.G.field.findTarget(); if (f) window.__fc.G.interact(f); });
  await page.waitForTimeout(600);
  const m2 = await page.locator('.overlay').last().innerText().catch(() => '');
  check('受付室：順番が来たら受付のメニュー', m2.includes('大会の掲示を見る'), m2.slice(0, 80));
  await tapBtn('用はない');
  await hud('受付室');
  // 保存・再開（受付室にいるまま）
  const saved = await page.evaluate(() => { window.__fc.G.save(); return true; });
  // 休止中：21:00 過ぎ
  await page.evaluate(() => { const s = window.__fc.G.state; s.phase = 'night'; s.phaseLeft = 30 * 1000; });
  await page.waitForTimeout(700);
  check('受付室：21:00 を過ぎると「休止中」', (await txt()).includes('休止中'), JSON.stringify(await txt()));
  await page.evaluate(() => { const f = window.__fc.G.field.findTarget(); if (f) window.__fc.G.interact(f); });
  await page.waitForTimeout(500);
  const closed = await page.locator('.overlay').last().innerText().catch(() => '');
  check('受付室：休止中は受付できない（理由を出す）', closed.includes('休止中'), closed.slice(0, 80));
  await shot('r_closed');
  await dismiss();
  const r2 = await enterBy('reception', 'to_hall');
  check('受付室：入口からゲームホールの受付室の扉の前へ戻る', r2.ok && r2.room === 'main_arena' && r2.y >= 4 && r2.y <= 6 && r2.x >= 44 && r2.x <= 51, JSON.stringify(r2));
  // 旧の中央ホール（2026-11-29 に通常の動線から外した）。開発者メニューで入っても、扉からはゲームホールのリビング扉の前へ出る（片道）
  const mh = await enterBy('main_hall', 'to_arena');
  check('旧の中央ホールの扉は、ゲームホールのリビング扉の前に出る（片道）', mh.ok && mh.room === 'main_arena' && mh.y === 13 && mh.x >= 13 && mh.x <= 16, JSON.stringify(mh));
  // 手帳の館内図：1F に受付室・会議室 A・B・C、ゲームホールのつながり
  await page.evaluate(() => window.__fc.G.ui.openMenu());
  await page.waitForTimeout(500);
  await tapBtn('館内図', false);
  await page.waitForTimeout(400);
  await page.locator('.fp-floors button', { hasText: '1F' }).first().tap().catch(() => {}); await page.waitForTimeout(300);
  const f1 = await page.locator('.fp-plan').innerText().catch(() => '');
  check('手帳の館内図（図面）：1F に受付室・会議室 A・B・C とゲームホール', ['受付室', '会議室 A', '会議室 B', '会議室 C', 'ゲームホール'].every((n) => f1.includes(n)), f1.replace(/\n/g, ' / ').slice(0, 400));
  await shot('map_1f');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300); await dismiss();
  check('保存できる', saved);

  // ---------- 作戦時間（DAY1 M01）：会議室で相談 ----------
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 ルール説明と作戦時間（試作）', exact: true }).tap(); await page.waitForTimeout(1500);
  let started = false;
  for (let i = 0; i < 60 && !started; i++) {
    if (await tapBtn('作戦時間を始める')) { started = true; break; }
    for (const n of [/^次へ$/, /^説明を飛ばす$/, /^本番へ$/, /^スタート$/, /^練習へ$/, /^OK$/, /^閉じる$/, /^進む$/]) { const b = page.getByRole('button', { name: n }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); break; } }
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(800);
  check('作戦時間が始まる', started && await page.evaluate(() => !!window.__fc.G.strategy));
  await page.evaluate(() => { const s = window.__fc.G.state; s.flags.__noApproach = true; });
  const grp = await page.evaluate(() => {
    const { G, rooms } = window.__fc; const ctx = G.strategy; const groups = ctx.slot.state.groups; const i = groups.findIndex((g) => g.includes('hero'));
    const letter = ['A', 'B', 'C'][i]; const room = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[letter];
    const d = rooms.main_arena.doors.find((x) => x.to === room);
    return { letter, room, door: d.id, tiles: d.tiles, mates: groups[i].filter((x) => x !== 'hero') };
  });
  // 自分の組の会議室の扉の前へ歩き、扉を通る（行動ボタンと同じ G.interact）
  p = await walkTo(grp.tiles[1].x, grp.tiles[1].y);
  await page.evaluate(([doorId]) => { const { G, rooms } = window.__fc; const d = rooms.main_arena.doors.find((x) => x.id === doorId); G.state.actors.hero.pos.dir = d.dir; G.interact({ kind: 'door', door: d }); }, [grp.door]);
  await page.waitForTimeout(1500);
  const inRoom = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  const menuOpen = await page.locator('.strat-room').count();
  check(`作戦時間：組の会議室 ${grp.letter} の扉を通って入ると、相談メニューが開く（ホールのほかの扉は通れない）`, inRoom === grp.room && menuOpen === 1, JSON.stringify({ p, inRoom, menuOpen }));
  await shot('s_room_menu');
  // 人を呼ぶ → 来た人は部屋に入って座る
  await tapBtn('人を呼ぶ');
  const callBtn = page.locator('.overlay button').filter({ hasText: '★' });
  // 組の仲間（★）がいなければ、いちばん上の人を呼ぶ
  if (await callBtn.count()) await callBtn.first().tap();
  else { const any = page.locator('.overlay.layer.open:not(.layer-covered) button').first(); if (await any.count()) await any.tap(); }
  await page.waitForTimeout(400);
  await dismiss();
  await tapBtn('閉じる（部屋に残る）');
  await page.waitForTimeout(300);
  const stay = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  const menuBtn = await page.getByRole('button', { name: '相談メニュー', exact: true }).isVisible().catch(() => false);
  const ovs = await page.evaluate(() => [...document.querySelectorAll('.overlay')].map((o) => o.className + ':' + [...o.querySelectorAll('button')].map((b) => b.textContent).join('|')));
  check('作戦時間：相談メニューを閉じても部屋に残り、帯に「相談メニュー」', stay === grp.room && menuBtn, JSON.stringify({ stay, menuBtn, ovs }));
  let seatedNpc = false;
  for (let i = 0; i < 60 && !seatedNpc; i++) { await page.waitForTimeout(250); seatedNpc = await page.evaluate(([room]) => Object.values(window.__fc.G.state.actors).some((a) => a.id !== 'hero' && a.seat?.room === room), [grp.room]); }
  check('作戦時間：相談に来た NPC が会議室に入って席に座る', seatedNpc);
  await shot('s_room_npc_seated');
  await hud('作戦時間の会議室');
  await tapBtn('相談メニュー');
  await page.waitForTimeout(400);
  check('作戦時間：「相談メニュー」で開き直せる', (await page.locator('.strat-room').count()) === 1);
  await tapBtn('部屋を出る');
  await page.waitForTimeout(700);
  const outRoom = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  const left = await page.evaluate(() => { const ctx = window.__fc.G.strategy; return ctx.st.meetings.filter((m) => m.slot === ctx.st.slot && !m.resolved && m.members.includes('hero')).length; });
  check('作戦時間：「部屋を出る」でホールへ戻り、相談から外れる', outRoom === 'main_arena' && left === 0, JSON.stringify({ outRoom, left }));
  // ホールのほかの扉（リビング）は通れない
  const blocked = await page.evaluate(() => { const { G, rooms } = window.__fc; const d = rooms.main_arena.doors.find((x) => x.id === 'to_living'); const a = G.state.actors.hero; a.pos = { room: 'main_arena', x: d.tiles[0].x, y: d.tiles[0].y, dir: 'down' }; G.interact({ kind: 'door', door: d }); return a.pos.room; });
  await page.waitForTimeout(800);
  check('作戦時間：会議室以外の扉は今までどおり通れない', blocked === 'main_arena' && (await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room)) === 'main_arena');
  // 終わり：会議室に残っている人はホールへ
  await tapBtn('準備完了'); await tapBtn('競技を始める'); await page.waitForTimeout(1500);
  const leftover = await page.evaluate(() => Object.values(window.__fc.G.state.actors).filter((a) => a.alive && /^meeting_/.test(a.pos.room)).length);
  check('作戦時間の終わりに、会議室に残った人はホールへ移る', leftover === 0, String(leftover));

  check('ページのエラーなし', errs.length === 0, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
