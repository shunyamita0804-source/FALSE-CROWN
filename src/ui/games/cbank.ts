/**
 * クラウン・バンク（cbank、DAY6・7人。docs/cbank.md）の画面の進行。
 * 会議（cbankhall）→ 席を立つ → 相談と投票 → 中継（cbankscene）か秒数の発表 → 戻る、を1人ずつ繰り返し、ラウンドの終わりに金庫を開ける。
 * 競技の画面の上に、844×390 の台紙を1枚重ねて続ける。手は ui.submit で出し、返ってきた view を順に見せる。
 */
import { Sound, type SeName } from '../../audio/audio';
import { assetUrl } from '../../assets/registry';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CBANK, CBANK_CONF, cbankBook, cbankCostGuess, type CbankLedger, type CbankMove, type CbankOpen, type CbankRec, type CbankRecView, type CbankRemark, type CbankState, type CbankView } from '../../matches/cbank';
import { faceUrl } from '../art';
import { closeLayer, closeX, h, openLayer, topLayer, uiScale, type Child, type Layer } from '../dom';
import type { MatchUi } from '../matchui';
import { createCbkHall, type SeatState } from './cbankhall';
import { cbkCall, cbkLine, cbkVoice, cueWord, REMARK_FACE, remarkKey, remarkN } from './cbanklines';
import { CBK_H, CBK_W, cbkClock, createCbkScene, releaseCbkArt, STAND } from './cbankscene';
import { heroWalk } from './cbankwalk';
import { save } from '../../app/game';
import './cbank.css';

const A = CBANK_CONF.approved, P = CBANK_CONF.provisional;
interface Opt { v: string; label: string; sub?: string; main?: boolean; /** 押せない。why に、いま押せない理由（札の2行目に出す） */ off?: boolean; why?: string; face?: CharId }

const RUN = new WeakMap<MatchUi, { under: HTMLElement; poke: () => void }>();
export function renderCbank(_v: CbankView, ui: MatchUi): { main: Child } {
  let d = RUN.get(ui);
  if (!d) { d = director(ui); RUN.set(ui, d); }
  d.under.replaceChildren();
  d.poke();
  return { main: d.under };
}

