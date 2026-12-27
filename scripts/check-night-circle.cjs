// 部屋着の時間の小さな出来事 4 つ（2026-12-05）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 夜のリビング：ソファの輪に近づくと声がかかり、加わると話題と返事を選べる。聞いた話が手帳の情報に残る
// - 夜の遊び：遊戯室でハイ＆ロー。1 ピース賭けて 3 回。ピースの合計は変わらない
// - 消灯前の個室の訪問：部屋着の相手の部屋で軽い話（立ち絵は部屋着）
// - 奈落棟の夜：共同牢の食卓の輪。話に加わると団結が上がる
// npm run build の後、sh scripts/with-preview.sh node scripts/check-night-circle.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(450); return true; } return false; };
  const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; });
  const title = () => page.evaluate(() => { const d = [...document.querySelectorAll('.choose-dlg')].pop(); return d ? d.textContent : ''; });
  const busts = () => page.evaluate(() => [...document.querySelectorAll('.bust')].map((b) => (b.style.backgroundImage.match(/characters\/([^/]+)\/(portrait_[a-z_]+)/) || []).slice(1).join('/')).filter(Boolean));
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };

  const boot = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
    for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
  };
  // 2 日目の 22:00（夜の自由時間）。全員シャワー済み＝部屋着
  const reset = (prison) => page.evaluate((prison) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 2; s.phase = 'night'; s.phaseLeft = 120000; delete s.sneak;
    for (const k of Object.keys(s.flags)) if (/^(sneak|night|big:|circle:)/.test(k)) delete s.flags[k];
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.talkCd = { hero: 0 }; a.alive = true; a.house = 'living'; a.busyUntil = s.simTime + 1e9; }
    s.actors.hero.busyUntil = 0;
    // 告白部屋の呼び出しは今夜は断ったことにする（奈落棟の夜の輪とぶつかる）
    s.tv = { votes: {}, shown: [], heat: {}, conf: {}, confCalled: [], confSkipped: [2], confNpc: {} };
    // 誕生日会とほかの大きな出来事も、今夜は起きないことにする
    s.flags.birthday = JSON.stringify({ who: 'npc_04_mido', day: 1, done: true }); s.flags['big:2'] = 'x';
    // NPC どうしの小さな出来事（話し込む・集まる）は済んだことにする（同じ部屋で人を留めて、輪の確認とぶつかる）
    if (s.life) { s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} }; s.life.scenes.staged = { day: 2, done: true, key: 'x', id: 'x', a: 'npc_02_kanzaki', b: 'npc_03_kurose', wing: prison ? 'prison' : 'living', room: 'talk_room' }; }
    if (prison) { s.actors.hero.house = 'prison'; s.wing = { ...(s.wing || {}), unity: 40 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { s.flags[`bathed:2:${id}`] = 1; s.flags[`sh:2:${id}`] = 1; s.flags[`shp:2:${id}`] = 1; sim.placeHome(s, id); s.friend[id] = 60; }
  }, prison);
  // NPC を輪の席に座らせて、そこで過ごしていることにする
  const circle = (room, seats, ids, prison) => page.evaluate(([room, seats, ids, prison]) => {
    const { G, sim } = window.__fc; const s = G.state;
    ids.forEach((id, i) => { if (prison) s.actors[id].house = 'prison'; sim.seatActor(s, id, room, seats[i]); s.actors[id].goal = { kind: 'wander', room, note: 'at', inside: true, seat: seats[i], until: s.simTime + 1e9 }; });
    sim.placeIn(s, 'hero', room);
  }, [room, seats, ids, prison]);
  // 物語を進め、選択肢は picks の順に選ぶ（無ければ最初）
  const drive = async (picks, onBust) => {
    for (let i = 0; i < 60; i++) {
      if (onBust) onBust(await busts());
      if (await box()) { await W(240); continue; }
      const c = page.locator('.choose-dlg .choices button');
      if (await c.count()) {
        const want = picks.shift();
        if (want) { const b = page.locator('.choose-dlg .choices button', { hasText: want }); if (await b.count()) { await b.first().tap(); await W(420); continue; } }
        await c.first().tap(); await W(420); continue;
      }
      await W(300);
      if (!(await page.locator('.dlg-screen .dlg-box, .choose-dlg').count())) break;
    }
  };
  // 待っている間に別の生活の出来事（NPC どうしの小さな場面）が出たら、最初の選択肢で流す
  const waitChoose = async (ms, want) => {
    for (let t = 0; t < ms; t += 250) {
      const x = await title();
      if (x && (!want || want.test(x))) return x;
      if (x) { await page.locator('.choose-dlg .choices button').first().tap(); await W(400); continue; }
      await box(); await W(250);
    }
    await shot(`fail_${String(want).replace(/[\/]/g, '')}`);
    console.log('  (待ち切れず)', await page.evaluate(() => { const { G } = window.__fc; const s = G.state; return JSON.stringify({ room: s.actors.hero.pos.room, busy: G.heroBusy, left: s.phaseLeft, dlg: (document.querySelector('.dlg-screen')?.textContent || '').slice(0, 60), toast: [...document.querySelectorAll('.toast')].map((x) => x.textContent).join('|') }); }));
    return '';
  };

  // 1. 夜のリビング
  await boot(); await reset(false);
  const L = ['npc_02_kanzaki', 'npc_09_asahina', 'npc_11_kisaragi'];
  await circle('dining', ['sofa_1_1', 'sofa_1_2', 'sofa_1_3'], L, false);
  const infos0 = await page.evaluate(() => Object.keys(window.__fc.G.state.infos).length);
  const t1 = await waitChoose(20000, /夜のリビング/);
  check('夜のリビング：輪に近づくと声がかかる', /夜のリビング/.test(t1) && /部屋着のまま話し込んでいる/.test(t1), t1.slice(0, 60));
  await shot('night_lounge_invite');
  await tap('輪に加わる');
  let night = new Set();
  for (let i = 0; i < 8; i++) { (await busts()).forEach((b) => night.add(b)); if (await page.locator('.choose-dlg').count()) break; if (i === 1) await shot('night_lounge_talk'); await box(); await W(300); }
  check('夜のリビング：話している人は部屋着の立ち絵', [...night].some((b) => /portrait_night_/.test(b)), [...night].join(','));
  const t1b = await waitChoose(6000, /何と言おう/);
  check('夜のリビング：返事を選べる', /何と言おう/.test(t1b), t1b.slice(0, 50));
  await shot('night_lounge_choice');
  await drive([]);
  const lo = await page.evaluate(() => { const s = window.__fc.G.state; return { n: Object.keys(s.infos).length, done: !!s.flags['circle:lounge:2'] }; });
  check('夜のリビング：聞いた話が手帳の情報に残る・その夜はもう出ない', lo.n > infos0 && lo.done, JSON.stringify(lo));

  // 2. 遊戯室のハイ＆ロー
  await boot(); await reset(false);
  const C = ['npc_06_kiryu', 'npc_10_kujo', 'npc_08_dojima'];
  // ナイト・ブラフ（22:00〜22:50 の遊戯室の大きな出来事）は済んだことにする。同じ時間・部屋ではそちらが先
  await page.evaluate(() => { window.__fc.G.state.flags['night:bluff'] = 1; });
  await circle('game_room', ['GL1', 'GL2', 'GR1'], C, false);
  const p0 = await page.evaluate((ids) => { const s = window.__fc.G.state; s.actors.hero.pieces = 3; ids.forEach((id) => { s.actors[id].pieces = 3; }); return 12; }, C);
  const t2 = await waitChoose(20000, /夜の遊び/);
  check('夜の遊び：遊戯室でハイ＆ローに誘われる', /夜の遊び/.test(t2) && /総取り/.test(t2), t2.slice(0, 60));
  await shot('night_cards_invite');
  await tap('1メダル賭ける');
  let sawCard = false;
  for (let i = 0; i < 40; i++) {
    const tt = await title();
    if (/ハイ＆ロー 1\/3/.test(tt) && !sawCard) { sawCard = true; await shot('night_cards_turn'); }
    if (/ハイ＆ロー \d\/3/.test(tt)) { await tap(i % 2 ? '上' : '下'); continue; }
    if (!(await box())) { if (!(await page.locator('.choose-dlg').count())) break; }
    await W(260);
  }
  check('夜の遊び：札を大きく見せて上・下を選べる', sawCard);
  const p1 = await page.evaluate((ids) => { const s = window.__fc.G.state; return { sum: s.actors.hero.pieces + ids.reduce((x, id) => x + s.actors[id].pieces, 0), hero: s.actors.hero.pieces, done: !!s.flags['circle:cards:2'] }; }, C);
  check('夜の遊び：ピースは卓の中で動くだけ（合計そのまま）', p1.sum === p0 && p1.done, JSON.stringify(p1));

  // 3. 消灯前の個室の訪問
  await boot(); await reset(false);
  const V = 'npc_03_kurose';
  const vb = new Set();
  await page.evaluate((id) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    s.actors[id].busyUntil = 0;
    s.actors[id].rel.hero = { ...(s.actors[id].rel.hero || {}), like: 60, trust: 75, wary: 10, hostility: 0 };
    const d = rooms.living_hallway.doors.find((x) => x.to === s.rooms[id]);
    sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]);
    G.interact({ kind: 'door', door: d });
  }, V);
  const t3b = await waitChoose(25000, /何を話そう/);
  (await busts()).forEach((b) => vb.add(b));
  check('消灯前の訪問：部屋着の相手と軽い話を選べる', /何を話そう/.test(t3b), t3b.slice(0, 60));
  await shot('night_visit');
  await drive(['他愛ない話'], (bs) => bs.forEach((b) => vb.add(b)));
  check('消灯前の訪問：相手は部屋着の立ち絵', [...vb].some((b) => b.startsWith(`${V}/portrait_night_`)), [...vb].join(','));
  check('消灯前の訪問：その夜は 1 回', await page.evaluate((id) => !!window.__fc.G.state.flags[`circle:visit:${id}:2`], V));

  // 4. 奈落棟の夜
  await boot(); await reset(true);
  const P = ['npc_04_mido', 'npc_07_tachibana', 'npc_10_kujo'];
  await circle('prison_cells', ['dining_upper_3', 'dining_upper_4', 'dining_lower_3'], P, true);
  const t4 = await waitChoose(20000, /奈落棟の夜/);
  check('奈落棟の夜：共同牢の食卓の輪に声がかかる', /奈落棟の夜/.test(t4), t4.slice(0, 60));
  await shot('night_prison');
  await tap('輪に加わる');
  await drive(['全員で勝とう', 'うまい物', '一勝負する']);
  const un = await page.evaluate(() => window.__fc.G.state.wing?.unity);
  check('奈落棟の夜：話に加わると団結が上がる', un > 40, String(un));

  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
