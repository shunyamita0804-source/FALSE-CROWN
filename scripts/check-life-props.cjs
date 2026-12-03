// 生活棟の小物と食事（個人用 2、2026-12-01）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - リビングの食卓・配膳台：朝食 8:30／食べ終わった皿 9:30／ふだん 10:30／夕食 20:30 で絵が替わる
// - 低いテーブル・書斎の机の上の小物、奥の壁の額絵、右の飾り棚と鉢植え、トイレ前室・シャワー前室の家具が描かれ、家具の所は歩けない
// npm run build の後、sh scripts/with-preview.sh node scripts/check-life-props.cjs [写真の保存先]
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
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway');
  });
  // その時刻にする（自由行動の時間帯の残りから逆算。1 分＝1000ms）
  const setClock = (phase, from, to, min) => page.evaluate(([phase, from, to, min]) => { const s = window.__fc.G.state; s.phase = phase; s.phaseLeft = (to - min) * 1000; }, [phase, from, to, min]);
  const texOf = (prefix) => page.evaluate((prefix) => window.__fc.field().children.list.filter((o) => o.type === 'Image' && o.visible && o.texture.key.startsWith(prefix)).map((o) => o.texture.key), prefix);
  const go = async (room, tile) => { await page.evaluate(([room, tile]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', room, tile); }, [room, tile]); await page.waitForTimeout(1300); };
  await go('dining', { x: 18, y: 12 });
  for (const [phase, from, to, min, want, cnt, label] of [
    ['morning', 360, 720, 510, 'breakfast', 'breakfast', '朝食 8:30'], ['morning', 360, 720, 570, 'used', 'empty_tall', '食べ終わった皿 9:30'],
    ['morning', 360, 720, 630, 'dining_table', 'empty_tall', 'ふだん 10:30'], ['night', 1140, 1320, 1230, 'dinner', 'dinner', '夕食 20:30']]) {
    await setClock(phase, from, to, min); await page.waitForTimeout(500);
    const t = (await texOf('asset:props/')).filter((k) => /dining_table|serving_counter/.test(k));
    const table = t.find((k) => k.includes('dining_table')); const counter = t.find((k) => k.includes('serving_counter'));
    // 食卓は 8 人掛けで上に何も置かない（2026-12-03 本人）。どの時間も何も無い天板の絵
    check(`食卓：${label}`, table && table.endsWith('dining_table8_bare'), table);
    check(`配膳台：${label}`, counter && counter.endsWith(cnt), counter);
    await shot(`dining_${want}`);
  }
  await setClock('morning', 360, 720, 630);
  const liv = await texOf('asset:props/lifeprops/');
  for (const k of ['living_coffee_table_tea', 'living_coffee_table_chess', 'painting_landscape', 'painting_still_life', 'display_cabinet', 'plant_large_01'])
    check(`リビング：${k}`, liv.some((x) => x.endsWith(k)));
  const blocked = await page.evaluate(() => { const { G, sim } = window.__fc; return [[48, 6], [49, 6], [52, 6]].map(([x, y]) => sim.collisionOf ? null : null); });
  await go('dining', { x: 50, y: 9 }); await shot('dining_right');
  await go('talk_room', null); check('談話室：低いテーブルに紅茶とトランプ', (await texOf('asset:props/lifeprops/')).some((x) => x.endsWith('talk_coffee_table_tea'))); await shot('talk_room');
  await go('study', null); check('書斎：机の上の小物', (await texOf('asset:props/lifeprops/')).some((x) => x.endsWith('study_desk_rear_items'))); await shot('study');
  for (const room of ['toilet_vestibule', 'shower_vestibule']) {
    await go(room, { x: 10, y: 8 });
    const d = await texOf('asset:props/lifeprops/');
    check(`${room}：長椅子・マット 2 枚`, d.filter((x) => x.endsWith('bench_2seat')).length === 1 && d.filter((x) => x.endsWith('doormat')).length === 2, d.join(','));
    const walk = await page.evaluate((room) => { const r = window.__fc.rooms[room]; return [[9, 5], [17, 5], [6, 6], [12, 6], [7, 5], [12, 5]].map(([x, y]) => !r.walkable || r.walkable[y]?.[x]); }, room);
    await shot(room);
  }
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
