// 館を長く歩いた時の点検（実機ではない。Playwright の Chromium）。
// 自由時間の館で、行ける部屋を次々に歩いて回り、次の 3 つを見る。
//  ・人の絵の出遅れ：館内が見えているのに、同じ部屋にいる人がまだ描かれていない時間（100ms より長い物）
//  ・1 周ごとに残っているメモリ（ごみ集めの後のテクスチャ・JS の記憶・DOM・聞き手）が増え続けないか
//  ・1 こまにかかる時間（1 周ごとの真ん中と、遅い方から 5%）
//   npm run build && sh scripts/with-preview.sh node scripts/audit-long-walk.cjs [結果の JSON]
// DAY=3 PHASE=night LAPS=6 SEED=5 GIRL=1 JOB=idol で変える
const fs = require('fs');
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const E = process.env, DAY = +(E.DAY ?? 3), PHASE = E.PHASE ?? 'night', LAPS = +(E.LAPS ?? 6), SEED = +(E.SEED ?? 5);
const URL_ = E.URL_ ?? 'http://localhost:4173/FALSE-CROWN/';
(async () => {
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: +(E.DPR ?? 1), serviceWorkers: 'block' });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 400)));
  await page.goto(URL_); await page.waitForTimeout(1200);
  const made = await page.evaluate(async ([day, phase, seed, girl, job]) => {
    const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
    for (let i = 0; i < 80; i++) {
      const s = a.useNewDay1(a.newGame({ gender: girl ? 'f' : 'm', name: '試験 太郎', seed: seed * 100 + i, castMode: 'random' }));
      Object.assign(s.flags, { heroJob: job, rules: 'v11', openingDone: true });
      if (!(await a.autoAdvance(s, day, phase)) || !s.actors.hero.alive || s.actors.hero.house === 'prison') continue;
      s.flags.introDone = true; a.saveGame(s); return seed * 100 + i;
    }
    return null;
  }, [DAY, PHASE, SEED, !!E.GIRL, E.JOB ?? 'student']);
  if (made === null) { console.log('FAIL 状態を作れなかった'); process.exit(1); }
  await page.reload(); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /つづきから/ }).first().tap(); await page.waitForTimeout(2500);
  const rooms = await page.evaluate(() => {
    const { G, rooms, field } = window.__fc, s = G.state;
    s.phaseLeft = 1e9;
    // 話しかけられて止まらないように、相手からの声かけだけ止める（NPC は普段どおり動く）
    window.__quiet = setInterval(() => { for (const a of Object.values(G.state?.actors ?? {})) a.talkCd = { ...a.talkCd, hero: 1e15 }; if (G.state) G.state.phaseLeft = 1e9; }, 500);
    const w = (window.__walk = { late: [], ft: [], since: new Map(), last: performance.now() });
    const tick = () => {
      const now = performance.now(); w.ft.push(now - w.last); w.last = now;
      const f = field(), st = G.state;
      const seen = st && G.fieldVisible && !document.getElementById('fade')?.classList.contains('on') && f?.roomId === st.actors.hero.pos.room && !f.blank && f.pendingRoom !== f.roomId;
      if (!seen) w.since.clear();
      else for (const a of Object.values(st.actors)) {
        if (!a.alive || a.pos.room !== f.roomId || f.actors.get(a.id)?.sprite.visible) { const t0 = w.since.get(a.id); if (t0 && now - t0 > 100) w.late.push(`${f.roomId} ${a.id} ${Math.round(now - t0)}ms`); w.since.delete(a.id); } else if (!w.since.has(a.id)) w.since.set(a.id, now);
      }
      requestAnimationFrame(tick);
    };
    tick();
    return Object.values(rooms).filter((r) => r.area === 'living' && !r.id.startsWith('cell_')).map((r) => r.id);
  });
  console.log(`DAY${DAY} ${PHASE} 種${made}：${rooms.length} 部屋を ${LAPS} 周`);
  const out = [];
  for (let lap = 1; lap <= LAPS; lap++) {
    for (const room of rooms) {
      await page.evaluate((room) => { const { G, sim } = window.__fc; for (let i = 0; i < 12; i++) [...document.querySelectorAll('.overlay.open .btn, .dlg-screen.open')].at(-1)?.click(); sim.placeIn(G.state, 'hero', room); }, room);
      await page.waitForFunction((room) => { const f = window.__fc.field(); return f.roomId === room && f.viewReady(); }, room, { timeout: 8000 }).catch(() => page.evaluate((room) => { const f = window.__fc.field(), G = window.__fc.G; return `${room} が 8 秒で映らない（今 ${f.roomId}、主人公 ${G.state.actors.hero.pos.room}、${G.state.phase}、${document.querySelector(".overlay.open:last-of-type")?.className ?? ""}）`; }, room).then((t) => errs.push(t)));
      await page.waitForTimeout(500);
    }
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage'), dom = await cdp.send('Memory.getDOMCounters');
    const r = await page.evaluate(() => {
      const w = window.__walk, ft = w.ft.sort((a, b) => a - b); w.ft = [];
      const kinds = {}; let px = 0, n = 0;
      for (const [k, t] of Object.entries(window.__fc.field().textures.list)) { let p = 0; for (const s of t.source ?? []) p += s.width * s.height; px += p; n++; const g = k.split(':')[0]; kinds[g] = (kinds[g] ?? 0) + p * 4 / 1048576; }
      const late = w.late; w.late = [];
      return { tex: px * 4 / 1048576, n, mid: ft[ft.length >> 1], slow: ft[Math.floor(ft.length * 0.95)], late, kinds: Object.fromEntries(Object.entries(kinds).filter(([, v]) => v > 1).map(([k, v]) => [k, Math.round(v)])) };
    });
    out.push({ lap, heap: heap.usedSize / 1048576, nodes: dom.nodes, listeners: dom.jsEventListeners, ...r });
    console.log(`${lap}周 絵${r.tex.toFixed(0)}MB(${r.n}) 記憶${(heap.usedSize / 1048576).toFixed(1)}MB DOM${dom.nodes} 聞き手${dom.jsEventListeners} 1こま${r.mid.toFixed(0)}/${r.slow.toFixed(0)}ms 出遅れ${r.late.length} ${r.late.slice(0, 6).join('、')} ${JSON.stringify(r.kinds)}`);
  }
  if (errs.length) console.log(`エラー ${errs.length}: ${[...new Set(errs)].slice(0, 5).join(' | ')}`); else console.log('エラー 0');
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out));
  await browser.close();
})();
