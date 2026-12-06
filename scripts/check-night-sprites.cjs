// 部屋着の歩く小さい絵（2026-12-06 納品、characters/<人>/night_<a-c>/）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 昼は昼の服の絵、夜にシャワーを浴びた人（bathed）と消灯後の全員は、立ち絵と同じ夜の服の歩く絵になる
// - 廊下に並べた立ち姿・歩き、食卓の着席を写す
// npm run build の後、sh scripts/with-preview.sh node scripts/check-night-sprites.cjs [写真の保存先]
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
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(1500);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const line = (phase, bathed, day = 2) => page.evaluate(([phase, bathed, day]) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = day; s.phase = phase; s.phaseLeft = 1e9; s.match = undefined; delete s.sneak;
    for (const k of Object.keys(s.flags)) if (/^(bathed:|sneak|night|big:)/.test(k)) delete s.flags[k];
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; a.alive = true; a.house = 'living'; }
    sim.standAll(s);
    const ids = Object.keys(s.actors).filter((id) => id !== 'hero');
    for (const id of bathed) s.flags[`bathed:${day}:${id}`] = 1;
    sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 9 });
    ids.forEach((id, i) => { sim.placeIn(s, id, 'living_hallway', { x: 2 + i * 1.5 | 0, y: 7 + (i % 2) }); s.actors[id].pos.dir = 'down'; });
    return ids;
  }, [phase, bathed, day]);
  const keys = () => page.evaluate(() => Object.fromEntries([...window.__fc.G.field.children.list].filter((o) => o.type === 'Sprite' && o.visible && /^(char|stand|sit|sitd):npc_/.test(o.texture.key)).map((o) => [o.texture.key.split(':')[1].split('/')[0], o.texture.key.split(':')[1]])));
  // 昼：全員昼の服
  const ids = await line('free', []); await W(1500);
  let k = await keys();
  check('昼は全員昼の服の絵', ids.every((id) => k[id] === id), JSON.stringify(k));
  // 夜：シャワーを浴びた 3 人だけ部屋着
  const bathed = ['npc_03_kurose', 'npc_05_shiraishi', 'npc_02_kanzaki'];
  await line('night', bathed); await W(3000);
  k = await keys();
  check('夜は浴びた人だけ部屋着の絵', ids.every((id) => (bathed.includes(id) ? /\/night_[a-c]$/.test(k[id] || '') : k[id] === id)), JSON.stringify(k));
  // 消灯後：全員部屋着
  await line('curfew', []); await W(3500);
  k = await keys();
  check('消灯後は全員部屋着の絵', ids.every((id) => /\/night_[a-c]$/.test(k[id] || '')), JSON.stringify(k));
  if (out) await page.screenshot({ path: `${out}/night_hallway_stand.png` });
  // 歩き：全員を右へ 1 歩ずつ歩かせて写す
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; for (const [id, a] of Object.entries(s.actors)) if (id !== 'hero') { a.busyUntil = 0; sim.setPathTo(s, a, Math.min(30, a.pos.x + 6), a.pos.y); } });
  await W(450);
  if (out) await page.screenshot({ path: `${out}/night_hallway_walk.png` });
  // 食卓（消灯後のまま座らせる）
  const dine = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors).filter((id) => id !== 'hero');
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; }
    const seats = ['dining_N1', 'dining_N2', 'dining_N4', 'dining_N5', 'dining_S1', 'dining_S2', 'dining_S4', 'dining_S5'];
    sim.placeIn(s, 'hero', 'dining', { x: 8, y: 12 });
    const used = [];
    seats.forEach((q, i) => { const id = ids[i]; if (!id) return; sim.placeIn(s, id, 'dining'); if (sim.seatActor(s, id, 'dining', q)) used.push(id); });
    // 座れなかった人は食卓の外へ（写真に立った人が混ざらないように）
    ids.filter((id) => !used.includes(id)).forEach((id) => sim.placeIn(s, id, 'living_hallway', { x: 3, y: 7 }));
    const q0 = sim.furnitureOf('dining').seats.find((q) => q.id === 'dining_N2');
    G.camFocus = { x: q0.hip[0] / 64 + 1.5, y: q0.hip[1] / 64 + 1.5 };
    return used;
  });
  await W(3000);
  k = await keys();
  check('食卓の着席も部屋着の絵', dine.length >= 6 && dine.every((id) => /\/night_[a-c]$/.test(k[id] || '')), JSON.stringify(k));
  if (out) await page.screenshot({ path: `${out}/night_dining.png` });
  // 次の夜（2026-12-06）：前の夜の部屋着の絵は手放し、今夜の分だけを持つ（夜を重ねても GPU のメモリが増え続けない）
  const nightTex = () => page.evaluate(() => Object.keys(window.__fc.field().textures.list).filter((k) => /^char:.+\/night_[a-c]$/.test(k)).map((k) => k.slice(5)).sort());
  const before = await nightTex();
  await line('curfew', [], 3); await W(3500);
  k = await keys();
  const after = await nightTex();
  const shown = Object.values(k).filter((f) => /\/night_/.test(f));
  check('次の夜も全員その夜の部屋着の絵', ids.every((id) => /\/night_[a-c]$/.test(k[id] || '')), JSON.stringify(k));
  check('前の夜の部屋着の絵は手放し、持っているのは今夜の分だけ', after.length <= ids.length && after.every((f) => shown.includes(f)) && before.some((f) => !after.includes(f)), `前 ${before.length} 枚 → 今 ${after.length} 枚`);
  if (out) await page.screenshot({ path: `${out}/night_next.png` });
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
