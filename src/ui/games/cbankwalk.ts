/**
 * クラウン・バンク：主人公が受付室の奥を自分で歩く場面（2026-12-23 本人「自分で歩いて A・B の扉を開けて金庫に行くんじゃないの？」）。
 * 受付室 → 扉の部屋 → A か B の扉を自分で開ける → 貯める／金庫を開ける → 帳簿に書く → 受付室の床の枠へ戻る。
 * 中にいた秒数は、実際にかかった時間。わざと立ち止まって疑わせることも、急いで戻ることもできる（上限で係が呼びに来る）。
 * 決まった秒数を超えると延長料がかかる（2026-12-24 本人）。少し前から上の札で知らせて、戻るか、払ってでも残るかを選べるようにする。
 */
import type { CbankDoor, CbankView } from '../../matches/cbank';
import { CBANK_CONF } from '../../matches/cbank';
import { StickTracker, face4, type Vec } from '../../input/stick';
import { t } from '../../i18n/i18n';
import { h } from '../dom';
import { DOOR_X, SAFE_X, SLOT, STAND, VAULT, VAULT_DOOR_X, type CbkClock, type CbkScene, type Dir, type RoomId } from './cbankscene';

export interface HeroVisit { door: CbankDoor; tiers: number; time: number }
interface Spot { x: number; y: number; r: number; label: () => string; /** 物そのものに印がある（A・B の札、金庫の段の字）ので、上には用件だけを出す（A は貯める、B は引き出す。開ける前に、何をする所か分かるように） */ tag?: () => string; /** 札の高さ（物の y から上へ） */ up?: number; /** 印を出す物の横の中央（立つ所の x と違う時だけ） */ mx?: number; act: () => void | Promise<void>; on?: () => boolean }
type Rect = [number, number, number, number];
const SPEED = 320, MAX = CBANK_CONF.provisional.timeMax, WARN = 15;
const OVER = CBANK_CONF.provisional.overSec, FEE = CBANK_CONF.approved.over, SOON = 10;
/** 中にいた秒数を控える間隔（秒） */
const KEEP = 3;
/** 入った所からこれだけ（px）離れるまでは、出口に触れただけでは戻らない。出口へ PUSH ミリ秒押し続ければ戻れる（2026-12-24 サバイバルの本人の指摘と同じ型） */
const AWAY = 120, PUSH = 350;

/** 部屋ごとの歩ける所：奥と手前の y、その高さでの左右の端、通れない物 */
const FLOOR: Record<RoomId, { y0: number; y1: number; l: [number, number]; r: [number, number]; block: Rect[] }> = {
  recep: { y0: 168, y1: 600, l: [84, 60], r: [1196, 1220], block: [[474, 566, 806, 720]] },
  doors: { y0: 296, y1: 690, l: [150, 50], r: [1140, 1240], block: [[556, 326, 724, 384]] },
  vault: { y0: 306, y1: 960, l: [96, 40], r: [1440, 1496], block: [] },
  b: { y0: 356, y1: 950, l: [60, 40], r: [1476, 1496], block: [] },
};
/** 引き気味に見せて、行き先（扉・金庫・帳簿）が画面に入るようにする */
const ZOOM: Record<RoomId, number> = { recep: 0.74, doors: 0.74, vault: 0.72, b: 0.7 };
function free(room: RoomId, x: number, y: number): boolean {
  const f = FLOOR[room], k = (y - f.y0) / (f.y1 - f.y0);
  if (y < f.y0 || y > f.y1 || x < f.l[0] + (f.l[1] - f.l[0]) * k || x > f.r[0] + (f.r[1] - f.r[0]) * k) return false;
  return !f.block.some(([a, b, c, d]) => x > a && x < c && y > b && y < d);
}

export interface WalkEnv {
  clock: CbkClock; scene: CbkScene; stage: HTMLElement; view: () => CbankView; name: string;
  /** メダルを払って、B が開いた回数を聞く。聞けたら回数 */
  desk: () => number | null;
  /** 板を出して、押されたものを返す */
  panel: (title: string, body: (HTMLElement | null)[], opts: { v: string; label: string; sub?: string; main?: boolean; off?: boolean; why?: string }[]) => Promise<string | null>;
  closePanel: () => void;
  line: (key: string, vars?: Record<string, string | number>) => string;
  ledger: () => HTMLElement;
  /** 開き直す前に、もう中にいた秒数と、今の秒数の控え */
  spent: number; keep: (sec: number) => void;
  dead: () => boolean;
}

