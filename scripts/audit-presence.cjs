// ありえない状態の出来事・会話の点検（2026-12-18 本人「人が個室にいるのにその人のイベントが発生しないか、出ていったのに発生しないか、
// 出入りの瞬間に主人公と位置が被って変な状態で会話が始まらないか。トイレ・シャワーに限らず全部」）。
//
// プレビューサーバーの上で（開発サーバーは循環 import で起動しない）、DAY1〜DAY7 の自由時間（棟分けの後・夜・消灯後・朝）を、乱数の種を変えて何度も遊ばせる。
// 主人公は自動で館内を歩き回り（水回り・廊下・リビング・人のそば）、会話や出来事の窓は自動で進める。
// 出来事・会話が始まった瞬間に、台詞を言う人の居場所と状態を記録して、ありえない状態を数える：
//   dead      脱落した人が話す
//   room      主人公と別の部屋の人が、その場で話す（扉ごし・放送など、離れて話す出来事は除いて数え直す）
//   cubicle   個室にこもっている（出入りの途中の）人が、目の前で話す
//   moving    部屋を出入りした直後・1 歩の途中の人が話す
//   overlap   主人公と同じマスにいる
//   wing      主人公と違う棟の人が話す（合流の時間などを除く）
//   nested    別の出来事の最中に、もう 1 つ始まった
//   pop       主人公の見ている部屋で、暗転なしに人が現れた・消えた（扉を通らずに）
//   bubble    個室にこもっている人・別の部屋の人に吹き出しが出た
//
// 使い方：npm run build の後  sh scripts/with-preview.sh node scripts/audit-presence.cjs [日の範囲 1-7] [種の数] [出力 JSON]
// iPhone 横画面相当の Chromium（Playwright）。実機ではない。
const { chromium } = require('playwright');
const fs = require('fs');

const BASE = process.env.BASE || 'http://localhost:4173/FALSE-CROWN/';
const [d0, d1] = (process.argv[2] || '1-7').split('-').map(Number);
const SEEDS = Number(process.argv[3] || 2);
const OUT = process.argv[4] || '/tmp/audit-presence.json';
const PHASES = (process.env.PHASES || 'house,night,curfew,morning').split(',');
/** 1 つの場面で回す長さ（実時間の上限） */
const LIMIT_MS = Number(process.env.LIMIT_MS || 150_000);
const SPEED = Number(process.env.SPEED || 6);

// ---------- ページの中で動かす部分 ----------
/* eslint-disable */
async function makeSave({ day, phase, seed, gender }) {
  const { newGame, useNewDay1, autoAdvance, saveGame, introParticipants, markIntroduced, castLockedNow } = await window.__fc.audit();
  for (let i = 0; i < 30; i++) {
    const s = useNewDay1(newGame({ gender, name: gender === 'f' ? 'アオイ' : 'ユウ', seed: seed * 7919 + i * 104729 + day * 31, castMode: 'random', locked: castLockedNow() }));
    markIntroduced(s, introParticipants(s));
    s.flags.openingDone = true;
    s.flags.heroJob = s.flags.heroJob || 'office';
    s.phase = 'morning';
    const ok = await autoAdvance(s, day, phase, { free: true });
    if (!ok) continue;
    // 館内の案内（初めて棟に入った時）は自動では進められないので、済んだことにする
    s.flags['tour:living'] = true; s.flags['tour:prison'] = true;
    saveGame(s);
    return { ok: true, house: s.actors.hero.house, tries: i + 1 };
  }
  return { ok: false };
}

