// 館の生活を乱暴に遊ばせて壊れる所を探す（2026-12-24 本人「生活棟、奈落棟の不具合やバグ…を徹底的に」）。
// 正しい進め方の通し（play-life.cjs・check-resume.cjs）では出ない物を狙う：
//   連打（1 回の押しを 2〜4 回に）・出来事の途中で時間切れ・部屋の行き来の途中の操作・手帳や「進める」の割り込み・突然の読み込み直し
// プレイヤーの操作は画面の座標で押す（上に別の物が重なっていれば、そちらが押される＝人の指と同じ）。
// 記録する異常：
//   err      ページのエラー・console.error          text    鍵や差し込みの取り残し（{name}・undefined・life.xxx）
//   nest     物語・会話の画面が 2 つ同時に動いた      cross   出来事の途中で場面（夜→消灯など）が変わった
//   busy     主人公の手がふさがったまま取り残された    stuck   何をしても進まない
//   cover    押せるはずの物の上に別の物が重なっている  actor   居場所・席・棟・メダルの数がおかしい
//   reload   読み込み直した後に日・場面・メダル・生き残りが変わった
// 使い方：npm run build の後  sh scripts/with-preview.sh node scripts/chaos-life.cjs <出力先>
//   WING=prison（主人公の棟を決める。living も）
//   DAYS=1-10  PHASES=house,watch,night,curfew,morning  SEEDS=2  FROM_SEED=0  JOBS=3（同時に開く数）  LIMIT=60（1 本の秒数）
//   SECOND=1（2 周目の 4 人を入れる）  RELOAD=0（読み込み直さない）  LOVE=1（恋人のいる大会）  BASE=URL  IPHONE=1
// Playwright の iPhone 横画面相当で、実機ではない。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { newPhoneContext } = require('./iphone.cjs');
const E = process.env, out = process.argv[2] ?? '/tmp/chaos'; fs.mkdirSync(out, { recursive: true });
const BASE = E.BASE ?? 'http://localhost:4173/FALSE-CROWN/';
const [d0, d1] = (E.DAYS ?? '1-10').split('-').map(Number);
const PHASES = (E.PHASES ?? 'house,watch,night,curfew,morning').split(',');
const SEEDS = Number(E.SEEDS ?? 1), FROM = Number(E.FROM_SEED ?? 0), JOBS = Number(E.JOBS ?? 3), LIMIT = Number(E.LIMIT ?? 60) * 1000;

/* eslint-disable */
async function makeSave({ day, phase, seed, gender, second, love, wing }) {
  const a = await window.__fc.audit();
  const JOB = ['student', 'office', 'neet', 'stylist', 'actor', 'artist', 'oilheir', 'idol', 'freeter'];
  const want = phase === 'watch' ? 'house' : phase;
  for (let i = 0; i < 40; i++) {
    const s = a.useNewDay1(a.newGame({ gender, name: gender === 'f' ? 'アオイ' : 'ユウ', seed: seed * 7919 + i * 104729 + day * 31, castMode: 'random', locked: second ? [] : a.castLockedNow(), must: second ? ['npc_02_julius'] : [] }));
    a.markIntroduced(s, a.introParticipants(s));
    Object.assign(s.flags, { openingDone: true, introDone: true, rules: 'v11', heroJob: JOB[seed % JOB.length], 'tour:living': true, 'tour:prison': true });
    s.phase = 'morning';
    if (!(await a.autoAdvance(s, day, want, { free: true, keepHero: true }))) continue;
    // 主人公との仲をばらけさせる（友好度の高い出来事・低い出来事の両方が起きるように）
    let r = seed * 31 + day; const rnd = () => { r = (r * 48271 + 11) % 2147483647; return r / 2147483647; };
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { s.friend ??= {}; s.friend[id] = Math.round(rnd() * 95); }
    if (love) {
      const c = Object.values(s.actors).find((x) => x.id !== 'hero' && x.alive && x.house === s.actors.hero.house && a.loverType(s, x.id));
      if (!c) continue;
      s.friend[c.id] = 95;
      s.lover = { missed: {}, solved: [c.id], seen: [], ...(s.lover ?? {}), id: c.id, day: Math.max(1, day - 1) };
    }
    s.actors.hero.pieces = Math.max(s.actors.hero.pieces, 6);
    if (phase === 'watch' && s.actors.hero.house !== 'living') continue;
    if (wing && s.actors.hero.house !== wing) continue;
    a.saveGame(s);
    return { ok: true, house: s.actors.hero.house, tries: i + 1 };
  }
  return { ok: false };
}

