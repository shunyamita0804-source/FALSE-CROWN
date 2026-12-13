// リビングの廊下の扉・シャワーの扉の開いた絵（個人用 1、2026-12-01）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// 人が通った時に開いた絵に替わり、閉じると閉じた絵に戻ること、開いた絵の画布が閉じた絵と同じ位置・大きさで描かれることを確かめる。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-living-open-doors.cjs [写真の保存先]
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
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway');
  });
  // [部品, リビング側の扉, 向こうの部屋, 向こう側の扉]。NPC が向こうの部屋から扉を通ってリビングへ入る（本当の通過の記録で開く）
  for (const [pid, door, from, fromDoor] of [['door_private_corridor', 'from_hall', 'living_hallway', 'to_lounge'], ['door_shower', 'to_bath', 'shower_vestibule', 'to_living']]) {
    await page.evaluate(([door]) => {
      const { G, sim, rooms } = window.__fc; const d = rooms.dining.doors.find((x) => x.id === door);
      const t = d.tiles[Math.floor(d.tiles.length / 2)];
      sim.placeIn(G.state, 'hero', 'dining', { x: t.x + (d.dir === 'left' ? 2 : d.dir === 'right' ? -2 : 0), y: t.y });
    }, [door]);
    await page.waitForTimeout(1200);
    // 横の壁の扉は全棟共通の「扉の厚みの板」（2026-12-13、props/sidedoor、tools/sidedoor）
    const art = { door_private_corridor: 'living_corridor', door_shower: 'living_shower', door_toilet: 'living_toilet' }[pid];
    const tex = () => page.evaluate((art) => {
      const F = window.__fc.field();
      const im = F.children.list.find((o) => o.type === 'Image' && o.texture && o.texture.key.startsWith(`asset:props/sidedoor/${art}_`));
      return im ? { key: im.texture.key, x: im.x, y: im.y, w: im.displayWidth, h: im.displayHeight } : null;
    }, art);
    const c0 = await tex();
    check(`${pid}：閉じた絵`, c0 && c0.key.endsWith('_closed'), JSON.stringify(c0));
    await shot(`${pid}_closed`);
    await page.evaluate(([from, fromDoor]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const id = Object.keys(s.actors).find((k) => k !== 'hero');
      sim.placeIn(s, id, from); sim.enterDoor(s, s.actors[id], rooms[from].doors.find((x) => x.id === fromDoor));
    }, [from, fromDoor]);
    await page.waitForTimeout(250);
    const c1 = await tex();
    check(`${pid}：人が通ると開いた絵`, c1 && c1.key.endsWith('_open'), JSON.stringify(c1));
    check(`${pid}：開いた絵は閉じた絵と同じ位置・大きさ`, c1 && c0 && c1.x === c0.x && c1.y === c0.y && c1.w === c0.w && c1.h === c0.h);
    await shot(`${pid}_open`);
    await page.waitForTimeout(1500);
    const c2 = await tex();
    check(`${pid}：閉じると閉じた絵に戻る`, c2 && c2.key.endsWith('_closed'), JSON.stringify(c2));
  }
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