async function installProbe(speed) {
  const X = await window.__fc.audit();
  const G = window.__fc.G, toilet = X, maps = X, dom = X, chars = X;
  const A = (window.__aud = { events: [], issues: [], log: [], storyDepth: 0, open: [], entered: {}, rooms: {}, lastFade: 0, bubbles: {}, ov: {}, fadedIn: {}, ticks: 0 });
  const NPC = new Set(chars.NPC_IDS ?? Object.keys(chars.NPC_BY_ID));
  const fadeOn = () => !!document.getElementById('fade')?.classList.contains('on');
  const mo = new MutationObserver(() => { if (fadeOn()) A.lastFade = performance.now(); });
  const hookFade = () => { const f = document.getElementById('fade'); if (f && !f.__aud) { f.__aud = 1; mo.observe(f, { attributes: true }); } };
  setInterval(() => { hookFade(); if (fadeOn()) A.lastFade = performance.now(); }, 50);
  const snap = (s, id) => {
    const a = s.actors[id];
    if (!a) return null;
    const c = toilet.cubicleOf(s, id);
    return { id, room: a.pos.room, x: a.pos.x, y: a.pos.y, step: a.step ? `${a.step.x},${a.step.y}` : '', seat: a.seat?.id ?? '', alive: a.alive, house: a.house, cub: c ? c.use.phase : '', goal: a.goal ? `${a.goal.kind}:${a.goal.note ?? ''}:${a.goal.room ?? ''}` : '', ago: A.entered[id] === undefined ? 99999 : Math.round(s.simTime - A.entered[id]) };
  };
  const frames = () => (new Error().stack || '').split('\n').slice(2, 9).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:[^)]*\/(assets\/[^)]+)\)?/, '$1'));
  const check = (kind, ids, extra) => {
    const s = G.state;
    if (!s) return;
    const hero = s.actors.hero;
    const at = frames();
    const ev = { kind, t: Math.round(s.simTime), day: s.day, phase: s.phase, heroRoom: hero.pos.room, hero: snap(s, 'hero'), who: [], at, extra, depth: A.storyDepth, fade: fadeOn(), merge: !!G.merge, hall: !!G.hall, gather: !!G.gather, cut: !!G.cutscene };
    for (const id of ids) {
      const w = snap(s, id);
      if (!w) continue;
      const bad = [];
      if (!w.alive) bad.push('dead');
      if (w.room !== hero.pos.room) bad.push('room');
      if (w.cub && w.cub !== 'walk') bad.push('cubicle');
      // 1 歩の途中か、扉を通って入ってきた直後（暗転の間に置かれた人は除く）
      if (w.room === hero.pos.room && (w.step || (w.ago < 600 && !A.fadedIn[id]))) bad.push('moving');
      if (w.room === hero.pos.room && ((w.x === hero.pos.x && w.y === hero.pos.y) || w.step === `${hero.pos.x},${hero.pos.y}`)) bad.push('overlap');
      if (w.house && hero.house && w.house !== hero.house && !G.merge && !G.hall && !G.gather && !['rules', 'main', 'reward', 'gather', 'gatherPrison', 'prison', 'elimination'].includes(s.phase)) bad.push('wing');
      w.bad = bad;
      ev.who.push(w);
    }
    if (A.open.length) ev.outer = A.open.map((o) => o.src);
    ev.src = at.find((f) => !/^(check|G\.ui\.|async G\.ui|Object\.|eval)/.test(f))?.split(' ')[0] ?? '';
    A.events.push(ev);
    return ev;
  };
  // 物語（台詞の場面）と会話の始まり
  const ps = G.ui.playStory.bind(G.ui);
  G.ui.playStory = (lines, opts) => {
    const ids = [...new Set((lines || []).map((l) => l.speaker).filter((x) => NPC.has(x)))];
    const ev = check('story', ids, { first: String(lines?.[0]?.text ?? '').slice(0, 40), cg: !!opts?.cg });
    const o = { src: ev?.src ?? '' };
    A.open.push(o); A.storyDepth++;
    return Promise.resolve(ps(lines, opts)).finally(() => { A.storyDepth--; A.open.splice(A.open.indexOf(o), 1); });
  };
  const tt = G.ui.talkTo.bind(G.ui);
  G.ui.talkTo = (npc, opts) => { const ev = check('talk', [npc], { match: !!opts?.match }); const o = { src: 'talk:' + (ev?.src ?? '') }; A.open.push(o); A.storyDepth++; return Promise.resolve(tt(npc, opts)).finally(() => { A.storyDepth--; A.open.splice(A.open.indexOf(o), 1); }); };
  // 毎コマ：部屋の移り変わり（扉を通ったか・暗転の間か）と吹き出し
  const tick0 = G.tick.bind(G);
  const doorTile = (room, x, y) => { const r = maps.ROOMS[room]; return !!r && r.doors.some((d) => maps.doorApproach(r, d).some((t) => Math.abs(t.x - x) + Math.abs(t.y - y) <= 1)); };
  const scan = (s, where) => {
    const hero = s.actors.hero;
    for (const [id, a] of Object.entries(s.actors)) {
      if (!a || !a.pos) continue;
      const prev = A.rooms[id];
      if (prev && prev !== a.pos.room) {
        A.entered[id] = s.simTime;
        A.fadedIn[id] = performance.now() - A.lastFade < 900 || fadeOn();
        const seen = id !== 'hero' && (prev === hero.pos.room || a.pos.room === hero.pos.room);
        const faded = performance.now() - A.lastFade < 900 || fadeOn();
        const viaDoor = where === 'tick' && doorTile(a.pos.room, a.pos.x, a.pos.y);
        if (seen && !faded && !viaDoor && G.fieldActive && G.fieldVisible && !G.cutscene && a.alive) A.issues.push({ kind: 'pop', id, from: prev, to: a.pos.room, x: a.pos.x, y: a.pos.y, heroRoom: hero.pos.room, t: Math.round(s.simTime), day: s.day, phase: s.phase, where, at: frames(), modal: dom.anyModal() });
      }
      A.rooms[id] = a.pos.room;
      // 主人公と同じマスに立っている（座っている人・個室にこもっている人は除く）。同じ人は 5 秒に 1 度だけ数える
      if (where === 'tick' && id !== 'hero' && a.alive && a.pos.room === hero.pos.room && !a.seat && !hero.seat && a.pos.x === hero.pos.x && a.pos.y === hero.pos.y) {
        const c = toilet.cubicleOf(s, id);
        if (!(c && c.use.phase !== 'walk') && !(A.ov[id] > s.simTime - 5000) && G.fieldActive && G.fieldVisible && !G.cutscene) { A.ov[id] = s.simTime; A.issues.push({ kind: 'overlap', id, room: a.pos.room, x: a.pos.x, y: a.pos.y, t: Math.round(s.simTime), day: s.day, phase: s.phase, heroStep: !!hero.step, step: !!a.step }); }
      }
      if (id !== 'hero' && a.bubble && A.bubbles[id] !== a.bubble) {
        A.bubbles[id] = a.bubble;
        const c = toilet.cubicleOf(s, id);
        if (a.pos.room === hero.pos.room && c && c.use.phase !== 'walk') A.issues.push({ kind: 'bubble', id, text: a.bubble.text, room: a.pos.room, cub: c.use.phase, t: Math.round(s.simTime), day: s.day, phase: s.phase, at: frames() });
      }
    }
  };
  G.tick = (dt) => {
    const s = G.state;
    if (s) scan(s, 'between');
    tick0(dt);
    A.ticks++;
    if (G.state) scan(G.state, 'tick');
  };
  // 早回し：画面が何も開いていない・暗転していない・主人公の手が空いている時だけ、余分に時間を進める
  setInterval(() => {
    const s = G.state;
    if (!s || !G.fieldActive || dom.anyModal() || fadeOn() || G.heroBusy || G.cutscene) return;
    for (let i = 0; i < speed - 1; i++) { G.tick(33); if (dom.anyModal() || G.heroBusy || fadeOn()) break; }
  }, 33);
  return true;
}