async function install({ seed, phase }) {
  const X = await window.__fc.audit(), fc = window.__fc, G = fc.G;
  let r = (seed * 2654435761) >>> 0; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const C = (window.__chaos = { issues: [], log: [], open: [], steps: 0, texts: {}, seenIssue: {}, busySrc: '', busyAt: 0, lastSig: '', sigAt: performance.now(), taps: 0, scenes: {} });
  const now = () => { const s = G.state; return s ? `D${s.day} ${s.phase} ${Math.round(s.phaseLeft / 1000)} ${s.actors.hero.pos.room}` : '-'; };
  const log = (x) => { C.log.push(`${now()} ${x}`); if (C.log.length > 400) C.log.splice(0, 100); };
  const issue = (kind, key, detail) => { const k = `${kind}|${key}`; if ((C.seenIssue[k] = (C.seenIssue[k] ?? 0) + 1) > 1) return; C.issues.push({ kind, key, at: now(), detail, log: C.log.slice(-14) }); };
  C.issue = issue;
  const frames = () => (new Error().stack || '').split('\n').slice(3, 12).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:.*?([^/]+:\d+:\d+)\)?$/, '$1')).join(' < ');
  // だれが主人公の手をふさいだか
  let busy = G.heroBusy;
  Object.defineProperty(G, 'heroBusy', { get: () => busy, set: (v) => { if (v && !busy) { C.busySrc = frames(); C.busyAt = performance.now(); } busy = v; }, configurable: true });
  const warn0 = console.warn; console.warn = (...a) => { if (/heroBusy/.test(String(a[0]))) issue('busy', C.busySrc.split(' < ').slice(0, 3).join('<').replace(/:\d+:\d+/g, ''), C.busySrc); warn0(...a); };
  window.addEventListener('unhandledrejection', (e) => issue('err', String(e.reason?.stack ?? e.reason).slice(0, 160), String(e.reason?.stack ?? e.reason).slice(0, 800)));
  const err0 = console.error; console.error = (...a) => { issue('err', String(a.map((x) => x?.stack ?? x).join(' ')).slice(0, 160), a.map((x) => String(x?.stack ?? x)).join(' ').slice(0, 800)); err0(...a); };
  // 物語・会話の画面の重なり
  const wrap = (name, idOf) => { const f = G.ui[name].bind(G.ui); G.ui[name] = (...a) => {
    const o = { id: idOf(a), at: now(), phase: G.state?.phase, day: G.state?.day, src: frames() };
    // 会話の中から流れる物語・調べた文は、ふつうの入れ子なので数えない
    if (C.open.length && (name === 'talkTo' || C.open.some((x) => !x.id.startsWith('talk:')))) issue('nest', `${C.open.map((x) => x.id.slice(0, 24)).join('+')}+${o.id.slice(0, 24)}`, { outer: C.open.map((x) => ({ ...x })), inner: o });
    C.open.push(o); C.scenes[o.id.slice(0, 40)] = 1; log(`▶ ${name} ${o.id}`);
    return Promise.resolve(f(...a)).finally(() => { C.open.splice(C.open.indexOf(o), 1); });
  }; };
  wrap('playStory', (a) => `story:${(a[0] ?? []).map((l) => l.speaker)[0]}:${String(a[0]?.[0]?.text ?? '').slice(0, 40)}`);
  wrap('talkTo', (a) => `talk:${a[0]}`);
  wrap('showInspect', (a) => `inspect:${String(a[0]).slice(0, 30)}`);
  const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 2 && b.height > 2 && b.right > 0 && b.bottom > 0 && b.left < innerWidth && b.top < innerHeight && getComputedStyle(e).visibility !== 'hidden'; };
  const fadeOn = () => !!document.getElementById('fade')?.classList.contains('on');
  C.fadeOn = fadeOn;
  /** 指で押す：座標の一番上の物が押される。n 回続けて */
  const tap = (el, n = 1, why = '') => {
    const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    const one = (first) => {
      const hit = document.elementFromPoint(x, y); if (!hit) return;
      if (first && why === 'must' && hit !== el && !el.contains(hit) && !hit.contains(el) && !fadeOn() && x > 0 && x < innerWidth && y > 0 && y < innerHeight && el.isConnected && !el.closest('.layer-wait')) issue('cover', `${el.className}｜${(el.textContent ?? '').trim().slice(0, 14)} ← ${hit.id || hit.className}`, `${Math.round(x)},${Math.round(y)}`);
      const o = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true };
      hit.dispatchEvent(new PointerEvent('pointerdown', o)); hit.dispatchEvent(new PointerEvent('pointerup', o)); hit.dispatchEvent(new MouseEvent('click', o));
    };
    one(true); C.taps++;
    for (let i = 1; i < n; i++) { if (i % 2) one(); else setTimeout(one, 25 * i); }
  };
  const BAD = /undefined|NaN|\[object|\{[a-zA-Z_]\w*\}|さんさん|\b(?:life|late|wash|lnt|tour|esc|drama|night|bc|hud|talk|rcp|knock|inviteIn|knockIn|leaveRoom|wing|curfew|house|meal|mealp|look|shop|clock|sched|morning|tv|birthday|arrow|circle|after|lover|notes?|common)\.[a-zA-Z][\w.]*/;
  const texts = () => { document.querySelectorAll('#ui .dlg-text, #ui .dlg-name, #ui .panel, #ui .toast, #ui .talk-menu, #ui .prompt, #ui .act-label, #ui .hud-log, #ui .hud-band').forEach((e) => { const x = e.textContent ?? ''; if (C.texts[x]) return; C.texts[x] = 1; const m = BAD.exec(x); if (m) issue('text', m[0] + '｜' + x.slice(0, 40), x.slice(0, 200)); }); };
  // 居場所などの点検
  const pieces0 = { sum: null };
  let actorBad = {};
  const actors = () => {
    const s = G.state; if (!s) return;
    const act = (k, why) => { actorBad[k] = (actorBad[k] ?? 0) + 1; if (actorBad[k] === (k.startsWith('手がふさがった') ? 600 : 6)) issue('actor', `${k}`, why); };
    const seats = {}, live = new Set();
    for (const a of Object.values(s.actors)) {
      if (a.pieces < 0 || !Number.isInteger(a.pieces)) issue('actor', `メダルの数 ${a.id}`, a.pieces);
      if (!a.alive) continue;
      const R = X.ROOMS[a.pos.room]; if (!R) { issue('actor', `無い部屋 ${a.pos.room}`, a.id); continue; }
      const cub = X.cubicleOf(s, a.id);
      const col = fc.sim.collisionOf(s, a.pos.room)?.[a.pos.y]?.[a.pos.x];
      if (col !== false && !a.seat && !cub && !a.step) { const k = `壁の中 ${a.id === 'hero' ? 'hero' : 'npc'} ${a.pos.room} ${a.pos.x},${a.pos.y}`; live.add(k); act(k, { id: a.id, goal: a.goal }); }
      if (a.seat) { const k = `${a.pos.room}:${a.seat.id}`; if (seats[k]) { const kk = `同じ席 ${k}`; live.add(kk); act(kk, [seats[k], a.id]); } seats[k] = a.id; }
      if (['house', 'watch', 'night', 'curfew'].includes(s.phase) && a.house && !G.merge && !G.hall) {
        const area = R.area; const wrong = a.house === 'prison' ? area === 'living' && !/^esc_/.test(a.pos.room) : area === 'prison';
        if (wrong) { const k = `違う棟 ${a.id === 'hero' ? 'hero' : 'npc'} ${s.phase} ${a.pos.room}`; live.add(k); act(k, { id: a.id, goal: a.goal }); }
      }
      if (a.id !== 'hero' && (a.busyUntil ?? 0) > s.simTime + 300000) { const k = `手がふさがったまま ${a.goal?.note ?? a.goal?.kind ?? ''}`; live.add(k); act(k, { id: a.id, left: a.busyUntil - s.simTime, goal: a.goal }); }
    }
    for (const k of Object.keys(actorBad)) if (!live.has(k)) delete actorBad[k];
  };
  // 場面が変わった瞬間に、出来事の途中だったか
  let ph = G.state ? `${G.state.day}:${G.state.phase}` : '';
  const phase1 = () => { const s = G.state; const k = s ? `${s.day}:${s.phase}` : ''; if (k === ph) return; const live = C.open.filter((o) => `${o.day}:${o.phase}` === ph);
    if (live.length) issue('cross', `${ph}→${k} ${live[0].id.slice(0, 40)}`, live); else if (G.heroBusy && performance.now() - C.busyAt > 60 && ph) issue('cross', `${ph.split(':')[1]}→${k.split(':')[1]} busy ${C.busySrc.split(' < ').slice(0, 3).join('<').replace(/:\d+:\d+/g, '')}`, C.busySrc);
    log(`== ${ph} → ${k}`); ph = k; C.phAt = performance.now(); };
  C.phAt = performance.now();
  /** 場面に入って 20 秒は「進める」と時間切れを使わない（すぐ終わって、その時間の出来事を踏まないため） */
  const early = () => performance.now() - C.phAt < 20000;
  const tick0 = G.tick.bind(G); G.tick = (dt) => { tick0(dt); phase1(); };
  /** 行動ボタン：次の押しは、歩ける時にだけ効く（FieldScene の update と同じ） */
  const act = (t, n) => { G.interact(t); for (let i = 1; i < n; i++) setTimeout(() => { if (free()) G.interact(t); }, 70 * i); };
  const free = () => { const s = G.state; return s && G.fieldActive && !X.anyModal() && !G.heroBusy && !fadeOn() && !G.cutscene; };
  // 速報の時間（watch）は、午後の終わりから入る
  if (phase === 'watch' && G.state?.phase === 'house') G.state.phaseLeft = Math.min(G.state.phaseLeft, 3000);
  // 早回し
  setInterval(() => { for (let i = 0; i < 6; i++) { if (!free()) return; G.tick(33); } }, 33);
  // 時間切れを出来事に重ねる：主人公の手がふさがった・画面が開いた瞬間に、ときどき残り時間をわずかにする
  let wasBusy = false;
  setInterval(() => { const s = G.state; if (!s) return; const b = G.heroBusy || X.anyModal(); if (b && !wasBusy && G.inFreePhase() && s.phase !== 'curfew' && !early() && rnd() < 0.06) { log(`時間切れを重ねる（${C.busySrc.split(' < ')[0]}）`); s.phaseLeft = Math.min(s.phaseLeft, 40 + rnd() * 400); } wasBusy = b; }, 40);
  let mode = null, idle = 0;
  const ROOMS_L = ['dining', 'living_hallway', 'talk_room', 'study', 'toilet_vestibule', 'toilet_male', 'toilet_female', 'shower_vestibule', 'shower_male', 'shower_female', 'game_room', 'entrance_side'];
  const ROOMS_P = ['prison_cells', 'prison_toilet', 'prison_shower', 'prison_toilet_male', 'prison_toilet_female', 'prison_shower_male', 'prison_shower_female', 'prison_corridor', 'prison_confession'];
  C.step = () => {
    C.steps++; texts(); actors(); phase1();
    const s = G.state; if (!s) return;
    // 止まっていないか（押しているのに何も変わらない）
    const top = X.topLayer();
    const sig = `${Math.round(s.simTime / 500)}|${s.phase}|${top?.name}|${top?.el.textContent?.length}|${top?.el.className}|${s.actors.hero.pos.x},${s.actors.hero.pos.y}|${fadeOn()}`;
    if (sig !== C.lastSig) { C.lastSig = sig; C.sigAt = performance.now(); } else if (performance.now() - C.sigAt > 15000) { issue('stuck', `${top?.name ?? '画面なし'} ${s.phase} busy=${G.heroBusy} fade=${fadeOn()} active=${G.fieldActive}`, { text: (top?.el.innerText ?? '').slice(0, 200), html: (top?.el.outerHTML ?? '').slice(0, 300), busy: C.busySrc }); C.stuck = true; }
    if (fadeOn()) return;
    const n = rnd() < 0.35 ? 2 + Math.floor(rnd() * 3) : 1;
    if (top) {
      const el = top.el;
      const cmd = el.querySelector('.talk-cmdrow');
      if (cmd && vis(cmd)) {
        C.talks = (C.talks ?? 0) + 1;
        const x = el.querySelector('.btn-x'), bs = [...cmd.querySelectorAll('.talk-menu button:not([disabled])')].filter(vis);
        if (C.talks > 4 + rnd() * 6 || !bs.length) { C.talks = 0; if (x) { log('× 会話を閉じる'); tap(x, n, 'must'); return; } }
        const b = bs[Math.floor(rnd() * bs.length)]; if (b) { log(`会話：${b.textContent.trim().slice(0, 24)} ×${n}`); b.scrollIntoView({ block: 'nearest' }); tap(b, n, 'must'); return; }
      }
      const btns = [...el.querySelectorAll('button:not([disabled])')].filter((b) => vis(b) && !/English|日本語|タイトル|削除|消す|ショップ|はじめから|この場面の始め|書き出|読み込|別の声|SNS/.test(b.textContent || ''));
      const choices = btns.filter((b) => b.closest('.choices'));
      if (choices.length) { const x = el.querySelector('.panel-x'); const b = x && rnd() < 0.15 ? x : choices[Math.floor(rnd() * choices.length)]; log(`選ぶ：${(b.textContent || '×').trim().slice(0, 30)} ×${n}`); tap(b, n, 'must'); return; }
      const box = [...el.querySelectorAll('.dlg-box')].filter(vis).pop();
      if (box) { tap(box, n); return; }
      if (btns.length) { const x = btns.find((b) => /btn-x/.test(b.className)); const b = x && rnd() < 0.4 ? x : btns[Math.floor(rnd() * btns.length)]; log(`押す：[${top.name}] ${(b.textContent || b.className).trim().slice(0, 24)} ×${n}`); b.scrollIntoView({ block: 'nearest' }); tap(b, n); return; }
      tap(el, n); return;
    }
    C.talks = 0;
    if (!free()) {
      // 手がふさがっている・場面の間にも、上の帯と行動ボタンを押してみる（人は待たずに押す）
      if (rnd() < 0.3) { const bs = [...document.querySelectorAll('.hud button, .touch-act button')].filter((b) => vis(b) && !(early() && /進める/.test(b.textContent || ''))); const b = bs[Math.floor(rnd() * bs.length)]; if (b) tap(b, n); }
      if (!s.actors.hero.pos.room.startsWith('main') && G.cutscene) { const p = [...document.querySelectorAll('.gather-panel button')].filter(vis)[0]; if (p) tap(p, 1); }
      return;
    }
    const h = s.actors.hero;
    const near = Object.values(s.actors).filter((a) => a.id !== 'hero' && a.alive && a.pos.room === h.pos.room);
    const tgt = fc.field().target;
    const roll = rnd();
    if (tgt && roll < 0.4) { log(`調べる：${tgt.kind} ${tgt.id ?? tgt.ins?.event ?? tgt.ins?.id ?? tgt.door?.to ?? ''} ×${n}`); act(tgt, n); return; }
    if (h.route.length || h.path.length || h.step) { if (roll > 0.93) { h.path = []; h.route = []; } return; }
    if (roll < 0.5) { const bs = [...document.querySelectorAll('.hud .hud-menu button, .cheer button')].filter((b) => vis(b) && !(early() && /進める/.test(b.textContent || ''))); const b = bs[Math.floor(rnd() * bs.length)]; if (b && rnd() < 0.35) { log(`上の帯：${(b.textContent || '').trim().slice(0, 14)} ×${n}`); tap(b, n, 'must'); } return; }
    if (roll < 0.66 && near.length) { const a = near[Math.floor(rnd() * near.length)]; if (Math.abs(a.pos.x - h.pos.x) + Math.abs(a.pos.y - h.pos.y) <= 2) { log(`話しかける：${a.id} ×${n}`); act({ kind: 'npc', id: a.id }, n); } else fc.sim.setPathTo(s, h, a.pos.x, a.pos.y + 1); return; }
    const R = X.ROOMS[h.pos.room];
    if (roll < 0.8 && R) {
      // その部屋の調べられる物のそばへ寄って、すぐ調べる
      const list = fc.marks.inspectsOf(R, s.flags); const ins = list[Math.floor(rnd() * list.length)];
      if (ins) { const c = fc.sim.collisionOf(s, h.pos.room); for (const [dx, dy, d] of [[0, 1, 'up'], [0, 2, 'up'], [1, 0, 'left'], [-1, 0, 'right'], [0, -1, 'down']]) { const x = ins.x + dx, y = ins.y + dy; if (c?.[y]?.[x] === false) { h.pos.x = x; h.pos.y = y; h.pos.dir = d; h.seat = undefined; break; } } log(`物：${ins.event ?? ins.id} ×${n}`); act({ kind: 'inspect', ins }, n); }
      return;
    }
    if (roll < 0.86) { // 扉を叩く・通る（個室のノックを含む）
      const d = R?.doors[Math.floor(rnd() * R.doors.length)]; if (d) { log(`扉：${d.to} ×${n}`); act({ kind: 'door', door: d }, n); } return;
    }
    const rs = h.house === 'prison' ? ROOMS_P : ROOMS_L; const dest = rnd() < 0.15 ? X.homeOf(s, 'hero') : rs[Math.floor(rnd() * rs.length)];
    if (X.ROOMS[dest] && dest !== h.pos.room) { if (!X.setRouteTo(s, h, dest) && s.phase !== 'curfew') return; } else if (R) X.setPathTo(s, h, Math.floor(rnd() * R.w), Math.floor(rnd() * R.h));
  };
  return true;
}
/* eslint-enable */

