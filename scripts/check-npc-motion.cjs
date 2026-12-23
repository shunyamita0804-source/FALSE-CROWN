// NPC の動き（2026-12-23）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - クラウン・マッチの後、棟へ歩いて戻る → 主人公が先にリビングに着いて、入り口に人が溜まらないか（実時間 55 秒）
// - 立ち話の吹き出しが、ほかの人の名札・顔に重ならないか（固めて立たせた 5 人・食卓・ソファ）
// - 個室への誘いの言葉が人ごと
// npm run build の後、sh scripts/with-preview.sh node scripts/check-npc-motion.cjs [写真の保存先]（IPHONE=1 で 932×430・ノッチ）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const skipTalk = async () => { const b = page.getByText('スキップ', { exact: true }); if (await b.count() && await b.first().isVisible()) { await b.first().tap().catch(() => {}); await W(300); } };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  // 吹き出しと、ほかの人の名札・顔の重なり（館内の座標）
  const overlaps = () => page.evaluate(() => {
    const f = window.__fc.field(); const vs = [...f.actors.values()]; const bad = []; let n = 0;
    for (const v of vs) {
      if (!v.bubble.visible || !v.bubble.text || v.bubble.text === '…') continue;
      const w = f.cameras.main.worldView; if (v.sprite.x < w.x || v.sprite.x > w.right || v.sprite.y < w.y || v.sprite.y > w.bottom + 40) continue; // 画面の外で話す人は見えない
      n++;
      const b = { l: v.bubble.x - v.bubble.displayWidth / 2, r: v.bubble.x + v.bubble.displayWidth / 2, t: v.bubble.y - v.bubble.displayHeight, b: v.bubble.y };
      for (const o of vs) {
        if (o === v || !o.sprite.visible) continue;
        const head = o.sprite.y - o.sprite.originY * o.sprite.displayHeight; const h = o.sprite.displayHeight;
        const boxes = [['顔', o.sprite.x - 20, o.sprite.x + 20, head + h * 0.15, head + h * 0.42]];
        if (o.label.visible && o.label.text) boxes.push(['名札', o.label.x - o.label.displayWidth / 2, o.label.x + o.label.displayWidth / 2, o.label.y - o.label.displayHeight, o.label.y]);
        for (const [k, l, r, t, bt] of boxes) { const w = Math.min(b.r, r) - Math.max(b.l, l), hh = Math.min(b.b, bt) - Math.max(b.t, t); if (w > 3 && hh > 3) bad.push(`${v.label.text}→${o.id === 'hero' ? '主人公' : o.label.text}の${k} ${Math.round(w)}x${Math.round(hh)}`); }
      }
    }
    return { n, bad };
  });
  const ids = await page.evaluate(() => {
    const { G, sim, after } = window.__fc; const s = G.state;
    s.day = 3; s.phase = 'house'; s.phaseLeft = 210000;
    sim.gatherAt(s, 'main_arena');
    const npcs = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive);
    npcs.forEach((id, i) => { const a = s.actors[id]; a.house = i % 3 === 2 ? 'prison' : 'living'; a.busyUntil = 0; a.talkCd = { hero: 1e15 }; });
    s.actors.hero.house = 'living'; s.today.mainRanking = ['hero', ...npcs];
    for (const w of ['living', 'prison']) s.flags[`tour:${w}`] = true; // 棟の案内は済んだ事に
    after.moveToHouses(s, true);
    sim.placeIn(s, 'hero', 'dining', { x: 24, y: 16 });
    return npcs.filter((x) => s.actors[x].house === 'living');
  });
  let worst = 0, talks = 0, hits = 0, shown = 0; const seen = new Set();
  for (let i = 0; i < 55; i++) {
    await W(1000);
    // 日ごとの独り言などが始まったら、送って先へ進む（開いている間は館の時間が止まる）
    await skipTalk();
    const d = await page.evaluate((ids) => {
      const { G, rooms } = window.__fc; const s = G.state; const tiles = rooms.dining.doors.flatMap((x) => x.tiles);
      return { door: ids.filter((id) => { const a = s.actors[id]; return a.pos.room === 'dining' && !a.step && Math.min(...tiles.map((t) => Math.abs(t.x - a.pos.x) + Math.abs(t.y - a.pos.y))) <= 4; }).length, say: ids.filter((id) => s.actors[id].bubble && s.actors[id].bubble.text.length > 2 && s.actors[id].pos.room === 'dining').map((id) => s.actors[id].bubble.text) };
    }, ids);
    if (i >= 25) worst = Math.max(worst, d.door);
    const o = await overlaps(); hits += o.bad.length; shown += o.n; for (const x of o.bad) { console.log(`参考：${i}s ${x}`); if (hits < 4) await shot(`motion_hit${hits}`); }
    for (const x of d.say) if (!seen.has(x)) { seen.add(x); talks++; if (talks <= 4) await shot(`motion_talk${talks}`); }
    if (i === 30 || i === 50) await shot(`motion_${i}s`);
  }
  check('25 秒より後、入り口のそばに立ち止まる人は 3 人まで', worst <= 3, `最大 ${worst} 人`);
  check('リビングで立ち話の一言が出た', talks > 0, [...seen].join('／'));
  // 固まって立つ 5 人・ソファと食卓：吹き出しを出して重なりを見る
  const line = ['休みか。ここ十年、取った覚えがない', '麻雀。仕事と区別がつかん', 'ノートをまとめたら寝ます'];
  for (const [name, at] of [['close', [[22, 14], [24, 13], [26, 14], [23, 16], [26, 16]]], ['row', [[20, 14], [22, 14], [24, 14], [26, 14], [28, 14]]], ['seat', null]]) {
    await page.evaluate(([ids, at, line]) => {
      const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
      for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.bubble = undefined; }
      sim.placeIn(s, 'hero', 'dining', at ? { x: 24, y: 18 } : { x: 13, y: 10 });
      ids.slice(0, 5).forEach((id, i) => { if (at) { sim.placeIn(s, id, 'dining', { x: at[i][0], y: at[i][1] }); } else { sim.placeIn(s, id, 'dining', { x: 10 + i, y: 8 }); sim.seatActor(s, id, 'dining', { near: { x: 12, y: 7 }, usable: (q) => q.id.startsWith('dining_') }); } });
      for (const id of ids.slice(5)) sim.placeIn(s, id, 'living_hallway');
      [0, 2, 3].forEach((k, i) => { s.actors[ids[k]].bubble = { text: line[i], until: s.simTime + 60000 }; });
    }, [ids, at, line]);
    await W(1200);
    const o = await overlaps(); await shot(`bubble_${name}`);
    check(`吹き出しがほかの人の名札・顔に重ならない（${name}）`, o.n > 0 && !o.bad.length, `${o.n} 個 ${o.bad.join('、')}`);
  }
  console.log(`参考：歩き回っている 55 秒の間の重なり ${hits} 回／見えた吹き出し ${shown} 個（1 秒ごと）`);
  await page.evaluate((id) => { const { G, core } = window.__fc; const s = G.state; for (const a of Object.values(s.actors)) a.bubble = undefined; core.brainEvent({ type: 'invite', npc: id, other: 'hero', chat: true }); }, ids[0]);
  await W(800); await shot('invite');
  const t = await page.locator('.layer').last().textContent();
  check('個室への誘いは、その人の言葉で', /部屋/.test(t) && /応じる/.test(t) && !/2 人で話したい。私の部屋に来てくれないか/.test(t), t.slice(0, 90));
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
