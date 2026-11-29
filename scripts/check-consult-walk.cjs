// 相談の時間の早歩き（本人の決定 2026-11-29）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// 開発者メニュー → DAY1（12 人）で市場予測 → 説明と練習 → 作戦時間。
// - 主人公：相談室 A の前から一番遠い相談室 B まで歩かせ、着くまでの実時間（5〜8 秒が目安）と、その間も相談の時計が同じだけ減ることを確かめる
// - 歩き出し・加速中・最高速の写真。止まるとふだんの速さに戻る
// - 近い所（3 マス）への移動はふだんの速さに近い（細かい位置合わせがしにくくならない）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-consult-walk.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/walk_${n}.png` }); };
  const tapBtn = async (name) => { const b = page.getByRole('button', { name, exact: true }).first(); if (!(await b.count())) return false; await b.tap({ timeout: 8000 }); await page.waitForTimeout(300); return true; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1（12 人）で市場予測' }).tap(); await page.waitForTimeout(1200);
  await tapBtn('次へ');
  for (let i = 0; i < 4; i++) { await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await page.waitForTimeout(300); }
  await tapBtn('売る'); await tapBtn('買う'); await page.waitForTimeout(1700); await tapBtn('売る'); await page.waitForTimeout(1700);
  await tapBtn('本番へ'); await page.waitForTimeout(800);
  check('作戦時間に入る', await tapBtn('作戦時間を始める'));
  await page.waitForTimeout(800);
  // NPC の話しかけで止まらないよう、NPC は主人公から離して置く
  const rooms = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.busyUntil = 1e15; a.path = []; a.step = undefined; }
    return { ok: !!G.strategy };
  });
  check('作戦時間の会場にいる', rooms.ok);
  const walk = async (from, to, name) => {
    await page.evaluate(([from]) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'hero', 'main_arena', { x: from[0], y: from[1] }); s.actors.hero.haste = undefined; }, [from]);
    await page.waitForTimeout(400);
    const t0 = await page.evaluate(([to]) => { const { G, sim } = window.__fc; const s = G.state; sim.setPathTo(s, s.actors.hero, to[0], to[1]); return { left: G.strategy.st.slotLeft, slot: G.strategy.st.slot, now: performance.now() }; }, [to]);
    const shots = [];
    let p = null;
    for (let i = 0; i < 200; i++) {
      await page.waitForTimeout(100);
      p = await page.evaluate(() => { const { G } = window.__fc; const a = G.state.actors.hero; return { x: a.pos.x, y: a.pos.y, moving: !!a.step || a.path.length > 0, now: performance.now(), left: G.strategy.st.slotLeft, slot: G.strategy.st.slot, haste: a.haste }; });
      const el = (p.now - t0.now) / 1000;
      if (name && el > 0.3 && !shots.includes(0)) { shots.push(0); await shot(`${name}_start`); }
      if (name && el > 2.5 && !shots.includes(1)) { shots.push(1); await shot(`${name}_fast`); }
      if (!p.moving) break;
    }
    return { secs: (p.now - t0.now) / 1000, at: [p.x, p.y], slotUsed: p.slot === t0.slot ? (t0.left - p.left) / 1000 : null };
  };
  // 1. 相談室 A の前（4,6）→ 相談室 B（62,6）
  const far = await walk([4, 6], [62, 6], 'far');
  await shot('far_arrive');
  check(`一番遠い相談室（A → B）まで 5〜8 秒（実時間 ${far.secs.toFixed(1)} 秒）`, far.at[0] === 62 && far.at[1] === 6 && far.secs >= 5 && far.secs <= 8.6, JSON.stringify(far));
  check('歩いている間も、相談の時計は同じだけ減る（止まらない）', far.slotUsed === null || Math.abs(far.slotUsed - far.secs) < 1.2, JSON.stringify(far));
  // 2. 止まった後の短い移動（3 マス）は、ふだんの速さに近い
  await page.waitForTimeout(500);
  const near = await walk([30, 8], [33, 8], null);
  check(`止まった後の 3 マスはふだんの速さに近い（${near.secs.toFixed(2)} 秒。ふだん 0.75 秒）`, near.at[0] === 33 && near.secs >= 0.45 && near.secs <= 1.4, JSON.stringify(near));
  // 3. C（62,10）→ A（1,7）
  const back = await walk([58, 10], [1, 7], null);
  check(`相談室 C の前 → 相談室 A まで 5〜8 秒（${back.secs.toFixed(1)} 秒）`, back.at[0] === 1 && back.secs >= 5 && back.secs <= 8.6, JSON.stringify(back));
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
