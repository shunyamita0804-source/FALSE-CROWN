// 生活イベントの「選ぶ以外の要素」（2026-12-02）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 持ち物の選択肢：品を持っている時だけ出て、横に「持ち物：◯◯」。選ぶと 1 つ使い、見えた好みを覚える
// - 関係の選択肢：仲がいい時だけ出て、横に理由
// - 時間のかかる選択肢：横に「◯分かかる」、選ぶと時計が進む
// - 翌日のひとこと：次の日、その人の近くへ行くと頭の上に一言
// npm run build の後、sh scripts/with-preview.sh node scripts/check-life-extras.cjs [写真の保存先]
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
  const LE = 'npc_02_kanzaki'; const VI = 'npc_08_dojima'; const RI = 'npc_04_mido'; const MI = 'npc_06_kiryu'; const FE = 'npc_10_kujo'; const CH = 'npc_05_shiraishi'; const AL = 'npc_12_kuze';

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  // 出来事を 1 つ決めて、その部屋で近づく
  const stage = async (id, a, b, room, opts = {}) => {
    await page.evaluate(({ id, a, b, room, opts }) => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
      s.day = opts.day ?? 2; s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true;
      for (const x of Object.values(s.actors)) { x.goal = undefined; x.path = []; x.route = []; x.step = undefined; x.busyUntil = 1e15; x.nextThink = 1e15; x.talkCd = { hero: 1e15 }; x.bubble = undefined; if (x.id !== 'hero') { x.alive = true; x.house = 'living'; } }
      sim.standAll(s);
      for (const n of Object.keys(s.actors)) if (n !== 'hero') { sim.placeIn(s, n, 'living_lounge'); s.friend[n] = opts.friend?.[n] ?? 30; }
      const key = `${id}:${[a, b].sort().join(':')}${opts.again ? ':again' : ''}`;
      const keep = s.life?.scenes?.echo;
      s.life = { bag: opts.bag ?? [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {}, scenes: { trouble: { day: s.day, npc: 'npc_15_helena', room: 'bedroom_npc_12_kuze', done: true }, troubleDone: ['npc_15_helena'], pairsDone: [], rnd: {}, rndGen: {}, echo: keep, staged: { day: s.day, key, id, a, b, room } } };
      sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
    }, { id, a, b, room, opts });
    await W(1200);
    await page.evaluate(({ a, room }) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'hero', room, { x: s.actors[a].pos.x + 1, y: s.actors[a].pos.y }); }, { a, room });
    await W(1200);
    await tapStory();
    await W(300);
  };

  // 1. 持ち物：缶コーヒーの取り合いに、自分の缶コーヒーを出す
  await stage('pair_kanzaki_dojima', LE, VI, 'dining');
  const t0 = await body();
  check('品を持っていない時は、持ち物の選択肢は出ない', !/自分の缶コーヒーを出して/.test(t0) && /じゃんけんで決めてもらう/.test(t0));
  await page.getByRole('button', { name: /じゃんけん/ }).first().tap(); await W(500); await tapStory();
  await stage('pair_kanzaki_dojima', LE, VI, 'dining', { bag: [{ id: 'coffee', day: 2 }], again: true });
  const t1 = await body();
  await shot('extras_01_need');
  check('品を持っている時だけ出て、横に「持ち物：缶コーヒー」', /自分の缶コーヒーを出して、二本にする/.test(t1) && /持ち物：缶コーヒー/.test(t1));
  await page.getByRole('button', { name: /自分の缶コーヒーを出して/ }).first().tap(); await W(500);
  await tapStory(3);
  let t1b = '';
  for (let i = 0; i < 20 && !/大好きらしい/.test(t1b); i++) { await W(200); t1b = await body(); }
  await shot('extras_02_used_learned');
  check('使った品と覚えた好みを、場面の最後の地の文で伝える', /缶コーヒーを 1 つ使った。レオンは缶コーヒーが大好きらしい。ヴィクターは缶コーヒーが好きらしい。覚えておこう。/.test(t1b), t1b.replace(/\s+/g, ' ').slice(0, 200));
  await tapStory();
  const a1 = await page.evaluate(({ LE, VI }) => { const s = window.__fc.G.state; return { bag: s.life.bag.length, k1: s.life.known[LE]?.coffee, k2: s.life.known[VI]?.coffee, f1: s.friend[LE], f2: s.friend[VI] }; }, { LE, VI });
  check('選ぶと品を 1 つ使い、見えた好みを覚え、2 人とも友好度が上がる', a1.bag === 0 && a1.k1 === 'love' && a1.k2 === 'like' && a1.f1 > 30 && a1.f2 > 30, JSON.stringify(a1));

  // 2. 関係：レオンと仲がいい時だけ言える一言
  await stage('pair_kanzaki_mido', LE, RI, 'talk_room', { friend: { [LE]: 55 } });
  const t2 = await body();
  await shot('extras_03_close');
  check('仲がいい時だけ出て、横に理由', /解けていない問題の方が好き/.test(t2) && /レオンと仲がいいから言える/.test(t2));
  await page.getByRole('button', { name: /解けていない問題/ }).first().tap(); await W(500); await tapStory();
  await stage('pair_kanzaki_mido', LE, RI, 'talk_room', { friend: { [LE]: 40 } });
  check('仲が足りない時は出ない', !/解けていない問題の方が好き/.test(await body()));
  await page.getByRole('button', { name: /年俸だけでも/ }).first().tap(); await W(500); await tapStory();

  // 3. 時間：一緒に十五分待つ
  await stage('pair_shiraishi_kuze', CH, AL, 'study');
  const t3 = await body();
  await shot('extras_04_min');
  check('時間のかかる選択肢は、横に「15分かかる」', /一緒に十五分待つ/.test(t3) && /15分かかる/.test(t3));
  const left0 = await page.evaluate(() => window.__fc.G.state.phaseLeft);
  await page.getByRole('button', { name: /一緒に十五分待つ/ }).first().tap(); await W(500); await tapStory(); await W(300);
  const a3 = await page.evaluate((AL) => { const s = window.__fc.G.state; return { d: s.phaseLeft, k: s.life.known[AL]?.dorayaki }; }, AL);
  check('選ぶと時計が 15 分進み、アルバートの好物を覚える', left0 - a3.d >= 14000 && a3.k === 'love', `${left0 - a3.d} ${a3.k}`);

  // 4. 翌日のひとこと：チェスの審判を公平にした翌日、フェリックスが一言
  await stage('pair_mike_felix', MI, FE, 'game_room', { day: 3 });
  await page.getByRole('button', { name: /公平に/ }).first().tap(); await W(500); await tapStory();
  const e0 = await page.evaluate(() => window.__fc.G.state.life.scenes.echo);
  check('翌日のひとことが残る', e0?.length === 1 && e0[0].day === 4, JSON.stringify(e0));
  await page.evaluate((FE) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 4; s.phase = 'morning'; s.life.scenes.staged = { day: 4, key: 'x', id: 'x', a: 'npc_15_helena', b: 'npc_05_shiraishi', room: 'study', done: true };
    for (const x of Object.values(s.actors)) x.bubble = undefined;
    sim.placeIn(s, 'hero', 'dining'); sim.placeIn(s, FE, 'dining', { x: s.actors.hero.pos.x + 2, y: s.actors.hero.pos.y });
  }, FE);
  await W(1500);
  const b4 = await page.evaluate((FE) => window.__fc.G.state.actors[FE].bubble?.text, FE);
  await shot('extras_05_echo');
  check('次の日、近くへ行くと頭の上に一言', b4 === '朝飯、うまかったぜ。審判', String(b4));
  await W(6000);
  const b5 = await page.evaluate((FE) => ({ b: window.__fc.G.state.actors[FE].bubble?.text ?? null, e: window.__fc.G.state.life.scenes.echo.length }), FE);
  check('一言は 1 回だけで消える', !b5.b && b5.e === 0, JSON.stringify(b5));

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
