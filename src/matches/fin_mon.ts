/**
 * 決勝の競技「モンスターの盤上戦」（docs/fin.md）。盤は横 7 × 縦 5。0（左）は右へ、1（右）は左へ攻める。
 * 同じ 8 体から 5 体を選び、自分側の 2 列に布をかぶせて並べ、1 体に王冠を隠す。交互に 1 体ずつ動かし、
 * 相手の王冠持ちを倒すか、自分の王冠持ちを反対の端の列へ着けると勝ち。それぞれ 25 手で決まらなければ、王冠が奥まで進んでいる方の勝ち。
 * NPC は view（公開された正体・王冠と、自分の駒）だけで先を読む。伏せた駒の中身は、ありえる組み合わせを毎回作って試す（fin_mon_ai.ts）。
 */
import DATA from '../data/fin.json';
import { t } from '../i18n/i18n';
import { rngFrom, foe, type FinSub, type Side } from './fin_util';
import { monPickAi, monThink } from './fin_mon_ai';

const P = DATA.provisional.mon;
export const MON_COLS = 7, MON_ROWS = 5, MON_PICK = DATA.approved.pick, MON_MOVES = P.moves;
export type Monster = 'dragon' | 'wolf' | 'golem' | 'ghost' | 'harpy' | 'goblin' | 'slime' | 'witch';
export const MONSTERS: Monster[] = ['dragon', 'wolf', 'golem', 'ghost', 'harpy', 'goblin', 'slime', 'witch'];
export const MON_POWER = Object.fromEntries(MONSTERS.map((m) => [m, DATA.monsters[m].power])) as Record<Monster, number>;
/** マス：x（0〜6、左から）と y（0〜4、奥から手前） */
export interface Cell { x: number; y: number }
export type MonKind = 'move' | 'dash' | 'leap' | 'fly' | 'see';

export interface MonPiece extends Cell {
  t: Monster; alive: boolean;
  /** 正体が相手に見えている */
  rev: boolean;
  /** 王冠を持っていないと、相手に分かっている */
  noc: boolean;
  /** 王冠持ちだと、相手に見えている */
  crv: boolean;
}
export interface MonSeat extends Cell { t: Monster; crown?: boolean }
export type MonMove = { t: 'place'; seats: MonSeat[] } | { t: 'move'; i: number; x: number; y: number; k: MonKind } | { t: 'pass' } | { t: 'next' };

/** 直前の 1 手（画面が見せる順番に使う。2 人に見えてよい事だけ） */
export interface MonEvent extends Cell {
  side: Side; i: number; k: MonKind; from: Cell;
  battle?: { j: number; atk: [Monster, number, number]; def: [Monster, number, number]; dead: [boolean, boolean]; crown: [boolean, boolean] };
  see?: { j: number; t: Monster; crown: boolean };
  /** 王冠が端へ着いた・王冠の無い駒が端へ着いた */
  goal?: 'crown' | 'empty';
}
export type MonHow = 'slain' | 'goal' | 'further' | 'count' | 'both' | 'even';
export interface MonState {
  phase: 'pick' | 'first' | 'turn' | 'show' | 'over';
  live: boolean; serial: number; rng: { s: number }; round: number;
  set: [boolean, boolean];
  pieces: [MonPiece[], MonPiece[]]; crown: [number, number];
  turn: Side; first: Side; ply: number; last: [number, number];
  ev: MonEvent | null; win: Side | null; how: MonHow | null;
}
/** 画面と NPC に渡す駒。相手の伏せた駒は t が null・王冠が分からなければ crown が null */
export interface MonSeen extends Cell { t: Monster | null; alive: boolean; crown: boolean | null; rev: boolean; noc: boolean; crv: boolean }
export interface MonView extends Omit<MonState, 'pieces' | 'crown' | 'rng'> { me: Side | null; pieces: [MonSeen[], MonSeen[]] }

