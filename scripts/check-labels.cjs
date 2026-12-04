// 名前の札が上の帯（HUD）に隠れないことの確認。npm run build の後に
// sh scripts/with-preview.sh node scripts/check-labels.cjs [写真の保存先]
// 大会競技場（main_arena）で全員を席に座らせ、主人公を上段の近くに置いて、見えている札がすべて帯より下にあるかを確かめる（Playwright の iPhone 横画面相当）。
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
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(2500); // 前の入口「中央ホール」は開発者メニューから無くなった
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const rooms = await page.evaluate(() => Object.keys(window.__fc.rooms).filter((r) => (window.__fc.sim.furnitureOf(r)?.seats?.length ?? 0) >= 2 && !/^bedroom_/.test(r)));
  console.log('部屋', rooms.join(' '));
  for (const [room, hy] of [...rooms.map((r) => [r, 0]), ...rooms.map((r) => [r, 1])]) {
    await page.evaluate(([room, hy]) => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
      const ids = Object.keys(s.actors).filter((id) => id !== 'hero' && s.actors[id].alive);
      const seats = sim.furnitureOf(room).seats.slice().sort((a, b) => a.hip[1] - b.hip[1]);
      ids.slice(0, seats.length).forEach((id, i) => { const a = s.actors[id]; a.nextThink = 1e15; a.busyUntil = 1e15; a.goal = undefined; a.path = []; a.route = []; sim.placeIn(s, id, room); sim.seatActor(s, id, room, seats[i].id); });
      const h = s.actors.hero; h.step = undefined; h.path = []; h.route = [];
      // 主人公は部屋の上の方（カメラが部屋の上端に寄る）
      // hy=1 の時は部屋の下の方（カメラが下へ寄り、上段の席が画面の上端に来る）
      const top = sim.furnitureOf(room).seats.slice().sort((a, b) => a.hip[1] - b.hip[1])[0];
      const R = window.__fc.rooms[room];
      sim.placeIn(s, 'hero', room, hy ? { x: Math.floor(top.hip[0] / 64), y: R.h - 2 } : { x: Math.floor(top.hip[0] / 64), y: Math.floor(top.hip[1] / 64) + 2 });
    }, [room, hy]);
    const tag = `${room}${hy ? '（主人公は下）' : ''}`;
    await page.waitForTimeout(1800);
    if (out && ['main_arena', 'game_room', 'shop', 'prison_cells'].includes(room)) await page.screenshot({ path: `${out}/labels_${room}_${hy}.png` });
    const r = await page.evaluate(() => {
      const f = window.__fc.G.field; const lim = f.hudBottom();
      const bad = []; let n = 0;
      for (const v of f.actors.values()) { if (!v.label.text || !v.label.visible) continue; const wv = f.cameras.main.worldView; if (v.label.x < wv.x || v.label.x > wv.right || v.label.y > wv.bottom || v.sprite.y <= lim + 12) continue; n++; if (v.label.y - v.label.displayHeight < lim - 1) bad.push(`${v.label.text} ${Math.round(v.label.y)}`); }
      return { n, bad, lim: Math.round(lim) };
    });
    check(`${tag}：画面に見えている名前の札 ${r.n} 枚が上の帯より下`, r.n > 0 && r.bad.length === 0, `帯の下端 ${r.lim} ${r.bad.join(' / ')}`);
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' / '));
  console.log(res.every(Boolean) ? `全 ${res.length} 件成功` : `${res.filter((x) => !x).length} 件失敗 / ${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
