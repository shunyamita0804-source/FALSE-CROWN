// 競技の結果から生まれる生活イベント（2026-12-01）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 有料の約束を破った人に話しかけると、いつもの会話の前に反応（許す／補償を求める／距離を置く）。同じ出来事に二度反応しない
// - 結果発表の後、全員がゲームホールから各棟へ歩きながらつぶやく
// - 割り当てでない棟の扉に触れると、管理人に注意される
// - 監獄棟：配給の食事
// - 食事の卓：約束を破った人と破られた人が同じ卓
// npm run build の後、sh scripts/with-preview.sh node scripts/check-aftermath.cjs [写真の保存先]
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
  const storyText = async (max = 12) => { let all = ''; for (let i = 0; i < max; i++) { all += await body(); const n = await page.evaluate(() => !!document.querySelector('.dlg-screen .dlg-box')); if (!n) break; await tapStory(1); } return all; };
  const MI = 'npc_06_kiryu'; const KO = 'npc_03_kurose'; const VI = 'npc_08_dojima';

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(({ MI }) => {
    const { G, sim, after } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    s.day = 2; s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; a.house = 'living'; if (a.id !== 'hero') a.alive = true; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeIn(s, id, 'living_lounge'); s.friend[id] = 30; }
    s.actors[MI].pieces = 5;
    after.noteCoop(s, { key: 'chk', match: 'クラウン・ゲート', a: MI, b: 'hero', kind: 'broke', breaker: MI, paid: 2 });
    after.recordMainAftermath(s, 'クラウン・ゲート');
    sim.placeIn(s, 'hero', 'living_hallway', { x: 14, y: 6 }); sim.placeIn(s, MI, 'living_hallway', { x: 15, y: 6 }); s.actors[MI].busyUntil = 0;
  }, { MI });
  await W(600);
  void page.evaluate((MI) => window.__fc.G.interact({ kind: 'npc', id: MI }), MI); await W(900);
  const t1 = await storyText();
  await shot('after_01_reaction');
  check('話しかけると、約束を破ったことへの反応が先に出る', /クラウン・ゲート|約束/.test(t1), t1.slice(0, 160));
  const c1 = await body();
  check('許す／補償を求める（2ピース）／距離を置く', /許す/.test(c1) && /補償を求める（2ピース）/.test(c1) && /距離を置く/.test(c1), c1.slice(0, 200));
  await shot('after_02_choice');
  const comp = page.getByRole('button', { name: /補償を求める/ });
  if (await comp.count()) { await comp.first().tap(); await W(600); }
  await tapStory();
  const r1 = await page.evaluate((MI) => { const s = window.__fc.G.state; return { pick: s.life.after.picks[`broke:2:${MI}:hero:hero`], done: s.life.after.done.length, hero: s.actors.hero.pieces }; }, MI);
  check('選んだ応じ方が記録される', r1.pick === 'compensate', JSON.stringify(r1));
  for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: '会話を終える', exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }
  void page.evaluate((MI) => window.__fc.G.interact({ kind: 'npc', id: MI }), MI); await W(900);
  const t2 = await body();
  check('同じ出来事に二度は反応しない（2 回目はいつもの会話）', !/補償を求める/.test(t2) , t2.slice(0, 120));
  await tapStory();
  for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: '会話を終える', exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }

  // 棟へ歩く：結果発表の後、ゲームホールから各棟へ
  const walk = await page.evaluate(({ MI, KO }) => {
    const { G, sim, after } = window.__fc; const s = G.state;
    for (const a of Object.values(s.actors)) { if (a.id === 'hero') continue; sim.placeIn(s, a.id, 'main_arena'); a.busyUntil = 0; a.nextThink = 0; }
    sim.placeIn(s, 'hero', 'main_arena');
    s.actors[KO].house = 'prison'; s.actors[MI].house = 'living';
    const w = after.moveToHouses(s, true);
    after.wingWalk(w);
    window.__seen = {}; window.__maxB = 0;
    window.__iv = setInterval(() => { const s = window.__fc.G.state; let n = 0; for (const a of Object.values(s.actors)) if (a.bubble && a.bubble.until > s.simTime && a.bubble.text !== '…') { window.__seen[a.id] = a.bubble.text; n++; } window.__maxB = Math.max(window.__maxB, n); }, 100);
    return { n: w.length, goal: s.actors[KO].goal?.room ?? null };
  }, { MI, KO });
  await W(1800);
  await shot('after_03_walk');
  await W(5000);
  const seen = await page.evaluate(() => { clearInterval(window.__iv); return { seen: window.__seen, max: window.__maxB }; });
  check('結果発表の後、各棟へ歩きながらつぶやく（監獄棟へ行く人も）', walk.n >= 2 && walk.goal === 'prison_cells' && !!seen.seen[KO] && Object.keys(seen.seen).length >= 2, JSON.stringify({ walk, seen }));
  check('つぶやきは順番に出て、同時に出るのは 2〜3 人まで', seen.max <= 3, String(seen.max));

  // 割り当てでない棟：監獄棟の主人公が生活棟の扉に触れる → 管理人の注意
  const door = await page.evaluate(() => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    s.actors.hero.house = 'prison'; s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true; delete s.flags[`wingWarn:${s.day}`];
    for (const r of Object.values(rooms)) {
      if (r.area !== 'ground' && r.area !== 'prison') continue;
      const d = (r.doors || []).find((x) => rooms[x.to]?.area === 'living');
      if (!d) continue;
      sim.placeIn(s, 'hero', r.id);
      G.interact({ kind: 'door', door: d });
      return `${r.id}→${d.to}`;
    }
    return null;
  });
  await W(900);
  const t3 = await body();
  await shot('after_04_wing_warn');
  check('割り当てでない棟へは入れず、管理人に注意される', /本日のお部屋は監獄棟/.test(t3), `${door} ${t3.slice(0, 120)}`);
  await tapStory();
  const still = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  check('扉の先へ入っていない', !/living|dining|bedroom/.test(still), still);

  // 監獄棟：配給の食事
  await page.evaluate(({ KO, VI }) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true;
    for (const id of [KO, VI]) { s.actors[id].house = 'prison'; sim.placeIn(s, id, 'prison_cells'); s.actors[id].busyUntil = 1e15; }
    sim.placeIn(s, 'hero', 'prison_cells');
  }, { KO, VI });
  await W(1500);
  const t4 = await storyText(4);
  await shot('after_05_ration');
  check('監獄棟に着くと配給の食事（競争相手と話す／準備を優先）', /配給/.test(t4) && /一人で今夜の準備をする/.test(await body()), t4.slice(0, 160));
  const prep = page.getByRole('button', { name: /隣で食べる/ });
  if (await prep.count()) { await prep.first().tap(); await W(600); }
  await tapStory();
  const pr = await page.evaluate(() => window.__fc.G.state.life.after.prison?.ration);
  check('配給はその日 1 回だけ', pr === 2, String(pr));

  // 監獄棟の午後の続き（練習・明日の約束）が出ていたら閉じる
  for (let i = 0; i < 4; i++) { await tapStory(); for (const n of ['やめておく', '断る']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } } }
  // 食事の卓：約束を破った人と破られた人が同じ卓（主人公が見聞きした出来事だけ）
  await page.evaluate(({ MI, KO }) => {
    const { G, sim, after } = window.__fc; const s = G.state;
    s.actors.hero.house = 'living'; s.actors[KO].house = 'living';
    sim.placeIn(s, 'hero', 'dining');
    delete s.flags['afterMain:2'];
    after.noteCoop(s, { key: 'chk2', match: 'クラウン・ゲート', a: MI, b: KO, kind: 'broke', breaker: MI, paid: 1 });
    after.recordMainAftermath(s, 'クラウン・ゲート');
    void after.mealAftermath([MI, KO]);
  }, { MI, KO });
  await W(900);
  const t5 = await storyText(4);
  const c5 = await body();
  await shot('after_06_meal');
  check('食卓で、ぎこちない 2 人（今日の競技の話／別の話題／二人の話を聞く）', /ぎこちない|約束を守らなかった/.test(t5) && /別の話題に変える/.test(c5) && /二人の話を聞く/.test(c5), t5.slice(0, 160));
  const ls = page.getByRole('button', { name: '二人の話を聞く', exact: true });
  if (await ls.count()) { await ls.first().tap(); await W(600); }
  await tapStory();
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 2).join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
})();
