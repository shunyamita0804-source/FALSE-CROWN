// 監獄棟の団結の出来事と、翌日の対抗心の一言（2026-12-02、core/wing.ts）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 監獄棟の夜、共同牢にいると出来事が始まる → 主人公の一言を選ぶ → 団結・対抗心が動く（画面には数値を出さない）
// - 翌朝、生活棟の主人公が監獄棟の人に近づくと、頭の上に生活棟への一言
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wing.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/wing_${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const tapStory = async (max = 20) => { for (let i = 0; i < max; i++) { const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(250); } };
  const body = () => page.locator('body').textContent();
  const P = ['npc_04_mido', 'npc_09_asahina', 'npc_12_kuze'];

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '遊戯室', exact: true }).tap(); await W(2000);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate((P) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    s.day = 2; s.phase = 'night';
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; if (a.id !== 'hero') { a.alive = true; a.house = 'living'; } }
    for (const id of P) s.actors[id].house = 'prison';
    s.actors.hero.house = 'prison';
    for (const id of Object.keys(s.actors)) if (id !== 'hero' && !P.includes(id)) sim.placeIn(s, id, 'dining');
    P.forEach((id, i) => sim.placeIn(s, id, 'prison_cells', { x: 18 + i * 2, y: 12 }));
    s.wing = { day: 2, members: ['hero', ...P], unity: 25, rivalry: { npc_04_mido: 40, npc_09_asahina: 20, npc_12_kuze: 18 }, slots: [], seen: ['wing_bread', 'wing_blanket'], log: [] };
    // 同じ夜の 2 人の出来事（app/lifeScenes.ts）は済ませておく（こちらの確認と重ならないように）
    s.life = s.life || { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
    s.life.scenes = { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {}, staged: { day: 2, key: 'x', id: 'x', a: P[0], b: P[1], wing: 'prison', room: 'prison_cells', done: true } };
    sim.placeIn(s, 'hero', 'prison_cells', { x: 16, y: 13 });
  }, P);
  await W(4500);
  const t1 = await body();
  await shot('01_story');
  // 出来事の場面絵（人物担当の納品 2026-12-02）が会話の窓の後ろに出る
  const cgBg = await page.evaluate(() => { const c = document.querySelector('.cg-back'); return c ? getComputedStyle(c).backgroundImage : ''; });
  check('出来事の場面絵が会話の後ろに出る', /cg\/wing\/wing_/.test(cgBg), cgBg.slice(-60));
  check('監獄棟の夜、共同牢にいると出来事（消灯前の作戦）が始まる', /格子のそばに、自然と全員が集まっていた/.test(t1), t1.slice(0, 160));
  await tapStory();
  await W(300);
  await shot('02_choice');
  const t2 = await body();
  check('主人公の一言を 3 つから選ぶ（数値は出ない）', /ここの全員で組もう/.test(t2) && /向こうの誰と組めるか/.test(t2) && /聞き役に回る/.test(t2) && !/団結|対抗心/.test(t2), t2.slice(0, 200));
  const before = await page.evaluate(() => { const s = window.__fc.G.state; return { u: s.wing.unity, r: s.wing.rivalry.npc_04_mido }; });
  await page.getByRole('button', { name: /ここの全員で組もう/ }).first().tap(); await W(600);
  await shot('03_after');
  await tapStory(); await W(300);
  check('出来事が終わると場面絵は消える', !(await page.locator('.cg-back').count()));
  const after = await page.evaluate(() => { const s = window.__fc.G.state; return { u: s.wing.unity, r: s.wing.rivalry.npc_04_mido, slots: s.wing.slots, seen: s.wing.seen }; });
  check('選ぶと団結と対抗心が上がり、その夜の出来事は済む', after.u > before.u && after.r > before.r && after.slots.includes('2:night') && after.seen.includes('wing_plan'), JSON.stringify({ before, after }));

  // 翌日の集合：主人公は生活棟、監獄棟の人に近づくと一言
  await page.evaluate((P) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 3; s.phase = 'gather'; s.actors.hero.house = 'living'; s.actors.npc_04_mido.bubble = undefined;
    s.wing.slots.push('2:morning');
    s.wing.rivalry.npc_04_mido = 80;
    for (const id of Object.keys(s.friend)) s.friend[id] = 20;
    sim.placeIn(s, 'npc_04_mido', 'main_arena', { x: 20, y: 12 });
    sim.placeIn(s, 'hero', 'main_arena', { x: 22, y: 12 });
  }, P);
  await W(1500);
  const b = await page.evaluate(() => window.__fc.G.state.actors.npc_04_mido.bubble?.text ?? null);
  await shot('04_bubble');
  check('翌日の集合で、監獄棟の人に近づくと生活棟への一言が頭の上に出る', b && /寝台/.test(b), String(b));
  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
