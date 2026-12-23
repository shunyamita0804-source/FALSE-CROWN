// 異性用の水回り（2026-12-05、12-06 に作り直し）：個室の外の相手とは入った時に鉢合わせ。個室の中の相手には、扉の前で行動ボタンの「ノック」を押すと出来事。
// 鉢合わせた相手は個室に逃げ込み、その扉の前でもノックできる。iPhone 横画面相当（Playwright の Chromium）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wc-knock.cjs [写真の保存先]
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
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(450); return true; } return false; };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
  const V = 'npc_03_kurose';
  // 相手を女性トイレに入れて、個室にこもるまで待つ
  const setup = () => page.evaluate((V) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 2; s.phase = 'night'; s.phaseLeft = 120000; s.hero.gender = 'm';
    for (const k of Object.keys(s.flags)) if (/^(wc|wash|sh:|bathed|cubLong)/.test(k)) delete s.flags[k];
    s.flags['wash:toilet:2'] = true; s.flags['wash:shower:2'] = true;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.talkCd = { hero: 1e15 }; a.alive = true; a.house = 'living'; a.busyUntil = s.simTime + 1e9; a.nextThink = 1e15; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { s.flags[`sh:2:${id}`] = 1; s.flags[`shp:2:${id}`] = 1; s.flags[`bathed:2:${id}`] = 1; sim.placeHome(s, id); }
    s.toilets = {}; s.toiletVisits = {};
    // NPC どうしの小さな場面・夜の大きな出来事などで相手が連れ出されないように
    if (s.life) { s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} }; s.life.scenes.staged = { day: 2, done: true, key: 'x', id: 'x', a: 'npc_02_kanzaki', b: 'npc_04_mido', wing: 'living', room: 'talk_room' }; }
    for (const k of ['circle:lounge:2', 'circle:cards:2']) s.flags[k] = true;
    s.flags['visitTried:2'] = true;
    // 揉め事の場面（くじ引き）と、時間帯の始まりの処理が、途中に割り込まないように
    s.drama = { queue: [], count: {}, log: [], victims: [], clues: [], proof: 0, endAt: 1e15 }; s.flags.phaseKey = `${s.day}:${s.phase}`;
    s.tv = { votes: {}, shown: [], heat: {}, conf: {}, confCalled: [1, 2, 3], confSkipped: [], confNpc: {} }; // 告白部屋の呼び出しが割り込まないように
    if (s.life) s.life.mishapSeen = [];
    s.friend[V] = 35;
    sim.placeIn(s, 'hero', 'toilet_vestibule');
    sim.placeIn(s, V, 'toilet_female');
    const a = s.actors[V]; a.busyUntil = 0; a.goal = { kind: 'goto', room: 'toilet_female', note: 'toilet', until: s.simTime + 60000 };
  }, V);
  const phase = () => page.evaluate((V) => { const s = window.__fc.G.state; const e = Object.entries(s.toilets || {}).find(([, u]) => u.who === V); return e ? e[1].phase : null; }, V);
  const enter = () => page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.flags.trespass = 'toilet_female'; s.flags.trespassAt = s.simTime; sim.placeIn(s, 'hero', 'toilet_female'); });
  const drive = async (picks) => {
    const said = [];
    for (let i = 0; i < 40; i++) {
      const b = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; return true; });
      if (b) { await W(450); const x = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const r = `${b.querySelector('.dlg-name')?.textContent || ''}：${b.querySelector('.dlg-text')?.textContent || ''}`; b.click(); return r; }); if (x) said.push(x); await W(200); continue; }
      const c = page.locator('.choose-dlg .choices button');
      if (await c.count()) { said.push('［' + (await page.locator('.choose-dlg').last().textContent()).slice(0, 60) + '］'); const want = picks.shift(); const x = want ? page.locator('.choose-dlg .choices button', { hasText: want }) : c; await (await x.count() ? x : c).first().tap(); await W(450); continue; }
      await W(300);
      if (!(await page.locator('.dlg-screen .dlg-box, .choose-dlg').count())) break;
    }
    return said;
  };
  const waitDlg = async (ms) => { for (let t = 0; t < ms; t += 200) { if (await page.locator('.dlg-screen .dlg-box, .choose-dlg').count()) return true; await W(200); } return false; };
  const room = () => page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  const f = () => page.evaluate((V) => window.__fc.G.state.friend[V], V);

  // 個室の扉の前（扉のマスの 1 つ下）に立って上を向く → 行動ボタンの文字
  const toFront = () => page.evaluate((V) => {
    const { G, sim } = window.__fc; const s = G.state;
    const e = Object.entries(s.toilets || {}).find(([, u]) => u.who === V);
    const [room, c] = e[0].split(':');
    const ins = window.__fc.rooms[room].inspects.find((i) => i.event && i.event.endsWith(c));
    sim.placeIn(s, 'hero', room, { x: ins.x, y: ins.y }); s.actors.hero.pos.dir = 'up';
    return `${room}:${c} (${ins.x},${ins.y})`;
  }, V);
  const act = () => page.evaluate(() => [document.querySelector('[data-key="a"] .act-label')?.textContent || '', document.querySelector('.fld-prompt, .prompt')?.textContent || '']);
  const pressAct = async () => { await page.keyboard.down('z'); await W(120); await page.keyboard.up('z'); };

  // A. 個室の中の相手：入っただけでは何も起きない → 個室の扉の前で「ノック」→ 出来事（2026-12-06 本人「個室のイベントはノックのコマンドを出して」）
  await setup();
  let ph = null; for (let i = 0; i < 60 && ph !== 'use' && ph !== 'close1'; i++) { await W(300); ph = await phase(); }
  if (ph !== 'use' && ph !== 'close1') { await shot('knock_fail0'); console.log(await page.evaluate((V) => { const s = window.__fc.G.state; const a = s.actors[V]; return JSON.stringify({ g: a.goal, room: a.pos.room, x: a.pos.x, y: a.pos.y, v: (s.toiletVisits || {})[V], t: s.toilets, bu: a.busyUntil - s.simTime, step: a.step, path: a.path.length }); }, V)); }
  check('相手が個室にこもる', ph === 'use' || ph === 'close1', ph);
  await enter();
  check('入っただけでは扉ごしの出来事は起きない', !(await waitDlg(2500)));
  const at = await toFront(); await W(700);
  const lb = await act();
  check('個室の扉の前では行動ボタンが「ノック」', lb[0] === 'ノック', `${at} ${JSON.stringify(lb)}`);
  await shot('knock_1_front');
  const f0 = await f();
  await pressAct();
  check('ノックを押すと出来事が始まる', await waitDlg(4000));
  const s2 = await drive(['大丈夫']);
  s2.forEach((l) => console.log('    ' + l.slice(0, 100)));
  check('トイレは心配してのノック（泣き声→声をかける→本音）', s2.some((l) => /鼻をすする/.test(l)) && s2.some((l) => /放っておけなくて/.test(l)) && s2.some((l) => /怖くなる/.test(l)));
  // 友好度は 12-06 の作り直しで出来事では動かない（tests/wc-knock.test.ts）
  check('ノックの返事の後、外へ', (await room()) === 'toilet_vestibule', `${await room()} 友好度 ${f0}→${await f()}`);
  check('前に何も無いノックでは「さっき」に触れない', !s2.some((l) => /さっき/.test(l)), s2.filter((l) => /さっき/.test(l)).join(' / '));
  await enter(); await toFront(); await W(700);
  check('同じ日・同じ人にノックは 1 回（2 回目は「調べる」）', (await act())[0] !== 'ノック', JSON.stringify(await act()));
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'toilet_vestibule'); });

  // B. 前室（個室の外）で鉢合わせ → 入った時に起きる → 相手は個室に逃げ込む → 扉の前でノック
  await setup();
  await page.evaluate((V) => { const { G } = window.__fc; const s = G.state; const a = s.actors[V]; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; s.toilets = {}; s.toiletVisits = {}; s.washLines = undefined; }, V); // 用意の直後にもう個室へ向かい始めている事がある
  await enter();
  check('個室の外にいる相手とは、入った時に鉢合わせ', await waitDlg(4000));
  const s3 = await drive(['すぐ謝る']);
  check('鉢合わせの後、相手は個室に逃げ込む', s3.some((l) => /逃げ込/.test(l)), '');
  s3.forEach((l) => console.log('    ' + l.slice(0, 100)));
  ph = null; for (let i = 0; i < 60 && ph !== 'use' && ph !== 'close1'; i++) { await W(300); ph = await phase(); }
  check('逃げ込んだ相手が個室にこもる', ph === 'use' || ph === 'close1', ph);
  await enter(); await toFront(); await W(700);
  check('逃げ込んだ個室の前でもノックできる', (await act())[0] === 'ノック', JSON.stringify(await act()));
  await pressAct();
  check('ノックの出来事が始まる', await waitDlg(4000));
  const s4 = await drive(['扉の前にいる']);
  s4.forEach((l) => console.log('    ' + l.slice(0, 100)));
  await shot('knock_3_second');
  check('画面のエラーなし', errs.length === 0, errs.join(' | ').slice(0, 300));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