export const monHome = (p: Side, x: number) => (p ? x >= MON_COLS - 2 : x < 2);
const goalX = (p: Side) => (p ? 0 : MON_COLS - 1);
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < MON_COLS && y < MON_ROWS;
const at = (s: { pieces: [Cell[], Cell[]] }, x: number, y: number): [Side, number] | null => {
  for (const p of [0, 1] as Side[]) { const i = s.pieces[p].findIndex((q) => (q as MonSeen).alive && q.x === x && q.y === y); if (i >= 0) return [p, i]; }
  return null;
};
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

export interface MonStep { i: number; x: number; y: number; k: MonKind }
/** p が今動かせる手の全部。p から見て正体の分かる駒だけを渡す（自分の駒は必ず分かる） */
export function monSteps(s: { pieces: [Cell[], Cell[]]; last: [number, number] }, p: Side): MonStep[] {
  const out: MonStep[] = [];
  (s.pieces[p] as MonSeen[]).forEach((a, i) => {
    if (!a.alive || !a.t || (a.t === 'dragon' && s.last[p] === i)) return;
    const free = (x: number, y: number) => inside(x, y) && at(s, x, y)?.[0] !== p;
    for (const [dx, dy] of ORTHO) {
      const x = a.x + dx, y = a.y + dy, x2 = x + dx, y2 = y + dy;
      if (free(x, y)) out.push({ i, x, y, k: 'move' });
      if (!inside(x, y) || !free(x2, y2)) continue;
      const mid = at(s, x, y);
      if (a.t === 'goblin' && !mid) out.push({ i, x: x2, y: y2, k: 'dash' });
      if (a.t === 'ghost' && mid) out.push({ i, x: x2, y: y2, k: 'leap' });
    }
    if (a.t === 'harpy') for (const [dx, dy] of DIAG) if (free(a.x + dx, a.y + dy)) out.push({ i, x: a.x + dx, y: a.y + dy, k: 'fly' });
    if (a.t === 'witch') for (const [dx, dy] of [...ORTHO, ...DIAG]) {
      const q = inside(a.x + dx, a.y + dy) ? at(s, a.x + dx, a.y + dy) : null;
      if (!q || q[0] === p) continue;
      const b = s.pieces[q[0]][q[1]] as MonSeen;
      if (!b.rev || (!b.noc && !b.crv)) out.push({ i, x: b.x, y: b.y, k: 'see' });
    }
  });
  return out;
}

