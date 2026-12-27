// 画面より狭い部屋で、壁の外（黒い余白・つぎ足した絵）が見えないこと（maps.ts の closeUp、D-3271）。iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-room-edges.cjs [写真の保存先]。IPHONE=1 で 932×430、付けなければ 844×390
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const rooms = await page.evaluate(() => {
    const { G, rooms } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    for (const k of ['toilet', 'shower', 'prison_toilet', 'prison_shower']) s.flags[`wash:${k}:${s.day}`] = true; // 着替えの問いかけを出さない
    return Object.values(rooms).filter((r) => r.closeUp && (!r.id.startsWith('bedroom_') || r.id === 'bedroom_hero')).map((r) => r.id);
  });
  check('点検する部屋がそろっている', ['bedroom_hero', 'reception', 'meeting_a', 'talk_room', 'study', 'secret_vault', 'toilet_vestibule', 'toilet_male', 'shower_female', 'prison_toilet', 'prison_arena', 'cell_zero'].every((r) => rooms.includes(r)), `${rooms.length} 部屋`);
  for (const room of rooms) {
    const spots = await page.evaluate((room) => { // 歩けるマスのうち、左上寄り・右下寄りの 2 つ
      const { G, sim } = window.__fc; const g = sim.collisionOf(G.state, room); const free = [];
      g.forEach((row, y) => [...row].forEach((v, x) => { if (!v) free.push({ x, y }); }));
      free.sort((a, b) => a.x + a.y - b.x - b.y); return free.length ? [free[0], free[free.length - 1]] : [];
    }, room);
    const bad = [];
    for (const [i, at] of spots.entries()) {
      await page.evaluate(([room, at]) => { const { G, sim } = window.__fc; const s = G.state; for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 }); sim.placeIn(s, 'hero', room, at); }, [room, at]);
      await page.waitForFunction((room) => { const F = window.__fc.field(); return F.roomId === room && F.children.list.some((o) => o.texture?.key === `asset:${window.__fc.rooms[room].image}`); }, room, { timeout: 8000 }).catch(() => bad.push('背景が出ない'));
      await page.waitForTimeout(450);
      const v = await page.evaluate((room) => {
        const F = window.__fc.field(), r = window.__fc.rooms[room], w = F.cameras.main.worldView, W = r.px?.[0] ?? r.w * 64, H = r.px?.[1] ?? r.ph ?? r.h * 64;
        const [x0, x1] = r.closeUp === true ? [0, W] : r.closeUp;
        return { l: w.x - x0, r: x1 - w.right, b: H - w.bottom, edge: F.children.list.filter((o) => String(o.texture?.key).startsWith('edge:')).length };
      }, room);
      if (v.l < -1.5 || v.r < -1.5 || v.b < -1.5 || v.edge) bad.push(JSON.stringify({ at, ...v }));
      if (out) await page.screenshot({ path: `${out}/edge_${room}_${i}.png` });
    }
    check(`${room}：壁の外が見えない`, spots.length && !bad.length, bad.join(' '));
  }
  check('画面のエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
