// 揉め事と良い出来事（2026-12-23、app/drama.ts・data/drama_1223.json）を、開発者メニューの入口から実際に流して確かめる。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-drama.cjs [写真の保存先]
// IPHONE=1 で 932×430、無ければ 844×390。SHARD=0/4 で場面を分ける。ONLY=visit で個室の誘いだけ、ONLY=sweep で全場面だけ、CASES=W1,R1 で選んで
const { chromium, devices } = require('playwright');
const data = require('../src/data/drama_1223.json');
(async () => {
  const out = process.argv[2] || null;
  const dev = { ...(process.env.IPHONE ? devices['iPhone 14 Pro landscape'] : devices['iPhone 13 landscape']), viewport: process.env.IPHONE ? { width: 932, height: 430 } : { width: 844, height: 390 } };
  const vp = process.env.IPHONE ? '932' : '844';
  const only = process.env.ONLY;
  const [si, sn] = (process.env.SHARD || '0/1').split('/').map(Number);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0, oks = 0; const check = (n, ok, d = '') => { if (ok) oks++; else fails++; if (!ok || !process.env.QUIET) console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async () => {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: process.env.SCALE ? Number(process.env.SCALE) : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 });
    await page.getByText('開発者メニュー').tap({ timeout: 20000 });
    await page.waitForTimeout(300);
    return { ctx, page, errs };
  };
  // 開発者メニューの「揉め事と良い出来事」を ▶ で送って始める
  const start = async (page, id, wing) => {
    const idx = data.scenes.findIndex((x) => x.id === id);
    await page.evaluate(async (n) => {
      const row = () => [...document.querySelectorAll('small')].find((e) => /揉め事と良い出来事 \d/.test(e.textContent)).parentElement;
      const at = () => Number(/(\d+)\//.exec(row().textContent)[1]) - 1;
      for (let i = 0; i < 90 && at() !== n; i++) [...row().querySelectorAll('button')].find((b) => b.textContent.trim() === '▶').click();
    }, idx);
    await page.evaluate((w) => {
      const row = [...document.querySelectorAll('small')].find((e) => /揉め事と良い出来事 \d/.test(e.textContent)).parentElement;
      const bs = [...row.querySelectorAll('button')].filter((b) => /を始める$/.test(b.textContent));
      (w === 'prison' ? bs.find((b) => /奈落棟/.test(b.textContent)) : bs.find((b) => !/奈落棟/.test(b.textContent))).click();
    }, wing);
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 25000 });
  };
  // 関係のない人が先に話しかけてくると、確かめたい場面が始まらないので、その人たちは立ち止まらせておく
  const quiet = (page, id) => page.evaluate(async (x) => { const h = await window.__fc.audit(); const s = window.__fc.G.state; const { need } = h.devCast(x, 0); for (const n of h.NPC_IDS) if (s.actors[n]) { s.actors[n].goal = undefined; s.actors[n].talkCd = { ...s.actors[n].talkCd, hero: s.simTime + 1e7 }; if (!need.includes(n)) s.actors[n].busyUntil = s.simTime + 1e7; } }, id);
  const LAYOUT = () => {
    const bad = [];
    const box = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop();
    if (box) {
      const b = box.getBoundingClientRect();
      if (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1) bad.push('台詞の枠がはみ出し');
      for (const e of box.querySelectorAll('*')) if (e.scrollHeight > e.clientHeight + 6 && getComputedStyle(e).overflow !== 'visible' && e.clientHeight > 0) bad.push(`文が切れ:${e.className}`);
    }
    for (const e of document.querySelectorAll('.choose-dlg .btn, .choose-dlg .text, .choose-dlg h2, .choose-dlg .title')) {
      const b = e.getBoundingClientRect();
      if (b.width && (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1)) bad.push(`選択肢がはみ出し:${e.textContent.slice(0, 20)}`);
      if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth) bad.push(`選択肢が切れ:${e.textContent.slice(0, 20)}`);
    }
    return bad;
  };
  /** 場面が終わるまで台詞を送る。選択肢は pick 番目。流れた文を返す */
  const run = async (page, tag, pick, { shots = {}, max = 420 } = {}) => {
    const texts = []; const bad = new Set(); let chosen = null, idle = 0, began = false, last = '';
    for (let i = 0; i < max; i++) {
      await page.waitForTimeout(55);
      const st = await page.evaluate((layout) => {
        const dlg = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop();
        const ch = [...document.querySelectorAll('.choose-dlg .choice-row .btn')];
        const G = window.__fc.G;
        // 関係のない人のふつうの会話が先に始まっていたら、× で閉じて場面を待つ（ゲームでも同じ順になる）
        const x = document.querySelector('.dlg-screen .talk-x');
        if (x) { x.click(); return { t: '', ch: [], busy: true, bad: [] }; }
        // eslint-disable-next-line no-eval
        return { t: dlg ? dlg.textContent : '', ch: ch.map((b) => ({ t: b.textContent, off: b.disabled || b.classList.contains('disabled') })), busy: G.heroBusy, bad: (dlg || ch.length) ? eval(`(${layout})()`) : [] };
      }, LAYOUT.toString());
      for (const b of st.bad) bad.add(b);
      if (st.ch.length) {
        began = true; idle = 0;
        if (shots.choose && !chosen) await page.screenshot({ path: shots.choose });
        const open = st.ch.map((c, k) => [c, k]).filter(([c]) => !c.off);
        const k = open[pick % open.length][1];
        if (!chosen) chosen = st.ch.map((c) => c.t);
        await page.evaluate((n) => document.querySelectorAll('.choose-dlg .choice-row .btn')[n].click(), k);
        continue;
      }
      if (st.t) {
        began = true; idle = 0;
        if (st.t !== last) { texts.push(st.t); last = st.t; if (/[{}\[\]|]|undefined/.test(st.t)) bad.add(`印の残り:${st.t}`); }
        if (shots.line && texts.length === (shots.at || 3)) { await page.waitForTimeout(900); await page.screenshot({ path: shots.line }); shots.line = null; }
        await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); });
        continue;
      }
      if (began && !st.busy && ++idle > 6) break;
      if (!began && i > 260) break;
    }
    return { began, chosen, texts, bad: [...bad] };
  };

  // ---- 1. 個室の誘い：受ける → 歩いて部屋に入る → 場面 → 廊下 → 次に話しかけると最初の一言 ----
  if (!only || only === 'visit') {
    const cases = [['S1', 'npc_19_celine', /いくじなし/], ['S2', 'npc_18_lance', null], ['M1', 'npc_26_monica', null], ['M8', 'npc_26_monica', null], ['S4', 'npc_04_mido', null], ['S3', 'npc_06_kiryu', null]].filter((_, i) => i % sn === si);
    await Promise.all(cases.map(async ([id, npc, re]) => {
      const { ctx, page, errs } = await open();
      await start(page, id, 'living');
      await quiet(page, id);
      const a = await run(page, id, 0, { shots: out ? { line: `${out}/visit_${id}_line_${vp}.png`, choose: `${out}/visit_${id}_choose_${vp}.png` } : {} });
      // 困りごとなど、別の場面が先に始まった時は、続けて確かめたい場面まで送る（ゲームでも、済んだ後に始まる）
      for (let k = 0; k < 2 && await page.evaluate(() => { const d = window.__fc.G.state.drama; return !d.visit && !!d.today && !d.today.done; }); k++) { const r = await run(page, id, 0); a.bad.push(...r.bad); a.chosen = r.chosen; }
      const v = await page.evaluate(() => { const s = window.__fc.G.state; return s.drama.visit && { ...s.drama.visit, now: s.simTime }; });
      check(`${id}（${vp}）：近づくと誘われ、受けると部屋で待つ`, a.began && !!v && !a.bad.length, JSON.stringify({ c: a.chosen, bad: a.bad, v: !!v }));
      if (v) {
        // 廊下の扉の前へ置いて、扉から入る（ふつうの「2 人の話」が始まらず、続きの場面が始まる）
        await page.evaluate(async (n) => {
          const { G, sim, rooms } = window.__fc; const h = await window.__fc.audit(); const s = G.state;
          const home = h.homeOf(s, n); const d = rooms.living_hallway.doors.find((x) => x.to === home);
          sim.placeIn(s, 'hero', 'living_hallway', h.doorApproach(rooms.living_hallway, d)[0]);
          await new Promise((r) => setTimeout(r, 1200));
          G.interact({ kind: 'door', door: d }, true);
        }, npc);
        const b = await run(page, id, 0, { shots: out ? { line: `${out}/visit_${id}_room_${vp}.png`, at: 2 } : {} });
        const w = await page.evaluate((n) => { const s = window.__fc.G.state; return { room: s.actors.hero.pos.room, after: s.afterLines?.[n]?.lines?.[0], q: s.drama.queue.map((x) => x.id), cnt: s.drama.count, acc: !!s.drama.accuse }; }, npc);
        check(`${id}（${vp}）：部屋に入ると続きが始まり、終わると廊下に出る`, b.began && w.room === 'living_hallway' && !b.bad.length && !!w.after, JSON.stringify({ n: b.texts.length, last: b.texts.slice(-2), ...w, bad: b.bad }));
        // 次に話しかける
        await page.evaluate((n) => { const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero; sim.placeIn(s, n, h.pos.room, { x: h.pos.x + 1, y: h.pos.y }); const x = s.actors[n]; x.goal = undefined; x.path = []; x.route = []; x.busyUntil = s.simTime + 60000; G.interact({ kind: 'npc', id: n }); }, npc);
        await page.waitForTimeout(1800);
        const txt = await page.evaluate(() => document.body.innerText);
        const want = (w.after?.[0] || '').replace(/\{[^}]*\}/g, '').split('。')[0].slice(0, 8);
        check(`${id}（${vp}）：次に話しかけると、最初の一言から始まる`, re ? re.test(txt) : txt.replace(/\s/g, '').includes(want), want);
        if (out) await page.screenshot({ path: `${out}/visit_${id}_after_${vp}.png` });
      }
      check(`${id}（${vp}）：エラーなし`, errs.length === 0, errs.join(' / '));
      await ctx.close();
    }));
  }

  // ---- 2. 全部の場面を、棟ごとに 1 回ずつ（選択肢は場面ごとにずらす）----
  if (!only || only === 'sweep') {
    const want = process.env.CASES ? process.env.CASES.split(',') : null;
    const list = data.scenes.filter((x) => x.kind !== 'visit' && (!want || want.includes(x.id))).flatMap((x) => [x.rooms.L ? [x, 'living'] : null, x.rooms.P ? [x, 'prison'] : null].filter(Boolean)).filter((_, i) => i % sn === si);
    const { ctx, page, errs } = await open();
    await start(page, 'H7', 'living');
    await run(page, 'H7', 0);
    let k = 0;
    // いまの顔ぶれで足りる場面から流し、足りなくなったら、その場面の入口から新しい大会を始める
    const left = [...list];
    while (left.length) {
      k++;
      const fit = await page.evaluate(async (ids) => { const h = await window.__fc.audit(); const s = window.__fc.G.state; for (const [i, id] of ids.entries()) for (let n = 0; n < 9; n++) if (h.devCast(id, n).need.every((x) => s.actors[x])) return [i, n]; return null; }, left.map(([x]) => x.id));
      let [at, cast] = fit ?? [0, 0];
      if (!fit) {
        await page.reload(); await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 });
        await page.getByText('開発者メニュー').tap({ timeout: 20000 }); await page.waitForTimeout(300);
        await start(page, left[0][0].id, left[0][1]);
        await page.waitForTimeout(200);
      }
      const [sc, wing] = left.splice(at, 1)[0];
      const before = errs.length;
      const pick = Number(process.env.PICK ?? (k + si)) % Math.max(1, sc.options.length);
      const tag = `${sc.id}/${wing}#${pick}`;
      await page.evaluate(async ([id, w, n, wear, gender]) => {
        const { G, sim, art } = window.__fc; const h = await window.__fc.audit(); const s = G.state;
        const { need, vars } = h.devCast(id, n);
        // 顔ぶれ：要る人と、台詞のある人を多めに同じ棟へ
        s.afterLines = {}; s.drama = undefined; s.flags = Object.fromEntries(Object.entries(s.flags).filter(([k]) => !k.startsWith('dr_')));
        if (gender) { s.hero.gender = gender; art.setHeroGender(gender); }
        const ids = h.NPC_IDS.filter((x) => s.actors[x]);
        ids.forEach((x, i) => { const a = s.actors[x]; const on = need.includes(x) || (i + n) % 2 === 0; a.alive = on || a.alive; a.house = on ? w : (w === 'prison' ? 'living' : 'prison'); a.sceneUntil = undefined; a.busyUntil = need.includes(x) ? 0 : s.simTime + 1e7; a.talkCd = { hero: s.simTime + 1e7 }; a.goal = undefined; a.pieces = 5; });
        s.actors.hero.house = w; s.actors.hero.pieces = 5;
        const D = ids.find((x) => !need.includes(x)); if (D) { s.actors[D].alive = false; s.actors[D].eliminatedDay = 1; }
        for (const x of ids) if (s.actors[x].alive) sim.placeIn(s, x, s.actors[x].house === 'prison' ? 'prison_cells' : 'dining');
        s.phase = 'night'; s.phaseLeft = (wear ? 100 : 180) * 1000;
        s.today.mainRanking = ['hero', ...need, ...ids.filter((x) => !need.includes(x))].slice(0, 10);
        s.lover = undefined;
        h.devDrama(s, id, n);
      }, [sc.id, wing, cast, sc.time === 'wear', sc.when && sc.when.hero]);
      const shot = out && want ? { line: `${out}/sweep_${sc.id}_${wing}_line_${vp}.png`, choose: `${out}/sweep_${sc.id}_${wing}_choose_${vp}.png` } : {};
      const isDone = () => page.evaluate((id) => !!(window.__fc.G.state.drama?.count?.[id] ?? 0), sc.id);
      let r = await run(page, tag, pick, { shots: shot });
      // 別の出来事が先に流れた時は、続けて確かめたい場面まで送る
      if (r.began && !(await isDone())) { const other = r.texts.slice(0, 2).join(' / '); r = await run(page, tag, pick, { shots: shot }); console.log(`     ${tag}：先に別の出来事「${other}」`); }
      const w = await page.evaluate((id) => { const s = window.__fc.G.state; return { done: !!(s.drama?.count?.[id] ?? 0), busy: window.__fc.G.heroBusy, room: s.actors.hero.pos.room }; }, sc.id);
      check(tag, r.began && w.done && !w.busy && !r.bad.length && errs.length === before, JSON.stringify({ n: r.texts.length, ...w, bad: r.bad, err: errs.slice(before) }) + (r.began ? '' : ' 始まらない'));
      if (!r.began || !w.done) { await page.screenshot({ path: `/tmp/shots/fail_${sc.id}_${wing}.png` }); }
    }
    await ctx.close();
  }
  await browser.close();
  console.log(`${oks} OK・${fails} FAIL`);
  process.exit(fails ? 1 : 0);
})();
