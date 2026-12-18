// 主人公の斜めの歩き（2026-12-18 本人「フリーターは真っ直ぐ向いているのに斜めに歩く」）。iPhone 横画面相当（Playwright）。実機ではない。
// スティックを斜めに倒して歩き、歩いている間と止まった後の主人公の絵を見る。
// - 斜めの歩きの絵（walk_diag@2x）がある職業：斜めの歩き（chard:）の右下・左上の行、止まると斜めの待機（standd:）
// - まだ無い職業：横向きの歩き（右下→右、左上→左）、止まると斜めの待機（12-18 にフリーター男女・アイドル男の絵が届き、今は全員が斜めの歩き）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hero-diag-walk.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const CASES = [['m', 'freeter'], ['f', 'freeter'], ['m', 'artist'], ['m', 'sales'], ['f', 'student']];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  for (const [g, job] of CASES) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const W = (ms) => page.waitForTimeout(ms);
    await page.addInitScript(([g, job]) => { localStorage.setItem('fc.devGender', g); localStorage.setItem('fc.devJob', job); }, [g, job]);
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(2000);
    await page.evaluate(() => { document.querySelectorAll('.overlay,.modal,.screen').forEach((e) => e.remove()); });
    const want = job === 'sales' ? `hero_${g}` : `hero_${g}_${job}`;
    await page.evaluate(() => {
      const { G, sim } = window.__fc; const s = G.state; s.phase = 'free'; s.match = undefined; s.phaseLeft = 1e9;
      for (const a of Object.values(s.actors)) { if (a.id === 'hero') continue; a.goal = undefined; a.path = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; sim.placeIn(s, a.id, 'living_hallway'); }
      sim.placeIn(s, 'hero', 'living_lounge', { x: 12, y: 9 }); s.actors.hero.pos.dir = 'down';
    });
    await W(2500);
    const hasDiag = await page.evaluate((w) => window.__fc.field().textures.exists(`chard:${w}`), want);
    const view = () => page.evaluate(() => { const v = window.__fc.field().actors.get('hero'); const sp = v.sprite; const a = window.__fc.G.state.actors.hero; return { key: sp.texture.key, frame: Number(sp.frame.name), x: a.pos.x, y: a.pos.y }; });
    const b = await page.locator('.touch-stick .stick-base').boundingBox();
    const sc = { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width * 0.4 };
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
    // 右下（行 0・横は右）→ 左上（行 3・横は左）。スティックを縦寄りの斜め（約 56°）に倒す：前は上下の絵のまま斜めに滑っていた（本人の指摘）
    for (const [name, vx, vy, diagRow, side, stand] of [['右下', 0.55, 0.83, 0, 3, 0], ['左上', -0.55, -0.83, 3, 2, 3]]) {
      const p0 = await view();
      await touch('touchStart', [{ x: sc.x + sc.r * vx, y: sc.y + sc.r * vy }]);
      const walk = [];
      for (let i = 0; i < 12; i++) { await W(70); walk.push(await view()); if (i === 6 && out) await page.screenshot({ path: `${out}/diag_${g}_${job}_${name}.png` }); }
      await touch('touchEnd', []);
      await W(900);
      const st = await view();
      const moved = Math.abs(st.x - p0.x) > 0 && Math.abs(st.y - p0.y) > 0;
      const ok = walk.filter((v) => hasDiag ? v.key === `chard:${want}` && Math.floor(v.frame / 4) === diagRow : v.key === `char:${want}` && Math.floor(v.frame / 4) === side);
      check(`${g}_${job} ${name}：斜めに進んだ`, moved, `${p0.x},${p0.y}→${st.x},${st.y}`);
      check(`${g}_${job} ${name}：歩く間は${hasDiag ? '斜めの歩き' : '横向きの歩き'}`, ok.length >= walk.length - 2, walk.map((v) => `${v.key.split(':')[0]}#${v.frame}`).join(' '));
      check(`${g}_${job} ${name}：止まると斜めの待機`, st.key === `standd:${want}` && st.frame === stand, `${st.key}#${st.frame}`);
    }
    check(`${g}_${job} ページのエラーなし`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