/** 開いている窓を自動で進める（台詞は送る・選択肢は乱数・会話は閉じる） */
async function installClicker(seed) {
  const dom = await window.__fc.audit();
  let r = seed * 2654435761 >>> 0;
  const rnd = (n) => { r = (r * 1664525 + 1013904223) >>> 0; return r % n; };
  const A = window.__aud;
  setInterval(() => {
    const top = dom.topLayer();
    if (!top) return;
    const el = top.el;
    // 会話の窓（コマンドが並んでいる）は閉じる。台詞の欄を押しても進まないので先に
    const cmd = el.querySelector('.talk-cmdrow');
    if (cmd && cmd.offsetParent !== null) { const x = el.querySelector('.btn-x'); if (x) { x.click(); return; } }
    const box = [...el.querySelectorAll('.dlg-box')].pop();
    if (box) { box.click(); return; }
    if (top.name === 'talk') { const x = el.querySelector('.btn-x'); if (x) { x.click(); return; } }
    const btns = [...el.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent !== null && !/タイトル|削除|消す|ショップ/.test(b.textContent || ''));
    const choices = btns.filter((b) => b.closest('.choices'));
    const list = choices.length ? choices : btns;
    if (list.length) { const b = list[rnd(list.length)]; A.log.push(`[${top.name}] ${(b.textContent || '').trim().slice(0, 30)}`); b.click(); return; }
    // ボタンの無い画面（場面の一枚絵など）は、画面を押して進める
    el.click();
  }, 120);
}