export async function heroWalk(env: WalkEnv): Promise<HeroVisit> {
  const { clock, scene: S, stage } = env, { se, coinsTo } = S, st = S.S, V0 = env.view(), inside = V0.inside!, gold0 = V0.gold;
  await S.begin('hero', 'mine');
  S.who.textContent = t('cbank.walk.gold', { n: gold0 }); S.potn.textContent = '？'; S.pocn.textContent = '0';
  // 中にいた時間：A・B の扉の部屋に初めて入った時から、用を済ませて受付室へ出る時まで（受付室にいる間は数えない）
  let from: number | null = null, till: number | null = null;
  const time = () => (from === null ? 0 : ((till ?? clock.now()) - from) / 1000);
  let door: CbankDoor | null = null, tiers = 0, got = 0, wrote = false, busy = true, over = false, forced = false;
  // 入った所・そこから離れたか・出口を押し続けている時間
  let home = { x: 0, y: 0 }, away = true, push = 0;

  // ---- 操作：スティック・矢印キー・右下のボタン ----
  const pad = new StickTracker(), knob = h('div', { class: 'k' }), stick = h('div', { class: 'cbk-stick' }, h('div', { class: 'b' }, knob));
  const go = h('button', { type: 'button', class: 'cbk-act' }), timer = h('div', { class: 'cbk-in', hidden: true }), hint = h('div', { class: 'cbk-hint' }), marks = h('div', { class: 'cbk-marks' });
  const ui = h('div', { class: 'cbk-walkui' }, marks, stick, go, timer, hint);
  stage.append(ui);
  const geo = () => { const r = (stick.firstElementChild as HTMLElement).getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.width / 2, k: 118 / Math.max(1, r.width) }; };
  const paint = () => { const g = geo(), o = pad.knob; knob.style.transform = pad.active ? `translate(${o.x * g.k}px,${o.y * g.k}px)` : ''; };
  const ac = new AbortController(), sig = { signal: ac.signal };
  stick.addEventListener('pointerdown', (e) => { e.preventDefault(); const g = geo(); if (pad.down(e.pointerId, e.clientX - g.cx, e.clientY - g.cy, g.r)) paint(); }, sig);
  window.addEventListener('pointermove', (e) => { if (!pad.tracking(e.pointerId)) return; const g = geo(); pad.move(e.pointerId, e.clientX - g.cx, e.clientY - g.cy, g.r); paint(); }, sig);
  for (const ty of ['pointerup', 'pointercancel'] as const) window.addEventListener(ty, (e) => { if (pad.tracking(e.pointerId)) { pad.clear(); paint(); } }, sig);
  const keys = new Set<string>(), KEY: Record<string, [number, number]> = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  window.addEventListener('keydown', (e) => { if (KEY[e.code]) keys.add(e.code); else if (['KeyZ', 'Enter', 'Space'].includes(e.code) && !busy && !e.repeat) { e.preventDefault(); e.stopPropagation(); use(); } }, { ...sig, capture: true });
  window.addEventListener('keyup', (e) => keys.delete(e.code), sig);
  window.addEventListener('blur', () => { keys.clear(); pad.clear(); paint(); }, sig);
  const dir = (): Vec | null => {
    let x = 0, y = 0;
    for (const k of keys) { x += KEY[k][0]; y += KEY[k][1]; }
    const L = Math.hypot(x, y);
    return L ? { x: x / L, y: y / L } : pad.vector;
  };

  // ---- 部屋ごとの、近づくと使える物 ----
  let near: Spot | null = null, spots: Spot[] = [];
  const say = (text: string, ms = 2600) => { hint.textContent = text; hint.hidden = !text; if (text) { const mark = text; void clock.wait(ms, false).then(() => { if (hint.textContent === mark) hint.hidden = true; }); } };
  const use = () => { if (near && !busy) { const s = near; busy = true; pad.clear(); paint(); se('select'); void Promise.resolve(s.act()).finally(() => { busy = over; }); } };
  go.addEventListener('click', use);

  async function enter(room: RoomId, at: { x: number; y: number; dir: Dir }): Promise<void> {
    busy = true; near = null; setSpots([]);
    home = { x: at.x, y: at.y }; away = false; push = 0;
    st.safe = room === 'b' ? st.safe : [0, 0, 0];
    await S.room(room, at, { x: at.x, y: at.y - 90, z: ZOOM[room] });
    if (room === 'doors') from ??= clock.now() - env.spent * 1000;
    setSpots(SPOTS[room]()); busy = over;
  }
  function setSpots(list: Spot[]): void { spots = list; marks.replaceChildren(...list.map((s) => h('div', { class: 'cbk-mark' }, h('span', null, (s.tag ?? s.label)())))); }
  const relabel = () => spots.forEach((s, i) => { const e = marks.children[i] as HTMLElement; e.firstElementChild!.textContent = (s.tag ?? s.label)(); });
  /** i 段目まで開けた時に、ポケットに入っている額 */
  const upTo = (i: number) => (i === 2 ? inside.pot : Math.round((inside.pot * (i + 1)) / 3));

  const SPOTS: Record<RoomId, () => Spot[]> = {
    recep: () => (door ? [] : [{ x: 1057, y: 176, r: 90, label: () => t('cbank.walk.terminal'), act: terminal }]),
    doors: () => [
      ...([0, 1] as const).map((i): Spot => ({ x: DOOR_X[i], y: 306, r: 78, tag: () => t(i ? 'cbank.walk.tagB' : 'cbank.walk.tagA'), up: 188, label: () => t(i ? 'cbank.walk.openB' : 'cbank.walk.openA'), on: () => !door, act: () => through(i) })),
      { x: 640, y: 404, r: 74, label: () => t(door && !wrote ? 'cbank.walk.write' : 'cbank.walk.read'), act: () => (door && !wrote ? write() : read()) },
    ],
    // 「金庫を開ける」の印は、丸い扉の真ん中に出す（立つ所の VAULT.x は、扉と投入口の間なので右へ寄っている。2026-12-27）
    vault: () => [{ x: VAULT.x, y: VAULT.y, r: 110, mx: VAULT_DOOR_X, label: () => t('cbank.walk.deposit'), on: () => !door, act: deposit }],
    b: () => SAFE_X.map((x, i): Spot => ({ x: x + 6, y: 412, r: 84, tag: () => t('cbank.walk.tagSafe', { n: upTo(i) - got }), up: 250, label: () => t('cbank.walk.crack', { n: i + 1 }), on: () => i === tiers, act: () => crack(i) })),
  };

  async function terminal(): Promise<void> {
    const v = env.view(), cost = CBANK_CONF.approved.deskCost, heard = v.notes.filter((n) => n.k === 'desk').at(-1);
    const a = await env.panel(t('cbank.walk.terminal'), [h('p', null, v.bcount === null ? t('cbank.walk.termNote', { c: cost, n: v.bank }) : t('cbank.walk.termWas', { r: heard?.round ?? v.round, m: heard?.lap ?? v.lap, n: v.bcount }))], v.bcount === null ? [{ v: 'ask', label: t('cbank.walk.termAsk', { c: cost }), main: true, off: v.bank < cost, why: t('cbank.walk.termPoor') }, { v: 'no', label: t('cbank.walk.stop') }] : [{ v: 'no', label: t('cbank.walk.close'), main: true }]);
    if (a !== 'ask' || over) return;
    const n = env.desk();
    if (n !== null) { se('deskBell'); await env.panel(t('cbank.walk.terminal'), [h('p', { class: 'l' }, t('cbank.walk.termSaid', { n }))], [{ v: 'no', label: t('cbank.walk.close'), main: true }]); }
  }
  async function through(i: 0 | 1): Promise<void> {
    st.act!.dir = 'up';
    void S.cam(DOOR_X[i], 270, 1.12, 420);
    await S.openDoor(i, 1, 460); await S.walk(DOOR_X[i], 262, 230);
    if (i) { st.safe = [0, 0, 0]; st.pile = inside.pot ? [1, 1, 1] : [0, 0, 0]; }
    S.potn.textContent = String(inside.pot);
    await enter(i ? 'b' : 'vault', { x: i ? 768 : 773, y: 860, dir: 'up' });
    if (i) S.show(S.pocket, true);
    if (!forced) say(t(i ? 'cbank.walk.inB' : 'cbank.walk.inA'));
  }
  async function deposit(): Promise<void> {
    st.act!.dir = 'up';
    const miss = Math.max(0, inside.book - inside.pot), n = Math.min(CBANK_CONF.approved.deposit, gold0);
    const kv = h('div', { class: 'kv' }, h('div', null, t('cbank.walk.pot'), h('b', null, String(inside.pot))), h('div', null, t('cbank.walk.book'), h('b', null, String(inside.book))), h('div', { class: miss ? 'r' : '' }, t('cbank.walk.diff'), h('b', null, miss ? `−${miss}` : '0')));
    const a = await env.panel(t('cbank.room.vault'), [kv, h('p', null, miss ? t('cbank.walk.missing', { n: miss }) : t('cbank.walk.fits'))], [{ v: 'y', label: t('cbank.walk.put', { n }), main: true }, { v: 'n', label: t('cbank.walk.stop') }]);
    if (a !== 'y' || over) return;
    door = 'A';
    se('cgxSafe'); await clock.wait(360, false); se('coins'); coinsTo({ x: st.act!.x + 14, y: st.act!.y - 60 }, SLOT, 10, 46); void S.potTo(inside.pot + n); S.who.textContent = t('cbank.walk.gold', { n: gold0 - n }); await clock.wait(900, false);
    say(t('cbank.walk.afterA')); relabel();
  }
  async function crack(i: number): Promise<void> {
    st.act!.dir = 'up'; await S.walk(SAFE_X[i] + 6, 400, 230); st.act!.dir = 'up';
    void S.cam(SAFE_X[i] + 150, 300, 1.15, 420);
    if (!(await dial(i)) || over) return;
    se('lsHeavyDoor', 0.9); st.safe[i] = 1; tiers = i + 1; door = 'B'; st.shake = 4;
    const next = upTo(i);
    if (!inside.pot) { await clock.wait(500, false); say(t('cbank.walk.empty')); return; }
    st.act!.dir = 'down'; S.face('hero', 'smirk', true); void S.faceSay(env.line(i === 0 ? 'bIn' : i === 2 ? 'bAll' : 'bTake'));
    se('coins'); coinsTo({ x: SAFE_X[i] + 34, y: 278 }, { x: SAFE_X[i] + 4, y: 350 }, 14, 60); void clock.tween(700, (q) => { st.pile[i] = 1 - q; });
    void S.potTo(inside.pot - next, 700); void S.count(S.pocn, got, next, 700); got = next;
    await clock.wait(1500); S.faceOff(); S.say('');
    if (i < 2) { S.beat(); say(t('cbank.walk.more', { n: got, m: upTo(i + 1) }), 4200); } else say(t('cbank.walk.afterB'));
    relabel();
  }
  /** 金庫のダイヤル：針が金色に入った時に止める。続けて3回で開く。外しても、やり直すぶんの時間がかかるだけ */
  function dial(i: number): Promise<boolean> {
    return new Promise((done) => {
      const width = [74, 58, 44][i], speed = [200, 235, 270][i], need = 3;
      let at = 80 + Math.random() * 220, a = 0, hit = 0, end = false, way = 1;
      const nd = h('div', { class: 'nd' }), ring = h('div', { class: 'ring' }, nd), pins = h('div', { class: 'pins' }, h('i'), h('i'), h('i')), msg = h('p', null, t('cbank.walk.dialNote')), stop = h('button', { type: 'button', class: 'cbk-btn main' }, t('cbank.walk.dialStop')), quit = h('button', { type: 'button', class: 'cbk-btn' }, t('cbank.walk.stop'));
      const box = h('div', { class: 'cbk-pan cbk-dial' }, h('h3', null, `${t('cbank.walk.safe', { n: i + 1 })}　${t('cbank.walk.tagSafe', { n: upTo(i) - got })}`), h('div', { class: 'row' }, ring, h('div', null, msg, pins, stop, quit)));
      const paintRing = () => { ring.style.background = `conic-gradient(from ${at}deg,#e8b84a 0 ${width}deg,#39424f ${width}deg 360deg)`; };
      paintRing(); stage.append(box);
      const off = clock.onFrame((ms) => { a = (a + (ms / 1000) * speed * way + 360) % 360; nd.style.transform = `rotate(${a}deg)`; if ((over || env.dead()) && !end) finish(false); });
      const finish = (ok: boolean) => { end = true; off(); setTimeout(() => { box.remove(); done(ok); }, ok ? 260 : 0); };
      const press = (e: Event) => {
        e.preventDefault();
        if (end) return;
        const d = (a - at + 720) % 360;
        if (d <= width + 6 || d >= 354) { (pins.children[hit] as HTMLElement).className = 'on'; hit++; se('latch'); if (hit >= need) { finish(true); return; } way = -way; msg.textContent = t('cbank.walk.dialOk', { n: need - hit }); } else { se('error', 0.6); msg.textContent = t('cbank.walk.dialMiss'); }
        at = (a + way * (110 + Math.random() * 120) + 720) % 360; paintRing();
      };
      stop.addEventListener('pointerdown', press); stop.addEventListener('click', (e) => { if (e.detail === 0) press(e); });
      quit.addEventListener('click', () => { if (!end) finish(false); });
      (window as unknown as { __cbkDial?: () => boolean }).__cbkDial = () => { const d = (a - at + 720) % 360; return d < width; };
      if (!document.body.classList.contains('touch')) stop.focus({ preventScroll: true });
    });
  }
  async function read(): Promise<void> { se('lsRustle', 0.6); await env.panel(t('cbank.ledger'), [env.ledger()], [{ v: 'x', label: t('cbank.walk.close'), main: true }]); }
  async function write(): Promise<void> {
    st.act!.dir = 'up';
    const n = CBANK_CONF.approved.deposit, lie = door === 'B', a = await env.panel(t('cbank.ledger'), [env.ledger(), h('p', null, t(lie ? 'cbank.walk.writeLie' : 'cbank.walk.writeNote', { n }))], [{ v: 'y', label: t(lie ? 'cbank.walk.lie' : 'cbank.walk.writeGo', { n }), main: true }]);
    if (a !== 'y' || over) return;
    if (lie) S.face('hero', 'smirk', true);
    const w = S.write(inside.ledger, 'hero', n); await w; S.show(S.ledc, false);
    if (lie) await S.faceSay(env.line('aLie'));
    S.faceOff(); wrote = true; relabel(); say(t('cbank.walk.goBack'));
  }

  // ---- 毎コマ：歩く・近い物・時計 ----
  let lastTick = -1, lastOver = -1, kept = 0;
  const off = clock.onFrame((ms) => {
    const a = st.act;
    if (!a || env.dead()) return;
    const sec = time(), left = MAX - sec;
    // 延長料：まだの間は線まであと何秒か、超えたらかかった額を出す（線ちょうどまでは払わない）
    const now = Math.floor(sec), until = OVER - now;
    timer.hidden = from === null;
    if (from !== null && till === null && now >= kept + KEEP) env.keep(kept = now);
    timer.textContent = `${t('cbank.walk.time', { n: now })}　${until < 0 ? t('cbank.walk.overOn', { g: FEE }) : until <= SOON ? t('cbank.walk.overIn', { n: until }) : ''}`.trimEnd();
    timer.classList.toggle('soon', until >= 0 && until <= SOON); timer.classList.toggle('low', until < 0 || left <= WARN);
    if (now !== lastOver && until <= SOON) {
      if (until === SOON) say(t('cbank.walk.overWarn', { n: SOON, g: FEE }), 4000);
      else if (until >= 0 && until <= 5) se('tick', 0.7);
      else if (until === -1) { se('arkcWarn', 0.6); say(t('cbank.walk.overPaid', { g: FEE, m: MAX }), 4000); }
      lastOver = now;
    }
    if (left <= WARN && Math.ceil(left) !== lastTick && left > 0) { lastTick = Math.ceil(left); se('tick', 0.7); if (lastTick === WARN) say(t('cbank.walk.warn', { n: WARN }), 4000); }
    if (left <= 0 && !over) { over = true; forced = true; busy = true; env.closePanel(); finishWait(); return; }
    // 印：物の上に出す
    spots.forEach((s, i) => { const e = marks.children[i] as HTMLElement, on = s.on?.() ?? true; e.hidden = !on || busy; const v = st.view; e.style.transform = `translate(${((s.mx ?? s.x) - v.x) * v.z}px,${Math.max(66, (s.y - (s.up ?? 150) - v.y) * v.z)}px)`; e.classList.toggle('near', s === near); });
    ui.classList.toggle('busy', busy);
    if (busy) { go.hidden = true; return; }
    const d = dir();
    if (d) {
      const step = (SPEED * ms) / 1000, nx = a.x + d.x * step, ny = a.y + d.y * step, x0 = a.x, y0 = a.y;
      if (free(st.room, nx, ny)) { a.x = nx; a.y = ny; } else if (free(st.room, nx, a.y)) a.x = nx; else if (free(st.room, a.x, ny)) a.y = ny;
      const go1 = !a.walk; a.dir = face4(d, a.dir); a.walk = a.x !== x0 || a.y !== y0;
      if (a.walk) S.foot(a, Math.hypot(a.x - x0, a.y - y0), go1);
    } else a.walk = false;
    const c = st.cam, k = 1 - Math.exp(-ms / 170), z = ZOOM[st.room]; c.x += (a.x - c.x) * k; c.y += (a.y - 60 - c.y) * k; c.z += (z - c.z) * k;
    near = spots.filter((s) => (s.on?.() ?? true) && Math.hypot(s.x - a.x, (s.y - a.y) * 1.3) < s.r).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[0] ?? null;
    go.hidden = !near; if (near) go.textContent = near.label();
    // 部屋の出入り。入ってすぐは、少し触れただけで元の部屋へ戻らない（用を済ませて帰る時は、待たずに通れる）
    const r = st.room;
    if (Math.hypot(a.x - home.x, a.y - home.y) > AWAY) away = true;
    const atExit = r === 'recep' ? !door && a.y <= 176 && Math.abs(a.x - 640) < 78 : a.y >= (r === 'doors' ? 684 : r === 'b' ? 942 : 952);
    push = atExit && d && (r === 'recep' ? d.y < -0.3 : d.y > 0.3) ? push + ms : 0;
    const pass = atExit && (away || push >= PUSH);
    if (r === 'recep') {
      if (pass) void enter('doors', { x: 640, y: 610, dir: 'up' });
      else if (door && a.y > STAND.y - 40 && Math.abs(a.x - STAND.x) < 66) { over = true; busy = true; finishWait(); }
    } else if (r === 'doors') {
      if (atExit) { if (door && !wrote) { a.y = 676; say(t('cbank.walk.mustWrite')); } else if (pass) { const back = !!door; if (back) till = clock.now(); void enter('recep', { x: 640, y: 240, dir: 'down' }).then(() => { if (back && !forced) say(t('cbank.walk.stand')); }); } }
    } else if (pass) {
      const i = r === 'b' ? 1 : 0; st.door = [0, 0]; st.door[i] = 1;
      void enter('doors', { x: DOOR_X[i], y: 312, dir: 'down' }).then(() => { void S.openDoor(i, 0); S.show(S.pocket, false); S.potn.textContent = '？'; if (door && !wrote && !forced) say(t('cbank.walk.mustWrite')); });
    }
  });
  let finishWait: () => void = () => undefined;
  const ended = new Promise<void>((r) => { finishWait = r; });

  await S.fade(0, 300); setSpots(SPOTS.recep()); busy = false; say(t('cbank.walk.start'), 3600);
  await ended;
  near = null; go.hidden = true; ui.classList.add('busy'); marks.replaceChildren(); hint.hidden = true; off(); ac.abort();
  const sec = Math.min(MAX, Math.max(1, Math.floor(time())));
  // 時間切れ：係が呼びに来る。まだ何もしていなければ、貯めたことになる
  if (forced && !env.dead()) {
    if (!door) door = 'A';
    S.faceOff(); S.clear(); se('deskBell'); S.say(t('cbank.walk.timeUp')); await clock.wait(2000, false);
    st.act!.walk = false; await S.room('recep', { x: 640, y: 190, dir: 'down' }, { x: 640, y: 330, z: 1.02 }); S.say(''); await S.walk(STAND.x, STAND.y, 240);
  }
  ui.remove(); S.say('');
  return { door: door ?? 'A', tiers, time: sec };
}
