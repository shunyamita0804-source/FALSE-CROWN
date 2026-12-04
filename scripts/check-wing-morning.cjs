// 監獄棟の朝の「そろい札」と、合流タイムの監獄組（2026-12-04、core/wingMorning.ts）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 監獄棟の翌朝 9:00、共同牢にいると言い出し役に誘われる → 参加 → お題 3 つ（案・一言・紙に書く・せーの）→ 団結が動く（数値は出ない）
// - 合流タイム：団結が強い監獄組が言い出し役のそばに集まり、合図を見せ合う。仲のいい監獄組の人が「いちばん警戒されている人」を知らせに来る
// - 合流タイム：団結が弱いと一人が離れる
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wing-morning.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/soroe_${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const tapStory = async (max = 20) => { for (let i = 0; i < max; i++) { const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(250); } };
  const body = () => page.locator('body').textContent();
  const P = ['npc_04_mido', 'npc_09_asahina'];

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(2000);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate((P) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 2; s.phase = 'morning'; s.phaseLeft = (12 * 60 - 9 * 60) * 1000;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; if (a.id !== 'hero') { a.alive = true; a.house = 'living'; } }
    for (const id of P) s.actors[id].house = 'prison';
    s.actors.hero.house = 'prison';
    for (const id of Object.keys(s.actors)) if (id !== 'hero' && !P.includes(id)) sim.placeIn(s, id, 'dining');
    P.forEach((id, i) => sim.placeIn(s, id, 'prison_cells', { x: 18 + i * 2, y: 12 }));
    s.wing = { day: 1, members: ['hero', ...P], unity: 30, rivalry: { npc_04_mido: 40, npc_09_asahina: 20 }, slots: ['1:house', '1:night', '1:morning'], seen: [], log: [] };
    s.life = s.life || { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
    s.life.scenes = { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {}, staged: { day: 2, key: 'x', id: 'x', a: P[0], b: P[1], wing: 'prison', room: 'prison_cells', done: true } };
    s.seen.push('wake@2');
    sim.placeIn(s, 'hero', 'prison_cells', { x: 16, y: 13 });
  }, P);
  await W(4500);
  const t1 = await body();
  await shot('01_invite');
  check('翌朝 9:00、共同牢にいると言い出し役に誘われる', /紙袋を細く裂いて/.test(t1), t1.slice(0, 160));
  await tapStory();
  await W(300);
  const t2 = await body();
  await shot('02_join');
  check('参加するか選べる（数値は出ない）', /参加する/.test(t2) && /今朝はやめておく/.test(t2) && !/団結|対抗心/.test(t2));
  const u0 = await page.evaluate(() => window.__fc.G.state.wing.unity);
  await page.getByRole('button', { name: '参加する', exact: true }).tap(); await W(900);
  check('そろい札の画面が開く', await page.locator('.sr-ov').count() === 1);
  const seats = await page.locator('.sr-seat').count();
  check('席は遊ぶ人の数（言い出し役・仲間・主人公）', seats === 3, String(seats));
  await shot('03_board');
  // 進める：一言の窓は押して次へ、主人公の番はボタン（1 問目は言い出し役の案に乗る、2 問目は別の案を言う、3 問目は黙る）
  let pads = 0, said = 0, flips = 0, padOk = true;
  const bad = [];
  for (let i = 0; i < 160 && (await page.locator('.sr-ov').count()); i++) {
    const padOn = await page.locator('.sr-pad.on').count();
    if (padOn) {
      pads++;
      const title = await page.locator('.sr-pad-title').textContent();
      if (pads === 1 || pads === 3) bad.push(...await offscreen(page, '.sr-pad, .sr-table, .sr-q, .sr-opts'));
      if (pads === 1) await shot('04_say');
      if (pads === 2) await shot('05_write');
      const btns = page.locator('.sr-pad.on .sr-btn');
      const n = await btns.count();
      if (/何と言う/.test(title)) {
        const k = pads <= 2 ? 0 : pads <= 4 ? 1 : n - 1;
        await btns.nth(Math.min(k, n - 1)).tap();
        said++;
      } else {
        padOk = padOk && n >= 3;
        await btns.first().tap();
      }
      await W(400);
      continue;
    }
    const f = await page.locator('.sr-card.flip').count();
    if (f && !flips) await shot('06_reveal');
    if (f) flips = Math.max(flips, f);
    await page.evaluate(() => { const c = document.querySelector('.sr-cap.on'); if (c) c.click(); });
    await W(350);
  }
  check('主人公の番が 3 問×2 回（何と言う・紙に書く）', pads === 6 && said === 3 && padOk, `${pads} ${said}`);
  check('せーので全員の紙がめくれる', flips === 3, String(flips));
  check('画面の外にはみ出さない', bad.length === 0, bad.join(' / '));
  await W(600);
  await shot('07_after');
  const after = await page.evaluate(() => { const w = window.__fc.G.state.wing; return { u: w.unity, so: w.soroe }; });
  check('終わると結果が残り、団結が動く（数値は画面に出ない）', after.so && after.so.day === 2 && after.so.heroIn && after.so.members.includes('hero') && typeof after.u === 'number', JSON.stringify(after));
  const t3 = await body();
  check('数値は出ない', !/団結|対抗心/.test(t3));

  // 合流タイム（主人公は生活棟）：監獄組が円陣・合図を見せ合う・仲のいい人が知らせに来る
  await page.evaluate((P) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.phase = 'gather'; s.actors.hero.house = 'living';
    s.wing.unity = 70;
    s.wing.soroe = { day: 2, matched: 3, leader: 'npc_04_mido', members: P, heroIn: false, target: 'npc_02_kanzaki', sign: 'sleeve' };
    s.friend = s.friend || {}; s.friend.npc_09_asahina = 70; s.friend.npc_04_mido = 10;
    sim.placeIn(s, 'hero', 'main_arena', { x: 9, y: 12 });
    sim.placeIn(s, 'npc_04_mido', 'main_arena', { x: 20, y: 12 });
    sim.placeIn(s, 'npc_09_asahina', 'main_arena', { x: 16, y: 10 });
    sim.placeIn(s, 'npc_02_kanzaki', 'main_arena', { x: 6, y: 9 });
    void window.__fc.life.runMerge();
  }, P);
  // 一言ずつ出るので、出るまで待ってから次へ
  const until = async (re, ms = 6000) => { for (let t = 0; t < ms; t += 200) { const x = await body(); if (re.test(x)) return x; await W(200); } return await body(); };
  const t4 = await until(/肩を寄せ合っている/);
  await shot('08_huddle');
  const near = await page.evaluate(() => { const s = window.__fc.G.state; const a = s.actors.npc_04_mido.pos, b = s.actors.npc_09_asahina.pos; return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); });
  check('団結の強い監獄組は、言い出し役のそばに集まる', near <= 3, String(near));
  check('監獄組が肩を寄せ合う場面', /肩を寄せ合っている/.test(t4), t4.slice(0, 120));
  await tapStory(1); await W(300);
  await tapStory(1);
  const t5 = await until(/右の袖をまくった/);
  await shot('09_sign');
  check('朝にそろえた合図を見せ合う', /右の袖をまくった/.test(t5), t5.slice(0, 120));
  await tapStory(1);
  const t6 = await until(/こっそり/);
  await shot('10_warn');
  check('仲のいい監獄組の人が、いちばん警戒されている人をこっそり知らせに来る', /こっそり/.test(t6) && /レオン/.test(t6), t6.slice(0, 160));
  await tapStory(); await W(300);
  await page.getByRole('button', { name: '準備できた', exact: true }).first().tap().catch(() => {}); await W(500);
  await tapStory(); await W(500);

  // 合流タイム（主人公は監獄棟）：団結が弱いと一人が離れる
  await page.evaluate((P) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.phase = 'gather'; s.actors.hero.house = 'prison'; G.merge = false;
    s.wing.unity = 20; s.wing.soroe = { day: 2, matched: 0, leader: 'npc_04_mido', members: [...P, 'hero'], heroIn: true, odd: 'npc_09_asahina' };
    sim.placeIn(s, 'hero', 'main_arena', { x: 9, y: 12 });
    sim.placeIn(s, 'npc_04_mido', 'main_arena', { x: 14, y: 10 });
    sim.placeIn(s, 'npc_09_asahina', 'main_arena', { x: 15, y: 10 });
    void window.__fc.life.runMerge();
  }, P);
  const t7 = await until(/一人で壁ぎわへ離れていった/);
  await shot('11_split');
  check('団結が弱いと、一人が壁ぎわへ離れていく', /一人で壁ぎわへ離れていった/.test(t7) && /エミリー/.test(t7), t7.slice(0, 120));
  await tapStory(); await W(300);
  await page.getByRole('button', { name: '準備できた', exact: true }).first().tap().catch(() => {}); await W(500);
  await tapStory();

  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
