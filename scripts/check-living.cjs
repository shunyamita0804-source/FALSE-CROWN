// リビング完成素材 v2（2026-11-29）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 背景 1 枚と家具 36 枚（後ろ・前・1 枚物）。旧食堂の絵と、家具の全体の絵（rear/foreground と二重になる物）を描かない
// - 主人公：入口から全 20 席へ歩いて「座る」→ 着席の絵、腰が席の位置、後ろの絵 < 人 < 前の絵 →「立つ」で立つ位置へ
// - 8 つの出入口：扉の前まで歩いて通り、行き先から引き返すとリビングの同じ扉の前に出る
// - ソファの間を上下に通り抜ける。家具の前後（椅子の後ろに立つ、前に立つ）
// - NPC 11 人：食卓に座らせた写真、並べた写真（大きさの比べ）、廊下からそろって入って来た時に入口で詰まらない
// npm run build の後、sh scripts/with-preview.sh node scripts/check-living.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const R = 'dining';
const T = 64;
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
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const freeze = () => page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
  });
  await freeze();
  const info = await page.evaluate(([R]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway');
    sim.placeIn(s, 'hero', R, { x: 1, y: 8 });
    const f = sim.furnitureOf(R);
    return { seats: f.seats.map((q) => ({ id: q.id, prop: q.prop, facing: q.facing, hip: q.hip, a: q.a })), props: f.props.map((p) => ({ id: p.id, depth: p.depth, fg: p.fg ? p.fg.depth : null })), doors: rooms[R].doors.map((d) => ({ id: d.id, to: d.to, toDoor: d.toDoor, tiles: d.tiles, dir: d.dir })) };
  }, [R]);
  check('席は 20', info.seats.length === 20);
  check('出入口は 8', info.doors.length === 8, info.doors.map((d) => `${d.id}→${d.to}`).join(' '));
  await page.waitForTimeout(1500);
  const layer = await page.evaluate(() => {
    const F = window.__fc.G.field;
    return F.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key);
  });
  const bg = layer.filter((k) => k.includes('maps/'));
  const props = layer.filter((k) => k.includes('props/living/') && !k.endsWith('front_wall_foreground'));
  // 手前の壁・柱の前景（2026-11-30 建物担当の納品）。1 枚だけ、人物より上
  check('手前の壁・柱の前景 1 枚（props/living/front_wall_foreground）', layer.filter((k) => k === 'asset:props/living/front_wall_foreground').length === 1, '');
  check('背景はリビングの家具なしの絵 1 枚だけ（旧食堂の絵は描かない）', bg.length === 1 && bg[0] === 'asset:maps/3f/living', JSON.stringify(bg));
  // v7（2026-11-30）：台 3（物ありの絵）、壁の物 8（額 3・時計・表示板・スクリーン枠・本棚 2）、照明 14 と光 14 を足した
  check('家具の絵 80 枚（後ろと前 32、1 枚物 4、丸机の楽譜 1、扉 4、台 3、壁の物 8、照明 14、光 14）', props.length === 80, String(props.length));
  check('台は物ありの絵（配膳台・飲料台・返却台）', ['serving_counter_with_items', 'drink_counter_with_items', 'return_counter_with_items'].every((n) => props.some((k) => k.endsWith(n))), '');
  check('家具の全体の絵（後ろ・前と二重になる物）を描かない', !props.some((k) => /(chair_(north|south|east|west)|sofa_north|reading_chair_(east|west))$/.test(k)), '');
  check('旧食堂の家具（props/redesign）を描かない', !layer.some((k) => k.includes('props/redesign/')), '');
  await shot('01_left_view');

  const walkTo = async (who, tx, ty, from) => {
    await page.evaluate(([who, R, from, tx, ty]) => {
      const { G, sim } = window.__fc; const s = G.state; const a = s.actors[who];
      if (from) { a.pos = { room: R, x: from.x, y: from.y, dir: 'up' }; a.step = undefined; a.path = []; a.route = []; }
      if (who !== 'hero') a.busyUntil = 0;
      sim.setPathTo(s, a, tx, ty);
    }, [who, R, from, tx, ty]);
    for (let i = 0; i < 200; i++) {
      await page.waitForTimeout(250);
      const p = await page.evaluate(([who]) => { const a = window.__fc.G.state.actors[who]; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; }, [who]);
      if (!p.moving) { await page.evaluate(([who]) => { const a = window.__fc.G.state.actors[who]; if (who !== 'hero') a.busyUntil = 1e15; }, [who]); return p; }
    }
    return null;
  };
  const sprite = (who) => page.evaluate(([who]) => { const v = window.__fc.G.field.actors.get(who); return v ? { key: v.sprite.texture.key, depth: v.sprite.depth, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), h: Math.round(v.sprite.displayHeight) } : null; }, [who]);
  const propDepth = (id) => info.props.find((p) => p.id === id);

  // 1. 主人公：左の入口から全 20 席へ（前の席から次の席へ歩く）
  let from = { x: 1, y: 8 };
  for (const q of info.seats) {
    const tx = Math.floor(q.a[0] / T), ty = Math.floor(q.a[1] / T);
    const p = await walkTo('hero', tx, ty, from);
    from = null;
    check(`主人公 ${q.id}：立つ位置へ歩いて行ける`, p && p.x === tx && p.y === ty, JSON.stringify(p));
    const act = await page.evaluate(() => { const { G, sim } = window.__fc; return sim.nearbyAction(G.state); });
    check(`主人公 ${q.id}：「座る」が出る`, act && act.kind === 'sit' && act.seat.id === q.id, act ? `${act.kind} ${act.seat && act.seat.id}` : 'null');
    await page.evaluate(([id, R]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(R).seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [q.id, R]);
    await page.waitForTimeout(500);
    const sp = await sprite('hero');
    const pd = propDepth(q.prop);
    // 正面向きの読書椅子は、足が切れないよう前の絵より少し手前に描く（v0.81.1 の直し。FieldScene の seatDepth）
    const frontLegs = /reading_chair|armchair/.test(q.prop) && q.facing === 'S';
    const between = pd.fg === null ? true : sp && sp.depth > pd.depth && (frontLegs ? sp.depth > pd.fg && sp.depth < pd.fg + 1 : sp.depth < pd.fg);
    check(`主人公 ${q.id}：着席の絵、腰が席の位置、後ろの絵 < 人 < 前の絵`, sp && sp.key.includes('sit') && Math.abs(sp.x - q.hip[0]) <= 1 && Math.abs(sp.y - q.hip[1]) <= 1 && between, JSON.stringify(sp) + ` prop ${pd.depth}/${pd.fg}`);
    if (['dining_N3', 'dining_S3', 'dining_S4', 'dining_W', 'dining_E', 'sofa_1_2', 'reading_left'].includes(q.id)) await shot(`02_hero_sit_${q.id}`);
    await page.evaluate(() => window.__fc.G.interact({ kind: 'stand' }));
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { seat: a.seat || null, x: a.pos.x, y: a.pos.y }; });
    const sp2 = await sprite('hero');
    check(`主人公 ${q.id}：立つと立つ位置に戻り、立ち絵`, !st.seat && st.x === tx && st.y === ty && sp2 && !sp2.key.includes('sit'), JSON.stringify(st) + ' ' + (sp2 && sp2.key));
  }

  // 2. 8 つの出入口：扉の前まで歩いて入り、引き返す
  for (const d of info.doors) {
    const t0 = d.tiles[Math.floor(d.tiles.length / 2)];
    const p = await walkTo('hero', t0.x, t0.y, null);
    check(`出入口 ${d.id}：扉の前まで歩いて行ける`, p && p.x === t0.x && p.y === t0.y, JSON.stringify(p));
    const r = await page.evaluate(([R, id]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
      const door = rooms[R].doors.find((x) => x.id === id);
      a.pos.dir = door.dir;
      const ok = sim.enterDoor(s, a, door);
      return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
    }, [R, d.id]);
    await page.waitForTimeout(1300);
    // 玄関側は未接続（行き先の部屋が未納品）。通れず、リビングに残る（旧の中央ホールへつながない）
    if (d.id === 'stairs') { check('出入口 stairs（玄関側）：未接続で通れず、リビングに残る', !r.ok && r.room === R, JSON.stringify(r)); continue; }
    check(`出入口 ${d.id}：通ると ${d.to} に出る`, r.ok && r.room === d.to, JSON.stringify(r));
    await shot(`03_door_${d.id}_arrive`);
    const back = await page.evaluate(([R, to, toDoor]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
      const door = rooms[to].doors.find((x) => x.id === toDoor);
      a.pos = { room: to, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = [];
      const ok = sim.enterDoor(s, a, door);
      return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y, via: door.to };
    }, [R, d.to, d.toDoor]);
    await page.waitForTimeout(1300);
    check(`出入口 ${d.id}：引き返すとリビングの扉の前に出る`, back.ok && back.room === R && d.tiles.some((t) => t.x === back.x && t.y === back.y), JSON.stringify(back));
    if (back.room !== R) await page.evaluate(([R]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', R, { x: 31, y: 14 }); }, [R]);
    await page.waitForTimeout(800);
  }

  // 3. ソファの間を通り抜ける（上から下へ）
  await page.evaluate(([R]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', R, { x: 41, y: 7 }); }, [R]);
  await page.waitForTimeout(800);
  const pathCols = await page.evaluate(() => { const { G, sim } = window.__fc; const a = G.state.actors.hero; sim.setPathTo(G.state, a, 41, 14); return a.path.map((t) => [t.x, t.y]); });
  check('ソファの間：上から下へ通る道がソファの間（横 40〜42）だけを通る', pathCols.length && pathCols.filter(([, y]) => y >= 9 && y <= 12).every(([x]) => x >= 40 && x <= 42), JSON.stringify(pathCols));
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(330);
    const p = await page.evaluate(() => window.__fc.G.state.actors.hero.pos);
    if (p.y === 10 || p.y === 11) { await shot('04_sofa_center_pass'); break; }
  }
  const pend = await walkTo('hero', 41, 14, null);
  check('ソファの間：下まで抜けられる', pend && pend.x === 41 && pend.y === 14, JSON.stringify(pend));

  // 4. 前後：北の列の椅子の後ろ（立つ位置）に立つと椅子より奥、南の列の手前に立つと椅子より手前
  await walkTo('hero', 15, 7, { x: 15, y: 6 });
  await page.waitForTimeout(400);
  let sp = await sprite('hero');
  check('前後：北の列の椅子の後ろに立つと、椅子の絵より奥', sp && sp.depth < propDepth('dining_north_2').depth, `${sp && sp.depth} < ${propDepth('dining_north_2').depth}`);
  await shot('05_behind_north_chair');
  await walkTo('hero', 15, 14, { x: 16, y: 14 });
  await page.waitForTimeout(400);
  sp = await sprite('hero');
  check('前後：南の列の椅子の手前に立つと、椅子の前の絵より手前', sp && sp.depth > propDepth('dining_south_2').fg, `${sp && sp.depth} > ${propDepth('dining_south_2').fg}`);
  await walkTo('hero', 35, 9, { x: 35, y: 9 });
  await page.waitForTimeout(400);
  sp = await sprite('hero');
  check('前後：ソファの奥（ローテーブルとの間）に立つと、ソファより奥', sp && sp.depth < propDepth('sofa_1').depth, `${sp && sp.depth} < ${propDepth('sofa_1').depth}`);
  await shot('06_between_table_and_sofa');

  // 5. NPC 11 人：食卓の 12 席に主人公と 11 人が座る。大きさの比べ（ソファの前に並べる）
  await freeze();
  const seatedAll = await page.evaluate(([R]) => {
    const { G, sim } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors);
    const meal = sim.furnitureOf(R).seats.filter((q) => q.id.startsWith('dining_'));
    sim.placeIn(s, 'hero', R, { x: 13, y: 14 });
    let n = 0;
    ids.forEach((id, i) => { if (sim.seatActor(s, id, R, meal[i].id)) n++; });
    G.camFocus = { x: 1140 / 64, y: 640 / 64 };
    return n;
  }, [R]);
  check('主人公と NPC 11 人が食卓の 12 席に座る', seatedAll === 12, String(seatedAll));
  await page.waitForTimeout(1500);
  await shot('07_dining_all_seated');
  const sizes = await page.evaluate(() => { const F = window.__fc.G.field; return [...F.actors.entries()].map(([id, v]) => [id, Math.round(v.sprite.displayWidth), Math.round(v.sprite.displayHeight)]); });
  check('人物の表示の大きさ（セル）は 12 人とも同じ', new Set(sizes.map((x) => x[2])).size === 1, JSON.stringify(sizes[0]));
  await page.evaluate(([R]) => {
    const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
    Object.keys(s.actors).forEach((id, i) => { sim.placeIn(s, id, R, { x: 30 + i, y: 8 }); s.actors[id].pos.dir = 'down'; });
    G.camFocus = { x: 2480 / 64, y: 560 / 64 };
  }, [R]);
  await page.waitForTimeout(1500);
  await shot('08_lineup_12_by_sofa');

  // 6. 廊下からそろって食事に来た NPC 11 人が、入口で詰まらない（実際の速さで歩かせる）
  await page.evaluate(([R]) => {
    const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
    const st = s.phaseLeft; void st;
    const ids = Object.keys(s.actors).filter((id) => id !== 'hero');
    ids.forEach((id, i) => {
      sim.placeIn(s, id, 'living_hallway', { x: 18 + (i % 8), y: 5 + Math.floor(i / 8) });
      const a = s.actors[id]; a.busyUntil = 0; a.nextThink = 0;
      a.goal = { kind: 'goto', room: R, spot: window.__fc.rooms[R].spots[i % 3], note: 'meal', until: s.simTime + 120000 };
      sim.setRouteTo(s, a, R);
    });
    sim.placeIn(s, 'hero', R, { x: 5, y: 12 });
    G.camFocus = null;
  }, [R]);
  await page.waitForTimeout(9000);
  await shot('09_npcs_entering');
  await page.waitForTimeout(26000);
  const jam = await page.evaluate(([R]) => {
    const { G, rooms } = window.__fc; const s = G.state;
    const doors = rooms[R].doors.flatMap((d) => d.tiles);
    const here = Object.values(s.actors).filter((a) => a.id !== 'hero' && a.pos.room === R);
    const nearDoor = here.filter((a) => !a.seat && doors.some((t) => Math.abs(t.x - a.pos.x) + Math.abs(t.y - a.pos.y) <= 1));
    return { here: here.length, seated: here.filter((a) => a.seat).length, nearDoor: nearDoor.map((a) => `${a.id}@${a.pos.x},${a.pos.y}`) };
  }, [R]);
  check('NPC 11 人：入口の前に立ち止まっている人がいない', jam.nearDoor.length === 0, JSON.stringify(jam));
  check('NPC 11 人：リビングに入って席に着いた', jam.seated >= 9, JSON.stringify(jam));
  await shot('10_npcs_seated_after_entry');

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