function begin(s: MonState): void {
  s.phase = 'pick'; s.round++; s.set = [false, false]; s.pieces = [[], []]; s.crown = [-1, -1]; s.last = [-1, -1]; s.ply = 0; s.ev = null; s.win = null; s.how = null; s.serial++;
}
function toTurn(s: MonState): void {
  s.phase = 'turn'; s.serial++;
}
function next(s: MonState): void {
  if (s.phase === 'first') { toTurn(s); return; }
  if (s.how === 'both' || s.how === 'even') { begin(s); return; }
  if (s.win !== null) { s.phase = 'over'; s.serial++; return; }
  toTurn(s);
}
/** 王冠を持っていないと分かった・王冠持ちと分かった時の印 */
function showCrown(s: MonState, p: Side, i: number): void {
  if (s.crown[p] !== i) { s.pieces[p][i].noc = true; return; }
  s.pieces[p].forEach((q, k) => { if (k === i) q.crv = true; else q.noc = true; });
}
function judge(s: MonState): void {
  const adv = ([0, 1] as Side[]).map((p) => { const q = s.pieces[p][s.crown[p]]; return p ? MON_COLS - 1 - q.x : q.x; });
  const n = ([0, 1] as Side[]).map((p) => s.pieces[p].filter((q) => q.alive).length);
  if (adv[0] !== adv[1]) { s.win = adv[0] > adv[1] ? 0 : 1; s.how = 'further'; } else if (n[0] !== n[1]) { s.win = n[0] > n[1] ? 0 : 1; s.how = 'count'; } else s.how = 'even';
}
function act(s: MonState, p: Side, m: MonStep): void {
  const a = s.pieces[p][m.i], o = foe(p), hit = at(s, m.x, m.y);
  const ev: MonEvent = { side: p, i: m.i, k: m.k, from: { x: a.x, y: a.y }, x: m.x, y: m.y };
  s.ev = ev; s.last[p] = m.i;
  if (m.k !== 'move') { a.rev = true; showCrown(s, p, m.i); }
  if (m.k === 'see') {
    const j = hit![1], b = s.pieces[o][j];
    b.rev = true; showCrown(s, o, j);
    ev.see = { j, t: b.t, crown: s.crown[o] === j };
  } else {
    let stay = true;
    if (hit) {
      const j = hit[1], b = s.pieces[o][j];
      a.rev = b.rev = true;
      const pa = a.t === 'wolf' ? 1 : 0, pb = b.t === 'golem' ? 1 : 0, x = MON_POWER[a.t] + pa, y = MON_POWER[b.t] + pb, melt = a.t === 'slime' || b.t === 'slime';
      const dead: [boolean, boolean] = [melt || x <= y, melt || y <= x];
      const crown: [boolean, boolean] = [dead[0] && s.crown[p] === m.i, dead[1] && s.crown[o] === j];
      ev.battle = { j, atk: [a.t, MON_POWER[a.t], pa], def: [b.t, MON_POWER[b.t], pb], dead, crown };
      if (dead[0]) { a.alive = false; if (!crown[0]) a.noc = true; }
      if (dead[1]) { b.alive = false; if (!crown[1]) b.noc = true; }
      if (crown[0]) showCrown(s, p, m.i);
      if (crown[1]) showCrown(s, o, j);
      if (crown[0] && crown[1]) s.how = 'both';
      else if (crown[0] || crown[1]) { s.win = crown[0] ? o : p; s.how = 'slain'; }
      stay = !dead[0];
    }
    if (stay) {
      a.x = m.x; a.y = m.y;
      if (!s.how && a.x === goalX(p)) { const own = s.crown[p] === m.i; showCrown(s, p, m.i); ev.goal = own ? 'crown' : 'empty'; if (own) { s.win = p; s.how = 'goal'; } }
    }
  }
}
function endTurn(s: MonState): void {
  s.ply++; s.turn = foe(s.turn);
  if (!s.how && s.ply >= MON_MOVES * 2) judge(s);
  s.phase = 'show'; s.serial++;
  if (!s.live) next(s);
}

const okSeats = (p: Side, seats: MonSeat[]) => Array.isArray(seats) && seats.length === MON_PICK && seats.every((q) => MONSTERS.includes(q.t) && inside(q.x, q.y) && monHome(p, q.x))
  && new Set(seats.map((q) => q.t)).size === MON_PICK && new Set(seats.map((q) => `${q.x},${q.y}`)).size === MON_PICK && seats.filter((q) => q.crown).length === 1;

/** 駒がぶつかった時の NPC の一言。「その駒だったのか」は、それまで正体を知らなかった駒に倒された時だけ */
export function monClashKey(heroDead: boolean, npcDead: boolean, knewHeroPiece: boolean): 'beat' | 'beaten' | 'down' | 'even' {
  if (heroDead && npcDead) return 'even';
  return npcDead ? (knewHeroPiece ? 'down' : 'beaten') : 'beat';
}

