// 生活の後半と朝（2026-11-30 夜）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 眠る時のアラーム（6:00 から 30 分ごと）→ 6:00 に起きると時計が 6:00
// - 朝、眠っている人の扉を叩く：浅い人は起きて一言、深い人は返事がない
// - 朝のあいさつ（その日に初めて話しかけた時）
// - 夜の抜け出し：廊下の先の扉 → 誘う → 行き先 → 結果
// - 置き土産の手紙、空いた部屋のつぶやき、決勝前夜
// npm run build の後、sh scripts/with-preview.sh node scripts/check-life-late.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const tapStory = async (max = 20) => { for (let i = 0; i < max; i++) { const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(250); } };
  const body = () => page.locator('body').textContent();
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(400); return true; } return false; };

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
  const reset = (o) => page.evaluate((o) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = o.day; s.phase = o.phase; s.phaseLeft = o.left ?? 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 0 }; if (a.id !== 'hero') { a.alive = true; a.house = null; } }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeHome(s, id); s.friend[id] = 50; }
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
    s.actors.hero.pieces = 5;
  }, o);

  // 1. アラーム
  await reset({ day: 2, phase: 'curfew' });
  const pAlarm = page.evaluate(() => window.__fc.life.chooseAlarm());
  await W(600);
  await shot('late_01_alarm');
  const tA = await body();
  check('眠る時にアラームの時刻を選ぶ（6:00 から 30 分ごと）', /06:00/.test(tA) && /06:30/.test(tA) && /08:30/.test(tA));
  await page.getByRole('button', { name: '06:00', exact: true }).tap(); await W(300);
  const okA = await pAlarm;
  const al = await page.evaluate(() => { const { G, life } = window.__fc; const s = G.state; s.phase = 'morning'; s.phaseLeft = life.morningLeft(s.flags.alarm); return { alarm: s.flags.alarm, hud: document.body.textContent.includes('06:0') }; });
  check('6:00 を選ぶと、朝は 6:00 から', okA && al.alarm === 360, JSON.stringify(al));

  // 2. 朝のノック：クロエ（浅い）は起きる、マイク（深い）はたいてい返事がない
  await reset({ day: 3, phase: 'morning' });
  await page.evaluate(() => { const { G, life } = window.__fc; const s = G.state; s.phaseLeft = life.morningLeft(360); });
  const knock = (id) => page.evaluate((id) => {
    const { G, rooms, sim } = window.__fc; const s = G.state;
    const home = Object.values(rooms).find((r) => r.doors.some((d) => d.to === 'living_hallway') && s.actors[id].pos.room === r.id);
    const d = rooms.living_hallway.doors.find((x) => x.to === home.id);
    sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]);
    G.interact({ kind: 'door', door: d });
  }, id);
  await knock('npc_05_shiraishi'); await W(1600);
  const tK = await body();
  await shot('late_02_knock_awake');
  check('眠りの浅い人は、ノックで起きて一言', /寝起きを観察される/.test(tK), tK.slice(0, 80));
  await tapStory();
  await knock('npc_06_kiryu'); await W(1600);
  const tK2 = await body();
  await shot('late_03_knock_deep');
  const kiryuWoke = /あと五分/.test(tK2);
  check('眠りの深い人は、返事がない（起きた時は一言）', /まだ眠っているようだ/.test(tK2) || kiryuWoke, kiryuWoke ? '起きた' : '返事なし');
  await tapStory();

  // 3. 朝のあいさつ
  await page.evaluate(() => { const { G, life } = window.__fc; const s = G.state; s.phaseLeft = life.morningLeft(450); s.actors.npc_03_kurose.busyUntil = 0; void G.ui.talkTo('npc_03_kurose'); });
  await W(900);
  const tG = await body();
  await shot('late_04_greet');
  check('その日に初めて話しかけると朝のあいさつ', /今日の髪|朝の光|寝ぐせ/.test(tG));
  await tap('会話を終える');

  // 4. 夜の抜け出し（クロエを誘う → 見回りの来ない所へ）
  await reset({ day: 4, phase: 'curfew' });
  await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; s.friend.npc_05_shiraishi = 60; const d = rooms.living_hallway.doors.find((x) => x.to === 'dining'); sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]); G.interact({ kind: 'door', door: d }); });
  await W(700);
  await shot('late_05_sneak_confirm');
  check('消灯後、廊下の先の扉で「こっそり抜け出す」', /抜け出す？/.test(await body()));
  await tap('抜け出す');
  await shot('late_06_sneak_who');
  const who = page.getByRole('button', { name: /の扉を叩く/ });
  check('誘える人（女優・心理学の人）', (await who.count()) === 2);
  await page.getByRole('button', { name: /クロエの扉を叩く/ }).tap(); await W(500);
  const tS = await body();
  check('クロエはついて来る（心理への興味）', /心理/.test(tS));
  await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); });
  await W(400);
  const tSafe = await body();
  const safe = (tSafe.match(/見回りは(リビング|書斎|階段の下)の方/) || [])[1];
  check('クロエが見回りの来ない場所を教える', !!safe, safe);
  await tapStory();
  await shot('late_07_sneak_where');
  if (safe) await page.getByRole('button', { name: safe, exact: true }).tap();
  await W(1200);
  const tR = await body();
  await shot('late_08_sneak_result');
  check('見回りに見つからずに何かを見つける', !/懐中電灯/.test(tR), tR.slice(0, 100));
  await tapStory();
  await W(1200);
  const after = await page.evaluate(() => { const s = window.__fc.G.state; return { pieces: s.actors.hero.pieces, room: s.actors.hero.pos.room, sneak: !!s.flags['sneak:4'], night: s.life.nightDay }; });
  check('抜け出した後は自分の部屋へ戻る（ピースは取られない。その夜はもう抜け出せない）', after.pieces === 5 && after.room !== 'living_hallway' && after.sneak && after.night === 4, JSON.stringify(after));
  await tapStory();
  for (const n of ['OK', '次へ']) await tap(n);

  // 5. 置き土産
  await reset({ day: 5, phase: 'night' });
  await page.evaluate(() => { const { G, life } = window.__fc; const s = G.state; s.friend.npc_09_asahina = 80; life.eliminate(s, 'npc_09_asahina'); void life.farewellScene('npc_09_asahina'); });
  await W(700);
  const tF = await body();
  await shot('late_09_farewell');
  check('脱落した仲のよい人から手紙', /扉の下に手紙/.test(tF));
  await tapStory();
  const bag = await page.evaluate(() => window.__fc.G.state.life.bag.map((b) => b.id));
  check('友好度 70 以上なら大好きな品も残す', bag.includes('chips'), JSON.stringify(bag));

  // 6. 空いた部屋
  await page.evaluate(() => { const { G, life } = window.__fc; const s = G.state; s.day = 6; s.actors.npc_03_kurose.rel.npc_09_asahina.like = 95; void life.missScene(); });
  await W(700);
  const tM = await body();
  await shot('late_10_miss');
  check('翌朝、仲のよかった人のつぶやき', /空いた部屋の前/.test(tM));
  await tapStory();

  // 7. 決勝前夜
  await page.evaluate(() => { const { G, life } = window.__fc; const s = G.state; for (const id of Object.keys(s.actors)) if (id !== 'hero' && id !== 'npc_08_dojima') life.eliminate(s, id); s.day = 10; s.friend.npc_08_dojima = 70; void life.eveScene(); });
  await W(700);
  await shot('late_11_eve');
  check('決勝前夜の話', /決勝前夜/.test(await body()));
  await tapStory();
  await W(300);
  await shot('late_12_eve_choice');
  check('握手か、手加減しない宣言か', await tap('握手を求める'));
  await tapStory();

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  const ok = res.filter(Boolean).length;
  console.log(`${ok}/${res.length}`);
  await browser.close();
  process.exit(ok === res.length ? 0 : 1);
})();
