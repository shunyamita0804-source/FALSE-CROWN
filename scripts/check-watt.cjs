// ワットの付きまとい・個室の前の待ち・普段の一言・レックスの外出禁止を、実際の画面で確かめる（2026-12-23、app/drama.ts）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-watt.cjs [写真の保存先]。IPHONE=1 で 932×430
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || '/tmp';
  const vp = process.env.IPHONE ? { width: 932, height: 430 } : { width: 844, height: 390 };
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0; const check = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const data = require('../src/data/drama_1223.json');
  const open = async (wing, id) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.errs = []; page.on('pageerror', (e) => page.errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 });
    await page.getByText('開発者メニュー').tap({ timeout: 20000 });
    await page.waitForTimeout(300);
    // ワット・レックス・モニカ・ココがそろう場面の入口から始め、その日の場面は済んだ事にする
    const idx = data.scenes.findIndex((x) => x.id === id);
    await page.evaluate(async ([w, n]) => {
      const row = () => [...document.querySelectorAll('small')].find((e) => /揉め事と良い出来事 \d/.test(e.textContent)).parentElement;
      const at = () => Number(/(\d+)\//.exec(row().textContent)[1]) - 1;
      for (let i = 0; i < 90 && at() !== n; i++) [...row().querySelectorAll('button')].find((b) => b.textContent.trim() === '▶').click();
      [...row().querySelectorAll('button')].filter((b) => /を始める$/.test(b.textContent)).find((b) => (w === 'prison') === /奈落棟/.test(b.textContent)).click();
    }, [wing, idx]);
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 25000 });
    await page.evaluate(async (w) => {
      const { G, sim } = window.__fc; const s = G.state; const h = await window.__fc.audit();
      h.dramaOf(s).today = { ...h.dramaOf(s).today, done: true };
      const ids = h.NPC_IDS.filter((x) => s.actors[x]);
      for (const x of ids) { const a = s.actors[x]; a.goal = undefined; a.talkCd = { hero: s.simTime + 1e7 }; a.house = w; }
      s.actors.hero.house = w; s.phaseLeft = 109000; // 夕食の後（20:30〜）
      
      const room = w === 'prison' ? 'prison_cells' : 'living_common';
      const r = window.__fc.rooms[room] ? room : 'dining';
      window.__room = r;
      sim.placeIn(s, 'hero', r); 
    }, wing);
    return { ctx, page };
  };
  const at = (page, id) => page.evaluate((x) => { const s = window.__fc.G.state; const a = s.actors[x]; const v = s.actors.npc_03_kurose; return a && { room: a.pos.room, x: a.pos.x, y: a.pos.y, vr: v?.pos.room, d: v ? Math.abs(a.pos.x - v.pos.x) + Math.abs(a.pos.y - v.pos.y) : -1, b: a.bubble?.text, dir: a.pos.dir }; }, id);
  const W = 'npc_24_watt', C = 'npc_03_kurose', X = 'npc_25_rex', M = 'npc_26_monica';
  const part = process.env.PART; // 0〜3 で一つずつ
  await Promise.all([
    async () => { // 付いて回る（生活棟・奈落棟）
      for (const wing of ['living', 'prison']) {
        const { ctx, page } = await open(wing, 'W2');
        await page.evaluate(async ([w, c]) => { const { G, sim } = window.__fc; const s = G.state; for (const x of [w, c]) if (!s.actors[x]) return; const h = s.actors.hero.pos; sim.placeIn(s, c, h.room, { x: h.x + 3, y: h.y }); sim.placeIn(s, w, h.room, { x: h.x - 6, y: h.y }); }, [W, C]);
        const seen = [];
        for (let i = 0; i < 14; i++) {
          await page.evaluate((c) => { const { G } = window.__fc; const s = G.state; const a = s.actors[c]; if (a) a.busyUntil = s.simTime + 1500; }, C);
          await page.waitForTimeout(700);
          seen.push(await at(page, W));
          if (i === 9) await page.screenshot({ path: `${out}/watt_follow_${wing}_${vp.width}.png` });
        }
        const near = seen.filter((p) => p && p.room === p.vr && p.d >= 1 && p.d <= 6).length;
        check(`付いて回る（${wing}）：ココの2〜6マス後ろに来る`, near >= 5, `近い ${near}/14、最後 ${JSON.stringify(seen.at(-1))}`);
        check(`付いて回る（${wing}）：エラーなし`, !page.errs.length, page.errs.join('/'));
        await ctx.close();
      }
    },
    async () => { // 個室の前で待つ
      const { ctx, page } = await open('living', 'W2');
      await page.evaluate(async (c) => { const { G, sim } = window.__fc; const h = await window.__fc.audit(); const s = G.state; sim.placeIn(s, c, h.homeOf(s, c)); const d = window.__fc.rooms.living_hallway.doors.find((x) => x.to === h.homeOf(s, c)); const p = h.doorApproach(window.__fc.rooms.living_hallway, d)[0]; window.__door = p; sim.placeIn(s, 'hero', 'living_hallway', { x: p.x - 4, y: p.y + 3 }); }, C);
      let ok = null;
      for (let i = 0; i < 90 && !ok; i++) {
        await page.evaluate((c) => { const { G } = window.__fc; const s = G.state; s.actors[c].busyUntil = s.simTime + 1500; }, C);
        await page.waitForTimeout(500);
        const p = await at(page, W); const w = await page.evaluate(() => ({ d: window.__door, wait: window.__fc.G.state.drama?.wait }));
        if (p?.room === 'living_hallway' && w.wait?.n && Math.abs(p.x - w.d.x) <= 2 && Math.abs(p.y - w.d.y) <= 3) ok = { p, ...w };
      }
      check('個室の前で待つ：扉の近くに立ち、扉の真ん前はふさがない', !!ok && !(ok.p.x === ok.d.x && ok.p.y === ok.d.y), JSON.stringify(ok ?? { ...(await at(page, W)), ...(await page.evaluate((x) => { const s = window.__fc.G.state; const a = s.actors[x]; return { door: window.__door, wait: s.drama?.wait, goal: a.goal, path: a.path.length, step: !!a.step, hero: s.actors.hero.pos, busy: (a.busyUntil ?? 0) - s.simTime, left: s.phaseLeft, hb: window.__fc.G.heroBusy }; }, W)) }));
      await page.screenshot({ path: `${out}/watt_wait_${vp.width}.png` });
      const line = await page.evaluate((w) => window.__fc.G.state.afterLines?.[w]?.lines?.[0], W);
      check('個室の前で待つ：話しかけた時の一言がある', !!line, JSON.stringify(line));
      check('個室の前で待つ：エラーなし', !page.errs.length, page.errs.join('/'));
      await ctx.close();
    },
    async () => { // 普段の一言（吹き出し）
      for (const [who, id] of [[X, 'R1'], [M, 'W6'], [W, 'W2']].filter(([w]) => !process.env.WHO || w === process.env.WHO)) {
        const { ctx, page } = await open('living', id);
        await page.evaluate(([a, c]) => { const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero.pos; if (!s.actors[a]) return; sim.placeIn(s, a, h.room, { x: h.x + 2, y: h.y + 1 }); sim.placeIn(s, c, h.room, { x: h.x + 5, y: h.y + 1 }); }, [who, C]);
        let got = null;
        for (let i = 0; i < 60 && !got; i++) { await page.waitForTimeout(400); const n = await page.evaluate((x) => { const s = window.__fc.G.state; return (s.drama?.bark?.n?.[x] ?? 0) && s.actors[x].bubble?.text; }, who); if (n) got = n; }
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/bark_${who}_${vp.width}.png` });
        check(`普段の一言（${who}）`, !!got, got ? String(got) : JSON.stringify(await page.evaluate(([x, c]) => { const s = window.__fc.G.state; const f = (i) => { const a = s.actors[i]; return a && { room: a.pos.room, x: a.pos.x, y: a.pos.y, goal: a.goal, busy: (a.busyUntil ?? 0) - s.simTime, sc: (a.sceneUntil ?? 0) - s.simTime, b: a.bubble?.text }; }; return { m: f(x), c: f(c), h: f('hero'), bark: s.drama?.bark, today: s.drama?.today, left: s.phaseLeft }; }, [who, C])));
        await ctx.close();
      }
    },
    async () => { // 外出禁止
      const { ctx, page } = await open('living', 'R1');
      const r = await page.evaluate(async (x) => { const { G } = window.__fc; const h = await window.__fc.audit(); const s = G.state; if (!s.actors[x]) return null; h.dramaOf(s).confine = { npc: x, day: s.day }; return h.homeOf(s, x); }, X);
      for (let i = 0; i < 80 && (await at(page, X))?.room !== r; i++) await page.waitForTimeout(500);
      const p = await at(page, X);
      check('外出禁止：レックスは自分の部屋にいる', !!r && p?.room === r, JSON.stringify({ r, room: p?.room, ...(await page.evaluate((x) => { const s = window.__fc.G.state; const a = s.actors[x]; return { phase: s.phase, left: s.phaseLeft, hero: s.actors.hero.pos.room, goal: a.goal, scene: (a.sceneUntil ?? 0) - s.simTime, busy: (a.busyUntil ?? 0) - s.simTime, hb: window.__fc.G.heroBusy }; }, X)) }));
      await ctx.close();
    },
  ].filter((_, i) => part === undefined || Number(part) === i).map((f) => f()));
  await browser.close();
  console.log(fails ? `${fails} 件 FAIL` : 'すべて OK');
  process.exit(fails ? 1 : 0);
})();
