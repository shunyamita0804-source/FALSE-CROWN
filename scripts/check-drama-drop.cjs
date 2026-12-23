// 揉め事と良い出来事・個室の誘いの途中でアプリが落ちても、「つづきから」で先へ進めるか（2026-12-24）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-drama-drop.cjs   CASES=S1,M1（誘い）・W1（ふつうの場面）で選んで
// 落とす所：a 誘いを受けた直後／b 部屋の場面の途中／c ふつうの場面の途中。保存の合図は出さずに読み込み直す。Playwright（実機ではない）
const { chromium, devices } = require('playwright');
const data = require('../src/data/drama_1223.json');
const HOST = { S1: 'npc_19_celine', S2: 'npc_18_lance', M1: 'npc_26_monica', M8: 'npc_26_monica' };
const CASES = (process.env.CASES || 'S1,M1,M8,W1,R1,M3').split(',');
(async () => {
  const browser = await chromium.launch();
  let fails = 0; const check = (n, ok, d) => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${JSON.stringify(d)}`); };
  const look = (page) => page.evaluate(() => {
    const G = window.__fc.G, s = G.state; const x = document.querySelector('.dlg-screen .talk-x');
    return { x: !!x, t: [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.textContent ?? '', ch: document.querySelectorAll('.choose-dlg .choice-row .btn').length, busy: G.heroBusy, act: G.fieldActive, room: s?.actors.hero.pos.room, phase: s?.phase, day: s?.day, visit: !!s?.drama?.visit, cnt: s?.drama?.count, today: s?.drama?.today && { id: s.drama.today.id, done: s.drama.today.done } };
  });
  const step = (page) => page.evaluate(() => { const x = document.querySelector('.dlg-screen .talk-x'); if (x) return x.click(); const c = document.querySelector('.choose-dlg .choice-row .btn'); if (c) return c.click(); [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click(); });
  /** 台詞を送る。n 個見たら止まる（無ければ終わりまで） */
  const play = async (page, n = 999) => { let seen = 0, idle = 0, last = ''; for (let i = 0; i < 500; i++) { await page.waitForTimeout(60); const v = await look(page); if (v.x) { await step(page); continue; } if (v.t || v.ch) { idle = 0; if (v.t !== last) { last = v.t; if (++seen >= n) return seen; } await step(page); } else if (seen && !v.busy && ++idle > 8) return seen; else if (!seen && i > 200) return 0; } return seen; };
  const reopen = async (page) => {
    await page.reload(); await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 });
    for (let i = 0; i < 60; i++) { const b = page.getByRole('button', { name: 'つづきから', exact: true }); if (await b.count()) { await b.tap({ timeout: 2000 }).catch(() => {}); break; } if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {}); await page.waitForTimeout(300); }
    return page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 20000 }).then(() => true, () => false);
  };
  const calm = (page, id) => page.evaluate(async (x) => { const h = await window.__fc.audit(); const s = window.__fc.G.state; const { need } = h.devCast(x, 0); for (const n of h.NPC_IDS) if (s.actors[n]) { s.actors[n].goal = undefined; s.actors[n].talkCd = { ...s.actors[n].talkCd, hero: s.simTime + 1e7 }; if (!need.includes(n)) s.actors[n].busyUntil = s.simTime + 1e7; } }, id);
  const enter = (page, npc) => page.evaluate(async (n) => {
    const { G, sim, rooms } = window.__fc; const h = await window.__fc.audit(); const s = G.state;
    const d = rooms.living_hallway.doors.find((x) => x.to === h.homeOf(s, n));
    sim.placeIn(s, 'hero', 'living_hallway', h.doorApproach(rooms.living_hallway, d)[0]); await new Promise((r) => setTimeout(r, 1200)); G.interact({ kind: 'door', door: d }, true);
  }, npc);
  /** 落とした後：時計が進み、歩けて、台詞を送り終えられる */
  const alive = async (page, tag, before) => {
    const a = await page.evaluate(() => window.__fc.G.state.simTime); const n = await play(page); await page.waitForTimeout(700); const v = await look(page); const b = await page.evaluate(() => window.__fc.G.state.simTime);
    check(tag, v.day === before.day && v.phase === before.phase && b > a && !v.busy && v.act, { 流れた台詞: n, ...v }); return v;
  };
  await Promise.all(CASES.map(async (id) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 }); const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 }); await page.getByText('開発者メニュー').tap({ timeout: 20000 }); await page.waitForTimeout(300);
    const row = `[...document.querySelectorAll('small')].find((e) => /揉め事と良い出来事 \\d/.test(e.textContent)).parentElement`;
    await page.evaluate(`(() => { const n = ${data.scenes.findIndex((x) => x.id === id)}; for (let i = 0; i < 90 && Number(/(\\d+)\\//.exec(${row}.textContent)[1]) - 1 !== n; i++) [...${row}.querySelectorAll('button')].find((b) => b.textContent.trim() === '▶').click(); [...${row}.querySelectorAll('button')].find((b) => /を始める$/.test(b.textContent) && !/奈落棟/.test(b.textContent)).click(); })()`);
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 25000 });
    await calm(page, id); await page.evaluate(() => window.__fc.G.save());
    if (HOST[id]) {
      await play(page); const b0 = await look(page); await page.waitForTimeout(300);
      if (!(await reopen(page))) { check(`${id} a 誘いを受けた直後`, false, await page.evaluate(() => document.body.innerText.slice(0, 300))); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/drop_${id}.png` }); return ctx.close(); }
      await calm(page, id); const v = await alive(page, `${id} a 誘いを受けた直後`, b0);
      if (!v.visit) { check(`${id} a 約束が残っている`, false, v); return ctx.close(); }
      await enter(page, HOST[id]); await play(page, 3); const b1 = await look(page);
      await reopen(page); await calm(page, id); const w = await alive(page, `${id} b 部屋の場面の途中`, b1);
      if (w.visit) { await enter(page, HOST[id]); const n = await play(page); const z = await look(page); check(`${id} b もう一度入ると続きが流れて、廊下に出る`, n > 1 && !z.visit && z.room === 'living_hallway', { n, ...z }); }
    } else {
      await play(page, 2); const b0 = await look(page); await reopen(page); await calm(page, id); await alive(page, `${id} c 場面の途中`, b0);
    }
    check(`${id} エラーなし`, !errs.length, errs); await ctx.close();
  }));
  await browser.close(); process.exit(fails ? 1 : 0);
})();
