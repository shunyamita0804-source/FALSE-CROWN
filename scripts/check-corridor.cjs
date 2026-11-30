// 個室廊下 v1（建物担当、2026-11-30、docs/corridor.md）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 背景 1 枚と、12 室の扉・家具・照明の層
// - 12 室それぞれ：扉の前まで歩ける → 方向キーで入れる → 出ると同じ扉の前へ戻る
// - リビングとの往復（下の中央の通路）。通路の上の梁（前景）が人より手前
// npm run build の後、sh scripts/with-preview.sh node scripts/check-corridor.cjs [写真の保存先]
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
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
    sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
  });
  await W(1200);
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; });
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 160; i++) { await W(200); const p = await hero(); if (!p.moving) return p; }
    return null;
  };
  const hold = async (key, ms) => { await page.keyboard.down(key); await W(ms); await page.keyboard.up(key); };
  const layers = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key));

  const L = await layers();
  const bg = L.filter((k) => k.includes('maps/'));
  check('背景は個室廊下 v1 の 1 枚だけ', bg.length === 1 && bg[0] === 'asset:maps/3f/living_hallway', JSON.stringify(bg));
  const doors = L.filter((k) => /props\/corridor\/private_room_\d+_closed/.test(k));
  check('個室の扉の絵が 12 枚', new Set(doors).size === 12, String(doors.length));
  check('照明 18 灯と光のにじみ', L.filter((k) => k.endsWith('wall_lamp_on')).length === 18 && L.filter((k) => k.endsWith('wall_lamp_glow')).length === 18);
  check('家具（花台・花瓶・机・本・時計・絵・植木 3）', ['flower_table', 'flower_vase', 'console_table', 'console_books', 'console_clock', 'landscape_art', 'potted_plant'].every((n) => L.some((k) => k.endsWith(n))));
  await shot('corridor_01_center');

  // 名前の札は扉の上の名札に貼る（人より奥）
  const plates = await page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Text' && /^3\d\d　/.test(o.text)).map((o) => ({ t: o.text, x: Math.round(o.x), y: Math.round(o.y), d: o.depth })));
  check('12 室の名札が扉の上の名札の位置（人より奥）', plates.length === 12 && plates.every((p) => (p.y === 108 && p.d === 309) || (p.y === 735 && p.d === 925)), JSON.stringify(plates.slice(0, 3)));
  const D = await page.evaluate(() => window.__fc.rooms.living_hallway.doors.map((d) => ({ id: d.id, dir: d.dir, to: d.to, t: d.tiles[0] })));
  for (const d of D.filter((x) => x.id.startsWith('room'))) {
    const p = await walkTo(d.t.x, d.t.y);
    check(`${d.id}：扉の前 (${d.t.x},${d.t.y}) まで歩ける`, p && p.room === 'living_hallway' && p.x === d.t.x && p.y === d.t.y, JSON.stringify(p));
    if (['room0', 'room6', 'room8', 'room11'].includes(d.id)) await shot(`corridor_02_${d.id}_front`);
    if (d.t.y === 14) check(`${d.id}：下の部屋は下の床から上へ入る`, d.dir === 'up', d.dir);
    await hold(d.dir === 'up' ? 'ArrowUp' : 'ArrowDown', 700); await W(900);
    const q = await hero();
    if (d.to === 'bedroom_hero') check(`${d.id}：方向キーで自分の個室に入れる`, q.room === d.to, JSON.stringify(q));
    else {
      check(`${d.id}：人の個室には入らない（扉の前に残る）`, q.room === 'living_hallway', JSON.stringify(q));
      const o = await page.evaluate(([to, id]) => {
        const { G, sim, rooms } = window.__fc; const s = G.state; const own = to.replace('bedroom_', ''); const a = s.actors[own];
        const door = rooms.living_hallway.doors.find((x) => x.id === id);
        sim.placeIn(s, own, 'living_hallway', { ...door.tiles[0] }); a.pos.dir = door.dir;
        const ok = sim.enterDoor(s, a, door); const r = a.pos.room; sim.placeIn(s, own, to); return { ok, room: r };
      }, [d.to, d.id]);
      check(`${d.id}：持ち主は入れる`, o.room === d.to, JSON.stringify(o));
    }
    const back = await page.evaluate(([to]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
      const door = rooms[to].doors.find((x) => x.id === 'out');
      a.pos = { room: to, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = [];
      sim.enterDoor(s, a, door); return { room: a.pos.room, x: a.pos.x, y: a.pos.y };
    }, [d.to]);
    await W(700);
    const near = back.room === 'living_hallway' && Math.abs(back.x - d.t.x) <= 1 && Math.abs(back.y - d.t.y) <= 1;
    check(`${d.id}：出ると同じ扉の前に戻る`, near, JSON.stringify(back));
  }

  // リビングへ（下の中央の通路）
  let p = await walkTo(15, 13);
  check('下の中央の通路を歩ける', p && p.x === 15 && p.y === 13, JSON.stringify(p));
  const beam = await page.evaluate(() => {
    const F = window.__fc.G.field;
    const fg = F.children.list.find((o) => o.type === 'Image' && o.texture.key.endsWith('living_passage_frame'));
    const h = F.actors.get('hero');
    return { fg: fg ? fg.depth : null, hero: h ? h.sprite.depth : null };
  });
  check('通路の上の梁（前景）が人より手前', beam.fg !== null && beam.fg > beam.hero, JSON.stringify(beam));
  await shot('corridor_03_passage');
  p = await walkTo(15, 17);
  await hold('ArrowDown', 700); await W(1000);
  p = await hero();
  check('通路の奥からリビングへ出られる', p.room === 'dining', JSON.stringify(p));
  const r = await page.evaluate(() => {
    const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
    const door = rooms.dining.doors.find((x) => x.id === 'from_hall');
    a.pos = { room: 'dining', x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = [];
    sim.enterDoor(s, a, door); return { room: a.pos.room, x: a.pos.x, y: a.pos.y };
  });
  await W(1200);
  check('リビングから入ると下の通路に出る', r.room === 'living_hallway' && r.y >= 15 && r.x >= 13 && r.x <= 18, JSON.stringify(r));
  await shot('corridor_04_from_living');

  check('画面のエラーが無い', errs.length === 0, errs.join(' | '));
  const ng = res.filter((x) => !x).length;
  console.log(`\n${res.length - ng}/${res.length} OK`);
  await browser.close();
  process.exit(ng ? 1 : 0);
})();
