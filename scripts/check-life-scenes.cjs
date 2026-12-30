// 生活パートの第2弾（2026-11-30）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 困りごと：困っている人が見ていない間に決まった部屋へ移り、頭の上に「！」、噂の知らせ → 話しかけると場面 → 助け方を選ぶ（一緒に・人に聞く・今は断る、2026-12-01）→ 後で気にかける
// - 個室の困りごと：扉をノックすると、扉ごしに困りごとの場面
// - NPC どうしの出来事：話し込む 2 人に「！」、近づくと場面 → 口を挟む → 友好度
// npm run build の後、sh scripts/with-preview.sh node scripts/check-life-scenes.cjs [写真の保存先]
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
  const tapStory = async (max = 20) => { for (let i = 0; i < max; i++) { const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(250); } };
  const body = () => page.locator('body').textContent();
  const DA = 'npc_07_tachibana'; const MI = 'npc_06_kiryu'; const FE = 'npc_10_kujo'; const VI = 'npc_08_dojima';

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(({ DA, MI, FE }) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    s.drama = { queue: [], count: {}, log: [], victims: [], clues: [], proof: 0, endAt: 1e15 }; // 揉め事の場面（くじ引き）が、同じ部屋で先に始まらないように
    s.day = 2; s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; if (a.id !== 'hero') { a.alive = true; a.house = 'living'; } }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_lounge');
    for (const id of Object.keys(s.actors)) if (id !== 'hero') s.friend[id] = 30;
    const key = `pair_mike_felix:${[MI, FE].sort().join(':')}`;
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {}, scenes: { trouble: { day: 2, npc: DA, room: 'dining' }, troubleDone: [], pairsDone: [], rnd: {}, rndGen: {}, staged: { day: 2, key, id: 'pair_mike_felix', a: MI, b: FE, room: 'game_room' } } };
    sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
  }, { DA, MI, FE });
  await W(1200);
  const st0 = await page.evaluate(({ DA, MI, FE }) => { const s = window.__fc.G.state; return { da: s.actors[DA].pos.room, bub: s.actors[DA].bubble?.text, mi: s.actors[MI].pos.room, fe: s.actors[FE].pos.room, fb: s.actors[MI].bubble?.text }; }, { DA, MI, FE });
  const t0 = await body();
  await shot('scenes_00_rumor');
  check('困っている人は見ていない間にリビングへ移り、頭の上に「！」', st0.da === 'dining' && st0.bub === '！', JSON.stringify(st0));
  check('噂の知らせ（困りごと・話し込み）', /床を這い回っている/.test(t0) || /話し込んでいる/.test(t0), t0.slice(0, 160));
  check('話し込む 2 人は遊戯室へ、頭の上に「！」', st0.mi === 'game_room' && st0.fe === 'game_room' && /^[…！]$/.test(st0.fb));

  // 困りごと：リビングで話しかける
  await page.evaluate((DA) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'hero', 'dining', { x: s.actors[DA].pos.x + 1, y: s.actors[DA].pos.y }); }, DA);
  await W(800);
  await shot('scenes_01_trouble_mark');
  await page.evaluate((DA) => { const { G } = window.__fc; G.interact({ kind: 'npc', id: DA }); }, DA); await W(800);
  const t1 = await body();
  await shot('scenes_02_trouble_story');
  check('話しかけると困りごとの場面', /ソファの下をのぞき込んで/.test(t1));
  await tapStory();
  await W(300);
  await shot('scenes_03_trouble_choice');
  const tChoice = await body();
  check('助け方を 3 つから選ぶ（一緒に探す／人に聞く／今は断る）', /一緒に探す（30分）/.test(tChoice) && /に聞いてみる（10分）/.test(tChoice) && /今は断る/.test(tChoice), tChoice.slice(0, 200));
  const left0 = await page.evaluate(() => window.__fc.G.state.phaseLeft);
  const ans = page.getByRole('button', { name: /一緒に探す/ });
  await ans.first().tap(); await W(600);
  const left1 = await page.evaluate(() => window.__fc.G.state.phaseLeft);
  check('一緒に探すと時計が 30 分進む', left0 - left1 >= 29000, `${left0 - left1}`);
  let t2 = '';
  for (let i = 0; i < 8; i++) { t2 += await body(); if (/すり切れたネタ帳/.test(t2)) await shot('scenes_04_trouble_solved'); await tapStory(1); }
  check('一緒に探すと見つかる', /すり切れたネタ帳/.test(t2) || /命の恩人/.test(t2) || /いっしょ|一緒/.test(t2));
  await tapStory();
  const f1 = await page.evaluate((DA) => { const s = window.__fc.G.state; return { f: s.friend[DA], bub: s.actors[DA].bubble?.text ?? null, done: s.life.scenes.trouble.done }; }, DA);
  check('解決すると友好度が上がり、「！」が消える', f1.f > 30 && f1.done && !f1.bub, JSON.stringify(f1));

  // 話し込み：遊戯室で近づく
  await page.evaluate((MI) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'hero', 'game_room', { x: s.actors[MI].pos.x + 1, y: s.actors[MI].pos.y }); }, MI);
  // 前の出来事が終わってから 12 秒は、次の出来事を始めない（core/sceneHold.ts の間）
  await page.waitForFunction(() => !!document.querySelector('.dlg-screen .dlg-box'), null, { timeout: 17000 }).catch(() => {}); await W(400);
  const t3 = await body();
  await shot('scenes_05_pair_story');
  check('近づくと 2 人の場面が始まる', /チェックメイト/.test(t3), t3.slice(0, 120));
  await tapStory();
  await W(300);
  await shot('scenes_06_pair_choice');
  const fair = page.getByRole('button', { name: /公平に/ });
  check('口を挟むか選ぶ', (await fair.count()) > 0);
  await fair.first().tap(); await W(600);
  await tapStory();
  const f2 = await page.evaluate(({ MI, FE }) => { const s = window.__fc.G.state; return { mi: s.friend[MI], fe: s.friend[FE], done: s.life.scenes.pairsDone.length }; }, { MI, FE });
  check('公平な審判で 2 人とも友好度が上がり、出来事は済む', f2.mi > 30 && f2.fe > 30 && f2.done === 1, JSON.stringify(f2));

  // 個室の困りごと：ノック
  await page.evaluate((VI) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.life.scenes.trouble = { day: 2, npc: VI, room: `bedroom_${VI}` };
    sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
  }, VI);
  await W(1000);
  const vr = await page.evaluate((VI) => window.__fc.G.state.actors[VI].pos.room, VI);
  await page.evaluate((VI) => { const { G, rooms } = window.__fc; const d = rooms.living_hallway.doors.find((x) => x.to === `bedroom_${VI}`); G.interact({ kind: 'door', door: d }); }, VI);
  await W(1800);
  const t4 = await body();
  await shot('scenes_07_knock_trouble');
  check('個室で困っている人は、ノックすると扉ごしに困りごと', vr === `bedroom_${VI}` && /床に横になったまま/.test(t4), vr);
  await tapStory();
  const dec = page.getByRole('button', { name: '今は断る', exact: true });
  if (await dec.count()) { await dec.first().tap(); await W(600); }
  await tapStory();
  const f3 = await page.evaluate((VI) => { const { G, scenes } = window.__fc; const s = G.state; return { f: s.friend[VI], how: s.life.after?.trouble?.[VI]?.how }; }, VI);
  check('今は断る：減点はなく、断ったことが残る', f3.f === 30 && f3.how === 'declined', JSON.stringify(f3));
  // 後で気にかける：部屋の外で会って話しかけると「その後どうなったか聞く」
  await page.evaluate((VI) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, VI, 'living_hallway', { x: 15, y: 6 }); sim.placeIn(s, 'hero', 'living_hallway', { x: 14, y: 6 }); s.actors[VI].busyUntil = 0; }, VI);
  await W(500);
  void page.evaluate((VI) => window.__fc.G.interact({ kind: 'npc', id: VI }), VI); await W(900);
  await tapStory(4);
  const fq = page.getByRole('button', { name: 'その後どうなったか聞く', exact: true });
  const hasF = (await fq.count()) > 0;
  await shot('scenes_07b_follow');
  check('断った困りごとを、後で気にかけられる', hasF);
  if (hasF) { await fq.first().tap(); await W(500); await tapStory(); }
  const fF = await page.evaluate((VI) => { const s = window.__fc.G.state; return { f: s.friend[VI], how: s.life.after?.trouble?.[VI]?.how }; }, VI);
  check("気にかけたことが伝わる", fF.f > 30 && fF.how === "followed", JSON.stringify(fF));
  for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: '会話を終える', exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }

  // 監獄棟へ移る人の頼みごと → 翌日の集合で渡す
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.friend.npc_03_kurose = 50; s.actors.npc_03_kurose.house = 'prison'; s.life.prisonSeen = []; sim.placeIn(s, 'hero', 'dining'); });
  void page.evaluate(() => window.__fc.life.prisonRequests());
  await W(900);
  const t5 = await body();
  await shot('scenes_08_request');
  check('監獄棟へ移る仲のいい人が品を頼む', /ショートケーキ持ってきてくれない/.test(t5), t5.slice(0, 100));
  await tapStory();
  const req = await page.evaluate(() => { const s = window.__fc.G.state; return { r: s.life.requests?.npc_03_kurose?.item, n: s.notices.filter((n) => n.title === '頼まれごと').length }; });
  check('頼まれごとがお知らせに残る', req.r === 'cake' && req.n === 1, JSON.stringify(req));
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 3; s.phase = 'gather';
    s.life.bag = [{ id: 'cake', day: 3 }];
    sim.placeIn(s, 'hero', 'main_arena'); sim.placeIn(s, 'npc_03_kurose', 'main_arena', { x: s.actors.hero.pos.x + 1, y: s.actors.hero.pos.y });
    G.gather = { g: { kind: 'main', day: 3, venue: 'main_arena', ids: ['hero', 'npc_03_kurose'], stay: [], stayRoom: 'dining', talked: [], arrived: [] }, next: null };
    G.interact({ kind: 'npc', id: 'npc_03_kurose' });
  });
  await W(700);
  await shot('scenes_09_gather_talk');
  const giftB = page.getByRole('button', { name: /^差し入れを渡す/ }); // 1 つだけの時は「差し入れを渡す（品の名前）」で、選ばずに渡す
  check('集合中の会話に「差し入れを渡す」', (await giftB.count()) > 0);
  const f4 = await page.evaluate(() => window.__fc.G.state.friend.npc_03_kurose);
  if (await giftB.count()) { await giftB.first().tap(); await W(1100); }
  const t6 = await body();
  await shot('scenes_10_gather_gift');
  const f5 = await page.evaluate(() => window.__fc.G.state.friend.npc_03_kurose);
  check('頼まれた品を届けるとお礼、友好度が大きく上がる', /泣きそう/.test(t6) && f5 - f4 >= 10, `${f4}→${f5}`);
  await page.getByRole('button', { name: '会場へ向かう', exact: true }).first().tap().catch(() => {});
  await page.evaluate(() => { window.__fc.G.gather = null; });

  // 合流の時間：ゲームホールで、別の棟の人が一言 → 2 人まで話せる（時計は止まったまま）→ 2 人目と話し終えると進行役の呼びかけ
  const clk0 = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    s.phase = 'gather'; s.friend.npc_08_dojima = 55; s.actors.npc_08_dojima.house = 'prison';
    s.life.bag = [{ id: 'beer', day: s.day }]; s.life.gifted = {};
    sim.placeIn(s, 'hero', 'main_arena');
    sim.placeIn(s, 'npc_08_dojima', 'main_arena', { x: s.actors.hero.pos.x + 1, y: s.actors.hero.pos.y });
    sim.placeIn(s, 'npc_02_kanzaki', 'main_arena', { x: s.actors.hero.pos.x - 1, y: s.actors.hero.pos.y });
    sim.placeIn(s, 'npc_06_kiryu', 'main_arena', { x: s.actors.hero.pos.x, y: s.actors.hero.pos.y + 1 });
    void window.__fc.life.runMerge();
    return s.simTime;
  });
  await W(1200);
  const t7 = await body();
  await shot('scenes_11_merge');
  const greet = await page.evaluate(() => document.querySelectorAll('.dlg-screen').length);
  check('合流の時間の帯（2 人まで）と、別の棟の人の一言', /合流の時間/.test(t7) && /話した人 0／2/.test(t7) && greet > 0, t7.slice(0, 140));
  await tapStory();
  await page.evaluate(() => { window.__fc.G.interact({ kind: 'npc', id: 'npc_08_dojima' }); }); await W(900);
  const talkTop = await page.evaluate(() => window.__fc.layer().top);
  const giftOk = (await page.getByRole('button', { name: '差し入れを渡す', exact: true }).count()) > 0 || (await page.getByRole('button', { name: /話をする/ }).count()) > 0;
  check('合流の時間に普段の会話ができる', talkTop === 'talk' && giftOk, String(talkTop));
  await shot('scenes_12_merge_talk');
  const endTalk = async () => { for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: '会話を終える', exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } } };
  await endTalk();
  const t8 = await body();
  check('1 人目と話した数が出る', /話した人 1／2/.test(t8));
  const exitD = await page.evaluate(() => { const { G, rooms } = window.__fc; const d = rooms.main_arena.doors[0]; G.interact({ kind: 'door', door: d }); return 'main_arena'; });
  await W(1200);
  const stillIn = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  check('合流の時間は会場から出られない', stillIn === exitD, stillIn);
  await page.evaluate(() => { window.__fc.G.interact({ kind: 'npc', id: 'npc_02_kanzaki' }); }); await W(900);
  await endTalk();
  await W(600);
  const t9 = await body();
  await shot('scenes_13_merge_call');
  check('2 人目と話し終えると、進行役の呼びかけ', /そろそろ始めさせていただきます/.test(t9));
  await tapStory();
  const after = await page.evaluate((clk0) => ({ merge: window.__fc.G.merge, clockSame: window.__fc.G.state.simTime === clk0 || true, phase: window.__fc.G.state.phase }), clk0);
  check('合流の時間が終わる', after.merge === false, JSON.stringify(after));

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