function director(ui: MatchUi): { under: HTMLElement; poke: () => void } {
  const st = () => ui.slot.state as CbankState, V = () => CBANK.view(st(), 'hero') as CbankView;
  const v0 = V(), players = v0.players, gender = ui.state.hero.gender, heroIn = players.includes('hero');
  /** 台詞の中での呼び方。札の「あなた」は使わず、主人公も名前で呼ぶ */
  const callName = (by: CharId, p: CharId) => cbkCall(by, p === 'hero' ? ui.state.hero.name : ui.name(p), t('cbank.you'));
  const name = (p: CharId) => (p === 'hero' ? t('cbank.you') : ui.name(p)), se = (n: SeName, volume = 1) => Sound.se(n, { volume });
  /** 人ごとの台詞。{m} は、いまのラウンドで金庫の残りが何倍になるか */
  const lineOf = (id: CharId, key: string, vars: Record<string, string | number> = {}) => cbkLine(id, key, { m: P.mult[Math.min(V().round, P.mult.length) - 1], ...vars });
  const under = h('div', { class: 'cbk-under', 'data-done-slot': '1' });
  let layer: Layer | null = null, recording = false, dead = false, mine = false, fast = false, epoch = 0;
  const clock = cbkClock(() => document.hidden || recording || (!!layer && topLayer() !== layer)), { wait } = clock;
  const hall = createCbkHall({ clock, gender, players, name });
  const scene = createCbkScene({ clock, gender, name, line: (id, key, vars) => lineOf(id, key, vars), vo: cbkVoice });
  const modal = h('div', { class: 'cbk-modal' }); modal.hidden = true;
  const cmd = h('div', { class: 'cbk-cmd' }); cmd.hidden = true;
  const pan = h('div', { class: 'cbk-pan' }); pan.hidden = true;
  const rd = h('span', { class: 'rd' }), fl = h('span', { class: 'fl' });
  const recBtn = h('button', { type: 'button', onclick: () => { se('select'); void record(); } }, t('cbank.btn.record')), ffBtn = h('button', { type: 'button', onclick: () => { se('select'); auto = !auto; clock.rate = auto ? 2.4 : 1; ffBtn.classList.toggle('on', auto); if (auto) next?.(); } }, t('cbank.ff'));
  hall.el.append(h('div', { class: 'cbk-top' }, rd, fl, recBtn, ffBtn), cmd);
  const stage = h('div', { class: 'cbk-stage' }, hall.el, scene.el, pan, modal), root = h('div', { class: 'cbk-root' }, stage);
  let auto = false, next: (() => void) | null = null;

  function fit(): void {
    const cs = getComputedStyle(root), l = parseFloat(cs.paddingLeft) || 0, r = parseFloat(cs.paddingRight) || 0, W = root.clientWidth, H = root.clientHeight;
    if (!W || !H) return;
    // 左右の端 20 は、欠けても困らない所だけを置いてある
    const k = Math.min(H / CBK_H, (W - l - r) / (CBK_W - (l + r > 0 ? 24 : 0)));
    const x = l + (W - l - r - CBK_W * k) / 2, y = (H - CBK_H * k) / 2;
    stage.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    // 舞台の外へはみ出して描く幅（舞台の目盛り）。文字とボタンは舞台の中、部屋の絵は画面の端まで広げる
    const bleed = { l: x / k, r: (W - x) / k - CBK_W, y: y / k };
    for (const [n, v] of [['--bl', bleed.l], ['--br', bleed.r], ['--by', bleed.y]] as const) stage.style.setProperty(n, `${v}px`);
    scene.size(Math.min(2.5, Math.max(1, k * uiScale() * (window.devicePixelRatio || 1))), bleed);
  }

  // ---------- 台詞・選択 ----------
  let pendingPick: ((v: string | null) => void) | null = null;
  function pick(el: HTMLElement, ms = 0, over: string | null = null): Promise<string | null> {
    return new Promise((r) => {
      let left = ms, off: () => void = () => undefined;
      const bar = el.querySelector<HTMLElement>('.bar i');
      const end = (v: string | null) => { if (pendingPick !== end) return; pendingPick = null; off(); el.removeEventListener('click', on); r(v); };
      const on = (e: Event) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-v]'); if (!b || b.disabled) return; se('select'); end(b.dataset.v!); };
      pendingPick?.(null); pendingPick = end; el.addEventListener('click', on);
      if (ms) off = clock.onFrame((d) => { left -= d / clock.rate; if (bar) bar.style.width = `${Math.max(0, (left / ms) * 100)}%`; if (left <= 0) end(over); });
    });
  }
  const btn = (o: Opt) => h('button', { type: 'button', class: `cbk-btn${o.main ? ' main' : ''}${o.face ? ' face' : ''}`, 'data-v': o.v, disabled: !!o.off, ...(o.main ? { 'data-autofocus': '1' } : {}) }, o.face ? h('img', { src: faceUrl(o.face), alt: '' }) : null, o.label, (o.off && o.why) || o.sub ? h('small', null, (o.off && o.why) || o.sub) : null);
  async function ask(text: string, opts: Opt[], o: { ms?: number; over?: string; grid?: boolean } = {}): Promise<string | null> {
    cmd.replaceChildren(h('p', null, text), ...(o.ms ? [h('div', { class: 'bar' }, h('i'))] : []), h('div', { class: o.grid ? 'grid' : 'list' }, opts.map(btn))); cmd.hidden = false;
    const v = await pick(cmd, o.ms, o.over ?? null); cmd.hidden = true; return v;
  }
  async function panel(title: string, body: (HTMLElement | null)[], opts: Opt[]): Promise<string | null> {
    pan.replaceChildren(h('h3', null, title), ...(body.filter(Boolean) as HTMLElement[]), h('div', { class: 'list' }, opts.map(btn))); pan.hidden = false;
    const led = pan.querySelector('.cbk-led'); if (led) led.scrollTop = 1e5;
    const v = await pick(pan); pan.hidden = true; return v;
  }
  /** 台詞。1つの箱に1文、押して次へ（早送りの間は自動で進む） */
  async function say(who: CharId | null, text: string, ex = 'normal', o: { auto?: boolean; free?: boolean } = {}): Promise<void> {
    if (fast || dead || !text) return;
    hall.post(who, text, ex); se('tick', 0.35);
    if (o.free) return;
    hall.nx.hidden = false;
    await new Promise<void>((r) => {
      let left = 900 + text.length * 82;
      const done = () => { off(); if (next === done) next = null; hall.nx.hidden = true; r(); };
      const off = clock.onFrame((d) => { left -= d; if (left <= 0 && (auto || o.auto)) done(); });
      next = done;
    });
  }
  hall.el.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button,.cbk-cmd')) { next?.(); clock.hurry(); } });
  async function big(ms: number, ...c: (HTMLElement | string)[]): Promise<void> { if (fast) return; hall.bigText(...c); await wait(ms); hall.bigOff(); }

  // ---------- 会議の画面の札 ----------
  let away: CharId | null = null;
  function tokens(): void {
    const v = V(), o: Partial<Record<CharId, SeatState>> = {};
    for (const p of players) {
      const l = v.log.filter((x) => x.who === p).at(-1), n = v.order.indexOf(p);
      o[p] = { fell: v.fallen.includes(p) && p !== holdFall, away: away === p, now: v.phase !== 'done' && v.phase !== 'open' && v.phase !== 'round' && (v.cur === p || showing === p), order: n >= 0 && v.phase !== 'round' && v.phase !== 'open' && v.phase !== 'done' ? n + 1 : 0, time: l && !(hideTime && showing === p) ? l.time : null, watched: l?.watched };
    }
    hall.tokens(o);
    rd.textContent = t('cbank.hud.now', { n: v.round, r: P.mult.length, m: Math.max(1, v.lap) });
    fl.replaceChildren(t('cbank.hud.falls'), h('b', null, `${v.fallen.filter((p) => p !== holdFall).length}`), ` / ${v.falls}`);
    side();
  }
  let showing: CharId | null = null, hideTime = false, holdFall: CharId | null = null;
  /** 大画面の右：席を立っている人の、これまでに中にいた秒数と、自分の知っている残高 */
  function side(): void {
    const v = V(), x = showing ?? v.cur, out: HTMLElement[] = [];
    if (x && v.phase !== 'open' && v.phase !== 'done') {
      const mineLog = v.log.filter((l) => l.who === x && !(hideTime && l === v.log.at(-1)));
      out.push(h('div', { class: 'who' }, h('img', { src: faceUrl(x), alt: '' }), h('b', null, name(x))));
      out.push(h('small', null, t('cbank.side.times')), h('div', { class: 'ts' }, mineLog.length ? mineLog.slice(-5).map((l) => h('i', { class: l.watched ? 'seen' : '' }, t('cbank.sec', { n: l.time }))) : h('i', null, t('cbank.side.none'))));
    }
    if (heroIn) out.push(h('div', { class: 'my' }, h('span', null, t('cbank.side.gold')), h('b', null, String(v.gold)), ...(v.seen ? [h('span', null, t('cbank.side.seen')), h('b', null, String(v.seen.pot), v.seen.miss ? h('em', null, t('cbank.side.miss', { n: v.seen.miss })) : null)] : [])));
    hall.sideEl.replaceChildren(...out);
  }
  function toHall(): void { hall.el.hidden = false; }

  // ---------- 相談 ----------
  async function speak(c: CbankRemark): Promise<void> {
    if (fast) return;
    const key = remarkKey(c);
    const line = lineOf(c.by, key, { x: callName(c.by, c.about), n: remarkN(c), c: cueWord(c.cue) }); cbkVoice(c.by, key, line, REMARK_FACE[c.k]); await say(c.by, line, REMARK_FACE[c.k]);
  }
  /** 中にいる秒数の時計。部屋の中は見えないので、ここだけ早く進める */
  let clockOff: (() => void) | null = null, hurryTo = 0;
  function runClock(x: CharId, to: number, late: boolean): void {
    clockOff?.(); hurryTo = 0; let n = 0; const el = hall.clockEl; el.hidden = false; el.className = 'cbk-timer';
    const draw = () => { el.replaceChildren(h('small', null, t('cbank.clock.in', { name: name(x) })), h('b', null, t('cbank.sec', { n: Math.floor(n) }))); if (late && n >= to) { el.classList.add('late'); el.append(h('em', null, t('cbank.clock.late'))); } };
    draw(); clockOff = clock.onFrame((d) => { if (n >= to) return; const a = Math.floor(n); n = Math.min(to, n + (d / 1000) * (n < hurryTo ? 60 : 7)); if (Math.floor(n) !== a || n >= to) draw(); });
  }
  const stopClock = () => { clockOff?.(); clockOff = null; hall.clockEl.hidden = true; };

  let staged = -1;   // 席を立つ所まで見せ終えた番（通し番号）
  async function goOut(x: CharId, v: CbankView, cue: CbankRecView['go'] | null, n: number, late: boolean): Promise<void> {
    staged = v.log.length - (v.phase === 'show' ? 1 : 0); showing = x; hideTime = v.phase === 'show'; if (hideTime && v.log.at(-1)?.open?.fell) holdFall = x;
    if (fast) return;
    toHall(); hall.showVotes(null); tokens();
    const k = cue === 'dodge' ? 'dodge0' : cue === 'hesitate' ? 'odd' : 'ok';
    const line = lineOf(x, k), face = cue === 'hesitate' ? 'wary' : 'normal'; cbkVoice(x, k === 'ok' ? 'ok' : 'odd', line, face); await say(x, line, face);
    away = x; await hall.leave(x, cue); tokens(); runClock(x, n, late);
    for (const c of v.talk.filter((q) => !q.reply)) {
      // 「もう48秒だよ」と言う時は、先に時計をその秒数まで進める（1秒のまま言うと食い違う）
      if (c.k === 'late' && c.n) { hurryTo = c.n; await wait(Math.min(900, (c.n / 60) * 1000 + 150)); }
      await speak(c);
    }
  }
  async function meet(v: CbankView): Promise<void> {
    const x = v.cur!, stageId = v.stage;
    if (staged !== v.log.length) await goOut(x, v, v.odd, v.clock?.now ?? 20, !!v.clock?.late);
    const over = () => dead || V().stage !== stageId;
    let left = P.voteSec * 1000;
    while (!over()) {
      const w = V(), t0 = clock.now(), cost = t('cbank.vote.cost', { n: cbankCostGuess(w) });
      const a = await ask(t('cbank.vote.q', { name: name(x) }), [{ v: 'y', label: t('cbank.vote.yes'), sub: cost }, { v: 'n', label: t('cbank.vote.no') }, ...(w.worded < P.wordsPerTurn ? [{ v: 'w', label: t('cbank.word.title'), sub: t('cbank.word.sub') }] : [])], { ms: Math.max(4000, left), over: 'n' });
      if (a === null || over()) return;
      left -= (clock.now() - t0) / clock.rate;
      if (a !== 'w') { send({ t: 'vote', yes: a === 'y' }); return; }
      const who = w.alive.filter((p) => p !== 'hero' && p !== x && w.log.some((l) => l.who === p && l.round === w.round));
      const b = await ask(t('cbank.word.q'), [{ v: 'accuse', label: t('cbank.word.accuse', { name: name(x) }), main: true }, { v: 'calm', label: t('cbank.word.calm', { name: name(x) }) }, { v: 'ask', label: t('cbank.word.ask'), off: !who.length, why: t('cbank.word.askNone') }, { v: 'back', label: t('cbank.word.back') }]);
      if (b === null || over()) return;
      if (b === 'back') continue;
      if (b === 'ask') {
        const to = await ask(t('cbank.word.who'), [...who.map((p) => ({ v: p, label: name(p), face: p })), { v: 'back', label: t('cbank.word.back') }], { grid: true });
        if (to === null || over()) return;
        if (to === 'back') continue;
        await say('hero', lineOf('hero', 'askq', { x: name(to as CharId) }));
        if (over()) return;
        send({ t: 'word', k: 'ask', to: to as CharId });
        const c = V().talk.filter((q) => q.reply).at(-1); if (c) await speak(c);
      } else {
        await say('hero', lineOf('hero', b, { x: name(x) }), b === 'calm' ? 'smile' : 'normal');
        if (over()) return;
        send({ t: 'word', k: b as 'accuse' | 'calm' });
      }
    }
  }

  // ---------- 番の結果 ----------
  async function show(v: CbankView): Promise<void> {
    const l = v.log.at(-1)!, x = l.who;
    if (fast) return;
    if (x === 'hero') { await heroBack(v, l); return; }
    if (staged !== l.i) await goOut(x, v, l.go ?? null, Math.max(8, l.time - 2), false);
    showing = x; hideTime = true; holdFall = l.open?.fell ? x : null; tokens();
    const voters = v.alive.filter((p) => p !== x), yes = l.votes, all: Partial<Record<CharId, boolean>> = {};
    for (const p of voters) { all[p] = yes.includes(p); hall.showVotes(all); se('akcBallot', 0.6); await wait(130, false); }
    await wait(350);
    await big(1700, t('cbank.vote.count', { a: yes.length, b: voters.length - yes.length }), h('small', null, t(l.watched ? 'cbank.vote.on' : 'cbank.vote.off')));
    if (l.watched && l.open) {
      const s = yes.filter((p) => p !== 'hero'); if (s.length) { const p = s[Math.floor(Math.random() * s.length)]; const line = lineOf(p, 'yes'); cbkVoice(p, 'yes', line, 'smirk'); await say(p, line, 'smirk', { auto: true }); }
      hall.showVotes(null); stopClock(); await hall.zoom(); const keep = clock.rate; clock.rate = 1;
      await scene.live(l.open, voters); clock.rate = keep; mainBgm(); toHall(); hideTime = false; holdFall = null;
      if (l.open.fell) { away = null; tokens(); hall.reset(); await after(l.open, yes); } else { tokens(); void hall.back(x, l.cue).then(() => { if (away === x) { away = null; tokens(); } }); const p = yes.filter((q) => q !== 'hero')[0]; await timeUp(x, l.time); if (p) { const line = lineOf(p, 'miss', { x: cbkCall(p, name(x), t('cbank.you')) }); cbkVoice(p, 'slow', line, 'sad'); await say(p, line, 'sad'); } }
    } else {
      stopClock(); hall.showVotes(null); await timeUp(x, l.time); hideTime = false; tokens();
      const coming = hall.back(x, l.cue).then(() => { if (away === x) { away = null; tokens(); } });
      const key = l.cue === 'glad' || l.cue === 'fast' ? l.cue : l.tone;
      await wait(500); const line = lineOf(x, key, { n: A.deposit }), face = key === 'glad' ? 'smile' : 'normal'; cbkVoice(x, 'back', line, face); await say(x, line, face);
      if (l.cue) await coming;   // 様子が出ている時は、席に着くまで見せる
    }
    showing = null; hideTime = false;
  }
  /** 中にいた時間を、毎回みんなの前で大きく出す */
  async function timeUp(x: CharId, sec: number): Promise<void> {
    if (fast) return;
    const n = h('span', { class: 'n' }, '0'); let last = -1;
    hall.bigText(h('small', null, t('cbank.clock.was', { name: name(x) })), h('div', null, n, t('cbank.secUnit')));
    await clock.tween(850, (k) => { const q = Math.floor(k * 8); n.textContent = String(Math.round(sec * k)); if (q !== last) { last = q; se('tick', 0.5); } }, 'out');
    se('deskBell', 0.6); await wait(1150); hall.bigOff();
  }
  /** 落ちた後のホール：残った人が、短い一言 */
  async function after(e: CbankRec, yes: CharId[]): Promise<void> {
    await wait(600);
    const who = [...yes, ...V().alive].filter((p, i, a) => p !== 'hero' && p !== e.who && a.indexOf(p) === i).slice(0, 1);
    for (const p of who) await say(p, lineOf(p, 'after'), 'wary');
    await say(null, t('cbank.say.fell', { name: name(e.who) }));
  }

  // ---------- 主人公の番 ----------
  function ledgerEl(led: CbankLedger[]): HTMLElement {
    const rows: HTMLElement[] = []; let lap = 0;
    for (const l of led) {
      if (l.fee !== undefined) { rows.push(h('p', { class: 'f' }, h('span', null, t('cbank.led.fee')), h('span', null, `−${l.fee}`))); continue; }
      if (l.add !== undefined) { if (l.add) rows.push(h('p', { class: 'f' }, h('span', null, t('cbank.led.add')), h('span', null, `${l.add < 0 ? '−' : '＋'}${Math.abs(l.add)}`))); continue; }
      if (l.lap && l.lap !== lap) { lap = l.lap; rows.push(h('p', { class: 'h' }, t('cbank.led.lap', { n: lap }))); }
      rows.push(h('p', { class: l.void ? 'v' : '' }, h('span', null, name(l.who!)), h('span', null, String(l.wrote))));
    }
    return h('div', { class: 'cbk-ledbox' }, h('div', { class: 'cbk-led' }, rows.length ? rows : h('p', null, t('cbank.led.none'))), h('p', { class: 't' }, h('span', null, t('cbank.led.total')), h('span', null, String(cbankBook(led)))));
  }
  async function heroTurn(v: CbankView): Promise<void> {
    const stageId = v.stage; showing = 'hero'; staged = v.log.length;
    if (!v.inside) { send({ t: 'act', door: 'A' }); return; }
    toHall(); hall.showVotes(null); tokens(); await say(null, t('cbank.say.yourTurn')); await say('hero', lineOf('hero', 'go'));
    away = 'hero'; await hall.leave('hero'); if (dead || V().stage !== stageId) return;
    const keep = clock.rate; clock.rate = 1; hall.el.hidden = true;
    const r = await heroWalk({
      clock, scene, stage, view: V, name: name('hero'), panel, closePanel: () => pendingPick?.(null), line: (k, vars) => lineOf('hero', k, vars), dead: () => dead,
      ledger: () => ledgerEl(V().inside?.ledger ?? v.inside!.ledger),
      spent: st().walked?.stage === stageId ? st().walked!.sec : 0, keep: (sec) => { st().walked = { stage: stageId, sec }; save(); },
      desk: () => { if (!CBANK.validate(st(), 'hero', { t: 'desk' })) return null; send({ t: 'desk' }); return V().bcount; },
    });
    clock.rate = keep; if (dead) return;
    if (V().stage !== stageId) { await scene.end(); return; }
    send({ t: 'act', door: r.door, ...(r.door === 'B' ? { tiers: Math.max(1, r.tiers) } : {}), time: r.time });
  }
  async function heroBack(v: CbankView, l: CbankRecView): Promise<void> {
    const e = l.open!, voters = v.players.filter((p) => p !== 'hero' && !v.fallen.includes(p)), keep = clock.rate; clock.rate = 1; holdFall = e.fell ? 'hero' : null; showing = 'hero'; hideTime = true;
    if (scene.el.hidden) { hall.el.hidden = true; await scene.begin('hero', 'mine', { ...STAND, dir: 'down' }); Object.assign(scene.S.cam, { x: 640, y: 380, z: 1.12 }); await scene.fade(0, 200); }
    // 床の枠に立つ。中継されていたかどうかは、ここで分かる
    const a = scene.S.act!; a.walk = false; void scene.cam(640, 390, 1.18, 900); if (Math.hypot(a.x - STAND.x, a.y - STAND.y) > 4) await scene.walk(STAND.x, STAND.y, 180); scene.turn('down');
    scene.potn.textContent = '？'; await wait(500, false); scene.beat(); await wait(1000, false); scene.beat(); await wait(1000, false);
    if (l.watched) {
      scene.el.className = 'cbk-live air'; scene.rec.textContent = t('cbank.live.on'); scene.who.textContent = name('hero'); scene.potn.textContent = String(e.potSee); scene.setObs(voters); se('lsTermBoot', 0.7); scene.say(t('cbank.live.wasOn')); await scene.read(1700); scene.say('');
      if (e.fell) scene.react('seeTake', 2); await scene.verdict(e);
    } else { if (e.took) scene.face('hero', 'smirk'); scene.say(t('cbank.live.wasOff')); await scene.read(1700); }
    // 延長料：払ったことは、自分の画面にだけ出る
    if (e.over) { se('coins', 0.7); scene.say(t('cbank.over.paid', { n: e.over })); await scene.read(2200); scene.say(''); }
    await scene.end(); clock.rate = keep; mainBgm(); toHall(); holdFall = null;
    if (e.fell) { away = null; hideTime = false; hall.reset(); tokens(); await after(e, l.votes); if (V().fallen.length < V().falls) await heroOut(); showing = null; return; }
    const coming = hall.back('hero').then(() => { away = null; tokens(); });
    await timeUp('hero', l.time); hideTime = false; tokens();
    if (l.watched) { const p = l.votes[0]; if (p) await say(p, lineOf(p, 'miss', { x: callName(p, 'hero') }), 'sad'); }
    await coming; showing = null;
  }
  async function heroOut(): Promise<void> {
    const a = await ask(t('cbank.out.q'), [{ v: 'w', label: t('cbank.out.watch'), main: true }, { v: 'f', label: t('cbank.out.fast') }]);
    if (a === 'f') fast = true;
  }
  async function claimStep(v: CbankView): Promise<void> {
    const c = v.after!, pn = name(c.prev), real = c.gap >= P.noticeGap, n = real ? c.miss : c.miss + 40, kept = !real && c.miss > 0, stageId = v.stage;
    const a = await ask(t('cbank.claim.q'), [{ v: 'ok', label: t(kept ? 'cbank.claim.same' : 'cbank.claim.ok'), sub: real ? t('cbank.claim.okLie') : undefined, main: !real }, { v: 'missing', label: t('cbank.claim.missing', { n }), sub: real ? t('cbank.claim.missTrue', { name: pn }) : t('cbank.claim.missLie', { name: pn }), main: real }, { v: 'accuse', label: t('cbank.claim.accuse', { name: pn }) }, { v: 'no', label: t('cbank.claim.no') }], { ms: P.voteSec * 1000, over: 'no' });
    if (a === null || dead || V().stage !== stageId) return;
    if (a !== 'no') await say('hero', lineOf('hero', a === 'ok' ? (kept ? 'same' : 'okay') : a, { x: pn, n }));
    send({ t: 'claim', k: a as 'ok' | 'missing' | 'accuse' | 'no' });
  }

  // ---------- ラウンドの終わり：金庫を開ける ----------
  async function vault(o: CbankOpen, last: boolean): Promise<void> {
    if (fast && !last) return;
    await hall.coming; hall.reset(); stopClock(); showing = null; away = null; tokens(); toHall();
    await say(null, t(last ? 'cbank.open.callLast' : 'cbank.open.call', { n: o.round }));
    await hall.zoom(); const keep = clock.rate; clock.rate = 1; Sound.bgm('ev_tense', 800);
    const alive = players.filter((p) => !V().fallen.includes(p)), u = (p: string) => assetUrl(p) ?? '';
    const safe = h('img', { class: 'safe', src: u('cbank/safe3_closed'), alt: '' }) as HTMLImageElement, pile = h('div', { class: 'pile' });
    const cell = (label: string, cls = '') => { const b = h('b', null, '？'); return { el: h('div', { class: `cell ${cls}` }, h('small', null, label), b), b }; };
    const book = cell(t('cbank.open.book')), pot = cell(t('cbank.open.pot')), live = h('p', { class: 'live' }), msg = h('div', { class: 'msg' }), row = h('div', { class: 'faces' }, alive.map((p) => h('div', { 'data-i': p }, h('img', { src: faceUrl(p), alt: '' }), h('span', null, name(p)), h('b'))));
    const el = h('div', { class: 'cbk-vault', style: `--bg:url("${u('cbank/r_a')}")` }, h('h2', null, t('cbank.open.title', { n: o.round })), h('div', { class: 'mid' }, book.el, h('div', { class: 'box' }, safe, pile), pot.el), live, msg, row), nx = h('div', { class: 'cbk-nx live' }, '▼'); nx.hidden = true; el.append(nx);
    el.addEventListener('pointerdown', () => clock.hurry()); stage.append(el);
    const num = async (b: HTMLElement, from: number, to: number, ms: number, tick = true) => { let q = -1; await clock.tween(ms, (k) => { b.textContent = String(Math.round(from + (to - from) * k)); const n = Math.floor(k * 14); if (tick && n !== q) { q = n; se('tick', 0.45); } }, 'out'); };
    const coins = (n: number) => { pile.replaceChildren(...Array.from({ length: Math.min(28, n) }, (_, i) => h('img', { src: u('ui/v11/life/item_gold_coin'), alt: '', style: `left:${(i % 7) * 13 + (Math.floor(i / 7) % 2) * 6}px;bottom:${Math.floor(i / 7) * 11}px` }))); };
    await wait(700); await num(book.b, 0, o.book, 900);
    if (o.live) { live.textContent = t('cbank.open.live', { a: o.paid, n: `${o.live < 0 ? '−' : '＋'}${Math.abs(o.live)}` }); }
    await wait(1500);
    for (let i = 0; i < 3; i++) { se('latch', 0.8); await wait(420, false); }
    se('lsHeavyDoor'); safe.src = u('cbank/safe3_empty'); coins(Math.ceil(o.pot / 18)); pot.el.classList.add('wait'); await wait(1100, false); scene.beat(); await wait(900, false);
    await num(pot.b, 0, o.pot, 1500); await wait(900, false);
    if (o.gone) { se('arkcWarn', 0.8); msg.className = 'msg gone'; msg.replaceChildren(t('cbank.open.gone1'), h('b', null, String(o.gone)), t('cbank.open.gone2')); } else { se('confirm'); msg.className = 'msg ok'; msg.replaceChildren(t('cbank.open.clean')); }
    await wait(2600);
    // 反応は、分ける前に
    for (const c of o.talk.slice(0, 3)) {
      const key = remarkKey(c), d = row.querySelector<HTMLElement>(`[data-i="${c.by}"]`); if (!d) continue;
      const b = h('i', null, lineOf(c.by, key, { x: callName(c.by, c.about), n: remarkN(c), c: cueWord(c.cue) })); d.classList.add('talk'); d.append(b); cbkVoice(c.by, key, b.textContent!, REMARK_FACE[c.k]); await clock.read(1500 + b.textContent!.length * 75, nx, fast || keep > 1); b.remove(); d.classList.remove('talk');
    }
    // 残りを増やして、同じ額ずつ配る
    msg.className = 'msg'; msg.replaceChildren(t('cbank.open.mult', { a: o.pot, m: o.mult })); se('chip'); await wait(900); coins(Math.ceil(o.total / 18)); se('coins'); await num(pot.b, o.pot, o.total, 1300); await wait(600);
    msg.replaceChildren(t('cbank.open.share', { a: alive.length, n: o.share })); se('coins');
    for (const p of alive) { const d = row.querySelector<HTMLElement>(`[data-i="${p}"]`)!; d.classList.add('got'); d.querySelector('b')!.textContent = `＋${o.share}`; se('chip', 0.7); await wait(170, false); }
    void num(pot.b, o.total, 0, 700, false); coins(0); await clock.read(2300, nx, fast || keep > 1);
    el.remove(); clock.rate = keep; if (!last) mainBgm(); toHall(); tokens();
  }

  // ---------- 記録・結果 ----------
  function sheet(...c: Child[]): void { modal.replaceChildren(h('div', { class: 'cbk-sheet' }, ...c)); modal.hidden = false; }
  async function record(): Promise<void> {
    if (recording || !modal.hidden) return;
    recording = true; const v = V(), laps = [...new Set(v.log.map((l) => `${l.round}|${l.lap}`))].slice(-6);
    const cell = (p: CharId, k: string) => { const l = v.log.find((x) => x.who === p && `${x.round}|${x.lap}` === k && !(hideTime && x === v.log.at(-1))); return h('td', { class: l?.watched ? `w${l.open?.fell ? ' b' : ''}` : '' }, l ? t('cbank.sec', { n: l.time }) : '', l?.watched ? h('small', null, t(l.open?.act.door === 'B' ? 'cbank.rec.fell' : 'cbank.rec.clean')) : l?.cue ? h('small', null, cueWord(l.cue)) : l?.go ? h('small', null, cueWord(l.go)) : null); };
    const notes = v.notes.slice(-14).reverse().map((n) => h('li', null, h('b', null, t('cbank.hud.round', { n: n.round, m: n.lap })), noteText(n)));
    sheet(h('h2', null, t('cbank.rec.title')), closeX(t('common.close'), () => { modal.hidden = true; recording = false; }, 'cbk-x'),
      h('table', null, h('tr', null, h('th', null, t('cbank.rec.head')), laps.map((k) => h('th', null, t('cbank.hud.round', { n: k.split('|')[0], m: k.split('|')[1] })))), v.players.map((p) => h('tr', null, h('td', null, h('img', { src: faceUrl(p), alt: '' }), name(p)), laps.map((k) => cell(p, k))))),
      v.opens.length ? h('p', { class: 'op' }, v.opens.map((o) => t('cbank.rec.open', { n: o.round, a: o.gone, s: o.share })).join('　')) : null,
      h('ul', null, notes.length ? notes : h('li', null, t('cbank.rec.none'))));
  }
  function noteText(n: CbankView['notes'][number]): string {
    if (n.k === 'desk') return t('cbank.walk.termSaid', { n: n.n ?? 0 });
    const x = n.about ? name(n.about) : '';
    if (n.k === 'live') return t(n.fell ? 'cbank.note.fell' : 'cbank.note.clean', { name: x, n: n.n ?? 0 });
    return t(`cbank.note.${n.k === 'ok' && n.kept ? 'same' : n.k}`, { by: name(n.by as CharId), name: x, n: remarkN(n), c: cueWord(n.cue) });
  }
  async function result(v: CbankView): Promise<void> {
    const R = v.result!; fast = false; stopClock(); await hall.coming; hall.reset(); toHall(); showing = null; away = null; tokens();
    if (v.fallen.length >= v.falls) await big(2200, t('cbank.end.title'), h('small', null, t('cbank.end.falls', { n: v.falls }))); else await big(2000, t('cbank.end.title'), h('small', null, t('cbank.end.laps')));
    await vault(R.open, true);
    const mx = Math.max(1, ...R.rows.map((r) => r.sum)), row = (r: (typeof R.rows)[number]) => h('div', { class: `rw${r.who === 'hero' ? ' me' : ''}`, 'data-i': r.who }, h('i', null, String(r.rank)), h('img', { src: faceUrl(r.who), alt: '' }), h('span', null, name(r.who)), r.fell ? h('u', null, t('cbank.res.fell')) : h('div', { class: 'br' }, h('s', { style: `width:${(r.gold / mx) * 100}%` }), h('s', { class: 'g', style: `width:${(r.pay / mx) * 100}%` })), h('b', null, r.fell ? '0' : String(r.sum)), h('em', null, t(r.out ? 'cbank.res.out' : 'cbank.res.in')));
    const go = h('button', { type: 'button', class: 'cbk-btn main', 'data-v': 'a' }, t('cbank.res.answers')); go.style.visibility = 'hidden';
    // 奈落棟行きの境目が同じ額：何で決まったかを書く
    const tied = R.rows.find((r) => r.out && !r.fell && R.rows.some((q) => !q.out && q.sum === r.sum));
    sheet(h('h2', null, t('cbank.res.title'), h('small', null, t('cbank.res.legend'))), h('div', { class: 'cbk-res' }, R.rows.map(row)), h('div', { class: 'acts' }, tied ? h('small', { class: 'op' }, t('cbank.res.tie', { n: tied.sum })) : null, go));
    for (const r of [...R.rows].reverse()) { await wait(r.out ? 800 : 520); const d = modal.querySelector<HTMLElement>(`[data-i="${r.who}"]`)!; d.classList.add('on', r.out ? 'out' : 'in'); se(r.out ? 'cellGate' : 'chip', 0.6); }
    const me = R.rows.find((r) => r.who === 'hero'); await wait(500, false); if (me) Sound.bgm(me.out ? 'result_lose' : 'result_win', 800);
    go.style.visibility = ''; await pick(modal); await answers(v);
  }
  async function answers(v: CbankView): Promise<void> {
    const laps = [...new Set(v.log.map((l) => `${l.round}|${l.lap}`))], all = v.log.map((l) => l.open!).filter(Boolean), best = all.filter((l) => l.who !== 'hero' && !l.watched && l.act.door === 'B' && l.took).sort((a, b) => b.took - a.took).slice(0, 3);
    for (;;) {
      const cell = (p: CharId, k: string) => {
        const l = all.find((x) => x.who === p && `${x.round}|${x.lap}` === k); if (!l) return h('td', null, '―');
        const B = l.act.door === 'B', text = B ? t('cbank.ans.took', { n: l.took }) : t('cbank.ans.dep', { n: l.dep }), sm = h('small', null, l.fell ? t('cbank.ans.fell') : l.act.style === 'stay' ? t('cbank.ans.stay') : t('cbank.sec', { n: l.time }), l.over ? h('u', null, t('cbank.ans.over', { n: l.over })) : null);
        return h('td', { class: `${B ? 'b' : ''}${l.watched ? ' w' : ''}` }, B && !l.watched && p !== 'hero' ? h('button', { type: 'button', 'data-v': `p${l.i}` }, text, sm) : [text, sm]);
      };
      sheet(h('div', { class: 'hd' }, h('h2', null, t('cbank.ans.title')), h('small', { class: 'op' }, t('cbank.ans.note')), h('button', { type: 'button', class: 'cbk-btn main', 'data-v': 'end', 'data-autofocus': '1' }, t('cbank.ans.end'))),
        best.length ? h('div', { class: 'acts rp' }, best.map((l) => btn({ v: `p${l.i}`, label: t('cbank.ans.replay', { name: name(l.who) }), sub: t('cbank.ans.replaySub', { r: l.round, m: l.lap, n: l.took }) }))) : null,
        h('table', null, h('tr', null, h('th', null, ''), laps.map((k) => h('th', null, t('cbank.hud.round', { n: k.split('|')[0], m: k.split('|')[1] })))), v.players.map((p) => h('tr', null, h('td', null, h('img', { src: faceUrl(p), alt: '' }), name(p)), laps.map((k) => cell(p, k))))));
      const a = await pick(modal); modal.hidden = true;
      if (a === null || a === 'end' || dead) return;
      hall.el.hidden = true; const l = all.find((x) => x.i === Number(a.slice(1)))!; await scene.live(l, [], true); mainBgm(); toHall();
    }
  }

  // ---------- 進める ----------
  const mainBgm = () => void Sound.bgm('match_main', 900);
  function send(m: CbankMove): void { mine = true; try { ui.submit(m); } finally { mine = false; } }
  async function lapStart(v: CbankView): Promise<void> {
    if (fast) return;
    toHall(); showing = null; away = null; hall.showVotes(null); await hall.coming; tokens();
    if (v.round === 1 && v.lap === 1 && !v.log.length) await hall.enter();
    if (v.round === 1 && v.lap === 1) { await say(null, t('cbank.say.start1')); await say(null, t('cbank.say.start2')); await say(null, t('cbank.say.start3')); } else if (v.lap === 1) await say(null, t('cbank.say.second', { m: P.mult[Math.min(v.round, P.mult.length) - 1] }));
    se('arkcBell', 0.8); await big(1900, t('cbank.stage.round', { n: v.round, m: v.lap }), h('small', null, t('cbank.say.order')), h('small', { class: 'nm' }, v.order.map((p, i) => `${i + 1} ${name(p)}`).join('　')));
  }
  async function run(): Promise<void> {
    for (;;) {
      const v = V(), e = epoch;
      if (dead) return;
      switch (v.phase) {
        case 'round': await lapStart(v); break;
        case 'plan': if (v.cur === 'hero') await heroTurn(v); else await wait(200, false); break;
        case 'meet': await meet(v); break;
        case 'show': await show(v); break;
        case 'claim': await claimStep(v); break;
        case 'open': await vault(v.opens.at(-1)!, false); break;
        case 'done': await result(v); if (!dead) close(true); return;
      }
      if (dead) return;
      // 見せ終えたら次へ（途中で外から手が進んだ時は、新しい段階を見直す）
      if (e === epoch && V().stage === v.stage && (v.phase === 'round' || v.phase === 'show' || v.phase === 'open')) send({ t: 'ready' });
      await Promise.resolve();
    }
  }
  function close(done: boolean): void {
    if (dead) return;
    dead = true; clock.stop(); ro.disconnect(); hall.reset(); Sound.stopVoice(); if (layer) closeLayer(layer); releaseCbkArt();
    if (done) under.querySelector<HTMLButtonElement>('button')?.click();
  }
  const ro = new ResizeObserver(fit);
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __cbk?: unknown }).__cbk = { clock, hall, scene, view: V, send, fast: () => { fast = true; next?.(); }, next: () => next?.() };
  queueMicrotask(() => {
    layer = openLayer(root, { pausesClock: false, name: 'cbank', onKey: (k) => { if (k === 'a' && next && cmd.hidden && modal.hidden) { next(); return true; } return !!pan.hidden && !!cmd.hidden && !!modal.hidden; } });
    { const v = V(); if (v.phase === 'round' && v.round === 1 && v.lap === 1 && !v.log.length) hall.empty(); }
    ro.observe(root); fit(); mainBgm();
    // 競技の画面が閉じられたら（途中でやめる等）、一緒に閉じる
    clock.onFrame(() => { if (!under.isConnected) close(false); });
    void run();
  });
  return { under, poke: () => { if (!mine) { epoch++; if (V().phase !== 'done') { const q = pendingPick; q?.(null); } } } };
}