const snapSave = (page) => page.evaluate(() => { try { const s = JSON.parse(JSON.parse(localStorage.getItem('fc.save.main')).data); return { day: s.day, phase: s.phase, alive: Object.values(s.actors).filter((a) => a.alive).map((a) => a.id).join(','), pieces: Object.values(s.actors).map((a) => `${a.id}:${a.pieces}`).join(','), lover: s.lover?.id ?? '' }; } catch { return null; } });
const liveOf = (page) => page.evaluate(() => { const s = window.__fc?.G?.state; return s ? { day: s.day, phase: s.phase, alive: Object.values(s.actors).filter((a) => a.alive).map((a) => a.id).join(','), pieces: Object.values(s.actors).map((a) => `${a.id}:${a.pieces}`).join(','), lover: s.lover?.id ?? '' } : null; });
/** メダルの合計（参加者どうしのやり取りは、前の保存との間に起きてよい） */
const sumOf = (x) => x.split(',').reduce((n, y) => n + Number(y.split(':')[1]), 0);
/** 参加者は冷蔵庫の品を 1 メダルで買う（core/life.ts の npcTakes）ので、主人公が同じで合計の減りが 2 までなら正しい */
const heroOf = (x) => x.split(',').find((y) => y.startsWith('hero:'));
const okPieces = (a, b) => { const d = sumOf(a) - sumOf(b); return d === 0 || (heroOf(a) === heroOf(b) && d > 0 && d <= 2); };
const resume = async (page) => {
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => !!window.__fc?.G?.state).catch(() => false)) return true;
    // 同じ場面を 3 回続けて開き直した時の「場面の始めに戻りますか」は、戻らずに続ける
    const go = page.getByRole('button', { name: '続きから開く' });
    if (await go.count().catch(() => 0)) { await go.first().tap({ timeout: 800 }).catch(() => {}); continue; }
    const b = page.getByRole('button', { name: 'つづきから', exact: true });
    if (await b.count().catch(() => 0)) await b.first().tap({ timeout: 800 }).catch(() => {});
    else if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {});
    await page.waitForTimeout(150);
  }
  return false;
};

