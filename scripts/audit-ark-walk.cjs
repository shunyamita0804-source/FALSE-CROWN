// アークの館を歩き続けた時のメモリの点検（2026-12-28 友達の iPhone「ロックダウン・アークで4回くらい落ちた」）。
// 探索の途中のセーブから開き、主人公を館の端から端まで、普通の速さで SECS 秒歩かせ続ける（時間切れ・感染で終わらないように、そこだけ止める）。
// GitHub の Mac では scripts/webkit-mem.cjs から流して、iPhone と同じ中身のブラウザのメモリを見る（.github/workflows/webkit-mem.yml）。
//   npm run build && SECS=60 sh scripts/with-preview.sh node scripts/audit-ark-walk.cjs
// 出る数：扉・壁・霧の絵（wcanvas）の量、作った 2D キャンバスのうち手元に残る量、1 秒に送り直した絵の量（texImage2D）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const SECS = +(process.env.SECS ?? 60), URL_ = process.env.URL_ ?? 'http://localhost:4173/FALSE-CROWN/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: +(process.env.DPR ?? 1), serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    const T = (window.__up = { px: 0, n: 0, cv: [] });
    for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      const f = C?.prototype.texImage2D; if (!f) continue;
      C.prototype.texImage2D = function (...a) { const e = a[a.length - 1]; if (e && e.width) { T.px += e.width * e.height; T.n++; } return f.apply(this, a); };
    }
    const mk = Document.prototype.createElement;
    Document.prototype.createElement = function (n, ...a) { const e = mk.call(this, n, ...a); if (String(n).toLowerCase() === 'canvas') T.cv.push(new WeakRef(e)); return e; };
  });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 300)));
  await page.goto(URL_); await page.waitForTimeout(1200);
  const ok = await page.evaluate(async () => {
    const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
    for (let i = 0; i < 80; i++) {
      const s = a.useNewDay1(a.newGame({ gender: 'm', name: '試験 太郎', seed: 5000 + i, castMode: 'random' }));
      Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
      if (!(await a.autoAdvance(s, 2, 'main')) || !a.midMatch(s, 0.12) || s.match.id !== 'ark' || !s.match.state.p.hero.alive) continue;
      a.saveGame(s); return true;
    }
    return false;
  });
  if (!ok) { console.log('FAIL 状態を作れなかった', await page.evaluate(async () => { const a = await window.__fc.audit(); const s = a.useNewDay1(a.newGame({ gender: 'm', name: 'x', seed: 1, castMode: 'random' })); s.flags.heroJob = 'student'; s.flags.rules = 'v11'; const r = await a.autoAdvance(s, 2, 'main'); return [r, s.day, s.phase, a.midMatch(s, 0.12), s.match?.id, s.match?.state.phase, s.match?.state.p?.hero]; })); process.exit(1); }
  await page.reload(); await page.waitForTimeout(800);
  for (let i = 0; i < 40; i++) { const b = page.getByRole('button', { name: 'つづきから', exact: true }); if (await b.count() && await b.tap({ timeout: 2000 }).then(() => 1, () => 0)) break; await page.touchscreen.tap(400, 200); await page.waitForTimeout(300); }
  await page.waitForFunction(() => window.__arkc && window.__fc.G.state?.match?.state.phase === 'explore' && window.__fc.field().roomId === window.__fc.G.state.actors.hero.pos.room, null, { timeout: 30000 });
  await page.evaluate(() => {
    const { G, sim } = window.__fc; let last = '', still = 0;
    window.__steps = 0;
    setInterval(() => {
      const s = G.state, m = s?.match, h = s?.actors.hero; if (!m || m.state.phase !== 'explore') return;
      const p = m.state.p.hero; p.immuneUntil = p.shieldUntil = 1e12;
      const A = window.__arkc; if (A.arkcPhaseLeft(m.state) < 60000) m.state.phaseAt = m.state.t;
      const at = `${h.pos.x},${h.pos.y}`; if (at !== last) { window.__steps++; last = at; still = 0; } else still++;
      if (h.path.length && still < 10) return;
      for (let i = 0; i < 40; i++) { const x = Math.floor(Math.random() * 85), y = Math.floor(Math.random() * 127); if (A.ark2Floor({ x, y }) && Math.abs(x - h.pos.x) + Math.abs(y - h.pos.y) > 15 && sim.setPathTo(s, h, x, y)) { still = 0; break; } }
    }, 100);
  });
  const t0 = Date.now(); let was = { px: 0, n: 0, t: t0 };
  while (Date.now() - t0 < SECS * 1000) {
    await page.waitForTimeout(5000);
    const r = await page.evaluate(() => {
      const T = window.__up; T.cv = T.cv.filter((x) => x.deref()); const s = window.__fc.G.state; let w = 0, n = 0;
      for (const [k, t] of Object.entries(window.__fc.field().textures.list)) if (k.startsWith('wcanvas:')) { n++; for (const x of t.source) w += x.width * x.height * 4; }
      return { px: T.px, up: T.n, cv: T.cv.length, cvMB: T.cv.reduce((a, x) => { const c = x.deref(); return a + (c ? c.width * c.height * 4 : 0); }, 0) / 1048576, w: w / 1048576, n, steps: window.__steps, phase: s?.match?.state.phase, room: s?.actors.hero.pos.room, left: Math.round(window.__arkc.arkcPhaseLeft(s.match.state) / 1000) };
    }).catch((e) => ({ err: String(e).slice(0, 200) }));
    const dt = (Date.now() - was.t) / 1000;
    console.log(`[ark] ${Math.round((Date.now() - t0) / 1000)}s 歩${r.steps} 扉壁霧の絵${r.w?.toFixed(0)}MB(${r.n}) 控えのキャンバス${r.cvMB?.toFixed(0)}MB(${r.cv}) 送り直し${((r.px - was.px) * 4 / 1048576 / dt).toFixed(0)}MB/秒(${((r.up - was.n) / dt).toFixed(0)}枚) ${r.phase} 残り${r.left} ${r.err ?? ''}`);
    was = { px: r.px, n: r.up, t: Date.now() };
  }
  console.log(errs.length ? `エラー ${errs.length}: ${errs[0]}` : 'エラー 0');
  await browser.close();
})();
