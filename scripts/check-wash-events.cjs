// シャワー・トイレの出来事（2026-12-05）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// 前室に入ると少しして出来事が起き、選んだ答えで友好度が動く。1 日に シャワー 1・トイレ 1 まで。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wash-events.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const IDS = ['sh_queue', 'sh_lukewarm', 'sh_mirror', 'sh_towel', 'sh_forgot', 'wc_broken', 'wc_paper', 'wc_sink', 'wc_line', 'x_bump', 'x_stuck'];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(450); return true; } return false; };
  const title = () => page.evaluate(() => { const d = [...document.querySelectorAll('.choose-dlg')].pop(); return d ? d.textContent : ''; });
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) await tap(n);

  // day 日目の minute 分に、only の出来事だけが残るようにして、主人公を room へ
  const setup = (o) => page.evaluate(({ day, phase, minute, room, only, friend }) => {
    const { G, sim } = window.__fc; const s = G.state;
    const end = phase === 'night' ? 1440 : 12 * 60;
    s.day = day; s.phase = phase; s.phaseLeft = (end - minute) * 1000; delete s.sneak;
    for (const k of Object.keys(s.flags)) if (/^(sneak|night|big:|circle:|wash|x_|sh:|wc)/.test(k)) delete s.flags[k];
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.talkCd = { hero: 0 }; a.alive = true; a.house = 'living'; a.busyUntil = s.simTime + 1e9; }
    s.actors.hero.busyUntil = 0;
    if (s.life) { s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} }; s.life.scenes.staged = { day, done: true, key: 'x', id: 'x', a: 'npc_02_kanzaki', b: 'npc_03_kurose', wing: 'living', room: 'talk_room' }; }
    // 出来事を 1 つに絞る：ほかは見た回数を多く
    for (const id of ['sh_queue', 'sh_lukewarm', 'sh_mirror', 'sh_towel', 'sh_forgot', 'wc_broken', 'wc_paper', 'wc_sink', 'wc_line', 'x_bump', 'x_stuck']) s.flags[`washSeen:${id}`] = id === only ? 0 : 9;
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { s.flags[`bathed:${day}:${id}`] = 1; s.flags[`sh:${day}:${id}`] = 1; s.flags[`shp:${day}:${id}`] = 1; sim.placeHome(s, id); if (friend != null) s.friend[id] = friend; }
    // 主人公もその夜シャワーを浴びた（ぬるいお湯は浴びて前室へ出てきた時だけ。2026-12-10）
    s.flags[`bathed:${day}:hero`] = 1;
    sim.placeIn(s, 'hero', room);
  }, o);
  const before = () => page.evaluate(() => ({ ...window.__fc.G.state.friend }));
  // 物語を進め、選択肢は picks の順に（ラベルの一部で）選ぶ。出た台詞を集める
  const drive = async (picks) => {
    const said = [];
    for (let i = 0; i < 80; i++) {
      const b = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const n = b.querySelector('.dlg-name')?.textContent || ''; const t = b.querySelector('.dlg-text')?.textContent || ''; return { n, t }; });
      if (b) { await W(500); const b2 = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const r = { n: b.querySelector('.dlg-name')?.textContent || '', t: b.querySelector('.dlg-text')?.textContent || '' }; b.click(); return r; }); if (b2) said.push(`${b2.n}：${b2.t}`); await W(200); continue; }
      const c = page.locator('.choose-dlg .choices button');
      if (await c.count()) {
        const want = picks.shift();
        if (want) { const x = page.locator('.choose-dlg .choices button', { hasText: want }); if (await x.count()) { await x.first().tap(); await W(420); continue; } }
        await c.first().tap(); await W(420); continue;
      }
      await W(300);
      if (!(await page.locator('.dlg-screen .dlg-box, .choose-dlg').count())) break;
    }
    return said;
  };
  const waitTitle = async (ms) => { for (let t = 0; t < ms; t += 250) { if (await page.locator('.dlg-screen .dlg-box, .choose-dlg').count()) return true; await W(250); } return false; };
  const cases = [
    { name: 'シャワーの順番待ち（DAY2 20:40、譲る）', o: { day: 2, phase: 'night', minute: 20 * 60 + 40, room: 'shower_male', only: 'sh_queue', friend: 45 }, picks: ['譲'], title: 'シャワーの順番待ち' },
    { name: '最後のタオル（DAY1 20:40）', o: { day: 1, phase: 'night', minute: 20 * 60 + 40, room: 'shower_male', only: 'sh_towel' }, picks: [], title: '最後のタオル' },
    { name: '湯上がりの鉢合わせ（DAY2 21:30）', o: { day: 2, phase: 'night', minute: 21 * 60 + 30, room: 'shower_vestibule', only: 'x_bump', friend: 30 }, picks: [], title: '湯上がりの鉢合わせ' },
    { name: '朝の鏡の取り合い（DAY2 7:10）', o: { day: 2, phase: 'morning', minute: 7 * 60 + 10, room: 'shower_vestibule', only: 'sh_mirror' }, picks: ['交代'], title: '朝の鏡の取り合い' },
    { name: '壊れたトイレ（DAY2 22:00、直す）', o: { day: 2, phase: 'night', minute: 22 * 60, room: 'toilet_male', only: 'wc_broken' }, picks: ['直'], title: '壊れたトイレ' },
    { name: '紙がない（DAY3 22:00）', o: { day: 3, phase: 'night', minute: 22 * 60, room: 'toilet_male', only: 'wc_paper', friend: 10 }, picks: [], title: '紙がない', cubicle: true },
    { name: '出られない（友好度 50、中に入る）', o: { day: 3, phase: 'night', minute: 22 * 60, room: 'toilet_vestibule', only: 'x_stuck', friend: 50 }, picks: ['入', '入'], title: '出られない' },
    { name: '出られない（友好度 5、入れてもらえない→呼ぶ）', o: { day: 4, phase: 'night', minute: 22 * 60, room: 'toilet_vestibule', only: 'x_stuck', friend: 5 }, picks: ['入', '呼'], title: '出られない' },
  ];
  for (const c of cases) {
    await setup(c.o);
    const f0 = await before();
    const appeared = await waitTitle(9000);
    let firstTitle = '';
    const said = [];
    // 選択肢が出るまで語りを進める
    for (let i = 0; i < 30; i++) {
      firstTitle = await title(); if (firstTitle) break;
      const r = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const x = `${b.querySelector('.dlg-name')?.textContent || ''}：${b.querySelector('.dlg-text')?.textContent || ''}`; return x; });
      await W(450);
      const r2 = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const x = `${b.querySelector('.dlg-name')?.textContent || ''}：${b.querySelector('.dlg-text')?.textContent || ''}`; b.click(); return x; });
      if (r2) said.push(r2);
      await W(250);
    }
    await shot(`${c.o.only}_q`);
    // 紙がない人は男性トイレの個室の中（前室・床に立っていない。2026-12-06）
    if (c.cubicle) {
      const cub = await page.evaluate(() => { const s = window.__fc.G.state; return Object.entries(s.toilets || {}).map(([k, u]) => `${k}=${u.who}:${u.phase}`); });
      check('紙がない人は個室の中から（男性トイレ）', cub.some((x) => x.startsWith('toilet_male:') && x.endsWith(':use')), cub.join(', '));
    }
    const rest = await drive([...c.picks]);
    const st = await page.evaluate((only) => { const { G } = window.__fc; const s = G.state; return { seen: s.flags[`washSeen:${only}`], done: Object.keys(s.flags).filter((k) => /^wash:(shower|toilet):/.test(k)), friend: { ...s.friend }, busy: G.heroBusy }; }, c.o.only);
    const moved = Object.keys(st.friend).filter((k) => st.friend[k] !== f0[k]).map((k) => `${k.slice(7)} ${f0[k]}→${st.friend[k]}`);
    check(c.name, appeared && firstTitle.includes(c.title) && st.seen === 1 && st.done.length === 1 && !st.busy, `友好度 ${moved.join(', ') || '変化なし'}`);
    for (const l of [...said, ...rest]) console.log('    ' + l.replace(/\s+/g, ' ').slice(0, 110));
  }
  // 同じ日にもう一度入っても起きない
  await page.evaluate(() => { const { sim, G } = window.__fc; sim.placeHome(G.state, 'hero'); });
  await W(300);
  await page.evaluate(() => { const { sim, G } = window.__fc; sim.placeIn(G.state, 'hero', 'toilet_vestibule'); });
  check('同じ日の 2 回目は起きない', !(await waitTitle(4000)));
  check('画面のエラーなし', errs.length === 0, errs.join(' | ').slice(0, 300));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
