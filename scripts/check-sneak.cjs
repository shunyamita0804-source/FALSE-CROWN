// 夜の抜け出し（歩く版、2026-12-02）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 消灯後、廊下からリビングへの扉 → 決まりの説明 → 誘う → 暗いリビングへ入る（見回りロボット・カメラの光・行き先の印）
// - 行き先（冷蔵庫）に着くと手に入る。カメラの正面に立ち続けると見つかって、ピース 1 枚の罰で部屋へ戻される
// - ロザリーが一緒なら 1 回だけ足止め。廊下へ戻ると終わり
// npm run build の後、sh scripts/with-preview.sh node scripts/check-sneak.cjs [写真の保存先]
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
  const reset = (day) => page.evaluate((day) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = day; s.phase = 'curfew'; s.phaseLeft = 1e9; delete s.sneak;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 0 }; if (a.id !== 'hero') { a.alive = true; a.house = null; } }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeHome(s, id); s.friend[id] = 60; }
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
    s.actors.hero.pieces = 5;
    const d = window.__fc.rooms.living_hallway.doors.find((x) => x.to === 'dining');
    sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]);
    G.interact({ kind: 'door', door: d });
  }, day);
  const st = () => page.evaluate(() => { const { G, field } = window.__fc; const s = G.state; return { room: s.actors.hero.pos.room, x: s.actors.hero.pos.x, y: s.actors.hero.pos.y, sneak: s.sneak ? { found: s.sneak.found, buddy: s.sneak.buddy, t: s.sneak.t } : null, fx: field().sneakFxOn(), probe: field().sneakProbe(), pieces: s.actors.hero.pieces, bag: s.life.bag.length, flag: !!s.flags[`sneak:${s.day}`], night: s.life.nightDay, day: s.day }; });
  const putHero = (x, y) => page.evaluate(([x, y]) => { const s = window.__fc.G.state; const h = s.actors.hero; h.step = undefined; h.path = []; h.pos.x = x; h.pos.y = y; }, [x, y]);
  // ロボットの正面 2 マス先（歩ける床を探す）に立つ
  const standInFront = () => page.evaluate(() => {
    const { G, field } = window.__fc; const s = G.state; const p = field().sneakProbe(); if (!p) return false;
    const rad = (p.a * Math.PI) / 180;
    for (const d of [2, 3, 1.5]) {
      const x = Math.round(p.x + Math.cos(rad) * d), y = Math.round(p.y + Math.sin(rad) * d);
      const h = s.actors.hero; h.step = undefined; h.path = []; h.pos.x = x; h.pos.y = y;
      return true;
    }
  });

  // 1. 入る前の説明と、誘う人
  await reset(4);
  await W(700);
  await shot('sneak_01_confirm');
  const t1 = await body();
  check('消灯後、リビングへの扉で、決まりの説明（ロボット・カメラ・家具の陰）', /見回りロボット/.test(t1) && /家具の陰/.test(t1));
  await tap('抜け出す');
  const who = page.getByRole('button', { name: /の扉を叩く/ });
  const nWho = await who.count();
  check('誘える人が出る（ロザリー・クロエ、顔ぶれにいればヘレナ）', nWho >= 2, String(nWho));
  await shot('sneak_02_who');
  await page.getByRole('button', { name: /クロエの扉を叩く/ }).tap(); await W(500);
  const t2 = await body();
  check('クロエはついて来る', /心理/.test(t2));
  await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); });
  await W(400);
  check('クロエが巡回の道筋を読む', /道筋は読めました/.test(await body()));
  await tapStory();
  await W(1500);
  // 部屋の絵と夜の灯りの絵の読み込みを待つ（最初の 1 回は読み込みで少し遅れることがある）
  let a = await st();
  for (let i = 0; i < 10 && !(a.room === 'dining' && a.fx); i++) { await W(500); a = await st(); }
  check('そのまま扉を通って、暗いリビングを自分で歩く（ロボットと印が出る）', a.room === 'dining' && a.fx && a.sneak && a.sneak.buddy === 'npc_05_shiraishi', JSON.stringify(a));
  await W(600);
  await shot('sneak_03_enter');
  const p0 = (await st()).probe;
  await W(1500);
  const p1 = (await st()).probe;
  check('ロボットが巡回している（位置が動く）', p0 && p1 && Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1, JSON.stringify([p0, p1]));

  // 2. 行き先（冷蔵庫）に着く
  await putHero(21, 6);
  await W(900);
  await shot('sneak_04_fridge');
  const t3 = await body();
  check('冷蔵庫の印に着くと、夜食が手に入る', /冷蔵庫/.test(t3), t3.slice(0, 80));
  await tapStory();
  await W(300);
  a = await st();
  check('手に入れた品が持ち物に入り、ロボットが速くなる知らせ', a.bag === 1 && a.sneak.found.length === 1, JSON.stringify(a.sneak));

  // 3. カメラの正面に立ち続けると見つかる
  await putHero(45, 13);
  await W(1200);
  await shot('sneak_05_far');
  let caught = false;
  for (let i = 0; i < 12 && !caught; i++) { await standInFront(); await W(350); if (i === 0) { await W(120); await shot('sneak_06_seen'); } caught = /ピピッ/.test(await body()); }
  check('カメラの正面に立ち続けると見つかる', caught);
  await shot('sneak_07_caught');
  await tapStory();
  await W(1500);
  a = await st();
  check('ピース 1 枚の罰で、自分の部屋へ戻される。その夜はもう出られない', a.pieces === 4 && /^bedroom_/.test(a.room) && a.flag && a.night === a.day && !a.sneak, JSON.stringify(a));
  await tapStory();

  // 4. ロザリーが一緒：1 回だけ足止め
  await reset(5);
  await W(700);
  await tap('抜け出す');
  await page.getByRole('button', { name: /ロザリーの扉を叩く/ }).tap(); await W(500);
  await tapStory();
  await W(1800);
  let saved = false;
  for (let i = 0; i < 14 && !saved; i++) { await standInFront(); await W(350); saved = /ピピッ/.test(await body()); }
  if (saved) { await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); }); await W(400); saved = /ポーズを取った/.test(await body()); }
  await shot('sneak_08_rosalie');
  check('ロザリーがカメラの前でポーズを取って、ロボットを足止めする', saved);
  await tapStory();
  await W(300);
  a = await st();
  check('足止めの間はロボットが止まり、罰は無い', a.probe && a.probe.stun > 0 && a.pieces === 5 && a.room === 'dining', JSON.stringify(a.probe));
  await shot('sneak_09_stun');

  // 5. 廊下へ戻ると終わり
  await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; const d = rooms.dining.doors.find((x) => x.to === 'living_hallway'); const t = (d.tiles && d.tiles[0]) || { x: d.x, y: d.y }; sim.placeIn(s, 'hero', 'dining', t); G.interact({ kind: 'door', door: d }); });
  await W(1800);
  const t5 = await body();
  await shot('sneak_10_back');
  await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); }); await W(400);
  const t5b = await body();
  check('廊下へ戻ると、一緒に来た人の一言と「廊下へ戻った」', /稽古/.test(t5) && /廊下へ戻った/.test(t5b), t5b.slice(-60));
  await tapStory();
  await W(300);
  a = await st();
  check('終わった後は廊下にいて、もうリビングへは入れない', a.room === 'living_hallway' && !a.sneak && a.flag, JSON.stringify(a));
  check('画面のエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