export const FIN_MON: FinSub<MonState, MonMove, MonView> = {
  init(rng, live) {
    const s: MonState = { phase: 'pick', live, serial: 0, rng: { s: rng.int(1, 2 ** 31) }, round: 0, set: [false, false], pieces: [[], []], crown: [-1, -1], turn: 0, first: 0, ply: 0, last: [-1, -1], ev: null, win: null, how: null };
    begin(s);
    return s;
  },
  pending(s) {
    if (s.phase === 'pick') return ([0, 1] as Side[]).filter((p) => !s.set[p]);
    if (s.phase === 'turn') return [s.turn];
    return s.phase === 'over' ? [] : [0];
  },
  time: (s) => (s.phase === 'pick' ? P.pickSec * 1000 : s.phase === 'turn' ? P.turnSec * 1000 : undefined),
  key: (s) => `mon${s.serial}`,
  label: (s) => (s.phase === 'pick' ? t('fin.mon.st.pick') : t('fin.mon.st.turn', { n: Math.min(MON_MOVES, Math.floor(s.ply / 2) + 1), max: MON_MOVES })),
  validate(s, p, m) {
    if (!m || !FIN_MON.pending(s).includes(p)) return false;
    if (m.t === 'next') return s.phase === 'first' || s.phase === 'show';
    if (m.t === 'place') return s.phase === 'pick' && okSeats(p, m.seats);
    if (s.phase !== 'turn') return false;
    const all = monSteps(s, p);
    return m.t === 'pass' ? !all.length : all.some((q) => q.i === m.i && q.x === m.x && q.y === m.y && q.k === m.k);
  },
  fallback(s, p) {
    if (s.phase === 'first' || s.phase === 'show') return { t: 'next' };
    const rng = rngFrom(s);
    if (s.phase === 'pick') return { t: 'place', seats: monPickAi(p, rng, 0) };
    // 時間切れ：布を取らずに動ける手があれば、その中から 1 つ
    const all = monSteps(s, p), quiet = all.filter((m) => m.k === 'move' && !at(s, m.x, m.y));
    return all.length ? { t: 'move', ...rng.pick(quiet.length ? quiet : all) } : { t: 'pass' };
  },
  submit(s, p, m) {
    if (m.t === 'next') { next(s); return; }
    if (m.t === 'place') {
      // 並びの順から正体が分からないように混ぜて持つ
      const seats = rngFrom(s).shuffle(m.seats.map((q) => ({ ...q })));
      s.pieces[p] = seats.map((q) => ({ t: q.t, x: q.x, y: q.y, alive: true, rev: false, noc: false, crv: false }));
      s.crown[p] = seats.findIndex((q) => q.crown);
      s.set[p] = true;
      if (s.set[0] && s.set[1]) { s.first = s.turn = rngFrom(s).chance(0.5) ? 0 : 1; s.phase = 'first'; s.serial++; if (!s.live) next(s); }
      return;
    }
    if (m.t === 'pass') { s.ev = null; s.last[p] = -1; } else act(s, p, m);
    endTurn(s);
  },
  view(s, p) {
    const { pieces, crown, rng: _r, ...pub } = s;
    const open = s.how !== null || s.phase === 'over';
    const seen = (q: Side) => pieces[q].map((a, i): MonSeen => {
      const own = q === p || open;
      return { x: a.x, y: a.y, alive: a.alive, rev: a.rev, noc: a.noc, crv: a.crv, t: own || a.rev ? a.t : null, crown: own || a.crv ? crown[q] === i : a.noc ? false : null };
    });
    // 並べている間は、相手の並べ方も数も見せない
    const hide = (q: Side) => s.phase === 'pick' && q !== p;
    return structuredClone({ ...pub, me: p, pieces: [hide(0) ? [] : seen(0), hide(1) ? [] : seen(1)] as [MonSeen[], MonSeen[]] });
  },
  ai(v, ctx) {
    if (v.phase === 'first' || v.phase === 'show') return { t: 'next' };
    if (v.phase === 'pick') return { t: 'place', seats: monPickAi(v.me!, ctx.rng, ctx.stats.strategy) };
    const m = monThink(v, ctx);
    return m ? { t: 'move', ...m } : { t: 'pass' };
  },
  winner: (s) => (s.phase === 'over' ? s.win : null),
};