/** 主人公を自動で歩かせる（水回り・人のそば・棟の中の部屋） */
async function installWalker(seed) {
  const X = await window.__fc.audit();
  const G = window.__fc.G, sim = X, maps = X, access = X, dom = X, rooms = X;
  let r = (seed * 40503 + 7) >>> 0;
  const rnd = (n) => { r = (r * 1664525 + 1013904223) >>> 0; return r % n; };
  const A = window.__aud;
  let idleSince = 0;
  setInterval(() => {
    const s = G.state;
    if (!s || !G.fieldActive || dom.anyModal() || G.heroBusy || G.cutscene) return;
    const h = s.actors.hero;
    if (h.route.length || h.path.length || h.step) { idleSince = s.simTime; return; }
    if (s.simTime - idleSince < 1200 + rnd(3000)) return;
    idleSince = s.simTime;
    const here = h.pos.room;
    const wing = h.house === 'prison' ? 'prison' : 'living';
    const W = wing === 'prison'
      ? { wash: ['prison_toilet', 'prison_shower'], inner: ['prison_toilet_male', 'prison_toilet_female', 'prison_shower_male', 'prison_shower_female'] }
      : { wash: ['toilet_vestibule', 'shower_vestibule'], inner: ['toilet_male', 'toilet_female', 'shower_male', 'shower_female'] };
    const roll = rnd(100);
    // 近くの人に話しかける
    const near = Object.values(s.actors).filter((a) => a.id !== 'hero' && a.alive && a.pos.room === here);
    if (roll < 18 && near.length) {
      const a = near[rnd(near.length)];
      if (Math.abs(a.pos.x - h.pos.x) + Math.abs(a.pos.y - h.pos.y) <= 1) { A.log.push(`talk ${a.id}`); G.interact({ kind: 'npc', id: a.id }); return; }
      sim.setPathTo(s, h, a.pos.x, a.pos.y + 1);
      return;
    }
    let dest;
    if (roll < 45) dest = W.wash[rnd(W.wash.length)];
    else if (roll < 62) {
      dest = W.inner[rnd(W.inner.length)];
      // 異性用：たまに「それでも入る」
      const g = maps.ROOMS[dest]?.gender;
      if (g && g !== access.genderOf(s, 'hero')) { if (rnd(3) === 0) { s.flags.trespass = dest; s.flags.trespassAt = s.simTime + 1e7; } else dest = undefined; }
    } else if (roll < 80) {
      // 棟の中の部屋（行ける所）
      const ids = Object.keys(maps.ROOMS).filter((id) => maps.ROOMS[id]?.area === wing || (wing === 'living' && /living|dining|hallway|talk_room|study|game_room|entrance|corridor/.test(id)));
      dest = ids[rnd(ids.length)];
    } else if (roll < 90) {
      dest = rooms.homeOf(s, 'hero');
    } else {
      // 部屋の中を少し歩く
      const R = maps.ROOMS[here];
      sim.setPathTo(s, h, rnd(R.w), rnd(R.h));
      return;
    }
    if (!dest || !maps.ROOMS[dest]) return;
    const ok = sim.setRouteTo(s, h, dest);
    if (!ok) return;
    if (here === dest) { const R = maps.ROOMS[dest]; sim.setPathTo(s, h, rnd(R.w), rnd(R.h)); }
  }, 200);
}
/* eslint-enable */

