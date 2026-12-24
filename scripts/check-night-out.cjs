// 夜に館内を歩いて回る（夜の抜け出しの作り直し、2026-12-03）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 個室で誘う：仲のいい人の扉をノック → 部屋で「こっそり抜け出そうと誘う」→ 2 人で廊下からリビングへ
// - リビングに入ると、その夜の気配（明かり・話し声）。入口の上に「明かり」の印
// - 明かりの部屋（談話室・遊戯室・玄関ホール）：暗く、起きている人が座って（立って）いる。隣に立つと「話す」の相手になる（家具の脇から話せる）。
//   話すと友好度の段の台詞。家具の中へは入れない
// - 書斎の入口で立ち止まると聞き取れる。冷蔵庫の夜食。廊下へ戻ると、一緒に来た人と「少し話していく？」
// - 向こうから誘いに来る夜
// npm run build の後、sh scripts/with-preview.sh node scripts/check-night-out.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; });
  const tapStory = async (max = 24) => { for (let i = 0; i < max; i++) { if (!(await box())) break; await W(260); } };
  const body = () => page.locator('body').textContent();
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(450); return true; } return false; };

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
  for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
  // 消灯後の廊下。全員生活棟、主人公はピース 5
  const reset = (day, friend) => page.evaluate(([day, friend]) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = day; s.phase = 'curfew'; s.phaseLeft = 1e9; delete s.sneak;
    for (const k of Object.keys(s.flags)) if (/^sneak/.test(k)) delete s.flags[k];
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.talkCd = { hero: 0 }; a.alive = true; a.house = 'living'; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeHome(s, id); s.friend[id] = friend[id] ?? 60; }
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
    s.actors.hero.pieces = 5;
  }, [day, friend]);
  const st = () => page.evaluate(() => { const { G, field } = window.__fc; const s = G.state; const sn = s.sneak; return { room: s.actors.hero.pos.room, x: s.actors.hero.pos.x, y: s.actors.hero.pos.y, sneak: sn ? { found: sn.found, buddy: sn.buddy, plan: sn.plan } : null, fx: field().sneakFxOn(), pieces: s.actors.hero.pieces, bag: s.life.bag.map((b) => b.id), night: s.life.nightDay, day: s.day, flag: !!s.flags[`sneak:${s.day}`] }; });
  const knockDoorOf = (id) => page.evaluate((id) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const room = s.rooms[id];
    const d = rooms.living_hallway.doors.find((x) => x.to === room);
    sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]);
    s.actors.hero.pos.dir = d.dir || s.actors.hero.pos.dir;
    G.interact({ kind: 'door', door: d });
    return room;
  }, id);
  // その夜の起きている人を決め直す（確かめやすいように）。席・立つ所は core/nightOut.ts の NIGHT_SPOT と同じ
  const setPlan = (plan) => page.evaluate((plan) => {
    const { G, sim } = window.__fc; const s = G.state; const sn = s.sneak;
    for (const id of [...Object.values(sn.plan.rooms), sn.plan.fridge, ...(sn.plan.study?.pair ?? [])].filter(Boolean)) { sim.standAll(s); sim.placeHome(s, id); }
    sn.plan = { rooms: plan.rooms, fridge: plan.fridge, study: plan.study, met: [], listen: 0 };
    const seats = { talk_room: ['talk_L1', 'talk_R2'], game_room: ['GL1', 'GR1'], study: ['reading_1', 'reading_2'] };
    for (const [r, id] of Object.entries(plan.rooms)) { if (seats[r]) sim.seatActor(s, id, r, seats[r][0]); else { sim.placeIn(s, id, r, { x: 3, y: 8 }); s.actors[id].pos.dir = 'up'; } }
    if (plan.fridge) { sim.placeIn(s, plan.fridge, 'dining', { x: 28, y: 6 }); s.actors[plan.fridge].pos.dir = 'up'; }
    if (plan.study) plan.study.pair.forEach((id, i) => sim.seatActor(s, id, 'study', seats.study[i]));
  }, plan);
  const goDoor = (from, to) => page.evaluate(([from, to]) => { const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms[from].doors.find((x) => x.to === to); sim.placeIn(s, 'hero', from, d.tiles[0]); G.interact({ kind: 'door', door: d }, true); }, [from, to]);
  const putHero = (x, y, dir) => page.evaluate(([x, y, dir]) => { const s = window.__fc.G.state; const h = s.actors.hero; h.step = undefined; h.path = []; h.pos.x = x; h.pos.y = y; if (dir) h.pos.dir = dir; }, [x, y, dir]);
  const target = () => page.evaluate(() => { const t = window.__fc.field().findTarget(); return t ? { kind: t.kind, id: t.id } : null; });
  const stopCams = () => page.evaluate(() => { const sn = window.__fc.G.state.sneak; if (sn) for (const c of sn.cams) c.stun = 1e9; });

  // 1. 個室で誘う：クロエ（友好度 80）
  await reset(4, { npc_05_shiraishi: 80, npc_11_kisaragi: 30 });
  await knockDoorOf('npc_05_shiraishi');
  await W(1500);
  let t1 = '';
  // 部屋へ入った後は歩ける。主に話しかけると選べる（2026-12-23）
  for (let i = 0; i < 16; i++) { t1 = await body(); if (/こっそり抜け出そうと誘う/.test(t1)) break; await box(); await W(400); await page.evaluate(() => { const { G } = window.__fc; const s = G.state; if (String(s.flags.nightIn ?? '').startsWith(`${s.day}:`)) G.interact({ kind: 'npc', id: String(s.flags.nightIn).split(':')[1] }); }); }
  check('ノックして部屋に入ると「話す／こっそり抜け出そうと誘う」', /こっそり抜け出そうと誘う/.test(t1), t1.slice(-80));
  await shot('night_01_room_choice');
  await tap('こっそり抜け出そうと誘う');
  let rule = '';
  for (let i = 0; i < 10 && !/明かりがついていたら/.test(rule); i++) { await W(250); rule = await body(); }
  await shot('night_01b_rule');
  check('誘う前に決まりの説明（明かりの部屋・冷蔵庫）', /明かりがついていたら/.test(rule), rule.slice(-100));
  await tap('誘う');
  await W(400);
  check('クロエが乗ってくる', /心理/.test(await body()));
  await tapStory();
  await W(1800);
  let a = await st();
  for (let i = 0; i < 8 && !(a.room === 'dining' && a.fx); i++) { await W(500); a = await st(); }
  check('2 人で廊下へ出て、そのまま暗いリビングへ（クロエと一緒）', a.room === 'dining' && a.fx && a.sneak?.buddy === 'npc_05_shiraishi', JSON.stringify({ room: a.room, fx: a.fx, buddy: a.sneak?.buddy }));
  await W(600);
  const hint = await body();
  await shot('night_02_hint');
  check('リビングに入ると、その夜の気配（明かり・話し声）の知らせ', /真っ暗/.test(hint), hint.slice(-80));
  await tapStory();
  // 決めた夜：談話室にエミリー（友好度 40）、遊戯室にフェリックス（30）、玄関ホールにロザリー（80、主人公は男性）、冷蔵庫にリチャード（10）
  await page.evaluate(() => { const s = window.__fc.G.state; Object.assign(s.friend, { npc_09_asahina: 40, npc_10_kujo: 30, npc_11_kisaragi: 80, npc_04_mido: 10, npc_02_kanzaki: 30, npc_06_kiryu: 85 }); s.hero.gender = 'm'; });
  await setPlan({ rooms: { talk_room: 'npc_09_asahina', entrance_side: 'npc_11_kisaragi' }, fridge: 'npc_04_mido' });
  await stopCams();
  await W(600);
  await shot('night_03_living_marks');
  const marks = await page.evaluate(() => { const f = window.__fc.field(); return f.sneakFx ? [...f.sneakFx.labels.entries()].filter(([, l]) => l.visible).map(([k]) => k) : []; });
  check('入口の上に「明かり」の印（談話室・玄関ホール）と冷蔵庫の印', marks.includes('talk_room') && marks.includes('entrance_side') && marks.includes('fridge'), JSON.stringify(marks));

  // 2. 冷蔵庫：夜食を取ると、先客のリチャード（友好度 10）が口止めに取る
  await putHero(26, 6, 'up');
  await W(900);
  await tapStory(2);
  const t2 = await body();
  await tapStory();
  a = await st();
  check('冷蔵庫の夜食 → 先客のリチャードが口止めに取る（友好度 20 未満）', a.sneak.found.includes('fridge') && a.bag.length === 0, JSON.stringify(a.bag) + t2.slice(-60));
  await shot('night_04_fridge');

  // 3. 談話室：エミリー（友好度 40）。座っている席の脇に立つと話しかけられる。椅子・机の中には入れない
  await goDoor('dining', 'talk_room');
  await W(1300);
  a = await st();
  check('談話室へ入れる（カメラは無い）', a.room === 'talk_room' && a.fx, JSON.stringify({ room: a.room, fx: a.fx }));
  await shot('night_05_talk_room');
  const emily = await page.evaluate(() => { const s = window.__fc.G.state; return { pos: s.actors.npc_09_asahina.pos, seat: s.actors.npc_09_asahina.seat }; });
  check('エミリーは談話室の椅子に座っている', emily.pos.room === 'talk_room' && !!emily.seat, JSON.stringify(emily));
  // 席のまわりの歩ける床で、エミリーの方を向いて話しかけられる所を数える（家具の脇から話せるか）
  const spots = await page.evaluate(() => {
    const { G, field, sim } = window.__fc; const s = G.state; const e = s.actors.npc_09_asahina; const h = s.actors.hero;
    const grid = sim.collisionOf(s, 'talk_room');
    const ok = [];
    for (let y = e.pos.y - 2; y <= e.pos.y + 2; y++) for (let x = e.pos.x - 2; x <= e.pos.x + 2; x++) {
      if (grid[y]?.[x] !== false || (x === e.pos.x && y === e.pos.y)) continue;
      for (const dir of ['up', 'down', 'left', 'right']) {
        h.step = undefined; h.path = []; h.pos.x = x; h.pos.y = y; h.pos.dir = dir;
        const t = field().findTarget();
        if (t && t.kind === 'npc' && t.id === 'npc_09_asahina') { ok.push(`${x},${y},${dir}`); break; }
      }
    }
    return ok;
  });
  const walk = await page.evaluate((spots) => { const { G } = window.__fc; const s = G.state; void s; return spots; }, spots);
  check('座っているエミリーに、椅子のまわりの床から話しかけられる（2 か所以上）', spots.length >= 2, JSON.stringify(walk));
  // 家具（低い机・椅子）のマスは歩けない（当たり判定）
  const blocked = await page.evaluate(() => { const { G, sim } = window.__fc; const g = sim.collisionOf(G.state, 'talk_room'); return [[8, 6], [9, 6], [10, 6], [11, 6], [5, 5], [6, 5], [5, 7], [6, 7], [13, 5], [14, 5]].every(([x, y]) => g[y][x] === true); });
  check('談話室の机と椅子のマスは歩けない', blocked);
  if (spots.length) { const [x, y, dir] = spots[0].split(','); await putHero(+x, +y, dir); await W(200); }
  await shot('night_05b_talk_pos');
  await page.evaluate(() => { const { G } = window.__fc; G.interact(window.__fc.field().findTarget()); });
  await W(600);
  let t3 = '';
  for (let i = 0; i < 8; i++) { t3 += await body(); if (i === 1) await shot('night_06_emily'); if (!(await box())) break; await W(300); }
  check('エミリー（20〜49）：少し話して、好物を教えてくれる', /眠れなくて/.test(t3) && /大好物/.test(t3), t3.slice(-60));
  await tapStory();
  // 2 回目は「もう話した」
  await page.evaluate(() => { const { G } = window.__fc; G.interact({ kind: 'npc', id: 'npc_09_asahina' }); });
  await W(500);
  check('2 回目は「もう話した」', /もう話した/.test(await body()));
  await tapStory();

  // 4. 玄関ホール：ロザリー（友好度 80、主人公は男性）→ 打ち明け話と色っぽい一言
  await goDoor('talk_room', 'dining');
  await W(1300);
  await stopCams();
  await goDoor('dining', 'entrance_side');
  await W(1300);
  a = await st();
  check('玄関ホールへ入れる', a.room === 'entrance_side', a.room);
  await putHero(3, 9, 'up');
  await W(200);
  tg = await target();
  check('表示板の前のロザリーの後ろに立つと話しかけられる', tg && tg.id === 'npc_11_kisaragi', JSON.stringify(tg));
  await shot('night_07_entrance');
  await page.evaluate(() => { const { G } = window.__fc; G.interact(window.__fc.field().findTarget()); });
  await W(500);
  let t4 = '';
  for (let i = 0; i < 8; i++) { t4 += await body(); if (!(await box())) break; await W(260); }
  check('ロザリー（70 以上）：打ち明け話（警戒している相手か同盟）と、異性への一言', /舞台の上/.test(t4) && /悪いことをしてる気分/.test(t4) && /(警戒している|打ち明けた)/.test(t4), t4.slice(-120));
  await tapStory();

  // 5. 書斎の密談：入口で立ち止まって聞き取る（2 人の片方と 70 以上なら出てきて話す）
  await goDoor('entrance_side', 'dining');
  await W(1300);
  await page.evaluate(() => { const { G, bonds } = window.__fc; const s = G.state; const al = bonds.joinAlliance(s, 'npc_02_kanzaki', 'npc_06_kiryu'); window.__al = al.infoId; });
  await setPlan({ rooms: {}, study: { pair: ['npc_02_kanzaki', 'npc_06_kiryu'], infoId: await page.evaluate(() => window.__al) } });
  await stopCams();
  await W(400);
  await putHero(19, 14, 'down');
  await W(1200);
  await shot('night_08_listen');
  await W(2000);
  let t5 = '';
  for (let i = 0; i < 6; i++) { t5 += await body(); if (!(await box())) break; await W(260); }
  check('書斎の入口で立ち止まると聞き取れる。マイク（85）が出てきて話す', /ひそひそ声/.test(t5) && /お前ならいいや/.test(t5), t5.slice(-120));
  const known = await page.evaluate(() => window.__fc.G.state.actors.hero.knows[window.__al]?.conf);
  check('同盟を手帳に（本人から聞いたので確か 0.9）', known === 0.9, String(known));
  await tapStory();

  // 6. 廊下へ戻る：クロエの「少し話していく？」→ 部屋で話す
  await goDoor('dining', 'living_hallway');
  await W(1500);
  let t6 = '';
  for (let i = 0; i < 4; i++) { t6 += await body(); if (!(await box())) break; await W(260); }
  t6 += await body();
  check('廊下へ戻ると、一緒に来た人から「少し話していく？」', /少し話していく/.test(t6), t6.slice(-80));
  await shot('night_09_talk_after');
  await tap('部屋で話す');
  await W(1300);
  a = await st();
  check('そのまま相手の部屋で夜の話（抜け出しで個室の回数は使わない）', /^bedroom_/.test(a.room) && !a.sneak && a.flag, JSON.stringify({ room: a.room, sneak: !!a.sneak }));
  for (let i = 0; i < 12; i++) { if (!(await box())) { const b = page.locator('.choice-list button, .dlg-choices button').first(); if (await b.count()) { await b.tap(); await W(400); continue; } break; } await W(260); }
  await W(1200);

  // 7. 向こうから誘いに来る（ココ、友好度 70。ほかのいたずら好きは 0）。来る夜まで日を進めて確かめる
  let called = '';
  for (let day = 2; day <= 40 && !called; day++) {
    await reset(day, { npc_03_kurose: 70, npc_06_kiryu: 0, npc_07_tachibana: 0, npc_10_kujo: 0, npc_11_kisaragi: 0 });
    await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.life.nightDay = undefined; sim.placeHome(s, 'hero'); window.__callDone = false; void window.__fc.life.sneakCallScene().then(() => { window.__callDone = true; }); });
    await W(1400);
    const tx = await body();
    if (/小さなノック/.test(tx)) called = tx;
    else { for (let i = 0; i < 6 && !(await page.evaluate(() => window.__callDone)); i++) { await box(); await W(200); } }
  }
  await box(); await W(400);
  const callLine = await body();
  check('夜によっては、仲のいい人（ココ）が個室へ誘いに来る', /小さなノック/.test(called) && /こっそりリビング/.test(callLine), callLine.slice(-80));
  await tapStory(3);
  await shot('night_10_call');
  const goBtn = await tap('一緒に行く');
  await W(400);
  await tapStory();
  await W(1600);
  a = await st();
  check('「一緒に行く」で、ココと 2 人でリビングへ', goBtn && a.room === 'dining' && a.sneak?.buddy === 'npc_03_kurose', JSON.stringify({ room: a.room, buddy: a.sneak?.buddy }));
  check('画面のエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
