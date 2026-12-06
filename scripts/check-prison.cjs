// 監獄棟（共同牢）v7（2026-12-01、4 房に縮めた版）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - ゲームホールの監獄棟の扉から入る → 背景は v8（1201b）の 1 枚。人物の大きさ（0.65 倍）
// - 4 房すべて：扉の外から歩いて入り、寝台に座り、立って外へ出る（画面は切り替わらない）。座った人の描き順
// - 格子の扉：消灯で持ち主のいる房が閉まる。途中の角度の絵を順に送り、閉じた絵で止まる。閉じている間は入れない。起床で開く
// - 食卓の奥・手前、会話のベンチ、運動と読書の一角の腰かけに座る。看守の詰所の机の奥へは入れない。下の出入口：ゲームホール・監獄マッチ会場へ出て戻る。トイレ・シャワーの前室へ出て戻る
// npm run build の後、sh scripts/with-preview.sh node scripts/check-prison.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const R = 'prison_cells';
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
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 });
  });
  // ゲームホールの監獄棟の扉から入る（門は開いている時間）
  const enter = await page.evaluate(() => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const d = rooms.main_arena.doors.find((x) => x.id === 'to_prison');
    sim.placeIn(s, 'hero', 'main_arena', d.tiles[0]);
    const a = s.actors.hero; a.pos.dir = d.dir;
    const ok = sim.enterDoor(s, a, d);
    return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
  });
  check('ゲームホールの監獄棟の扉から、共同牢の下の「ゲームホール」の鉄格子の前に出る', enter.ok && enter.room === R && enter.y === 15 && (enter.x === 15 || enter.x === 16), JSON.stringify(enter));
  // 背景と部品の読み込みを待つ（背景が大きいので、部品が出るまで最大 12 秒）
  await page.waitForFunction(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible && o.texture.key.includes('props/prison/')).length > 20, null, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(500);
  const info = await page.evaluate(([R]) => {
    const { G, sim } = window.__fc;
    const F = G.field;
    const imgs = F.children.list.filter((o) => o.type === 'Image' && o.visible);
    const f = sim.furnitureOf(R);
    return { keys: imgs.map((o) => o.texture.key), props: f.props.length, cells: f.cells, seats: f.seats.map((q) => ({ id: q.id, cell: q.cell, a: q.a, hip: q.hip, prop: q.prop })), doors: f.props.filter((p) => p.door).map((p) => ({ id: p.id, cell: p.door.cell, frames: p.door.frames, depth: p.depth })), cam: { w: F.cameras.main.worldView.width, h: F.cameras.main.worldView.height } };
  }, [R]);
  const bg = info.keys.filter((k) => k.includes('maps/'));
  check('背景は v11（1202 の床・両端の壁と仕切り壁の位置 1206）の 1 枚だけ', bg.length === 1 && bg[0] === 'asset:maps/b1/prison_v11', JSON.stringify(bg));
  check('旧の房の家具（props/redesign/prison_*）を描かない', !info.keys.some((k) => k.includes('props/redesign/prison')), '');
  check('部品を描く（v6 の房・格子・柱・扉・食卓と、v7 の詰所・運動と読書の一角。影・光）', info.keys.filter((k) => k.includes('props/prison/')).length >= info.props - 2, `${info.keys.filter((k) => k.includes('props/prison/')).length} / ${info.props}`);
  check('カメラは全体を縮めない（見えている範囲の高さ 720 前後）', info.cam.h >= 700 && info.cam.h <= 740, JSON.stringify(info.cam));
  const sprite = (who) => page.evaluate(([who]) => { const v = window.__fc.G.field.actors.get(who); return v ? { key: v.sprite.texture.key, depth: v.sprite.depth, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), w: Math.round(v.sprite.displayWidth), h: Math.round(v.sprite.displayHeight) } : null; }, [who]);
  const hs = await sprite('hero');
  check('人物の大きさは他の部屋と同じ 0.65 倍（約 125 × 166）', hs && Math.abs(hs.w - 125) <= 1 && Math.abs(hs.h - 166) <= 1, JSON.stringify(hs));
  await shot('01_enter_from_hall');

  const walkTo = async (tx, ty, from) => {
    await page.evaluate(([R, from, tx, ty]) => {
      const { G, sim } = window.__fc; const s = G.state; const a = s.actors.hero;
      if (from) { a.pos = { room: R, x: from.x, y: from.y, dir: 'up' }; a.step = undefined; a.path = []; a.route = []; }
      sim.setPathTo(s, a, tx, ty);
    }, [R, from, tx, ty]);
    for (let i = 0; i < 240; i++) {
      await page.waitForTimeout(200);
      const p = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; });
      if (!p.moving) return p;
    }
    return null;
  };
  const tile = (p) => ({ x: Math.floor(p[0] / 64), y: Math.floor(p[1] / 64) });
  const act = () => page.evaluate(() => { const a = window.__fc.G.field.findTarget(); return a ? { kind: a.kind, id: a.ins?.id ?? a.seat?.id ?? a.door?.id ?? a.id } : null; });

  // 1. 4 房：外の立つ位置（廊下）→ 寝台の前 → 座る → 立つ → 外へ。房はすべて主人公の房にして寝台を使えるようにする
  for (const c of info.cells) {
    const seat = info.seats.find((q) => q.cell === c.id);
    await page.evaluate(([c]) => { const s = window.__fc.G.state; s.cells = { hero: `prison_cells:${c}` }; }, [c.id]);
    const outT = tile(c.outside);
    const start = { x: outT.x + (c.side === 'left' ? 2 : c.side === 'right' ? -2 : 0), y: outT.y + (c.side === 'top' ? 2 : 0) };
    const bt = tile(seat.a);
    const p = await walkTo(bt.x, bt.y, start);
    check(`${c.id}：外から歩いて扉を通り、寝台の前に着く（画面は切り替わらない）`, p && p.room === R && p.x === bt.x && p.y === bt.y, JSON.stringify(p));
    await page.evaluate(([R, id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(R).seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [R, seat.id]);
    await page.waitForTimeout(700);
    const sp = await sprite('hero');
    const bed = await page.evaluate(([R, c]) => { const p = window.__fc.sim.furnitureOf(R).props.find((x) => x.id === `${c}_bed`); return { depth: p.depth, fg: p.fg.depth }; }, [R, c.id]);
    check(`${c.id}：寝台に座る（着席の絵、腰が席の位置、寝台の後ろの絵 < 人 < 前の絵）`, sp && sp.key.includes('sit') && Math.abs(sp.x - seat.hip[0]) <= 1 && Math.abs(sp.y - seat.hip[1]) <= 1 && sp.depth > bed.depth && sp.depth < bed.fg, JSON.stringify(sp) + JSON.stringify(bed));
    if (['cell_01', 'cell_04'].includes(c.id)) await shot(`10_${c.id}_bed`);
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); });
    await page.waitForTimeout(300);
    const back = await walkTo(start.x, start.y);
    check(`${c.id}：立って扉から外へ出る`, back && back.x === start.x && back.y === start.y, JSON.stringify(back));
  }

  // 2. 格子の扉：cell_04 を主人公の房にして、主人公を房の中へ。消灯で閉まる（途中の角度を順に送る）
  const c4 = info.cells.find((c) => c.id === 'cell_04');
  const d4 = info.doors.find((d) => d.cell === 'cell_04');
  await page.evaluate(([R, c]) => { const { G } = window.__fc; const s = G.state; s.cells = { hero: `prison_cells:${c.id}` }; const a = s.actors.hero; a.pos = { room: R, x: Math.floor(c.inside[0] / 64), y: Math.floor(c.inside[1] / 64), dir: 'down' }; G.camFocus = null; }, [R, c4]);
  await page.waitForTimeout(800);
  await shot('20_cell04_open_inside');
  const doorKey = () => page.evaluate(([R, id]) => { const F = window.__fc.G.field; const d = F.cellDoors.find((x) => x.prop.id === id); return d ? { key: d.img.texture.key, idx: d.idx, shadow: d.shadow?.texture.key } : null; }, [R, d4.id]);
  const k0 = await doorKey();
  check('cell_04：昼は開いた絵（左へ滑った引き戸）', k0 && k0.idx === 6 && k0.key === `asset:${d4.frames[6]}`, JSON.stringify(k0));
  await page.evaluate(() => { const s = window.__fc.G.state; s.phase = 'curfew'; });
  const seen = new Set();
  for (let i = 0; i < 20; i++) { const k = await doorKey(); seen.add(k.idx); if (i === 3) await shot('21_cell04_closing'); await page.waitForTimeout(60); }
  const k1 = await doorKey();
  check('cell_04：消灯で閉まる。途中の位置の絵を順に送り、閉じた絵で止まる', k1.idx === 0 && k1.key === `asset:${d4.frames[0]}` && [...seen].filter((x) => x > 0 && x < 6).length >= 3, JSON.stringify([...seen]) + JSON.stringify(k1));
  await shot('22_cell04_closed_inside');
  const blocked = await page.evaluate(([R, c]) => { const { G } = window.__fc; const s = G.state; const a = s.actors.hero; const x = Math.floor(c.outside[0] / 64); const y = Math.floor(c.outside[1] / 64) + 1;
    window.__fc.sim.setPathTo(s, a, x, y); return (a.path || []).length; }, [R, c4]);
  check('cell_04：閉じている間は、中から外へ出る道が無い', blocked === 0, String(blocked));
  await page.evaluate(() => { const s = window.__fc.G.state; s.phase = 'free'; });
  await page.waitForTimeout(900);
  const k2 = await doorKey();
  check('cell_04：起床（消灯が終わる）で開いた絵に戻る', k2.idx === 6, JSON.stringify(k2));

  // 3. 食卓・会話のベンチ（奥・手前・ベンチから 1 席ずつ）
  for (const id of ['dining_upper_3', 'dining_lower_3', 'talk_bench_upper_1', 'talk_bench_lower_1', 'stool_1']) {
    const q = info.seats.find((x) => x.id === id);
    const t = tile(q.a);
    const p = await walkTo(t.x, t.y, { x: 16, y: 15 });
    check(`${id}：立つ位置へ歩ける`, p && p.x === t.x && p.y === t.y, JSON.stringify(p));
    await page.evaluate(([R, id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(R).seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [R, id]);
    await page.waitForTimeout(700);
    const sp = await sprite('hero');
    const pr = await page.evaluate(([R, prop]) => { const f = window.__fc.sim.furnitureOf(R); const p = f.props.find((x) => x.id === prop); const t = f.props.find((x) => x.id === 'table'); return { depth: p.depth, fg: p.fg ? p.fg.depth : 1e9, table: t.depth }; }, [R, q.prop]);
    const order = id.startsWith('dining_upper') ? sp.depth < pr.table : id.startsWith('dining_lower') ? sp.depth > pr.table : true;
    check(`${id}：座る（腰が席の位置、後ろの絵 < 人 < 前の絵${id.startsWith('dining') ? '、食卓との前後' : ''}）`, sp && sp.key.includes('sit') && Math.abs(sp.x - q.hip[0]) <= 1 && Math.abs(sp.y - q.hip[1]) <= 1 && sp.depth > pr.depth && sp.depth < pr.fg && order, JSON.stringify(sp) + JSON.stringify(pr));
    if (id.startsWith('dining_upper')) {
      const ov = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return v.over ? { visible: v.over.visible, depth: v.over.depth, crop: v.over.isCropped } : null; });
      check(`${id}：上半身（y 700 より上）だけを食卓の上に重ねる`, ov && ov.visible && ov.depth > pr.table && ov.crop, JSON.stringify(ov));
    }
    await shot(`30_${id}`);
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); });
    await page.waitForTimeout(300);
  }

  // 看守の詰所：机の奥（椅子の前）へは行けない。詰所の前は歩ける
  const guard = await page.evaluate(() => window.__fc.sim.furnitureOf('prison_cells').tileWalk.filter(([x0, y, x1]) => y <= 8 && x1 >= 30 && x0 <= 34));
  check('看守の詰所：机の奥と机の前板の前（縦 8 以上）に歩けるマスが無い', guard.length === 0, JSON.stringify(guard));
  await walkTo(32, 9, { x: 33, y: 10 });
  await shot('35_guard_desk');
  await walkTo(4, 12, { x: 5, y: 15 });
  await shot('36_exercise_corner');

  // 4. 下の出入口
  const door = async (id, from) => {
    const p = await walkTo(from.x, from.y, { x: 20, y: 15 });
    await page.evaluate(([id]) => { const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms.prison_cells.doors.find((x) => x.id === id); s.actors.hero.pos.dir = d.dir; window.__door = sim.enterDoor(s, s.actors.hero, d); }, [id]);
    await page.waitForTimeout(600);
    return page.evaluate(() => ({ ok: window.__door, room: window.__fc.G.state.actors.hero.pos.room }));
  };
  const toHall = await door("to_hall", { x: 15, y: 15 });
  check('「ゲームホール」の鉄格子から、ゲームホールへ出る', toHall.ok && toHall.room === 'main_arena', JSON.stringify(toHall));
  await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms.main_arena.doors.find((x) => x.id === 'to_prison'); s.actors.hero.pos = { room: 'main_arena', x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir }; sim.enterDoor(s, s.actors.hero, d); });
  await page.waitForTimeout(1500);
  const toArena = await door("to_arena", { x: 25, y: 15 });
  check('「監獄マッチ」の鉄格子から、監獄マッチ会場へ出る', toArena.ok && toArena.room === 'prison_arena', JSON.stringify(toArena));
  const back = await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms.prison_arena.doors.find((x) => x.id === 'to_hall'); s.actors.hero.pos = { room: 'prison_arena', x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir }; const ok = sim.enterDoor(s, s.actors.hero, d); const a = s.actors.hero; return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y }; });
  check('監獄マッチ会場から戻ると、「監獄マッチ」の鉄格子の前に出る', back.ok && back.room === R && back.y === 15 && (back.x === 25 || back.x === 26), JSON.stringify(back));
  await page.waitForTimeout(1500);
  await shot('40_exits');
  for (const id of ['to_toilet', 'to_shower']) {
    const r = await door(id, id === 'to_toilet' ? { x: 9, y: 15 } : { x: 32, y: 15 });
    const to = id === 'to_toilet' ? 'prison_toilet' : 'prison_shower';
    check(`${id === 'to_toilet' ? 'トイレ' : 'シャワー室'}の扉から、監獄棟の${id === 'to_toilet' ? 'トイレ' : 'シャワー'}の前室へ出る（scripts/check-prison-wc.cjs）`, r.ok && r.room === to, JSON.stringify(r));
    await page.evaluate(([to]) => { const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms[to].doors.find((x) => x.id === 'to_prison'); s.actors.hero.pos = { room: to, x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir }; sim.enterDoor(s, s.actors.hero, d); }, [to]);
    await page.waitForTimeout(1200);
  }
  const h04 = await page.evaluate(() => !!window.__fc.G.state.flags.h04_open);
  const labels = await page.evaluate(() => window.__fc.G.field.marks.filter((m) => m.type === 'Text').map((m) => m.text));
  check('房の名札 4 と、出入口の名前（トイレ・シャワー）を出す。準備中の扉は無い', labels.filter((t) => /^B\d\d/.test(t)).length === 4 && labels.some((t) => t.includes('トイレ')) && labels.some((t) => t.includes('シャワー')) && !labels.some((t) => t.includes('準備中')) && labels.includes('第零牢') === h04, JSON.stringify(labels) + ` h04_open=${h04}`);
  check('ページのエラーなし', errs.length === 0, errs.join(' / '));
  await browser.close();
  const ng = res.filter((x) => !x).length;
  console.log(`\n${res.length - ng} / ${res.length} OK`);
  process.exit(ng ? 1 : 0);
})();
