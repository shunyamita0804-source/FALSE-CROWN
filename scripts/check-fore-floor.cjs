// 手前の壁の前景が床ごと人を隠さないかの画面確認（2026-12-01 本人「灰色の床のやつが綺麗に切り取られてない」）。iPhone 横画面相当（Playwright）。実機ではない。
// ゲームホール（中央の柱・監獄棟の門）、遊戯室、玄関側、リビングの一番下の歩けるマスに人を並べて写す。
// 柱の後ろの人は柱に隠れ、柱のない所（低い壁の上の床）の人は足元まで見えること。数字の確認：人の足元の画素が前景に覆われていないか
// npm run build の後、sh scripts/with-preview.sh node scripts/check-fore-floor.cjs [写真の保存先]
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
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
  });
  const CASES = [
    // [部屋, 主人公のマス, NPC のマス（一番下の行）, 柱でないマス（足元が見えるべき）]
    ['main_arena', [33, 12], [[25, 14], [26, 14], [27, 14], [28, 14], [29, 14], [31, 14]], [[25, 14], [26, 14], [27, 14], [28, 14], [29, 14], [31, 14]]],
    // 監獄棟の門：門の前（縦 14）と通路の中（縦 15〜16）。梁は人に重ねない（門の前の人が腰で切れて見えたため）。柱の脇（縦 14 の 37・47 列）も足元が見える
    ['main_arena', [36, 12], [[37, 14], [41, 14], [43, 14], [41, 15], [44, 16], [47, 14]], [[37, 14], [41, 14], [43, 14], [41, 15], [44, 16], [47, 14]]],
    ['game_room', [10, 11], [[5, 14], [6, 14], [7, 14], [8, 14], [9, 14], [10, 14]], [[5, 14], [6, 14], [9, 14], [10, 14]]],
    ['entrance_side', [10, 11], [[4, 14], [5, 14], [6, 14], [7, 14], [8, 14], [9, 14]], [[4, 14], [5, 14], [9, 14]]],
    ['dining', [49, 11], [[45, 14], [47, 14], [49, 14], [50, 14], [51, 14], [53, 14]], [[45, 14], [49, 14], [50, 14], [53, 14]]],
  ];
  for (const [room, hero, spots, open] of CASES) {
    await page.evaluate(([room, hero, spots]) => {
      const { G, sim } = window.__fc; const s = G.state;
      const ids = Object.keys(s.actors).filter((i) => i !== 'hero');
      for (const id of ids) sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 });
      sim.placeIn(s, 'hero', room, { x: hero[0], y: hero[1] });
      spots.forEach((p, i) => { if (ids[i]) { sim.placeIn(s, ids[i], room, { x: p[0], y: p[1] }); s.actors[ids[i]].pos.dir = 'down'; } });
      G.camFocus = { x: spots[Math.floor(spots.length / 2)][0], y: 12 };
    }, [room, hero, spots]);
    await page.waitForTimeout(2200);
    // 足元の画素（マスの x 中央、足元 y = 縦×64+54 の 6px 上）が前景（人より上の絵）に覆われているか
    const cov = await page.evaluate(([room, open]) => {
      const { G } = window.__fc; const F = G.field;
      const fgs = F.children.list.filter((o) => o.type === 'Image' && o.visible && o.depth >= 1000 && /front_wall|maps\//.test(o.texture.key));
      return open.map(([tx, ty]) => {
        const px = tx * 64 + 32, py = ty * 64 + 48;
        const hit = fgs.filter((o) => {
          const lx = px - (o.x - o.displayWidth * o.originX), ly = py - (o.y - o.displayHeight * o.originY);
          if (lx < 0 || ly < 0 || lx >= o.displayWidth || ly >= o.displayHeight) return false;
          const fr = o.frame; const a = F.textures.getPixelAlpha(Math.floor(lx * fr.width / o.displayWidth) + fr.cutX, Math.floor(ly * fr.height / o.displayHeight) + fr.cutY, o.texture.key);
          return a > 0;
        }).map((o) => o.texture.key);
        return { t: [tx, ty], hit };
      });
    }, [room, open]);
    for (const c of cov) check(`${room} (${c.t}) 柱のない所の人の足元は前景に覆われない`, c.hit.length === 0, JSON.stringify(c.hit));
    if (out) await page.screenshot({ path: `${out}/fore_${room}_${spots[0].join('_')}.png` });
  }
  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