(async () => {
  const browser = await chromium.launch();
  const all = { runs: [], events: [], issues: [] };
  const t0 = Date.now();
  for (let day = d0; day <= d1; day++) {
    for (const phase of PHASES) {
      if (day === 1 && phase === 'morning') continue;
      for (let k = Number(process.env.SEED_FROM || 0); k < SEEDS; k++) {
        const seed = day * 100 + k * 7 + PHASES.indexOf(phase);
        const gender = k % 2 ? 'f' : 'm';
        const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
        try {
          await page.goto(BASE);
          await page.evaluate(() => { localStorage.clear(); localStorage.setItem('fc_dev_day_limit_off', '1'); localStorage.setItem('fc.devDayLimitOff', '1'); });
          await page.waitForTimeout(1500);
          const made = await page.evaluate(makeSave, { day, phase, seed, gender });
          if (!made.ok) { console.log(`DAY${day} ${phase} #${k}: 作れなかった`); await ctx.close(); continue; }
          await page.reload();
          await page.waitForTimeout(2500);
          await page.getByText('開発者メニュー').first().click();
          await page.waitForTimeout(600);
          await page.locator('.dev-continue').click();
          await page.waitForTimeout(800);
          await page.evaluate(installProbe, SPEED);
          await page.evaluate(installClicker, seed);
          await page.evaluate(installWalker, seed);
          const start = Date.now();
          let st = null;
          while (Date.now() - start < LIMIT_MS) {
            await page.waitForTimeout(2000);
            st = await page.evaluate(() => { const s = window.__fc.G.state; return s ? { day: s.day, phase: s.phase, left: Math.round(s.phaseLeft), t: Math.round(s.simTime) } : null; });
            if (!st || st.day !== day || (phase === 'house' && !['house', 'watch', 'gatherPrison', 'prison'].includes(st.phase)) || (phase === 'night' && st.phase !== 'night') || (phase === 'curfew' && st.phase !== 'curfew') || (phase === 'morning' && st.phase !== 'morning')) break;
          }
          if (process.env.SHOT) await page.screenshot({ path: `/tmp/audit_${day}_${phase}_${k}.jpg`, type: 'jpeg', quality: 60 });
          const A = await page.evaluate(() => ({ events: window.__aud.events, issues: window.__aud.issues, ticks: window.__aud.ticks, log: window.__aud.log.slice(-30) }));
          const run = { day, phase, seed, gender, house: made.house, end: st, ms: Date.now() - start, events: A.events.length, issues: A.issues.length, errs: errs.slice(0, 5), ticks: A.ticks };
          all.runs.push(run);
          for (const e of A.events) all.events.push({ ...e, run: `${day}/${phase}/${k}` });
          for (const e of A.issues) all.issues.push({ ...e, run: `${day}/${phase}/${k}` });
          const bad = A.events.filter((e) => e.who.some((w) => w.bad.length) || e.outer).length;
          console.log(`DAY${day} ${phase} #${k} ${gender} ${made.house}: 出来事 ${A.events.length}・怪しい ${bad}・湧き/吹き出し ${A.issues.length}・err ${errs.length} → ${JSON.stringify(st)} ${Math.round((Date.now() - start) / 1000)}s`);
        } catch (e) {
          console.log(`DAY${day} ${phase} #${k}: 例外 ${String(e).slice(0, 200)}`);
        }
        await ctx.close();
        fs.writeFileSync(OUT, JSON.stringify(all));
      }
    }
  }
  await browser.close();
  console.log(`done ${Math.round((Date.now() - t0) / 1000)}s → ${OUT}`);
})();