async function run(browser, c, all) {
  const tag = `D${c.day}_${c.phase}_${c.seed}${c.gender}`;
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 }); const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 900)));
  const res = { tag, ...c, issues: [], reloads: 0 }; let rs = c.seed * 31 + c.day * 7 + 5; const rnd = () => { rs = (rs * 48271) % 2147483647; return rs / 2147483647; };
  try {
    await page.goto(BASE); await page.waitForFunction(() => !!window.__fc, null, { timeout: 20000 });
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('fc.devDayLimitOff', '1'); });
    const made = await page.evaluate(makeSave, { ...c, second: !!E.SECOND, love: !!E.LOVE, wing: E.WING });
    if (!made.ok) { res.note = '始まりを作れない'; return; }
    res.house = made.house;
    await page.reload(); await page.waitForTimeout(400);
    if (!(await resume(page))) { res.note = '続きから開けない'; res.issues.push({ kind: 'reload', key: '続きから開けない', at: tag }); return; }
    await page.evaluate(install, { seed: c.seed * 100 + c.day * 10 + PHASES.indexOf(c.phase), phase: c.phase });
    const t0 = Date.now(); let next = t0 + 6000 + rnd() * 20000, st = null;
    const collect = async () => { const x = await page.evaluate(() => { const C = window.__chaos; if (!C) return null; const o = { issues: C.issues.splice(0), stuck: !!C.stuck, steps: C.steps, scenes: Object.keys(C.scenes) }; C.scenes = {}; return o; }).catch(() => null); if (x) { res.issues.push(...x.issues); res.scenes = [...new Set([...(res.scenes ?? []), ...x.scenes])]; res.steps = (res.steps ?? 0) + 0 + x.steps; } return x; };
    while (Date.now() - t0 < LIMIT) {
      for (let i = 0; i < 12; i++) { await page.evaluate(() => window.__chaos?.step()).catch((e) => errs.push('step ' + String(e).slice(0, 300))); await page.waitForTimeout(45); }
      const x = await collect(); st = await liveOf(page);
      if (x?.stuck) { await page.screenshot({ path: path.join(out, `${tag}_stuck.jpg`), type: 'jpeg', quality: 60 }).catch(() => {}); break; }
      if (!st || !['morning', 'house', 'watch', 'night', 'curfew', 'gatherPrison', 'reward', 'elimination', 'gather'].includes(st.phase) || st.day > c.day + 1) break;
      if (st.phase === 'gatherPrison') break;
      if (E.RELOAD !== '0' && Date.now() > next) {
        next = Date.now() + 8000 + rnd() * 20000; res.reloads++;
        const before = await snapSave(page); const what = await page.evaluate(() => ({ open: window.__chaos?.open.map((o) => o.id), log: window.__chaos?.log.slice(-6) })).catch(() => null);
        await page.reload(); await page.waitForTimeout(300);
        if (!(await resume(page))) { res.issues.push({ kind: 'reload', key: '続きから開けない', at: JSON.stringify(before), detail: what }); break; }
        const after = await liveOf(page);
        for (const k of ['day', 'alive', 'pieces', 'lover']) if (before && after && before[k] !== after[k] && !(k === 'pieces' && okPieces(before[k], after[k]))) res.issues.push({ kind: 'reload', key: `${k} が変わった`, at: `${before.day}:${before.phase}`, detail: { before: before[k], after: after[k], what } });
        await page.evaluate(install, { seed: c.seed * 100 + c.day * 10 + res.reloads * 977, phase: c.phase });
      }
    }
    res.end = st; res.ms = Date.now() - t0; await collect();
  } catch (e) { res.note = String(e).slice(0, 300); }
  finally {
    for (const e of [...new Set(errs)]) res.issues.push({ kind: 'err', key: e.slice(0, 160), detail: e });
    all.push(res); fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(all));
    console.log(`${tag} ${res.house ?? ''} → ${res.end ? `${res.end.day}:${res.end.phase}` : '-'} ${Math.round((res.ms ?? 0) / 1000)}s 場面 ${res.scenes?.length ?? 0} 開き直し ${res.reloads} 異常 ${res.issues.length} ${res.note ?? ''}`);
    for (const i of res.issues) console.log(`   [${i.kind}] ${i.key}  @${i.at ?? ''}`);
    await ctx.close().catch(() => {});
  }
}
(async () => {
  const list = [];
  for (let k = FROM; k < FROM + SEEDS; k++) for (let day = d0; day <= d1; day++) for (const phase of PHASES) { if (day === 1 && phase === 'morning') continue; list.push({ day, phase, seed: k * 13 + day, gender: (k + day + PHASES.indexOf(phase)) % 2 ? 'f' : 'm' }); }
  const browser = await chromium.launch(); const all = []; const t0 = Date.now();
  await Promise.all(Array.from({ length: JOBS }, async () => { for (let c = list.shift(); c; c = list.shift()) await run(browser, c, all); }));
  await browser.close();
  const sum = {}; for (const r of all) for (const i of r.issues) { const k = `${i.kind}｜${i.key}`; (sum[k] ??= []).push(r.tag); }
  console.log(`\n== ${all.length} 本 ${Math.round((Date.now() - t0) / 1000)}秒 場面 ${new Set(all.flatMap((r) => r.scenes ?? [])).size} 種類`);
  for (const [k, v] of Object.entries(sum).sort((a, b) => b[1].length - a[1].length)) console.log(`${v.length}\t${k}\t${v.slice(0, 4).join(' ')}`);
})();
