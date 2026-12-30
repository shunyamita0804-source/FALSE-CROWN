// 館の出来事の流れの確かめ（2026-12-30 本人の実機の指摘）。実機 iPhone ではなく Playwright の Chromium。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-scene-flow.cjs [写真の保存先]。IPHONE=1 で 932×430、無ければ 844×390
// 1. 歩いている途中に話し込みへ留められた2人が、集まって場面が始まる（DAY4 リビングのロザリーとアレンが固まった件）
// 2. 「！」の人に話しかけると、ふつうの会話でなくその場面になる
// 3. モニカの個室：廊下での締めまで流れ、駆けつけた人はいつもの会話を始めない。モニカの部屋をノックしても「寝ているみたい」にならない
// 4. 個室の荷物は左の奥。クローゼットの前が空いて、どちらも調べられる（主人公と NPC の部屋）
// 5. 朝の番組：夜に歩いていた NPC が廊下のカメラに映る
const { chromium, devices } = require('playwright');
const data = require('../src/data/drama_1223.json');
const LIFE = require('../src/data/life_scenes.json');
(async () => {
  const out = process.argv[2] || null;
  const vp = process.env.IPHONE ? { width: 932, height: 430 } : { width: 844, height: 390 };
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0; const check = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async () => {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], viewport: vp, deviceScaleFactor: out ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 });
    await page.getByText('開発者メニュー').tap({ timeout: 20000 });
    await page.waitForTimeout(300);
    return { ctx, page, errs };
  };
  const shot = (page, n) => (out ? page.screenshot({ path: `${out}/flow_${n}_${vp.width}.png` }) : null);
  const drama = async (page, id) => {
    const idx = data.scenes.findIndex((x) => x.id === id);
    await page.evaluate((n) => {
      const row = () => [...document.querySelectorAll('small')].find((e) => /揉め事と良い出来事 \d/.test(e.textContent)).parentElement;
      const at = () => Number(/(\d+)\//.exec(row().textContent)[1]) - 1;
      for (let i = 0; i < 90 && at() !== n; i++) [...row().querySelectorAll('button')].find((b) => b.textContent.trim() === '▶').click();
      [...row().querySelectorAll('button')].find((b) => /を始める$/.test(b.textContent) && !/奈落棟/.test(b.textContent)).click();
    }, idx);
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 25000 });
  };
  /** 台詞を最後まで送る。選択は pick 番目。流れた文を返す */
  const run = async (page, pick = 0, onLine = null) => {
    const texts = []; let last = '', idle = 0, began = false;
    for (let i = 0; i < 500; i++) {
      await page.waitForTimeout(50);
      const st = await page.evaluate(() => { const d = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); return { t: d ? d.textContent : '', ch: document.querySelectorAll('.choose-dlg .choice-row .btn').length, busy: window.__fc.G.heroBusy, x: !!document.querySelector('.dlg-screen .talk-x') }; });
      if (st.ch) { began = true; idle = 0; await page.waitForTimeout(300); await page.evaluate((n) => document.querySelectorAll('.choose-dlg .choice-row .btn')[n]?.click(), pick); continue; }
      if (st.t && !st.x) { began = true; idle = 0; if (st.t !== last) { texts.push(st.t.replace('▼', '')); last = st.t; if (onLine) await onLine(st.t); } await page.evaluate(() => [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click()); continue; }
      if (began && !st.busy && ++idle > 8) break;
      if (!began && i > 260) break;
    }
    return texts;
  };
  /** ほかの人がたまたま声をかけに来て、確かめたい場面に割り込まないようにする（keep の人は動ける） */
  const quiet = (page, keep = []) => page.evaluate((keep) => { const s = window.__fc.G.state; s.phaseLeft = 1e9; for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.goal = undefined; a.talkCd = { ...a.talkCd, hero: 1e15 }; if (!keep.includes(a.id)) a.busyUntil = 1e15; } }, keep);
  const want = (process.env.ONLY || '1,2,3,4,5').split(',');

  // ---- 1・2. 話し込み ----
  // 顔ぶれは毎回替わるので、いる人の組から（ロザリーとアレンがいれば、その2人）
  const PAIRS = LIFE.pairs.filter((x) => x.a && x.b && !x.members && !x.gossip).sort((x, y) => (y.id === 'pair_kisaragi_allen') - (x.id === 'pair_kisaragi_allen')).map((x) => [x.id, x.a, x.b]);
  const stage = async (page) => {
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap();
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 25000 });
    await quiet(page);
    await page.waitForTimeout(700);
    return page.evaluate((PAIRS) => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
      const [id0, R, A] = PAIRS.find(([, a, b]) => s.actors[a] && s.actors[b]);
      s.day = 4; s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true;
      s.drama = { queue: [], count: {}, log: [], victims: [], clues: [], proof: 0, endAt: 1e15 };
      for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
      sim.standAll(s);
      for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'study');
      sim.placeIn(s, 'hero', 'dining', { x: 20, y: 11 });
      sim.placeIn(s, R, 'dining', { x: 16, y: 11 }); sim.placeIn(s, A, 'dining', { x: 27, y: 9 });
      // 2人とも、歩いている途中の1歩で留められる
      for (const id of [R, A]) { const a = s.actors[id]; a.busyUntil = 0; a.step = { x: a.pos.x + 1, y: a.pos.y, p: 0.4 }; }
      s.life = { ...(s.life ?? {}), bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {}, scenes: { trouble: undefined, troubleDone: [], pairsDone: [], rnd: {}, rndGen: {}, staged: { day: 4, key: 'x', id: id0, a: R, b: A, wing: 'living', room: 'dining', told: true } } };
      window.__sim0 = s.simTime;
      return [R, A];
    }, PAIRS);
  };
  const jobs = [];
  if (want.includes('1')) jobs.push(async () => {
    const { ctx, page, errs } = await open();
    const [R, A] = await stage(page);
    await page.waitForTimeout(900);
    await shot(page, 'pair_walk');
    let began = false, st;
    for (let i = 0; i < 80 && !began; i++) {
      await page.waitForTimeout(200);
      st = await page.evaluate(({ R, A }) => { const s = window.__fc.G.state; const p = (n) => ({ ...s.actors[n].pos, step: !!s.actors[n].step, b: s.actors[n].bubble?.text }); return { r: p(R), a: p(A), t: document.querySelector('.dlg-screen .dlg-box')?.textContent, ms: s.simTime - window.__sim0 }; }, { R, A });
      began = !!st.t;
    }
    await shot(page, 'pair_scene');
    check('歩いている途中に留められた2人が、集まって場面が始まる', began && Math.abs(st.r.x - st.a.x) + Math.abs(st.r.y - st.a.y) <= 4, JSON.stringify(st));
    const texts = await run(page);
    const end = await page.evaluate(({ R, A }) => { const s = window.__fc.G.state; return { done: s.life.scenes.staged?.done, busy: window.__fc.G.heroBusy, b: [s.actors[R].bubble?.text, s.actors[A].bubble?.text] }; }, { R, A });
    check('場面は最後まで流れ、「！」が残らない', texts.length > 1 && end.done && !end.busy && !end.b.some((x) => x === '！' || x === '…'), JSON.stringify(end));
    check('エラーなし（話し込み）', !errs.length, errs.join(' / '));
    await ctx.close();
  });
  if (want.includes('2')) jobs.push(async () => {
    const { ctx, page, errs } = await open();
    const [R, A] = await stage(page);
    // 主人公は遠くに立ち、まだ始まっていない「！」の人に話しかける
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'dining', { x: 40, y: 15 }); });
    await page.waitForFunction((n) => window.__fc.G.state.actors[n].bubble?.text === '！', R, { timeout: 20000 }).catch(() => {});
    const mark = await page.evaluate((n) => window.__fc.G.state.actors[n].bubble?.text, R);
    await page.evaluate((n) => window.__fc.G.interact({ kind: 'npc', id: n }), A);
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => ({ t: document.querySelector('.dlg-screen .dlg-box')?.textContent, x: !!document.querySelector('.dlg-screen .talk-x') }));
    check('「！」の人に話しかけると、いつもの会話ではなくその場面になる', mark === '！' && !!r.t && !r.x, JSON.stringify({ mark, ...r }));
    check('エラーなし（話しかけ）', !errs.length, errs.join(' / '));
    await ctx.close();
  });

  // ---- 3. モニカの個室 ----
  if (want.includes('3')) for (const pick of [0, 1, 2]) jobs.push(async () => {
    const { ctx, page, errs } = await open();
    await drama(page, 'M1');
    const need = await page.evaluate(async () => (await window.__fc.audit()).devCast('M1', 0).need);
    await quiet(page, need);
    for (let k = 0; k < 3 && !(await page.evaluate(() => !!window.__fc.G.state.drama.visit)); k++) await run(page, 0);
    // ここからは、だれでも声をかけに来られる状態に戻す（場面の後の「間」を確かめるため）
    await page.evaluate(() => { const s = window.__fc.G.state; for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.talkCd = {}; if (a.busyUntil > 1e14) a.busyUntil = 0; } });
    await page.evaluate(async (n) => {
      const { G, sim, rooms } = window.__fc; const h = await window.__fc.audit(); const s = G.state;
      const d = rooms.living_hallway.doors.find((x) => x.to === h.homeOf(s, n)); window.__door = d;
      sim.placeIn(s, 'hero', 'living_hallway', h.doorApproach(rooms.living_hallway, d)[0]);
      await new Promise((r) => setTimeout(r, 300)); G.interact({ kind: 'door', door: d }, true);
    }, 'npc_26_monica');
    let hallShot = false;
    const texts = await run(page, pick, async (t) => { if (!hallShot && await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room === 'living_hallway') && /見ている|目が合った|響いた/.test(t)) { hallShot = true; await page.waitForTimeout(700); await shot(page, `monica${pick}_hall`);
      const off = await page.evaluate(() => { const s = window.__fc.G.state, w = window.__fc.field().cameras.main.worldView, TILE = 64, h = s.actors.hero.pos; return Object.values(s.actors).filter((a) => a.id === 'hero' || (a.pos.room === h.room && Math.abs(a.pos.x - h.x) + Math.abs(a.pos.y - h.y) <= 4)).map((a) => { const x = (a.pos.x + 0.5) * TILE, y = (a.pos.y + 0.5) * TILE; return { id: a.id, ok: x > w.x && x < w.right && y > w.y && y < w.y + w.height * 0.8 }; }); });
      check(`モニカの個室（選択${pick + 1}）：廊下の場面で、主人公と駆けつけた人が画面に映っている`, off.length > 1 && off.every((o) => o.ok), JSON.stringify(off)); } });
    const st = await page.evaluate(() => { const s = window.__fc.G.state; return { room: s.actors.hero.pos.room, hush: Object.keys(s.drama.hush ?? {}), q: s.drama.queue.map((x) => x.id), modal: window.__fc.layer().modal }; });
    check(`モニカの個室（選択${pick + 1}）：廊下での締めまで流れる`, st.room === 'living_hallway' && /すぐに広まる/.test(texts[texts.length - 1] ?? '') && st.q.includes('M3'), JSON.stringify({ ...st, last: texts.slice(-6) }));
    await shot(page, `monica${pick}_end`);
    // 10 秒立っていても、だれもいつもの会話を始めない。駆けつけた人は離れていく
    let talk = false;
    for (let i = 0; i < 50; i++) { await page.waitForTimeout(200); talk ||= await page.evaluate(() => !!document.querySelector('.dlg-screen .talk-x')); }
    const came = st.hush.filter((n) => n !== 'npc_26_monica');
    const away = await page.evaluate((ids) => ids.map((n) => { const s = window.__fc.G.state, a = s.actors[n], h = s.actors.hero; return a.pos.room !== h.pos.room || Math.abs(a.pos.x - h.pos.x) + Math.abs(a.pos.y - h.pos.y) > 3; }), came);
    check(`モニカの個室（選択${pick + 1}）：その後10秒、駆けつけた人がいつもの会話を始めない・離れていく`, !talk && came.length > 0 && away.every(Boolean), JSON.stringify({ talk, came, away }));
    // 話しかけても、いつものコマンドは開かない
    await page.evaluate((n) => { const { G, sim } = window.__fc; const s = G.state, h = s.actors.hero; sim.placeIn(s, n, h.pos.room, { x: h.pos.x + 1, y: h.pos.y }); s.actors[n].busyUntil = s.simTime + 6000; G.interact({ kind: 'npc', id: n }); }, came[0]);
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => ({ t: document.querySelector('.dlg-screen .dlg-box')?.textContent, x: !!document.querySelector('.dlg-screen .talk-x') }));
    await shot(page, `monica${pick}_talk`);
    check(`モニカの個室（選択${pick + 1}）：話しかけると、出来事を受けた一言だけ`, !!r.t && !r.x, JSON.stringify(r));
    await run(page);
    // 朝の、まだ起きる時刻より前の扱いにして、モニカの部屋をノックする
    const k = await page.evaluate(async () => { const { G } = window.__fc; const s = G.state; s.phase = 'morning'; s.phaseLeft = 1000 * 60 * 7; window.__fc.sim.placeIn(s, 'hero', 'living_hallway'); await new Promise((r) => setTimeout(r, 200)); G.interact({ kind: 'door', door: window.__door }); await new Promise((r) => setTimeout(r, 1500)); return document.body.innerText; });
    check(`モニカの個室（選択${pick + 1}）：ノックしても「寝ているみたい」にならない`, !/眠って|寝ている|まだ起きて/.test(k) && /扉は開かない/.test(k), k.replace(/\s+/g, ' ').slice(-120));
    check(`エラーなし（モニカ${pick + 1}）`, !errs.length, errs.join(' / '));
    await ctx.close();
  });

  // ---- 4. 荷物とクローゼット ----
  if (want.includes('4')) jobs.push(async () => {
    const { ctx, page, errs } = await open();
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap();
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 25000 });
    await quiet(page); await page.waitForTimeout(700);
    const rooms = await page.evaluate(() => Object.keys(window.__fc.rooms).filter((r) => /^bedroom_/.test(r)));
    for (const [i, room] of rooms.entries()) {
      const r = await page.evaluate(async (room) => {
        const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.phase = 'house';
        for (const a of Object.values(s.actors)) if (a.id !== 'hero') { a.busyUntil = 1e15; a.talkCd = { hero: 1e15 }; }
        const props = sim.furnitureOf(room).props.filter((p) => p.id.startsWith('baggage_') && !p.id.endsWith('_shadow'));
        const near = {};
        const res = {};
        for (const [kind, x, y] of [['bag', 5, 5], ['closet', 16, 4]]) {
          sim.placeIn(s, 'hero', room, { x, y }); s.actors.hero.pos.dir = 'up';
          await new Promise((q) => setTimeout(q, 250));
          near[kind] = { ...s.actors.hero.pos };
          const a = window.__fc.field().findTarget(); res[kind] = a && (a.ins?.id ?? a.kind);
        }
        return { props: props.map((p) => [p.id, p.x + p.w / 2, p.y + p.h]), near, res };
      }, room);
      const ok = r.props.every((p) => Math.abs(p[1] - 356) < 3 && p[2] === 290) && r.near.bag.x === 5 && r.near.bag.y === 5 && r.near.closet.x === 16 && r.near.closet.y === 4 && /^bag_/.test(r.res.bag) && /^closet_/.test(r.res.closet);
      if (!ok || i === 0) check(`${room}：荷物は左の奥、クローゼットの前に立てて、どちらも調べられる`, ok, JSON.stringify(r));
      if (i < 3 || /coco|kurose|kisaragi/.test(room)) { await page.evaluate((room) => window.__fc.sim.placeIn(window.__fc.G.state, 'hero', room, { x: 8, y: 6 }), room); await page.waitForTimeout(900); await shot(page, `bag_${room}`); }
    }
    check(`個室 ${rooms.length} 室を確かめた・エラーなし`, rooms.length > 0 && !errs.length, errs.join(' / '));
    await ctx.close();
  });

  // ---- 5. 朝の番組 ----
  if (want.includes('5')) jobs.push(async () => {
    const { ctx, page, errs } = await open();
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /朝の番組/.test(x.textContent)); b?.click(); });
    await page.waitForFunction(() => !!window.__fc.G.state, null, { timeout: 25000 });
    const seen = await page.evaluate(() => {
      const s = window.__fc.G.state; const ids = Object.keys(s.actors).filter((n) => n !== 'hero' && s.actors[n].alive);
      (s.tv.cam ??= {})[s.day - 1] = [{ kind: 'visit', a: 'hero', b: ids[2] }, { kind: 'roam', a: ids[0], b: ids[1], cam: 'H2', place: 'talk_room', place2: 'fridge' }];
      return ids.slice(0, 3);
    });
    const got = [];
    for (let i = 0; i < 500 && got.length < 2; i++) {
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => { const c = document.querySelector('.tv-clip.cam'); const on = c && document.querySelector('.mode-clip'); return on ? { n: c.querySelectorAll('.tv-clip-p').length, telop: c.textContent.replace(/\s+/g, ' ').slice(0, 60), line: document.querySelector('.tv-stage')?.innerText.slice(-160) } : null; });
      if (r && !got.some((g) => g.telop.slice(0, 14) === r.telop.slice(0, 14))) { await page.waitForTimeout(2600); got.push(r); await shot(page, `show_cam${got.length}`); }
      await page.evaluate(() => { const el = document.elementFromPoint(innerWidth / 2, innerHeight * 0.85); el?.click(); });
      await page.mouse.click(vp.width / 2, vp.height * 0.85);
    }
    check('朝の番組：主人公の訪問は2人が映り、続けて歩いていた NPC 2人が映る', got.length === 2 && got.every((g) => g.n === 2), JSON.stringify({ seen, got }));
    check('エラーなし（番組）', !errs.length, errs.join(' / '));
    await ctx.close();
  });
  // 番組は長いので先に始める
  if (want.includes('5')) jobs.unshift(jobs.pop());
  // 4 つずつ並べて流す
  const next = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j().catch((e) => check('途中で止まった', false, String(e).slice(0, 400))); };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close();
  console.log(fails ? `${fails} FAIL` : '全部 OK');
  process.exit(fails ? 1 : 0);
})();
