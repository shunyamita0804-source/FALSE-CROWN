// ラスト・サバイバル：未報告が見つかった後の話し合い・断れるのは1回・布団の無い寝床・部屋の出来事・最後に帰った時の報告（2026-12-30 本人）。
// 「3つのコマンドが押せない」「卓に座る前に会議が始まる」「右の寝床が空いているのに床で寝る」が起きないかを、画面を動かして見る。実機ではない。
// npm run build → IPHONE=1 sh scripts/with-preview.sh node scripts/check-ls-judge.cjs /tmp/ls-judge（ONLY=last,find,found,refuse,third,ev,bed,mini,save）
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext, untappable } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || '/tmp/ls-judge'; fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser, { deviceScaleFactor: 1 })).newPage(), errors = [], bad = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message); });
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'NG  ', m); if (!c) bad.push(m); };
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const tick = async (n = 20) => { await page.evaluate((n) => { for (let k = 0; k < n; k++) window.__fc.G.tick(100); }, n); await page.waitForTimeout(40); };
  const top = () => page.evaluate(() => window.__fc.layer().top);
  const st = () => page.evaluate(() => {
    const G = window.__fc.G, s = G.state?.match?.state; if (!s?.p?.hero) return { hall: !!G.hall, id: G.state?.match?.id, phase: s?.phase };
    const g = s.teams?.[s.p.hero.team]; const h = G.state.actors.hero;
    return { hall: !!G.hall, id: G.state.match.id, phase: s.phase, stage: s.stage, t: s.t, left: 90000 - (s.t - s.phaseAt), alive: s.p.hero.alive, room: s.p.hero.room, out: s.p.hero.out, gather: window.__lsGather?.(), pos: h.pos, seat: h.seat?.id ?? null,
      act: G.hall?.hooks.fieldAct?.()?.act ?? null, top: window.__fc.layer().top, label: document.querySelector('.touch-act .act-label')?.textContent ?? '', board: !!document.querySelector('.ls-board, .ls-chatv'),
      pendAll: s.players.filter((x) => x !== 'hero' && window.__lsNpc?.(x).pend),
      mates: (g?.ids ?? []).filter((x) => x !== 'hero' && s.p[x].alive).map((x) => { const n = window.__lsNpc(x); return { id: x, out: !!s.p[x].out, chat: !!s.p[x].chat, pend: n.pend, walk: n.walk?.state ?? null, seat: !!G.state.actors[x].seat, x: G.state.actors[x].pos.x, y: G.state.actors[x].pos.y }; }) };
  });
  const setPos = (x, y, dir) => page.evaluate(({ x, y, dir }) => { const a = window.__fc.G.state.actors.hero; a.seat = undefined; a.pos.x = x; a.pos.y = y; if (dir) a.pos.dir = dir; a.path = []; a.route = []; a.step = undefined; a.goal = undefined; }, { x, y, dir });
  const walk = async (key, ms = 700) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(200); };
  const pressAct = async () => { const b = await page.locator('.touch-act button').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); };
  /** 扉：歩いて通る版でも、行動ボタンで通る版（部屋の出入りは行動ボタン。2026-12-24 本人）でも進む */
  const door = async (want) => { if ((await page.evaluate(() => document.querySelector('.touch-act .act-label')?.textContent)) === want) await pressAct(); };
  const click = (sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.offsetParent && !x.disabled).pop(); if (e) e.click(); return !!e; }, sel);
  const say = (re) => page.evaluate((src) => { const b = [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !e.disabled && new RegExp(src).test(e.textContent.trim())).pop(); if (b) b.click(); return !!b; }, re.source);
  /** 会話・場面の窓を送る */
  const pass = async () => {
    const t = await top();
    if (!t) return false;
    if (t === 'choose' || t === 'confirm') return click('.choose-dlg .choice-row .btn, .choose-dlg .btn');
    if (t === 'story') return click('.dlg-box');
    if (t === 'lsNight') return click('.ls-night-veil');
    if (t === 'lsWall') return click('.ls-wall-box .btn');
    for (const q of ['.lsm .btn', '.lsv', '.lss-stage', '.lss-dead', '.ls-tour-skip', '.dlg-box']) if (await click(q)) return true;
    return false;
  };
  /** 次の「小部屋へ」まで進める */
  const toRooms = async (stage) => {
    for (let k = 0; k < 1500; k++) {
      const s = await st();
      if (!s.alive) throw Error('hero died');
      if (s.stage === stage && s.phase === 'rooms') return s;
      await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) for (const q of ['w', 'f', 't']) m.p[id].g[q] = Math.max(m.p[id].g[q], 70); });
      if (s.phase === 'meet' && s.gather === 'morning' && !(await top())) { await setPos(10, 5); await walk('ArrowUp', 900); await door('進む'); await page.waitForTimeout(1500); continue; }
      if (s.phase === 'meet' && s.gather === 'walk' && !(await top())) { await setPos(10, 10); await walk('ArrowUp', 300); continue; }
      if (s.phase === 'meet' && (s.gather === 'table' || s.gather === 'talk')) {
        await page.evaluate(() => { window.__fcSubmit({ t: 'plan', dest: 'food' }); window.__fcSubmit({ t: 'ready' }); }); await tick(5); await pass(); await page.waitForTimeout(60); continue;
      }
      if (await pass()) { await page.waitForTimeout(120); continue; }
      if (s.phase === 'next' && !(await top())) { await setPos(17, 7); await walk('ArrowRight', 600); await door('入る'); await page.waitForTimeout(400); continue; }
      if (s.phase === 'sleep') { await page.evaluate(() => window.__fcAuto?.()); await tick(10); continue; }
      if (s.phase === 'meal') { await setPos(10, 9); await tick(5); await click('.ls-meal-go'); await page.waitForTimeout(100); continue; }
      if (!['rooms', 'meet'].includes(s.phase)) await page.evaluate(() => window.__fcAuto?.());
      await tick(5);
    }
    throw Error('did not reach rooms ' + stage + ' ' + JSON.stringify(await st()) + ' top=' + (await top()));
  };
  try {
    await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: 'ラスト・サバイバル', exact: true }).tap();
    for (let k = 0; k < 900; k++) { const s = await st(); if (s.hall && s.id === 'ls') break; await page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !e.disabled && /^(次へ|OK|閉じる|始める|はじめる|本番へ|2本と言う)$/.test(e.textContent.trim())).pop(); if (b) b.click(); else document.querySelector('.dlg-box')?.click(); }); await page.waitForTimeout(80); }
    const others = await page.evaluate(() => window.__fc.G.state.match.state.players.filter((id) => id !== 'hero').slice(0, 2));
    for (const to of others) { await page.evaluate((to) => window.__fcSubmit({ t: 'form', move: { t: 'invite', to } }), to); await tick(20); }
    for (let k = 0; k < 200 && !(await page.locator('.ls-formed').count()); k++) { if ((await top()) === 'talk' && !(await say(/^一緒に組む$/))) await page.keyboard.press('Escape'); await tick(10); }
    await click('.ls-formed .ls-x'); await page.waitForTimeout(300); await tick(3);
    await page.waitForTimeout(600); await click('.ls-rcp .btn'); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /^締め切る$/ }).click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(2600);
    for (let k = 0; k < 20 && (await st()).pos?.room !== 'ls_common'; k++) { if ((await st()).pos?.room === 'reception') { await setPos(10, 5); await walk('ArrowUp', 1200); } else { await setPos(18, 7); await walk('ArrowUp', 1000); } await tick(10); }
    console.log('arena', JSON.stringify(await st()), await top());
    if ((await st()).pos?.room !== 'ls_common') throw Error('did not enter the common room');
    const want = (n) => !process.env.ONLY || process.env.ONLY.split(',').includes(n);
    const clear = async () => { for (let k = 0; k < 40 && (await top()); k++) { if (!(await pass())) await page.keyboard.press('Escape'); await page.waitForTimeout(120); } };
    const [A, B] = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return m.teams[m.p.hero.team].ids.filter((x) => x !== 'hero'); });
    const fit = async (sel, label) => { const no = await untappable(page, sel); ok(!no.length, `${label}：指が届く ${no}`); };
    const texts = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent).map((e) => (e.disabled ? '×' : '') + e.innerText.replace(/\n+/g, '／')), sel);
    /** 全員を部屋の出来事が終わった形にして、報告の場面から始める。hide＝水2本のうち1本しか言わない人 */
    const toTalk = async (hide, before = () => {}) => {
      await page.evaluate(({ hide }) => {
        const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team];
        m.stage++; for (const x of g.ids) { const p = m.p[x]; p.alive = true; p.decl = undefined; p.ask = undefined; p.asked = false; p.answered = undefined; p.share = undefined; p.gave = false; p.inRoom = undefined; p.out = true; p.room = undefined; p.hid = {}; p.lay = []; for (const q of ['w', 'f', 't']) p.g[q] = 70; for (const it of Object.keys(p.bag)) { p.bag[it] = 0; p.got[it] = 0; p.known[it] = 0; } p.bag.water = p.got.water = x === hide ? 2 : 1; }
        g.table = []; g.judges = []; m.offers = [];
      }, { hide });
      await page.evaluate(before); await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.phase = 'declare'; m.phaseAt = m.t; });
      await page.evaluate(({ hide }) => { const m = window.__fc.G.state.match.state, z = Object.fromEntries(Object.keys(m.p.hero.bag).map((k) => [k, 0])); for (const x of m.players) if (x !== 'hero' && m.p[x].alive) m.p[x].decl = x === hide ? { ...z, water: 1 } : { ...m.p[x].got }; window.__fcSubmit({ t: 'declare', n: { ...z, water: 1 } }); }, { hide });
      for (let k = 0; k < 40 && (await st()).phase === 'declare'; k++) await tick(1);
      ok((await st()).phase === 'talk', `報告が終わって話す場面（${(await st()).phase}）`);
    };
    const asks = (list) => page.evaluate((list) => { const m = window.__fc.G.state.match.state; for (const x of m.players) if (x !== 'hero' && m.p[x].alive) m.p[x].ask = null; for (const [a, b] of list) if (a !== 'hero') m.p[a].ask = b; const h = list.find((x) => x[0] === 'hero'); window.__fcSubmit({ t: 'ask', to: h ? h[1] : null }); }, list);
    const js = () => page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; return { phase: m.phase, judges: g.judges, ev: (m.events[m.p.hero.team] ?? []).filter((e) => e.stage === m.stage && /stash|refus|shown/.test(e.kind)).map((e) => `${e.kind}:${e.who}>${e.to ?? ''}:${e.n ?? ''}`), share: Object.fromEntries(g.ids.map((x) => [x, m.p[x].share?.water ?? 0])) }; });
    /** 話し合いの間、出た文を集めて写真を撮る */
    const watch = async (tag, until, ms = 16000) => { const seen = []; const t0 = Date.now(); let n = 0; while (Date.now() - t0 < ms) { for (const x of await texts('.ls-c-say, .ls-c-line, .ls-c-act-head, .ls-c-side, .ls-c-log, .ls-chatv')) if (x && !seen.includes(x)) { seen.push(x); if (n < 9) await shot(`${tag}-${++n}`); } if (await until()) break; await page.waitForTimeout(120); } console.log('   ', seen.map((x) => x.slice(0, 260)).slice(-6).join('\n    ')); return seen; };
    await toRooms(1); await clear();
    // 夜：主人公は床、仲間は布団。ほかのチームも寝かせる
    const sleepAll = async () => {
      for (let k = 0; k < 60 && (await st()).pos.room !== 'ls_bed'; k++) { await clear(); await tick(1); await page.waitForTimeout(150); }
      await page.waitForTimeout(600); await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.players) if (id !== 'hero' && m.p[id].alive) window.__lsNpcDo(id, { t: 'bed', bed: m.p[id].team === m.p.hero.team ? 0 : -1 }); window.__fcSubmit({ t: 'bed', bed: -1 }); });
      for (let k = 0; k < 90 && (await st()).phase === 'sleep'; k++) { await page.locator('.ls-night-veil').click({ timeout: 150 }).catch(() => {}); await tick(3); await page.waitForTimeout(100); }
    };
    if (want('last')) {
      console.log('— 主人公が最後に帰る');
      const room = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.plan);
      await setPos({ water: 3, food: 7, supply: 13 }[room] ?? 7, 4); await walk('ArrowUp', 600); await door('入る'); await page.waitForTimeout(900);
      for (let k = 0; k < 500; k++) { await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.phaseAt = m.t - 20000; for (const id of m.players) { const w = id !== 'hero' && window.__lsNpc(id).walk; if (w && w.state === 'inside') w.until = 0; } }); await tick(2); const o = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return m.players.filter((x) => x !== 'hero' && m.p[x].alive && !m.p[x].out).length; }); if (!o) break; }
      let s = await st(); ok(s.phase === 'rooms' && !s.out && !!s.room, `仲間も他のチームも戻り、主人公だけ部屋にいる（${s.phase} ${s.room}）`);
      await page.waitForTimeout(2500); await page.evaluate(() => window.__fcSubmit({ t: 'leave' })); await page.waitForTimeout(1500);
      s = await st(); console.log('   ', s.phase, s.pos.room, s.pos.x, s.pos.y, 'seat', s.seat, 'board', s.board); await shot('last-1-back');
      ok(s.pos.room === 'ls_common' && !s.seat && !s.board, '帰った直後：まだ座っていないので、報告は開いていない');
      let early = 0; await page.keyboard.down('ArrowDown'); for (let k = 0; k < 10; k++) { await page.waitForTimeout(200); if ((await st()).board && !(await st()).seat) early++; } await page.keyboard.up('ArrowDown');
      for (let k = 0; k < 30; k++) { await page.waitForTimeout(150); const q = await st(); if (q.board && !q.seat) early++; }
      ok(!early, `歩いている間・立ち止まっている間（約6秒）も開かない（${early}）`); await shot('last-2-wait');
      await setPos(9, 9, 'right'); await page.waitForTimeout(400); await pressAct();
      const t0 = Date.now(); let sat = 0, board = 0; while (Date.now() - t0 < 8000 && !board) { const q = await st(); if (q.seat) sat ||= Date.now() - t0; if (q.board) board = Date.now() - t0; await page.waitForTimeout(40); }
      ok(sat > 0 && board >= sat && board < sat + 3500, `座ってから報告が開く（着席 ${sat}ms → 報告 ${board}ms）`); await shot('last-3-board');
    }
    if (want('find')) for (const act of ['table', 'pass']) {
      console.log(`— 主人公が見つける（${act}）`);
      await toTalk(A); await page.evaluate((A) => { const m = window.__fc.G.state.match.state; (m.events[m.p.hero.team] ??= []).push({ kind: 'refused', stage: m.stage - 1, at: m.t, who: A, to: 'hero' }); }, A);
      await asks([['hero', A]]); for (let k = 0; k < 60 && (await st()).phase !== 'judge'; k++) await tick(1);
      ok((await st()).phase === 'judge', `見つけると、選ぶ場面で止まる（${(await st()).phase}）`); await page.waitForTimeout(3500); await shot(`find-${act}-1`);
      await tick(400); await page.waitForTimeout(600); ok((await st()).phase === 'judge', '40秒たっても、選ぶまで先へ進まない'); await shot(`find-${act}-2`);
      console.log('    ', await top(), JSON.stringify(await texts('.ls-shown-acts .btn, .ls-c-side .btn, .ls-c-side button')));
      if (act === 'pass') { await click('.ls-gbv .ls-x, .ls-shown .ls-x, .ls-close .ls-x'); await page.waitForTimeout(700); await shot('find-pass-3-closed'); }
      const sel = act === 'pass' ? '.ls-c-side .btn' : '.ls-shown-acts .btn'; await fit(sel, act === 'pass' ? '卓の3つのボタン' : 'バッグの画面の3つのボタン');
      const b = page.locator(sel).filter({ hasText: act === 'pass' ? /見逃/ : /仲間へ/ }).first(); await b.tap({ timeout: 4000 }).catch((e) => ok(false, 'タップできない ' + String(e).slice(0, 200))); await page.waitForTimeout(500); await tick(2);
      const j = await js(); ok(j.phase !== 'judge', `押すと決まる ${JSON.stringify(j)}`); await page.waitForTimeout(1500); await shot(`find-${act}-4`); await clear();
    }
    if (want('found')) for (const [n, by] of [[1, A], [2, B]]) {
      console.log(`— 主人公が見つかる（${n}）`);
      await toTalk('hero'); await asks([[by, 'hero']]); await page.waitForTimeout(1200); await tick(3); await shot(`found${n}-1-asked`); console.log('    ', await top(), JSON.stringify(await texts('.ls-c-side .btn')));
      await fit('.ls-c-side .btn', '見せる・断る'); await page.locator('.ls-c-side .btn').first().tap(); await page.waitForTimeout(300);
      ok((await st()).phase === 'judge', `見せると、残りの2人の話し合いになる（${(await st()).phase}）`);
      await watch(`found${n}`, async () => (await st()).phase !== 'judge'); await page.waitForTimeout(900); await shot(`found${n}-z`); const j = await js(); console.log('    ', JSON.stringify(j));
      ok(j.ev.filter((x) => x.startsWith('stashSay')).length === 2 && j.ev.some((x) => x.startsWith('stashAct')), '2人が1人ずつ言って決まる'); await page.waitForTimeout(3500); await shot(`found${n}-zz`); await clear();
    }
    if (want('refuse')) {
      console.log('— 断る：1回目は通る、2回目は押せない');
      await toTalk('hero', () => { const m = window.__fc.G.state.match.state; m.events[m.p.hero.team] = (m.events[m.p.hero.team] ?? []).filter((e) => !(e.kind === 'refused' && e.who === 'hero')); });
      await asks([[A, 'hero'], [B, 'hero']]); await page.waitForTimeout(1200); await tick(3); await shot('refuse-1'); let b = await texts('.ls-c-side .btn'); console.log('    ', JSON.stringify(b)); ok(b.length === 2 && !b[1].startsWith('×'), '1回目は断れる');
      await page.locator('.ls-c-side .btn').nth(1).tap(); await page.waitForTimeout(700); await tick(2); await page.waitForTimeout(600); await shot('refuse-2'); b = await texts('.ls-c-side .btn'); console.log('    ', JSON.stringify(b)); ok(b.length === 2 && b[1].startsWith('×'), '2回目は断れない'); await fit('.ls-c-side .btn:not([disabled])', '見せる');
      await page.locator('.ls-c-side .btn').first().tap(); await page.waitForTimeout(400); ok((await st()).phase === 'judge', '見せると話し合いへ'); for (let k = 0; k < 80 && (await st()).phase === 'judge'; k++) { await page.waitForTimeout(150); await tick(1); } await clear();
    }
    if (want('third')) {
      console.log('— 仲間が仲間を見つけ、主人公が3人目');
      await toTalk(B); await page.evaluate((B) => { const m = window.__fc.G.state.match.state; (m.events[m.p.hero.team] ??= []).push({ kind: 'refused', stage: m.stage - 1, at: m.t, who: B, to: 'hero' }); }, B);
      await asks([[A, B]]); for (let k = 0; k < 90 && !(await texts('.ls-c-side .btn')).some((x) => /見逃/.test(x)); k++) { await page.waitForTimeout(120); await tick(1); }
      await page.waitForTimeout(700); await shot('third-1'); console.log('    ', JSON.stringify(await js()), JSON.stringify(await texts('.ls-c-side .btn'))); await fit('.ls-c-side .btn', '主人公の意見');
      await page.locator('.ls-c-side .btn').first().tap(); await page.waitForTimeout(900); await tick(2); await shot('third-2'); const j = await js(); ok(j.phase !== 'judge', `主人公が言うと決まる ${JSON.stringify(j)}`); await clear();
    }
    if (want('ev')) for (const [room, ev, n = 0] of [['water', { k: 'tap' }], ['water', { k: 'tap' }, 1], ['water', { k: 'poly' }], ['water', { k: 'pipe' }], ['food', { k: 'rat', ok: true }], ['food', { k: 'shelf' }], ['food', { k: 'soup' }, 1], ['supply', { k: 'stove' }, 1], ['supply', { k: 'pry', item: 'coat1' }], ['info', { k: 'coil' }, 1], ['info', { k: 'desk', item: 'medicine' }]].filter((x) => !process.env.EV || process.env.EV.split(',').includes(x[1].k))) {
      console.log(`— 出来事 ${ev.k} ${n}`);
      await clear(); await page.evaluate((room) => { const m = window.__fc.G.state.match.state, h = m.p.hero; m.stage = 2; for (const x of m.players) Object.assign(m.p[x], { room: undefined, inRoom: undefined, out: x !== 'hero' && m.p[x].team === h.team ? false : m.p[x].out }); h.out = false; for (const x of m.teams[h.team].ids) m.p[x].plan = 'stay'; h.plan = room; h.lay = []; for (const it of Object.keys(h.bag)) { h.bag[it] = 0; h.got[it] = 0; } for (const q of ['w', 'f', 't']) h.g[q] = 70; Object.assign(m.teams[h.team], { locks: [], dark: false, used: {} }); h.plan = room; m.alarm = null; m.phase = 'rooms'; m.phaseAt = m.t; }, room);
      if (ev.k === 'tap' && !n) await page.evaluate(() => { const h = window.__fc.G.state.match.state.p.hero; h.bag.kairo = 1; h.lay = [{ k: 'kairo', x: 2, y: 2 }]; });
      await page.waitForTimeout(500); await clear(); await setPos({ water: 3, food: 7, supply: 13, info: 17 }[room], 4); await walk('ArrowUp', 600); await door('入る'); await page.waitForTimeout(1200);
      const s = await st(); if (s.room !== room) { ok(false, `部屋に入れない ${JSON.stringify(s)}`); continue; }
      await page.evaluate((ev) => { const m0 = window.__fc.G.state.match.state; m0.p.hero.inRoom.ev = ev; if (m0.p.hero.room === 'info') { const a = window.__fc.G.state.actors.hero; Object.assign(a.pos, { x: 6, y: 4 }); a.path = []; } else window.__lsRoom('stand', 0); }, ev); await page.waitForTimeout(500); await pressAct(); await page.waitForTimeout(700); await shot(`ev-${ev.k}${n}-1`);
      console.log('    ', JSON.stringify(await texts('.ls-rev'))); await fit('.ls-rev .btn', '選ぶボタン'); const g0 = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.g.t);
      await page.locator('.ls-rev .ls-shown-acts .btn').nth(n).tap(); await page.waitForTimeout(500); await shot(`ev-${ev.k}${n}-2`);
      const r = await page.evaluate(() => { const p = window.__fc.G.state.match.state.p.hero; return { t: p.g.t, got: [...Object.entries(p.got), ...Object.entries(p.hid ?? {})].filter((x) => x[1]), kairo: p.bag.kairo, fl: p.inRoom.floor?.length ?? 0 }; }); console.log('    ', g0, '→', JSON.stringify(r)); ok(!(await page.locator('.ls-rev').count()) && (r.got.length || r.t > g0), '選ぶと閉じて、物か体温が動く');
      await pressAct(); await page.waitForTimeout(500); ok(!(await page.locator('.ls-rev').count()), '2回目は出ない'); await page.keyboard.press('Escape'); await page.waitForTimeout(300); await clear(); await page.evaluate(() => window.__fcSubmit({ t: 'leave' })); await page.waitForTimeout(900);
    }
    if (want('look')) {
      console.log('— 部屋の並び（3部屋 × 形3つ × 種）');
      await clear(); await page.evaluate(() => { const m = window.__fc.G.state.match.state, h = m.p.hero; for (const x of m.players) Object.assign(m.p[x], { room: undefined, inRoom: undefined }); h.out = false; Object.assign(m.teams[h.team], { locks: [], dark: false, used: {} }); for (const x of m.teams[h.team].ids) m.p[x].plan = x === 'hero' ? 'food' : 'stay'; m.alarm = null; m.phase = 'rooms'; m.phaseAt = m.t; });
      await page.waitForTimeout(400); await setPos(7, 4); await walk('ArrowUp', 600); await door('入る'); await page.waitForTimeout(1200); ok((await st()).room === 'food', '食糧庫に入る');
      for (const room of ['water', 'food', 'supply']) for (const lay of ['a', 'b', 'c']) for (const k of (process.env.SEEDS ?? '1,2').split(',')) {
        await page.evaluate((x) => { const m = window.__fc.G.state.match.state; m.phaseAt = m.t; window.__lsRoom(x); }, `${room}:${lay}:${k}`); await page.waitForTimeout(450); await shot(`look-${room}-${lay}-${k}`);
      }
    }
    if (want('bread')) for (const kind of ['full', 'empty']) {
      console.log(`— パン ${kind}`);
      await clear(); await page.evaluate((kind) => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; m.stage = kind === 'full' ? 3 : 6; for (const id of m.players) { const p = m.p[id]; Object.assign(p, { alive: true, bed: undefined, next: true, died: undefined }); for (const q of ['w', 'f', 't']) p.g[q] = 70; } g.honest = kind === 'full'; g.box = null; for (const t of m.teams) t.beds = [{ good: true, people: [] }]; m.phase = 'next'; m.phaseAt = m.t; m.p.hero.next = false; }, kind); await tick(2);
      await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.players) if (id !== 'hero') m.p[id].next = true; window.__fcSubmit({ t: 'next' }); }); await sleepAll();
      for (let k = 0; k < 60 && ![4, 7].includes((await st()).stage); k++) { if (k % 5 === 4 && !(await page.locator('.lss-bread').count())) await clear(); await page.locator('.ls-night-veil').click({ timeout: 200 }).catch(() => {}); await tick(2); await page.waitForTimeout(150); if (k === 20) console.log('    ', JSON.stringify(await st()).slice(0, 300)); }
      const r = await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; return { stage: m.stage, box: g.box, ev: m.events[m.p.hero.team].filter((e) => e.stage === m.stage && /box/.test(e.kind)).map((e) => e.kind) }; }); ok(r.box === kind, `かごの朝 ${JSON.stringify(r)}`);
      for (let k = 0; k < 90 && !(await page.locator('.lss-bread').count()); k++) {
        await page.locator('.ls-night-veil').click({ timeout: 100 }).catch(() => {}); await page.getByRole('button', { name: /目を閉じる|行かない/ }).click({ timeout: 100 }).catch(() => {});
        const w = await st(); if (w.top && k % 3 === 2 && !(await page.locator('.lss-bread').count())) await click('.lsv'); if (w.gather === 'morning' && !w.top) { await setPos(10, 4); await walk('ArrowUp', 500); await pressAct(); }
        await tick(1); await page.waitForTimeout(150);
      }
      await page.waitForTimeout(1500); await shot(`bread-${kind}`); ok(await page.locator('.lss-bread').count() === 1, `朝のかごの場面 ${JSON.stringify(await texts('.lss-bread'))}`);
      await page.mouse.click(420, 60); await page.waitForTimeout(1500); await tick(3); await page.waitForTimeout(700); await shot(`bread-${kind}-talk`); console.log('    ', JSON.stringify(await texts('.dlg-box')));
    }
    if (want('pure')) {
      console.log('— 嘘なしで生き残った時の特典');
      await clear(); await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; m.stage = 12; g.lied = false; for (const id of m.players) { const p = m.p[id]; const mine = p.team === m.p.hero.team; Object.assign(p, { alive: mine, died: mine ? undefined : 9 }); for (const q of ['w', 'f', 't']) p.g[q] = mine ? 90 : 0; Object.assign(p, { bed: undefined, next: id !== 'hero' }); } for (const t of m.teams) t.beds = [{ good: true, people: [] }]; m.phase = 'next'; m.phaseAt = m.t; }); await tick(2); await page.evaluate(() => window.__fcSubmit({ t: 'next' })); await sleepAll();
      for (let k = 0; k < 160 && !(await page.locator('.lss-pure').count()); k++) { await page.locator('.ls-night-veil').click({ timeout: 200 }).catch(() => {}); if (!(await page.locator('.lss-pure').count())) { await click('.lsv'); await page.getByRole('button', { name: /目を閉じる|行かない/ }).click({ timeout: 150 }).catch(() => {}); } await tick(1); await page.waitForTimeout(120); } await page.waitForTimeout(1900); await shot('pure-1'); ok(await page.locator('.lss-pure').count() === 1, '手紙の場面が出る');
      for (let k = 2; k < 4; k++) { await page.mouse.click(420, 200); await page.waitForTimeout(1400); await shot(`pure-${k}`); console.log('    ', JSON.stringify(await texts('.lss-say'))); ok(await page.locator('.lss-mate').count() === 1, `仲間の一言 ${k - 1}`); await page.waitForTimeout(300); }
      await page.mouse.click(420, 200); let rk = 0; for (let k = 0; k < 30 && !rk; k++) { rk = await page.locator('.rks').count(); await page.waitForTimeout(80); } await page.waitForTimeout(400); await shot('pure-4'); ok(rk === 1, '続けて結果発表');
    }
    if (want('bed')) for (const n of [1, 2]) {
      console.log(`— 布団${n}枚の夜に、入れなかった人の寝る所`);
      await clear(); await page.evaluate((n) => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; for (const x of g.ids) { m.p[x].alive = true; m.p[x].bed = undefined; m.p[x].next = false; for (const q of ['w', 'f', 't']) m.p[x].g[q] = 90; } g.bedAsks = []; g.lastNight = undefined; g.beds = Array.from({ length: n }, () => ({ good: true, people: [] })); m.phase = 'next'; m.phaseAt = m.t; }, n);
      await tick(3); await page.waitForTimeout(300); await clear(); for (let k = 0; k < 6; k++) { await setPos(17, 7, 'right'); await walk('ArrowRight', 500); await page.waitForTimeout(400); if ((await st()).label.trim() === '入る') break; } await door('入る'); await page.waitForTimeout(2200);
      const s = await st(); if (s.pos.room !== 'ls_bed') { ok(false, `寝室へ入れない ${JSON.stringify(s)}`); continue; }
      await shot(`bed${n}-0`); const r = await page.evaluate(([A, n]) => [window.__lsNpcDo(A, { t: 'bed', bed: 0 }), n === 2 ? window.__lsNpcDo(window.__fc.G.state.match.state.teams[window.__fc.G.state.match.state.p.hero.team].ids.find((x) => x !== 'hero' && x !== A), { t: 'bed', bed: 1 }) : null], [A, n]); console.log('    ', JSON.stringify(r));
      await setPos(9, 5, 'up'); await page.waitForTimeout(700); const l = (await st()).label.trim(); ok(l === '寝る', `右の空いた寝床の前で「寝る」（${l || '-'}）`); await shot(`bed${n}-1`); await pressAct(); await page.waitForTimeout(900);
      const w = await page.evaluate(() => ({ bed: window.__fc.G.state.match.state.p.hero.bed, last: window.__fc.G.state.match.state.teams[window.__fc.G.state.match.state.p.hero.team].lastNight?.beds?.map((b) => b.people) })); console.log('    ', JSON.stringify(w)); await shot(`bed${n}-2`); await page.waitForTimeout(2500); await shot(`bed${n}-3`);
      for (let k = 0; k < 80 && (await st()).pos.room === 'ls_bed'; k++) { await clear(); await page.locator('.ls-night-veil').click({ timeout: 300 }).catch(() => {}); await tick(3); await page.waitForTimeout(150); }
      ok((await st()).pos.room !== 'ls_bed', '読み終えて朝へ');
    }
    if (want('mini')) {
      console.log('— 備品室の500mlの水');
      await clear(); await page.evaluate(() => { const m = window.__fc.G.state.match.state, h = m.p.hero; for (const x of m.players) Object.assign(m.p[x], { room: undefined, inRoom: undefined }); h.out = false; h.plan = 'supply'; Object.assign(m.teams[h.team], { locks: [], dark: false, used: {} }); for (const x of m.teams[h.team].ids) m.p[x].plan = x === 'hero' ? 'supply' : 'food'; Object.assign(h.bag, { water: 2, mini: 1 }); h.lay = [{ k: 'water', x: 0, y: 0 }, { k: 'water', x: 1, y: 0 }, { k: 'mini', x: 2, y: 0 }]; m.phase = 'rooms'; m.phaseAt = m.t; });
      await page.waitForTimeout(400); await setPos(13, 4); await walk('ArrowUp', 600); await door('入る'); await page.waitForTimeout(1200); ok((await st()).room === 'supply', '備品室に入る');
      await page.evaluate(() => { const r = window.__fc.G.state.match.state.p.hero.inRoom; r.spots[0].done = false; r.spots[0].bag = { ...Object.fromEntries(Object.keys(window.__fc.G.state.match.state.p.hero.bag).map((k) => [k, 0])), mini: 1 }; window.__lsRoom('open', 0); }); await page.waitForTimeout(700); await shot('mini-1-spot');
      await page.evaluate(() => { for (const e of document.querySelectorAll('.ls-close img')) console.log(e.src); }); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      await page.locator('.ls-rhud-acts').getByRole('button', { name: 'バッグ' }).tap(); await page.waitForTimeout(500); await page.locator('.ls-gb-it.grab[data-i="2"]').tap(); await page.waitForTimeout(400); await shot('mini-2-bag'); ok(await page.evaluate(() => [...document.querySelectorAll('.ls-gb-it img')].every((e) => e.naturalWidth > 0)), 'バッグの絵がすべて出る');
    }
    if (want('poly')) {
      console.log('— ポリタンクの報告');
      await clear(); await page.evaluate(() => { const m = window.__fc.G.state.match.state, h = m.p.hero; for (const x of m.players) Object.assign(m.p[x], { room: x === 'hero' ? 'water' : 'stay', inRoom: null, out: true, decl: null }); for (const it of Object.keys(h.bag)) { h.bag[it] = 0; h.got[it] = 0; } Object.assign(h.bag, { poly: 1, water: 1 }); Object.assign(h.got, { poly: 1, water: 1 }); h.lay = [{ k: 'poly', x: 0, y: 0 }, { k: 'water', x: 2, y: 0 }]; m.phase = 'declare'; m.phaseAt = m.t; });
      await tick(4); await page.waitForTimeout(700); for (let k = 0; k < 8 && !(await page.locator('.ls-gb-it.tap').count()); k++) { await page.keyboard.press('e'); await tick(3); await page.waitForTimeout(400); } await shot('poly-1'); const g = page.locator('.ls-gb-it.tap'); ok(await g.count() === 2, `報告の画面に2つ出る（${await g.count()}）`);
      if (await g.count()) { await g.first().tap(); await page.waitForTimeout(400); await shot('poly-2'); console.log('    ', JSON.stringify(await texts('.ls-rep-sum'))); ok(/ポリタンク/.test((await texts('.ls-rep-sum .tell')).join('')), 'ポリタンクは黙っておけない'); }
    }
    if (want('save')) {
      console.log('— 話し合いの途中で落として、「つづきから」で開き直す');
      await toTalk(A); await page.evaluate((A) => { const m = window.__fc.G.state.match.state; (m.events[m.p.hero.team] ??= []).push({ kind: 'refused', stage: m.stage - 1, at: m.t, who: A, to: 'hero' }); }, A);
      await asks([['hero', A]]); for (let k = 0; k < 60 && (await st()).phase !== 'judge'; k++) await tick(1);
      await page.waitForTimeout(800); await page.evaluate(async () => { const a = await window.__fc.audit(); a.saveGame(window.__fc.G.state); });
      await page.reload(); await page.getByRole('button', { name: 'つづきから', exact: true }).waitFor({ timeout: 30000 }); await page.waitForTimeout(500); await page.getByRole('button', { name: 'つづきから', exact: true }).tap();
      for (let k = 0; k < 150 && !(await texts('.ls-c-side .btn')).some((x) => /見逃/.test(x)); k++) { await page.waitForTimeout(200); await click('.dlg-box'); }
      await shot('save-1'); ok((await st()).phase === 'judge', `開き直しても話し合いの場面（${(await st()).phase}）`); await fit('.ls-c-side .btn', '開き直した後の3つのボタン');
      await page.locator('.ls-c-side .btn').first().tap({ timeout: 4000 }).catch((e) => ok(false, String(e).slice(0, 160))); await page.waitForTimeout(900); ok((await st()).phase !== 'judge', '選ぶと先へ進む'); await clear();
    }
  } catch (e) { bad.push(String(e)); console.log(e); await shot('error').catch(() => {}); }
  await browser.close();
  console.log('エラー', errors.length); console.log(bad.length || errors.length ? `FAILED ${bad.length} ${errors.length}` : 'PASS');
  process.exit(bad.length || errors.length ? 1 : 0);
})();
