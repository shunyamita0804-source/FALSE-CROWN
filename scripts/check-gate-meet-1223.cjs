// クラウン・ゲート（DAY3）の会議の画面（2026-12-23、ui/games/cgmeet.ts）の確認：
// 席に座ると相方と卓を囲む画面／持ち寄り → 手元の情報を出す → 食い違いの読み → 作戦 → 誘導の分担 → 決定の印 → 会議室を出る／
// 決めた門が受付の大画面とホールの案内に出る／決めた後に仲間が別の案を持ちかけない／情報なしの始まり（まず情報を集めよう・まあ何とかなる）／
// 受付を頼む・戻ったら続き／手分けして聞いて集合／誘導で迷う相手に理由を話す。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-gate-meet-1223.cjs [保存先]（IPHONE=1 で 932×430）。実機ではない。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const OUT = process.argv[2] || '/tmp/check-gate-meet';
require('fs').mkdirSync(OUT, { recursive: true });
const ONLY = (process.env.ONLY || 'full,three,shun,odd,none,lazy,desk,split,waver').split(',');
const fails = [];
const check = (ok, what) => { console.log(ok ? 'OK ' : 'NG ', what); if (!ok) fails.push(what); };
(async () => {
  const browser = await chromium.launch();
  /** ゲートの相談の時間まで進め、主人公と仲間を会議室の席へ置く */
  const start = async (tag, { mate, second, setup } = {}) => {
    const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { fails.push(`${tag} ${e}`); console.log('ERR', tag, String(e)); });
    page.on('console', (m) => { if (/\[cgmeet\]/.test(m.text())) { fails.push(m.text()); console.log(m.text()); } });
    const ev = (f, a) => page.evaluate(f, a);
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー', { exact: true }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^クラウン・ゲート$/ }).first().tap(); await page.waitForTimeout(2500);
    for (let i = 0; i < 60; i++) {
      if (await ev(() => !!window.__fc.G.hall && window.__fcSlot?.state?.phase === 'talk')) break;
      const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|説明を飛ばす|スキップ|.*開始.*|ホールへ.*|飛ばす.*|.*スキップ.*)$/ });
      for (let k = 0; k < await b.count(); k++) { const v = b.nth(k); if (await v.isVisible()) { await v.tap().catch(() => {}); break; } }
      await page.waitForTimeout(700);
    }
    const info = await ev(({ mate, second, setup }) => {
      const G = window.__fc.G, st = window.__fcSlot.state;
      const npcs = window.__fcSlot.players.filter((p) => p !== 'hero');
      const m = npcs.find((p) => (mate || []).includes(p)) || npcs[0];
      const m2 = second ? npcs.find((p) => p !== m) : null;
      const rest = npcs.filter((p) => p !== m && p !== m2);
      (st.heroTeam ??= {})[st.round] = m2 ? [m, m2] : [m];
      // 相談の始めの話は届く前に片付け、集めた話だけを置く
      let id = 9000;
      const said = (from, x, gate) => st.offers.push({ id: id++, round: st.round, from, kind: 'ask', to: [x], replies: { [x]: 'yes' }, tone: { [x]: 'ask_say' }, delivered: true, answer: gate });
      if (setup?.info) {
        said('hero', rest[0], 'red'); said('hero', rest[1], 'blue'); said('hero', rest[2], 'blue');
        said(m, rest[0], 'white'); said(m, rest[3], 'red'); said(m, rest[4], 'blue');
      }
      if (setup?.desk) (st.desk ??= {})[`${st.round}:hero`] = { round: st.round, paid: true, levels: { red: 'over', blue: 'room' } };
      if (setup?.rich) G.state.actors[m].pieces = 9;
      G.state.actors.hero.pieces = 9;
      return { m, m2, rest };
    }, { mate, second, setup });
    return { page, ctx, ev, ...info };
  };
  const seat = async (r) => {
    // NPC どうしが先に使っている会議室には入れないので、空いている部屋を順に
    for (const L of ['A', 'B', 'C']) {
      await r.ev(({ m, m2, L }) => {
        const G = window.__fc.G, sim = window.__fc.sim;
        const put = (id, x, y) => { const a = G.state.actors[id]; sim.placeIn(G.state, id, `meeting_${L.toLowerCase()}`, { x, y }); a.path = []; a.route = []; a.goal = undefined; a.step = undefined; };
        put('hero', 6, 7); put(m, 7, 7); if (m2) put(m2, 5, 7);
        void G.hall.hooks.room(L, 'seat');
      }, { m: r.m, m2: r.m2, L });
      await r.page.waitForTimeout(900);
      if (await r.ev(() => window.__fc.layer().top === 'hallRoom')) break;
    }
  };
  const S = (r) => r.ev(() => { const q = (x) => document.querySelector(x); const txt = (e) => (e ? e.textContent.trim() : ''); return { top: window.__fc.layer().top, open: !!q('.gm'), name: q('.gm-name')?.hidden ? '' : txt(q('.gm-name')), say: q('.gm-box')?.hidden ? '' : txt(q('.gm-txt')), wait: q('.gm-nx') ? !q('.gm-nx').hidden : false, cmd: [...document.querySelectorAll('.gm-cmd button,.gm-hb button')].map(txt), low: [...document.querySelectorAll('.gm-low button')].map(txt), sheet: txt(q('.gm-sh')), signs: [...document.querySelectorAll('.gm-sign')].map(txt) }; });
  let shot = 0;
  /** 選択か紙が出るまで、台詞を押して進める */
  const go = async (r, tag, max = 40) => {
    const said = [];
    for (let i = 0; i < max; i++) {
      const s = await S(r);
      if (!s.open || s.cmd.length || s.low.length || s.sheet) { return { ...s, said }; }
      if (s.wait) {
        said.push(`${s.name}：${s.say}`);
        const bad = await r.ev(() => { const t = document.querySelector('.gm-txt'), b = document.querySelector('.gm-box'); const a = t.getBoundingClientRect(), c = b.getBoundingClientRect(); return a.bottom > c.bottom + 1 || a.top < c.top - 1; });
        if (bad) check(false, `${tag} 台詞が枠に収まる：${s.say}`);
        if (process.env.SHOTS) await r.page.screenshot({ path: `${OUT}/${tag}_${String(shot++).padStart(2, '0')}.png` });
        await r.page.locator('.gm-box').tap();
      }
      await r.page.waitForTimeout(260);
    }
    return { ...(await S(r)), said };
  };
  /** 受付の話を持ちかけられたら、今ある情報で決める */
  const asis = async (r, s, tag) => { if (!s.cmd.some((x) => /今ある情報/.test(x))) return s; console.log(s.said.join('\n')); await tapCmd(r, /今ある情報/); return go(r, tag); };
  const tapCmd = async (r, re) => { await r.page.locator('.gm button', { hasText: re }).first().tap(); await r.page.waitForTimeout(350); };
  const snap = (r, n) => r.page.screenshot({ path: `${OUT}/${n}.png` });
  const inside = async (r, sel, what) => { const o = await offscreen(r.page, sel); check(!o.length, `${what}（${JSON.stringify(o).slice(0, 160)}）`); };

  if (ONLY.includes('full')) {
    const r = await start('full', { setup: { info: true, desk: true } });
    await seat(r); await snap(r, 'full_0');
    let s = await go(r, 'full'); console.log(s.said.join('\n'), JSON.stringify(s.low));
    check(s.top === 'hallRoom', '席に座ると会議の画面が開く');
    check(s.low.length >= 3, '手元の情報を選ぶ段が出る'); await snap(r, 'full_1hand');
    await inside(r, '.gm-low button, .gm-tk:not(.hid), .gm-ttl, .gm-tm, .gm-x', '卓の物と手元の情報が画面に収まる');
    await tapCmd(r, /全部出す/); s = await asis(r, await go(r, 'full'), 'full'); console.log(s.said.join('\n'), JSON.stringify(s.cmd), JSON.stringify(s.signs));
    check(s.cmd.some((x) => /その案でいこう/.test(x)), '相方の案と選択が出る'); await snap(r, 'full_2plan');
    await inside(r, '.gm-cmd button, .gm-hb button', '選ぶボタンが画面に収まる');
    // 選ぶボタンと相方の顔・残り時間が重ならない
    const steer = s.cmd.find((x) => /私が誘導する/.test(x));
    await tapCmd(r, /自分の案を出す/); await snap(r, 'full_3own'); await inside(r, '.gm-low button', '自分の案の段が画面に収まる');
    await r.page.locator('.gm-ed').first().locator('.g-white').tap(); await r.page.locator('.gm-ed').nth(1).locator('.g-blue').tap(); await r.page.waitForTimeout(600);
    await tapCmd(r, /この案を見せる/); s = await go(r, 'full'); console.log(s.said.join('\n'), JSON.stringify(s.cmd), s.sheet); await snap(r, 'full_4answer');
    for (let i = 0; i < 5 && !s.sheet; i++) { await tapCmd(r, steer && s.cmd.includes(steer) ? /私が誘導する/ : /その案でいこう|それでいい|考えを聞く/); s = await go(r, 'full'); console.log(s.said.join('\n'), JSON.stringify(s.cmd), s.sheet); }
    check(/決定/.test(s.sheet), '作戦の紙に決定の印が押される'); await r.page.waitForTimeout(800); await snap(r, 'full_5sheet');
    await inside(r, '.gm-sh, .gm-sh button', '作戦の紙が画面に収まる');
    const over = await r.ev(() => { const f = document.querySelector('.gm-sh .ft').getBoundingClientRect(); return [...document.querySelectorAll('.gm-sh .rw')].some((e) => e.getBoundingClientRect().bottom > f.top + 2); });
    check(!over, '作戦の紙の行がボタンに重ならない');
    const board = await r.ev(() => window.__fcSlot.state.offers.filter((o) => o.board && !o.moved).pop()?.terms);
    check(!!board, `決めた割り振りが約束として残る（${JSON.stringify(board)}）`);
    await tapCmd(r, /会議室を出る/); await r.page.waitForTimeout(1200);
    check(await r.ev(() => window.__fc.G.state.actors.hero.pos.room === 'main_arena'), '紙を閉じるとホールへ出る'); await snap(r, 'full_6hall');
    const left = await r.ev((m) => window.__fcSlot.state.offers.filter((o) => !o.delivered && o.from === m && o.to.includes('hero')).length, r.m);
    check(!left, '決めた相手が、別の案を持ちかけに来ない');
    await r.ev(() => { const G = window.__fc.G; const T = window.__fc.reception.SERVICE_TILE; window.__fc.sim.placeIn(G.state, 'hero', 'reception', { x: T.x, y: T.y }); void G.hall.hooks.reception(); });
    await r.page.waitForTimeout(900); await snap(r, 'full_7desk');
    const mark = await r.ev(() => document.querySelector('.cgr-plan')?.closest('.cgr-gate')?.className || '');
    check(new RegExp(`g-${board?.hero}`).test(mark), `受付の大画面に、会議で決めた門の印（${mark}）`);
    await inside(r, '.cgr-plan', '印が画面に収まる');
    await r.ctx.close();
  }
  if (ONLY.includes('three')) {
    const r = await start('three', { second: true, setup: { info: true } });
    await seat(r); let s = await go(r, 'three'); await tapCmd(r, /全部出す/); s = await asis(r, await go(r, 'three'), 'three'); console.log(s.said.join('\n'), JSON.stringify(s.cmd)); await snap(r, 'three_1plan');
    await tapCmd(r, /自分の案を出す/); await snap(r, 'three_2own'); await inside(r, '.gm-low button', '3 人の案の段が画面に収まる'); await tapCmd(r, /この案を見せる/); s = await go(r, 'three');
    for (let i = 0; i < 6 && !s.sheet; i++) { console.log(s.said.join('\n'), JSON.stringify(s.cmd)); await tapCmd(r, /その案でいこう|それでいい|考えを聞く/); s = await go(r, 'three'); }
    console.log(s.said.join('\n'), s.sheet); await snap(r, 'three_3sheet'); await r.ctx.close();
  }
  // 2人を誘った会議が必ずまとまる（12-30 本人の指摘）。shun＝組んだ後に「主人公と組むな」の約束が残っている人、odd＝どの案にも乗らない人
  for (const kind of ['shun', 'odd']) {
    if (!ONLY.includes(kind)) continue;
    for (let n = 0; n < Number(process.env.N || 3); n++) {
      const r = await start(kind, { second: true, setup: { info: true } });
      await r.ev(({ m2, rest, kind }) => {
        const st = window.__fcSlot.state;
        if (kind === 'shun') st.offers.push({ id: 9900, round: st.round, from: rest[5], kind: 'shun', to: [m2], about: 'hero', replies: { [m2]: 'yes' }, tone: { [m2]: 'shun_yes' }, delivered: true });
        else { const a = window.__fc.G.state.actors[m2]; Object.assign(a.rel.hero || (a.rel.hero = {}), { like: -10, trust: 20, wary: 80, hostility: 20 }); }
      }, { m2: r.m2, rest: r.rest, kind });
      await seat(r); let s = await go(r, kind); if (s.low.length) { await tapCmd(r, /全部出す/); s = await asis(r, await go(r, kind), kind); }
      const log = []; let own = 0, parted = false, taps = 0;
      for (; taps < 12 && s.open && !s.sheet; taps++) {
        log.push(...s.said, `  ［${s.cmd.join('／')}］`);
        await inside(r, '.gm-cmd button', `${kind} 選ぶボタンが画面に収まる`);
        const part = s.cmd.find((x) => /抜きで決める/.test(x));
        if (part) { parted = true; await snap(r, `${kind}_${n}_part`); }
        if (!own && s.cmd.some((x) => /自分の案/.test(x))) { own = 1; await tapCmd(r, /自分の案を出す/); await tapCmd(r, /この案を見せる/); } // 本人の動画と同じ：自分の案も出してみる
        else await tapCmd(r, part ? /抜きで決める/ : s.cmd.some((x) => /考えを聞く/.test(x)) ? /考えを聞く/ : /その案でいこう/);
        s = await go(r, kind);
      }
      console.log(`--- ${kind} ${n} ${r.m} ${r.m2}\n${[...log, ...s.said].join('\n')}\n${s.sheet}`);
      check(/決定/.test(s.sheet), `${kind}${n}：2人を誘った会議がまとまる（${taps}手）`);
      if (kind === 'shun') check(!log.some((x) => /事情があって乗れない/.test(x)), `shun${n}：組んだ人が、理由の分からない断り方をしない`);
      if (kind === 'odd' && parted) {
        await r.page.waitForTimeout(700); await snap(r, `odd_${n}_sheet`); await tapCmd(r, /会議室を出る/);
        let out = ''; for (let i = 0; i < 40; i++) { out = await r.ev((m) => window.__fc.G.state.actors[m].pos.room, r.m2); if (out === 'main_arena') break; await r.page.waitForTimeout(500); }
        check(out === 'main_arena', `odd${n}：外れた人が会議室から戻る（${out}）`);
      }
      await r.ctx.close();
    }
  }
  if (ONLY.includes('none')) {
    const r = await start('none', { mate: ['npc_02', 'npc_04', 'npc_13', 'npc_06'], setup: { rich: true } });
    await seat(r); const s = await go(r, 'none'); console.log(r.m, s.said.join('\n'), JSON.stringify(s.cmd)); await snap(r, 'none_1');
    check(s.cmd.some((x) => /手分け/.test(x)) || s.cmd.some((x) => /その案/.test(x)), '情報なし：先に集める相談か、そのまま始める');
    await r.ctx.close();
  }
  if (ONLY.includes('desk')) {
    const r = await start('desk', { setup: { info: true, rich: true } });
    await seat(r); let s = await go(r, 'desk'); if (s.low.length) { await tapCmd(r, /ここまで/); s = await go(r, 'desk'); }
    console.log(s.said.join('\n'), JSON.stringify(s.cmd));
    if (!s.cmd.some((x) => /お願いする/.test(x))) { if (s.cmd.some((x) => /今ある情報/.test(x))) { await tapCmd(r, /今ある情報/); s = await go(r, 'desk'); } await tapCmd(r, /先に情報を集めよう/); s = await go(r, 'desk'); await snap(r, 'desk_1ask'); await tapCmd(r, /受付を頼む/); } else { await snap(r, 'desk_1ask'); await tapCmd(r, /お願いする/); }
    s = await go(r, 'desk'); console.log(s.said.join('\n'), JSON.stringify(s.cmd));
    let went = !s.open, back = false; const t0 = Date.now(); const seen = [];
    for (let i = 0; went && i < 170; i++) { const q = await r.ev((m) => ({ room: window.__fc.G.state.actors[m].pos.room, top: window.__fc.layer().top, desk: !!window.__fcSlot.state.desk?.[`${window.__fcSlot.state.round}:${m}`]?.paid }), r.m); if (seen[seen.length - 1] !== q.room) seen.push(q.room); if (q.top === 'hallRoom') { back = q.desk; break; } await r.page.waitForTimeout(500); }
    console.log('trip', seen.join('>'), Date.now() - t0, 'ms');
    check(went && back, '仲間が受付へ行き、戻ると会議の続きが開く');
    if (back) { s = await go(r, 'desk'); console.log(s.said.join('\n'), JSON.stringify(s.signs)); await snap(r, 'desk_2back'); }
    await r.ctx.close();
  }
  if (ONLY.includes('split')) {
    const r = await start('split', { setup: { info: true } });
    await seat(r); let s = await go(r, 'split'); if (s.low.length) { await tapCmd(r, /ここまで/); s = await go(r, 'split'); }
    if (s.cmd.some((x) => /今ある情報/.test(x))) { await tapCmd(r, /今ある情報/); s = await go(r, 'split'); }
    await tapCmd(r, /先に情報を集めよう/); s = await go(r, 'split'); await tapCmd(r, /手分け/); s = await go(r, 'split'); console.log(s.said.join('\n'), s.sheet); await r.page.waitForTimeout(500); await snap(r, 'split_1');
    await tapCmd(r, /聞きに行く/); await r.page.waitForTimeout(800);
    let ok = false; for (let i = 0; i < 180; i++) { const q = await r.ev((m) => window.__fc.G.state.actors[m].pos.room, r.m); if (i > 10 && /^meeting_/.test(q)) { ok = true; break; } await r.page.waitForTimeout(500); }
    check(ok, '聞き終えた仲間が会議室へ集まる'); await snap(r, 'split_2');
    const got = await r.ev((m) => window.__fcSlot.state.offers.filter((o) => o.from === m && o.kind === 'ask' && o.id < 9000 && o.delivered).length, r.m);
    check(got > 0, `仲間が実際に聞いてきた（${got} 人）`);
    await r.ctx.close();
  }
  if (ONLY.includes('waver')) {
    const r = await start('waver', { setup: { info: true, desk: true } });
    let hit = false;
    for (const x of r.rest) {
      await r.ev((id) => { const G = window.__fc.G, a = G.state.actors[id]; const rl = a.rel.hero || (a.rel.hero = {}); Object.assign(rl, { like: 25, trust: 45, wary: 20, hostility: 0 }); const h = G.state.actors.hero.pos; window.__fc.sim.placeIn(G.state, id, h.room, { x: h.x + 1, y: h.y }); a.path = []; a.route = []; a.step = undefined; a.busyUntil = 0; G.ui.talkTo(id, { match: window.__fcSlot }); }, x);
      await r.page.waitForTimeout(1300);
      const b = r.page.getByRole('button', { name: /^誘導する/ }); if (!await b.count()) { console.log('no steer', x); continue; }
      await b.first().tap(); await r.page.waitForTimeout(500);
      await r.page.getByRole('button', { name: /青を勧める/ }).tap(); await r.page.waitForTimeout(700);
      const o = await r.ev((id) => { const q = window.__fcSlot.state.offers.filter((y) => y.from === 'hero' && y.kind === 'suggest' && y.to[0] === id).pop(); return q && { waver: q.waver, tone: q.tone[id] }; }, x);
      console.log(x, JSON.stringify(o));
      if (o?.waver) {
        for (let i = 0; i < 12 && !(await r.page.getByText(/が迷っている/).count()); i++) { await r.page.touchscreen.tap(400, 330); await r.page.waitForTimeout(400); }
        await r.page.waitForTimeout(500); await snap(r, 'waver_1'); hit = true;
        await r.page.getByRole('button', { name: o.waver === 'aim' ? /自分の行き先を明かす/ : /受付で聞いた/ }).tap(); await r.page.waitForTimeout(500);
        if (o.waver === 'aim') { await r.page.getByRole('button', { name: /「白」と言う/ }).tap(); await r.page.waitForTimeout(500); }
        console.log(await r.ev((id) => { const q = window.__fcSlot.state.offers.filter((y) => y.from === 'hero' && y.kind === 'suggest' && y.to[0] === id).pop(); return JSON.stringify({ why: q.why, rep: q.replies[id], tone: q.tone[id] }); }, x)); await snap(r, 'waver_2');
        break;
      }
      await r.ev(() => { document.querySelector('.layer .btn-x')?.click(); }); await r.page.waitForTimeout(700);
    }
    check(hit, '誘導で迷う人がいて、理由を選べる');
    await r.ctx.close();
  }
  console.log(fails.length ? `NG ${fails.length}\n${fails.join('\n')}` : 'ALL OK');
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
