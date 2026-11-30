// 2026-11-30 本人の実機の指摘 7 件の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// 1) トイレ・シャワーの出入りが扉の前（リビングでは開口部の真ん前、横 62。出てくる所はトイレ縦 7・シャワー縦 11）
// 2) 遊戯室の、背を向けて座る席（GL2）に座った人の足が椅子の下からのぞかない（体の切り取り）
// 3) リビングの 2 つのソファの間：ソファの端に体が重なるマス（横 42）は歩けない
// 4) ヴィクターの歩き（4 コマを撮る）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-feedback-1130.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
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
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
  });
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, dir: a.pos.dir }; });
  // 部屋の扉を通る（扉のマスに立って、その向きへ進んだのと同じ）
  const through = (room, doorId) => page.evaluate(([room, doorId]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
    const door = rooms[room].doors.find((d) => d.id === doorId);
    a.pos = { room, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = []; a.seat = undefined;
    return sim.enterDoor(s, a, door);
  }, [room, doorId]);
  for (const [room, door, label] of [['dining', 'to_toilet', 'リビング→トイレ前室'], ['toilet_vestibule', 'to_living', 'トイレ前室→リビング'], ['dining', 'to_bath', 'リビング→シャワー前室'], ['shower_vestibule', 'to_living', 'シャワー前室→リビング']]) {
    const ok = await through(room, door);
    await W(1800);
    const p = await hero();
    check(`${label}：扉を通れる`, ok, JSON.stringify(p));
    if (p.room === 'dining') check(`${label}：扉の開口部の真ん前に出る`, p.x === 62 && p.y === (door === 'to_living' && room === 'toilet_vestibule' ? 7 : 11) && p.dir === 'left', JSON.stringify(p));
    if (out) await page.screenshot({ path: `${out}/${room}_${door}.png` });
  }
  // 2) 遊戯室：背を向けて座る席
  const seated = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    sim.placeIn(s, 'hero', 'game_room'); s.actors.hero.pos.x = 9; s.actors.hero.pos.y = 9;
    sim.placeIn(s, 'npc_05_shiraishi', 'game_room');
    return sim.seatActor(s, 'npc_05_shiraishi', 'game_room', 'GL2');
  });
  await W(1800);
  check('遊戯室：GL2 に座れる', seated);
  if (out) await page.screenshot({ path: `${out}/game_room_GL2.png` });
  // 3) リビングのソファの間
  const sofa = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    sim.standAll(s); sim.placeIn(s, 'hero', 'dining'); const a = s.actors.hero; a.pos.x = 41; a.pos.y = 13; a.pos.dir = 'up';
    return true;
  });
  await W(1500);
  if (out) await page.screenshot({ path: `${out}/dining_sofa_gap.png` });
  check('リビング：ソファの間に立てる', sofa);
  // 4) ヴィクターの歩き
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    sim.placeIn(s, 'npc_08_dojima', 'dining'); const v = s.actors.npc_08_dojima; v.pos.x = 30; v.pos.y = 12; v.busyUntil = 0; v.nextThink = 0;
    s.actors.hero.pos.x = 34; s.actors.hero.pos.y = 13;
    sim.setPathTo(s, v, 40, 12);
  });
  for (let i = 0; i < 6; i++) { await W(110); if (out) await page.screenshot({ path: `${out}/victor_${i}.png`, clip: { x: 0, y: 0, width: 844, height: 390 } }); }
  check('画面のエラーが無い', errs.length === 0, errs.join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
