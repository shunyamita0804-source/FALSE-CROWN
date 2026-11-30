// 家具の当たり判定を絵に合わせた直し（2026-11-30）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// 前は通れなかった「家具の絵に足が当たらないマス」へ、主人公が入口から歩いて行けることと、その時の見え方（家具の奥・手前の描き順）を写真に撮る。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-collision-fit.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
// [部屋, 行き先のマス, 説明]
const SPOTS = [
  ['talk_room', [5, 5], '談話室：左のソファの奥（ひじ掛けの後ろ）'],
  ['talk_room', [9, 6], '談話室：低い机の奥'],
  ['dining', [16, 8], 'リビング：食卓の奥の椅子と椅子の間'],
  ['dining', [35, 10], 'リビング：ソファの奥'],
  ['dining', [55, 6], 'リビング：読書椅子の奥'],
  ['game_room', [4, 5], '遊戯室：ソファの前'],
  ['bedroom_hero', [3, 4], '個室：寝台の奥'],
  ['meeting_a', [7, 6], '会議室 A：左の椅子と机の間'],
  ['reception', [9, 5], '受付室：受付台の前（台の手前ぎりぎり）'],
  ['prison_cells', [15, 13], '共同牢：食卓の奥の長椅子の後ろ'],
];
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
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
    s.flags.h04_open = true;
  });
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; });
  for (const [R, [tx, ty], label] of SPOTS) {
    // その部屋へ通じる扉から入る
    const entered = await page.evaluate(([R]) => {
      const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
      for (const src of Object.values(rooms)) {
        const door = src.doors.find((d) => d.to === R && !d.lock);
        if (!door) continue;
        a.pos = { room: src.id, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = []; a.seat = undefined;
        if (sim.enterDoor(s, a, door)) return a.pos.room;
      }
      return null;
    }, [R]);
    await W(1200);
    const ok = await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; return sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    let p = null;
    for (let i = 0; i < 200; i++) { await W(150); p = await hero(); if (!p.moving) break; }
    check(`${label}（${tx},${ty}）へ入口から歩いて行ける`, entered === R && ok && p && p.room === R && p.x === tx && p.y === ty, JSON.stringify({ entered, ok, p }));
    if (out) await page.screenshot({ path: `${out}/${R}_${tx}_${ty}.png` });
  }
  check('画面のエラーが無い', errs.length === 0, errs.join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
