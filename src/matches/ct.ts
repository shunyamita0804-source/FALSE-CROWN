/**
 * クラウン・テリトリー（DAY1 メインの候補。仮の名前。本人の案 2026-12-02、docs/ct.md）
 *
 * - くじで卓に分ける（12 人なら 6 人ずつ 2 卓。卓の数は data/ct.json）。卓ごとに同じ形の盤を使い、順位は全員の合計点で決める。
 * - 駒は 1〜8 番を 2 枚ずつ。番号が大きいほどマスが多く、形もいびつ。置けたら番号がそのまま点。
 * - 各ラウンド：くじ（駒を取る順番の公開）→ 会場の時間（相談）→ くじの順に 1 人 1 枚ずつ駒を取る（公開）
 *   → 番号の小さい順に置く（同じ番号はくじの順）。置く時に妨害の石（1 マス）を 1 個置ける → 結果。
 * - 置ける場所があれば必ず置く。無ければ 0 点（石だけは置ける）。
 * - 3 ラウンド。ラウンドごとに盤の形が変わる。
 * - 会話（聞く・伝える・作戦・ふさぐ相談）は約束や発言として残るが、行動は強制しない。
 * - 同点はアセンブルパズルの優先順位（opts.priority）。無ければ共通決定戦。得点はこの競技の中だけ。
 */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/ct.json';
import { argmaxNoisy, skill, sortGroups, type AiCtx, type MatchEngine } from './types';
import { orientations, type Cell } from './poly';
import { honorOf, principled } from './cg';
import { noteManner, settleTalkJudge, type Manner, type TjHolder } from '../core/talkjudge';
import { t } from '../i18n/i18n';

export const CT_CONF = CONF;
export const CT_ROUNDS = CONF.boards.length;
export const CT_NUMS = Object.keys(CONF.pieces).map(Number).sort((a, b) => a - b);
/** 番号ごとの枚数（data の copies は番号 → 枚数） */
export const copiesOf = (n: number): number => (CONF.copies as Record<string, number>)[String(n)] ?? 0;
/** ルールの文の「1〜4 番は 2 枚、5〜8 番は 1 枚」 */
export function copiesText(): string {
  const groups: { a: number; b: number; c: number }[] = [];
  for (const n of CT_NUMS) { const c = copiesOf(n); const g = groups[groups.length - 1]; if (g && g.c === c && g.b === n - 1) g.b = n; else groups.push({ a: n, b: n, c }); }
  return groups.map((g) => t('ct.copiesGroup', { range: g.a === g.b ? String(g.a) : t('ct.range', { a: g.a, b: g.b }), c: g.c })).join(t('eng.listSep'));
}
export const CT_CONSULT_MS = CONF.consultSec * 1000;
const PCT = (v: number) => v / 100;

export interface CtBoard { w: number; h: number; holes: boolean[] }
export interface CtAt { rot: number; x: number; y: number }
export type CtArea = 'nw' | 'ne' | 'c' | 'sw' | 'se';
export const CT_AREAS: CtArea[] = ['nw', 'ne', 'c', 'sw', 'se'];

export function boardOf(round: number): CtBoard {
  const rows = CONF.boards[Math.min(round, CONF.boards.length - 1)];
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  const holes: boolean[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) holes.push((rows[y][x] ?? '#') === '#');
  return { w, h, holes };
}

export const shapeOf = (num: number): Cell[] => (CONF.pieces as Record<string, number[][]>)[String(num)].map((c) => [c[0], c[1]] as Cell);
export const sizeOf = (num: number) => shapeOf(num).length;
const ORIENT = new Map<number, { rot: number; cells: Cell[] }[]>();
export const orientsOf = (num: number) => { let o = ORIENT.get(num); if (!o) { o = orientations(shapeOf(num)); ORIENT.set(num, o); } return o; };

/** 置いた時に覆うマス（盤の外・穴・ふさがったマスに掛かれば null） */
export function cellsAt(b: CtBoard, num: number, at: CtAt, occ?: Set<number>): number[] | null {
  const o = orientsOf(num).find((x) => x.rot === at.rot);
  if (!o) return null;
  const out: number[] = [];
  for (const [cx, cy] of o.cells) {
    const x = at.x + cx;
    const y = at.y + cy;
    if (x < 0 || y < 0 || x >= b.w || y >= b.h) return null;
    const i = y * b.w + x;
    if (b.holes[i] || occ?.has(i)) return null;
    out.push(i);
  }
  return out;
}

/** その駒を置ける場所の一覧（向きの重複は除く） */
export function placements(b: CtBoard, num: number, occ: Set<number>): CtAt[] {
  const out: CtAt[] = [];
  for (const o of orientsOf(num)) {
    const mw = Math.max(...o.cells.map((c) => c[0]));
    const mh = Math.max(...o.cells.map((c) => c[1]));
    for (let y = 0; y + mh < b.h; y++) for (let x = 0; x + mw < b.w; x++) if (cellsAt(b, num, { rot: o.rot, x, y }, occ)) out.push({ rot: o.rot, x, y });
  }
  return out;
}

export function areaOf(b: CtBoard, cells: number[]): CtArea {
  const cx = cells.reduce((a, i) => a + (i % b.w), 0) / cells.length + 0.5;
  const cy = cells.reduce((a, i) => a + Math.floor(i / b.w), 0) / cells.length + 0.5;
  const fx = cx / b.w;
  const fy = cy / b.h;
  if (Math.abs(fx - 0.5) < 0.18 && Math.abs(fy - 0.5) < 0.2) return 'c';
  return `${fy < 0.5 ? 'n' : 's'}${fx < 0.5 ? 'w' : 'e'}` as CtArea;
}

export type Reply = 'pending' | 'yes' | 'no';

/** 作戦の 1 人分：取る番号、置く場所（任意）、石の場所（任意） */
export interface CtTerm { num: number; at?: CtAt; stone?: number }

export interface CtOffer {
  id: number;
  round: number;
  from: CharId;
  /** ask＝どの駒をどこに？／tell＝私は［n］番を取る／propose＝作戦（各人の番号・場所・石）／block＝2 人で［誰］の置き場所をふさごう */
  kind: 'ask' | 'tell' | 'propose' | 'block';
  to: CharId[];
  terms?: Record<string, CtTerm>;
  num?: number;
  about?: CharId;
  delivered: boolean;
  replies: Record<string, Reply>;
  tone: Record<string, string>;
  answer?: { num: number; area?: CtArea } | null | 'secret';
  /** tell：言った番号が、その時の自分の考えと違う（主人公の画面には出さない） */
  lie?: boolean;
  /** 会議室の作戦ボードでまとまった案 */
  board?: boolean;
  manner?: Manner;
}

export type CtReq = (
  | { kind: 'ask'; to: CharId }
  | { kind: 'tell'; to: CharId; num: number }
  | { kind: 'propose'; to: CharId[]; terms: Record<string, CtTerm>; board?: boolean }
  | { kind: 'block'; to: CharId; about: CharId }
) & { manner?: Manner };

export type CtMove =
  | { t: 'ready' }
  | { t: 'unready' }
  /** NPC：相談の始めの方針（考えの番号と、持ちかける話）。wait は会場の時間で歩き終えるまで待つ印 */
  | { t: 'plan'; num: number; req: CtReq[]; wait?: boolean }
  /** 相談の間の考え（主人公はメモ、NPC は考え直し） */
  | { t: 'intend'; num: number }
  | { t: 'final'; num: number }
  | ({ t: 'offer' } & CtReq)
  | { t: 'deliver'; offer: number }
  | { t: 'reply'; offer: number; yes: boolean; tone?: string; answer?: { num: number; area?: CtArea } | null | 'secret'; keep?: boolean }
  | { t: 'pick'; num: number }
  | { t: 'place'; at: CtAt | null; stone: number | null };

export interface CtPlaced { who: CharId; num: number; cells: number[] | null; at: CtAt | null; stone: number | null; gain: number }

export interface CtTable {
  members: CharId[];
  /** 駒を取る順番（くじ） */
  order: CharId[];
  /** 取った番号 */
  picks: Record<string, number>;
  /** 置く順番（番号の小さい順、同じ番号はくじの順） */
  placeOrder: CharId[];
  turn: number;
  placed: CtPlaced[];
}

export interface CtRoundResult { round: number; tables: { members: CharId[]; order: CharId[]; picks: Record<string, number>; placed: CtPlaced[] }[]; gain: Record<string, number> }

export interface CtState extends TjHolder {
  players: CharId[];
  seed: number;
  round: number;
  phase: 'lottery' | 'talk' | 'pick' | 'place' | 'result' | 'done';
  tables: CtTable[];
  /** 人 → 卓の番号（大会の始めのくじ。ラウンドで変えない） */
  seat: Record<string, number>;
  ready: Record<string, boolean>;
  acted: Record<string, boolean>;
  live?: boolean;
  waiting?: Record<string, boolean>;
  /** 相談の間の考え（本人の view にだけ出す） */
  intent: Record<string, number>;
  offers: CtOffer[];
  nextId: number;
  history: CtRoundResult[];
  totals: Record<string, number>;
  priority: CharId[];
  /** 作戦・ふさぐ相談を受けた NPC の本心（「offer:人」→ 守るつもりか）。本人の view にだけ出す */
  resolve: Record<string, boolean>;
  /** 段階の区切りの印（画面の計時を手番ごとに切り替えるため） */
  stage: string;
}

export interface CtRow { id: CharId; rank: number; total: number; table: number }

/** 自分が加わっている、成立した作戦・ふさぐ相談 */
export interface CtDeal { offer: number; round: number; kind: 'propose' | 'block'; from: CharId; members: CharId[]; terms?: Record<string, CtTerm>; about?: CharId; board?: boolean; keep?: boolean }

export interface CtHeard { round: number; from: CharId; num: number | null | 'secret'; area?: CtArea; kind: 'said' | 'told'; offer: number }

export interface CtView {
  self: CharId | 'spectator';
  players: CharId[];
  round: number;
  rounds: number;
  phase: CtState['phase'];
  board: CtBoard;
  tables: CtTable[];
  myTable: number;
  seat: Record<string, number>;
  ready: Record<string, boolean>;
  live: boolean;
  acted: boolean;
  intent: number | null;
  totals: Record<string, number>;
  rows: CtRow[];
  history: CtRoundResult[];
  inbox: CtOffer[];
  sent: CtOffer[];
  deals: CtDeal[];
  heard: CtHeard[];
  /** 自分が聞かれて答えた・伝えた番号 */
  told: { round: number; to: CharId; num: number }[];
  priority: CharId[];
  /** 今の手番（自分の卓） */
  turnOf: CharId | null;
  /** 置く段階で、自分の駒が置ける場所の数（自分の番の時だけ） */
  canPlace: number;
}

// ---------------- 盤と卓の計算 ----------------

export function occOf(tb: Pick<CtTable, 'placed'>): Set<number> {
  const occ = new Set<number>();
  for (const p of tb.placed) { for (const i of p.cells ?? []) occ.add(i); if (p.stone !== null) occ.add(p.stone); }
  return occ;
}

export function freeCells(b: CtBoard, occ: Set<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < b.holes.length; i++) if (!b.holes[i] && !occ.has(i)) out.push(i);
  return out;
}

/** 残っている駒の数（番号 → 枚数） */
export function stockOf(tb: Pick<CtTable, 'picks'>): Record<number, number> {
  const out: Record<number, number> = {};
  for (const n of CT_NUMS) out[n] = copiesOf(n);
  for (const n of Object.values(tb.picks)) out[n] -= 1;
  return out;
}

function placeOrderOf(tb: CtTable): CharId[] {
  return [...tb.order].sort((a, b) => tb.picks[a] - tb.picks[b] || tb.order.indexOf(a) - tb.order.indexOf(b));
}

const tableCount = (n: number) => Math.max(1, Math.min(CONF.tables, Math.floor(n / CONF.tableMin)));

function startRound(s: CtState): void {
  const rng = Rng.derive(s.seed, `ct:lottery:${s.round}`);
  for (const tb of s.tables) {
    tb.order = rng.shuffle([...tb.members]);
    tb.picks = {};
    tb.placeOrder = [];
    tb.turn = 0;
    tb.placed = [];
  }
  s.phase = 'lottery';
  s.ready = {};
  s.acted = {};
  s.intent = {};
  s.waiting = s.live ? {} : undefined;
  s.stage = `lottery:${s.round}`;
}

function rowsOf(s: Pick<CtState, 'players' | 'totals' | 'priority' | 'seat'>): CtRow[] {
  const pri = (x: CharId) => { const i = s.priority.indexOf(x); return i < 0 ? 999 : i; };
  const order = [...s.players].sort((a, b) => s.totals[b] - s.totals[a] || pri(a) - pri(b));
  const out: CtRow[] = [];
  order.forEach((id, i) => {
    const prev = out[i - 1];
    const rank = prev && prev.total === s.totals[id] && !s.priority.length ? prev.rank : i + 1;
    out.push({ id, rank, total: s.totals[id], table: s.seat[id] });
  });
  return out;
}

export const membersOf = (o: CtOffer): CharId[] => [o.from, ...o.to];
const tableOfP = (s: { seat: Record<string, number> }, p: CharId) => s.seat[p] ?? 0;

export function canOffer(s: CtState, from: CharId, r: CtReq): boolean {
  if (s.phase !== 'talk' || !s.players.includes(from)) return false;
  const to = r.kind === 'propose' ? r.to : [r.to];
  if (!to.length || to.some((x) => x === from || !s.players.includes(x)) || new Set(to).size !== to.length) return false;
  const now = s.offers.filter((o) => o.round === s.round && o.from === from);
  if (now.length >= 24) return false;
  switch (r.kind) {
    case 'ask': return !now.some((o) => o.kind === 'ask' && o.to[0] === r.to);
    case 'tell': return CT_NUMS.includes(r.num);
    case 'block': return r.about !== from && r.about !== r.to && s.players.includes(r.about) && tableOfP(s, r.about) === tableOfP(s, from) && tableOfP(s, r.to) === tableOfP(s, from);
    case 'propose': {
      const mem = [from, ...r.to];
      if (mem.length > 4 || mem.some((x) => tableOfP(s, x) !== tableOfP(s, from))) return false;
      const cnt: Record<number, number> = {};
      for (const m of mem) {
        const tm = r.terms[m];
        if (!tm || !CT_NUMS.includes(tm.num)) return false;
        cnt[tm.num] = (cnt[tm.num] ?? 0) + 1;
        if (cnt[tm.num] > copiesOf(tm.num)) return false;
      }
      return Object.keys(r.terms).every((k) => mem.includes(k as CharId));
    }
  }
}

function place(s: CtState, from: CharId, r: CtReq, delivered: boolean): CtOffer {
  const to = r.kind === 'propose' ? [...r.to] : [r.to];
  const o: CtOffer = {
    id: s.nextId++, round: s.round, from, kind: r.kind, to, delivered,
    replies: Object.fromEntries(to.map((x) => [x, 'pending' as Reply])), tone: {},
  };
  if (r.kind === 'propose') { o.terms = structuredClone(r.terms); if (r.board) o.board = true; }
  if (r.kind === 'tell') { o.num = r.num; o.lie = s.intent[from] !== undefined && s.intent[from] !== r.num; }
  if (r.kind === 'block') o.about = r.about;
  if (r.manner && r.manner !== 'equal') o.manner = r.manner;
  s.offers.push(o);
  return o;
}

function finishPicks(s: CtState): void {
  for (const tb of s.tables) { tb.placeOrder = placeOrderOf(tb); tb.turn = 0; }
  s.phase = 'place';
  s.stage = `place:${s.round}:0`;
}

function finishPlacing(s: CtState): void {
  const gain: Record<string, number> = Object.fromEntries(s.players.map((p) => [p, 0]));
  for (const tb of s.tables) for (const p of tb.placed) { gain[p.who] += p.gain; s.totals[p.who] += p.gain; }
  s.history.push({ round: s.round, tables: s.tables.map((tb) => ({ members: [...tb.members], order: [...tb.order], picks: { ...tb.picks }, placed: structuredClone(tb.placed) })), gain });
  s.phase = 'result';
  s.ready = {};
  s.stage = `result:${s.round}`;
}

const turnOfTable = (s: CtState, tb: CtTable): CharId | null => {
  if (s.phase === 'pick') return tb.turn < tb.order.length ? tb.order[tb.turn] : null;
  if (s.phase === 'place') return tb.turn < tb.placeOrder.length ? tb.placeOrder[tb.turn] : null;
  return null;
};

// ---------------- NPC の読み ----------------

/** 置ける場所のうち、周りがふさがっている（隙間を作らない）ものほど高い */
function snug(b: CtBoard, cells: number[], occ: Set<number>): number {
  const set = new Set(cells);
  let v = 0;
  for (const i of cells) {
    const x = i % b.w;
    const y = Math.floor(i / b.w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= b.w || ny >= b.h) { v++; continue; }
      const j = ny * b.w + nx;
      if (!set.has(j) && (b.holes[j] || occ.has(j))) v++;
    }
  }
  return v;
}

/** 簡単な手（ロールアウト用）：隙間を作らない場所を、いくつかの候補から選ぶ */
function quickPlace(b: CtBoard, num: number, occ: Set<number>, rng: Rng): number[] | null {
  const all = placements(b, num, occ);
  if (!all.length) return null;
  let best: number[] | null = null;
  let bv = -Infinity;
  for (let k = 0; k < Math.min(4, all.length); k++) {
    const at = all[rng.int(0, all.length - 1)];
    const cells = cellsAt(b, num, at, occ)!;
    const v = snug(b, cells, occ) + rng.next();
    if (v > bv) { bv = v; best = cells; }
  }
  return best;
}

/** 簡単な石（ロールアウト用）：次に置く大きな駒の置き場所を、いちばん減らすマス（候補の一部から） */
function quickStone(b: CtBoard, occ: Set<number>, nextNums: number[], rng: Rng): number | null {
  const free = freeCells(b, occ);
  if (!free.length || !nextNums.length) return null;
  const target = nextNums[rng.int(0, nextNums.length - 1)];
  let best: number | null = null;
  let bv = Infinity;
  for (let k = 0; k < Math.min(5, free.length); k++) {
    const c = free[rng.int(0, free.length - 1)];
    occ.add(c);
    const v = placements(b, target, occ).length + rng.next();
    occ.delete(c);
    if (v < bv) { bv = v; best = c; }
  }
  return best;
}

/** まだ取っていない人の手（ロールアウト用）：大きい番号ほど欲しいが、前に置かれるマスが多いと諦める */
function quickPick(b: CtBoard, stock: Record<number, number>, picksSoFar: number[], rng: Rng): number {
  const free = b.holes.filter((x) => !x).length;
  const opts = CT_NUMS.filter((n) => stock[n] > 0);
  let tot = 0;
  const w = opts.map((n) => {
    const ahead = picksSoFar.filter((m) => m < n).reduce((a, m) => a + sizeOf(m) + 1, 0);
    const fit = Math.max(0.04, 1 - (ahead + sizeOf(n)) / (free * 0.95));
    const v = n * fit ** 1.6;
    tot += v;
    return v;
  });
  let r = rng.next() * tot;
  for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return opts[i]; }
  return opts[opts.length - 1];
}

/**
 * 番号ごとに、自分がそれを取った時に置ける割合（簡単な手で最後まで何回か試す）。
 * known は、まだ取っていない人のうち「この番号を取る」と信じている人（約束・聞いた話）。
 */
export function fitRates(v: Pick<CtView, 'board' | 'tables' | 'myTable' | 'phase'>, me: CharId, rng: Rng, known: Record<string, number> = {}, runs = CONF.ai.rollouts): Record<number, { fit: number; avail: number }> {
  const tb = v.tables[v.myTable];
  const out: Record<number, { fit: number; avail: number }> = {};
  const myIdx = tb.order.indexOf(me);
  for (const n of CT_NUMS) {
    let fit = 0;
    let avail = 0;
    for (let k = 0; k < runs; k++) {
      const stock = stockOf(tb);
      const picks: Record<string, number> = { ...tb.picks };
      let ok = true;
      for (let i = 0; i < tb.order.length; i++) {
        const p = tb.order[i];
        if (picks[p] !== undefined) continue;
        if (p === me) {
          if (stock[n] <= 0) { ok = false; break; }
          picks[p] = n;
        } else {
          const kn = known[p];
          picks[p] = kn !== undefined && stock[kn] > 0 && i !== myIdx ? kn : quickPick(v.board, stock, Object.values(picks), rng);
        }
        stock[picks[p]] -= 1;
      }
      if (!ok) continue;
      avail++;
      // 置く：もう置いた分から続ける
      const occ = occOf(tb);
      const order = [...tb.order].sort((a, b) => picks[a] - picks[b] || tb.order.indexOf(a) - tb.order.indexOf(b));
      const done = new Set(tb.placed.map((x) => x.who));
      for (let i = 0; i < order.length; i++) {
        const p = order[i];
        if (done.has(p)) continue;
        const cells = quickPlace(v.board, picks[p], occ, rng);
        if (p === me) { if (cells) fit++; break; }
        if (cells) for (const c of cells) occ.add(c);
        if (rng.chance(0.5)) { const st = quickStone(v.board, occ, order.slice(i + 1).map((x) => picks[x]), rng); if (st !== null) occ.add(st); }
      }
    }
    out[n] = { fit: avail ? fit / avail : 0, avail: avail / runs };
  }
  return out;
}

/** その人から見た、相手 q の得点の重み（味方は＋、競争相手は－）。約束と関係で変わる */
export function weightOf(v: CtView, ctx: AiCtx, q: CharId): number {
  const me = v.self as CharId;
  if (q === me) return 0;
  let w = -0.12;
  const r = ctx.relation(q);
  w += (r.like / 100) * 0.5 + (r.trust - 50) / 100 * 0.2 - r.hostility / 100 * 0.8;
  if ((v.totals[q] ?? 0) > (v.totals[me] ?? 0)) w -= 0.2;
  if (ctx.trueAllies?.includes(q)) w = Math.max(w, 1.2);
  for (const d of v.deals) {
    if (d.round !== v.round) continue;
    if (d.kind === 'propose' && d.members.includes(q) && d.keep !== false) w = Math.max(w, 0.9);
    if (d.kind === 'block' && d.about === q && d.keep !== false) w -= 1.4;
  }
  return w;
}

/** 自分が加わっていて、守るつもりの作戦（このラウンド） */
function myTerm(v: CtView): { term: CtTerm; deal: CtDeal } | null {
  const me = v.self as CharId;
  for (const d of [...v.deals].reverse()) if (d.round === v.round && d.kind === 'propose' && d.keep !== false && d.terms?.[me]) return { term: d.terms[me], deal: d };
  return null;
}

/** 取る番号ごとの見込み（番号×置ける割合）と、作戦・性格による上乗せ */
function pickValues(v: CtView, ctx: AiCtx): Record<number, number> {
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const known: Record<string, number> = {};
  for (const d of v.deals) if (d.round === v.round && d.kind === 'propose' && d.terms) for (const [m, tm] of Object.entries(d.terms)) if (m !== me && tb.picks[m] === undefined) known[m] = tm.num;
  for (const hd of v.heard) if (hd.round === v.round && typeof hd.num === 'number' && tb.picks[hd.from] === undefined && known[hd.from] === undefined && ctx.relation(hd.from).trust >= 45) known[hd.from] = hd.num;
  const rates = fitRates(v, me, ctx.rng, known);
  const risk = PCT(ctx.personality.risk);
  // 戦略の低い人ほど「後で入るか」の見積もりがぶれる
  const blur = (1 - skill(ctx.stats.strategy)) * 0.18;
  const out: Record<number, number> = {};
  for (const n of CT_NUMS) {
    const r = rates[n];
    if (!r.avail) { out[n] = -99; continue; }
    const fit = Math.max(0, Math.min(1, r.fit + ctx.rng.gauss(0, blur)));
    // 冒険好きは大きい番号を、慎重な人は確実な番号を好む
    out[n] = n * fit + (risk - 0.5) * n * (1 - fit) * 0.5;
  }
  return out;
}

function intentOf(v: CtView, ctx: AiCtx): number {
  const mt = myTerm(v);
  const tb = v.tables[v.myTable];
  const stock = stockOf(tb);
  if (mt && stock[mt.term.num] > 0) return mt.term.num;
  const vals = pickValues(v, ctx);
  const opts = CT_NUMS.filter((n) => stock[n] > 0);
  return argmaxNoisy(opts, (n) => vals[n], ctx, 0.8);
}

/** 置く手：作戦の場所 → 味方の場所を残し、競争相手の場所を減らす */
function bestPlace(v: CtView, ctx: AiCtx): { at: CtAt | null; stone: number | null } {
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const b = v.board;
  const num = tb.picks[me];
  const occ = occOf(tb);
  const later = tb.placeOrder.slice(tb.turn + 1);
  const w = Object.fromEntries(later.map((q) => [q, weightOf(v, ctx, q)]));
  const mt = myTerm(v);
  const value = (o: Set<number>) => {
    let u = 0;
    for (const q of later) {
      const c = placements(b, tb.picks[q], o).length;
      u += w[q] * tb.picks[q] * (c ? 1 - Math.exp(-c / 3) : 0);
    }
    return u;
  };
  const all = placements(b, num, occ);
  type Cand = { at: CtAt | null; cells: number[]; u: number };
  const cands: Cand[] = [];
  const sk = skill(ctx.stats.logic);
  for (const at of all) {
    const cells = cellsAt(b, num, at, occ)!;
    const o2 = new Set(occ);
    for (const c of cells) o2.add(c);
    let u = value(o2) + snug(b, cells, occ) * 0.05;
    if (mt?.term.at && mt.term.at.rot === at.rot && mt.term.at.x === at.x && mt.term.at.y === at.y) u += 6;
    cands.push({ at, cells, u: u + ctx.rng.gauss(0, ctx.noise * (1.2 - sk)) });
  }
  if (!cands.length) cands.push({ at: null, cells: [], u: 0 });
  cands.sort((a, c) => c.u - a.u);
  let best = { at: cands[0].at, stone: null as number | null };
  let bu = -Infinity;
  for (const c of cands.slice(0, 6)) {
    const o2 = new Set(occ);
    for (const x of c.cells) o2.add(x);
    const opts: (number | null)[] = [null, ...freeCells(b, o2)];
    for (const st of opts) {
      if (st !== null) o2.add(st);
      let u = value(o2) + (c.u - value(new Set([...occ, ...c.cells])));
      if (st !== null && mt?.term.stone === st) u += 3;
      // 石は「邪魔をした」と見られるので、意味の小さい石は置かない（素直・道徳的な人ほど）
      else if (st !== null) u -= 0.3 + PCT(ctx.personality.morality) * 0.8;
      u += ctx.rng.gauss(0, ctx.noise * 0.6);
      if (st !== null) o2.delete(st);
      if (u > bu) { bu = u; best = { at: c.at, stone: st }; }
    }
  }
  return best;
}

/** 作戦・ふさぐ相談を守る見込み（受けた時に 1 回だけ決める） */
function keepChance(ctx: AiCtx, partners: CharId[], loss: number): number {
  if (principled(ctx) || partners.some((x) => ctx.trueAllies?.includes(x))) return 1;
  const h = honorOf(ctx, partners);
  return Math.max(0.05, Math.min(0.97, 0.45 + h * 0.3 - Math.max(0, loss) * 0.12 - PCT(ctx.personality.scheming) * 0.15));
}

export interface PlanVerdict { verdict: 'yes' | 'alt' | 'no'; reason?: 'loss' | 'distrust' | 'taken' | 'hostile' | 'friend'; alt?: number; loss: number }

/** 作戦に乗るか：自分の番号の見込みが、いちばん良い番号からどれだけ落ちるか、と相手との関係で決める */
export function planVerdict(v: CtView, ctx: AiCtx, from: CharId, terms: Record<string, CtTerm>): PlanVerdict {
  const me = v.self as CharId;
  const mine = terms[me];
  if (!mine) return { verdict: 'no', reason: 'loss', loss: 99 };
  const tb = v.tables[v.myTable];
  const stock = stockOf(tb);
  if (stock[mine.num] <= 0) return { verdict: 'no', reason: 'taken', loss: 99 };
  const others = Object.keys(terms).filter((x) => x !== me) as CharId[];
  const rl = ctx.relation(from);
  if (rl.hostility >= 45 || rl.wary >= 70) return { verdict: 'no', reason: 'hostile', loss: 0 };
  const vals = pickValues(v, ctx);
  const best = Math.max(...CT_NUMS.filter((n) => stock[n] > 0).map((n) => vals[n]));
  const loss = best - vals[mine.num];
  // 作戦の中の仲間は自分の場所をふさがないので、その分の見返りがある
  const friendBonus = others.length * 0.6 + (rl.like / 100) * 1.5 + (rl.trust - 50) / 50 + PCT(ctx.personality.followership) * 1.2 - PCT(ctx.personality.independence) * 0.8;
  const tol = 0.8 + friendBonus + ctx.rng.gauss(0, 0.4);
  if (ctx.trueAllies?.includes(from)) return { verdict: 'yes', reason: 'friend', loss };
  if (loss <= tol) return { verdict: 'yes', loss };
  // 1 か所だけ変えた案：自分の番号を、いちばん良い番号に（ほかの人と取り合いにならない時だけ）
  const altNum = CT_NUMS.filter((n) => stock[n] > 0 && Object.entries(terms).filter(([m, tm]) => m !== me && tm.num === n).length < stock[n]).sort((a, c) => vals[c] - vals[a])[0];
  if (altNum !== undefined && altNum !== mine.num && PCT(ctx.personality.initiative) + ctx.rng.next() * 0.5 > 0.55) return { verdict: 'alt', alt: altNum, reason: 'loss', loss };
  return { verdict: 'no', reason: rl.trust < 35 ? 'distrust' : 'loss', loss };
}

function answerAsk(v: CtView, ctx: AiCtx, q: CharId): { answer: { num: number; area?: CtArea } | null | 'secret'; tone: string } {
  const P = ctx.personality;
  const rl = ctx.relation(q);
  const num = v.intent ?? intentOf(v, ctx);
  const friendly = rl.like >= 20 || rl.trust >= 60 || ctx.trueAllies?.includes(q);
  if (principled(ctx) || friendly) return { answer: { num }, tone: 'ask_say' };
  if (rl.hostility >= 40 || (PCT(P.suspicion) > 0.6 && rl.trust < 40)) return { answer: 'secret', tone: 'ask_secret' };
  // 腹黒い人は、競争相手に別の番号を言う
  if (PCT(P.scheming) - PCT(P.honesty) * 0.6 + ctx.rng.gauss(0, 0.2) > 0.25) {
    const stock = stockOf(v.tables[v.myTable]);
    const fake = CT_NUMS.filter((n) => n !== num && stock[n] > 0);
    if (fake.length) return { answer: { num: fake[ctx.rng.int(0, fake.length - 1)] }, tone: 'ask_say' };
  }
  return { answer: { num }, tone: 'ask_say' };
}

function answerBlock(v: CtView, ctx: AiCtx, o: CtOffer): { yes: boolean; tone: string; keep?: boolean } {
  const x = o.about!;
  const rf = ctx.relation(o.from);
  const rx = ctx.relation(x);
  if (ctx.trueAllies?.includes(x)) return { yes: false, tone: 'block_friend' };
  let s = (rf.like - rx.like) / 60 + (rf.trust - 50) / 80 + rx.hostility / 60 + PCT(ctx.personality.scheming) * 0.6 - PCT(ctx.personality.morality) * 0.5;
  if ((v.totals[x] ?? 0) > (v.totals[v.self as CharId] ?? 0)) s += 0.4;
  if (ctx.trueAllies?.includes(o.from)) s += 2;
  s += ctx.rng.gauss(0, 0.3);
  if (s < 0.2) return { yes: false, tone: 'block_no' };
  return { yes: true, tone: 'block_yes', keep: ctx.rng.chance(keepChance(ctx, [o.from], 0)) };
}

function answerTell(_v: CtView, ctx: AiCtx, o: CtOffer): { yes: boolean; tone: string } {
  const rl = ctx.relation(o.from);
  const believe = rl.trust / 100 + rl.like / 200 - PCT(ctx.personality.suspicion) * 0.5 + ctx.rng.gauss(0, 0.15) > 0.15;
  return { yes: believe, tone: believe ? 'tell_ok' : 'tell_doubt' };
}

/** 相談の始めの方針：考えの番号と、持ちかける話（仲の良い人と作戦、目障りな人をふさぐ相談） */
function planOf(v: CtView, ctx: AiCtx): { num: number; req: CtReq[] } {
  const me = v.self as CharId;
  const num = intentOf(v, ctx);
  const req: CtReq[] = [];
  const P = ctx.personality;
  const mates = v.tables[v.myTable].members.filter((x) => x !== me);
  const score = (q: CharId) => { const r = ctx.relation(q); return r.like + r.trust * 0.5 - r.hostility + (ctx.trueAllies?.includes(q) ? 80 : 0) + ctx.rng.gauss(0, 12); };
  const friends = [...mates].sort((a, b) => score(b) - score(a));
  const f = friends[0];
  if (f && score(f) > 20 && ctx.rng.chance(0.25 + PCT(P.initiative) * 0.5)) {
    // 作戦：自分は考えの番号、相手には残りの中で小さめの番号（自分の場所を残してもらう）
    const stock = stockOf(v.tables[v.myTable]);
    stock[num] -= 1;
    const small = CT_NUMS.filter((n) => stock[n] > 0 && n < num);
    const give = small.length ? small[small.length - 1] : CT_NUMS.find((n) => stock[n] > 0 && n !== num) ?? num;
    req.push({ kind: 'propose', to: [f], terms: { [me]: { num }, [f]: { num: give } } });
  }
  const foes = [...mates].sort((a, b) => score(a) - score(b));
  const foe = foes[0];
  const ally = friends.find((x) => x !== foe);
  if (foe && ally && score(foe) < -10 && ctx.rng.chance(0.15 + PCT(P.scheming) * 0.5)) req.push({ kind: 'block', to: ally, about: foe });
  return { num, req };
}

function ctAi(v: CtView, ctx: AiCtx): CtMove {
  const me = v.self as CharId;
  if (v.phase === 'lottery' || v.phase === 'result') return { t: 'ready' };
  if (v.phase === 'pick') {
    const tb = v.tables[v.myTable];
    const stock = stockOf(tb);
    const mt = myTerm(v);
    if (mt && stock[mt.term.num] > 0) return { t: 'pick', num: mt.term.num };
    const vals = pickValues(v, ctx);
    const opts = CT_NUMS.filter((n) => stock[n] > 0);
    return { t: 'pick', num: argmaxNoisy(opts, (n) => vals[n], ctx, 0.8) };
  }
  if (v.phase === 'place') return { t: 'place', ...bestPlace(v, ctx) };
  if (v.phase !== 'talk') return { t: 'ready' };
  const o = v.inbox[0];
  if (o) {
    if (o.kind === 'ask') { const a = answerAsk(v, ctx, o.from); return { t: 'reply', offer: o.id, yes: a.answer !== 'secret', tone: a.tone, answer: a.answer }; }
    if (o.kind === 'tell') { const a = answerTell(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone }; }
    if (o.kind === 'block') { const a = answerBlock(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone, ...(a.keep !== undefined ? { keep: a.keep } : {}) }; }
    const pv = planVerdict(v, ctx, o.from, o.terms!);
    const yes = pv.verdict === 'yes';
    return { t: 'reply', offer: o.id, yes, tone: yes ? 'plan_yes' : `plan_no_${pv.reason ?? 'loss'}`, ...(yes ? { keep: ctx.rng.chance(keepChance(ctx, membersOf(o).filter((x) => x !== me), pv.loss)) } : {}) };
  }
  if (!v.acted) { const p = planOf(v, ctx); return { t: 'plan', num: p.num, req: p.req, ...(v.live && me !== 'hero' ? { wait: true } : {}) }; }
  return { t: 'final', num: intentOf(v, ctx) };
}

// ---------------- view ----------------

function viewOf(s: CtState, p: CharId | 'spectator'): CtView {
  const me = p === 'spectator' ? null : p;
  const myTable = me ? s.seat[me] ?? 0 : 0;
  const mine = (o: CtOffer) => !!me && (o.from === me || (o.to.includes(me) && o.delivered));
  const deals: CtDeal[] = [];
  const heard: CtHeard[] = [];
  if (me) {
    for (const o of s.offers) {
      if ((o.kind === 'propose' || o.kind === 'block') && mine(o)) {
        const agreed = o.kind === 'propose' ? o.to.every((x) => o.replies[x] === 'yes') : o.replies[o.to[0]] === 'yes';
        if (!agreed) continue;
        const k = s.resolve[`${o.id}:${me}`];
        deals.push({ offer: o.id, round: o.round, kind: o.kind, from: o.from, members: membersOf(o), ...(o.terms ? { terms: structuredClone(o.terms) } : {}), ...(o.about ? { about: o.about } : {}), ...(o.board ? { board: true } : {}), ...(k !== undefined ? { keep: k } : {}) });
      }
      if (o.kind === 'ask' && o.from === me && o.replies[o.to[0]] !== 'pending' && o.answer !== undefined) {
        const a = o.answer;
        heard.push({ round: o.round, from: o.to[0], num: a && a !== 'secret' ? a.num : a === 'secret' ? 'secret' : null, ...(a && a !== 'secret' && a.area ? { area: a.area } : {}), kind: 'said', offer: o.id });
      }
      if (o.kind === 'tell' && o.delivered && o.to.includes(me) && (o.replies[me] === 'yes' || me === 'hero')) heard.push({ round: o.round, from: o.from, num: o.num!, kind: 'told', offer: o.id });
    }
  }
  const board = boardOf(s.round);
  const tb = s.tables[myTable];
  const turn = tb ? turnOfTable(s, tb) : null;
  let canPlace = 0;
  if (me && s.phase === 'place' && turn === me) canPlace = placements(board, tb.picks[me], occOf(tb)).length;
  return {
    self: p,
    players: s.players,
    round: s.round,
    rounds: CT_ROUNDS,
    phase: s.phase,
    board,
    tables: structuredClone(s.tables),
    myTable,
    seat: { ...s.seat },
    ready: { ...s.ready },
    live: !!s.live,
    acted: me ? !!s.acted[me] : true,
    intent: me ? s.intent[me] ?? null : null,
    totals: { ...s.totals },
    rows: rowsOf(s),
    history: structuredClone(s.history),
    inbox: me ? s.offers.filter((o) => o.round === s.round && o.delivered && o.to.includes(me) && o.replies[me] === 'pending').map((o) => { const c = structuredClone(o); if (me === 'hero') delete c.lie; return c; }) : [],
    sent: me ? s.offers.filter((o) => o.round === s.round && o.from === me).map((o) => structuredClone(o)) : [],
    deals,
    heard,
    told: me ? [
      ...s.offers.filter((o) => o.kind === 'ask' && o.to[0] === me && o.answer && o.answer !== 'secret').map((o) => ({ round: o.round, to: o.from, num: (o.answer as { num: number }).num })),
      ...s.offers.filter((o) => o.kind === 'tell' && o.from === me).map((o) => ({ round: o.round, to: o.to[0], num: o.num! })),
    ] : [],
    priority: [...s.priority],
    turnOf: turn,
    canPlace,
  };
}

export const CT: MatchEngine<CtState, CtMove, CtView> = {
  id: 'ct',
  get name() { return t('eng.ct.name'); },
  kind: 'main',
  minPlayers: 3,
  maxPlayers: 12,
  get summary() { return t('eng.ct.summary'); },
  get rules() {
    return t('eng.ct.rules', { rounds: CT_ROUNDS, consult: CONF.consultSec, copies: copiesText(), max: CT_NUMS[CT_NUMS.length - 1] }).split('\n');
  },
  init(players, rng: Rng, opts) {
    const pri = Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((x) => players.includes(x)) : [];
    const nt = typeof opts?.tables === 'number' ? Math.max(1, Math.min(4, opts.tables as number)) : tableCount(players.length);
    const seed = rng.int(1, 2 ** 30);
    // 卓分けのくじ（大会の始めに 1 回。主人公の卓の指定は開発者メニューの確認用だけ）
    const shuffled = Rng.derive(seed, 'ct:tables').shuffle([...players]);
    const tables: CtTable[] = Array.from({ length: nt }, () => ({ members: [], order: [], picks: {}, placeOrder: [], turn: 0, placed: [] }));
    shuffled.forEach((p, i) => tables[i % nt].members.push(p));
    const seat: Record<string, number> = {};
    tables.forEach((tb, i) => { for (const m of tb.members) seat[m] = i; });
    const s: CtState = {
      players: [...players], seed, round: 0, phase: 'lottery', tables, seat,
      ready: {}, acted: {}, intent: {}, offers: [], nextId: 1, history: [],
      totals: Object.fromEntries(players.map((p) => [p, 0])),
      priority: pri.length ? [...pri, ...players.filter((x) => !pri.includes(x))] : [],
      resolve: {}, stage: '',
    };
    startRound(s);
    return s;
  },
  live(s) { s.live = true; s.waiting ??= {}; },
  waiting(s) { return s.phase !== 'talk' ? [] : s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]); },
  open(s, p) { return !!s.live && s.phase === 'talk' && s.players.includes(p); },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'pick' || s.phase === 'place') {
      const out: CharId[] = [];
      for (const tb of s.tables) { const p = turnOfTable(s, tb); if (p) out.push(p); }
      return out;
    }
    if (s.phase !== 'talk') return s.players.filter((p) => !s.ready[p]);
    const inbox = s.players.filter((p) => s.offers.some((o) => o.round === s.round && o.delivered && o.to.includes(p) && o.replies[p] === 'pending'));
    const fresh = s.players.filter((p) => !s.acted[p] && !s.ready[p] && !s.waiting?.[p]);
    const rest = s.players.filter((p) => !s.ready[p] && !s.waiting?.[p]);
    const out: CharId[] = [];
    for (const p of [...inbox, ...fresh, ...rest]) if (!out.includes(p)) out.push(p);
    return out;
  },
  stage(s) {
    const n = t('ct.roundN', { n: s.round + 1, max: CT_ROUNDS });
    switch (s.phase) {
      case 'done': return { label: t('match.done') };
      case 'lottery': return { label: t('eng.ct.stLottery', { n }) };
      case 'talk': return { label: t('eng.ct.stTalk', { n }), time: CT_CONSULT_MS, hall: true };
      case 'pick': return { label: t('eng.ct.stPick', { n }), time: CONF.pickSec * 1000 };
      case 'place': return { label: t('eng.ct.stPlace', { n }), time: CONF.placeSec * 1000 };
      default: return { label: t('eng.ct.stResult', { n }) };
    }
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (m.t === 'unready') return !!s.live && s.phase === 'talk' && !!s.ready[p];
    if (s.phase === 'lottery' || s.phase === 'result') return m.t === 'ready' && !s.ready[p];
    if (s.phase === 'pick' || s.phase === 'place') {
      const tb = s.tables[s.seat[p]];
      if (!tb || turnOfTable(s, tb) !== p) return false;
      if (s.phase === 'pick') return m.t === 'pick' && CT_NUMS.includes(m.num) && stockOf(tb)[m.num] > 0;
      if (m.t !== 'place') return false;
      const b = boardOf(s.round);
      const occ = occOf(tb);
      const num = tb.picks[p];
      let cells: number[] | null = null;
      if (m.at) { cells = cellsAt(b, num, m.at, occ); if (!cells) return false; }
      else if (placements(b, num, occ).length) return false;
      if (m.stone !== null) {
        if (!Number.isInteger(m.stone) || m.stone < 0 || m.stone >= b.holes.length || b.holes[m.stone] || occ.has(m.stone) || cells?.includes(m.stone)) return false;
      }
      return true;
    }
    const late = !!s.ready[p] && !s.live;
    switch (m.t) {
      case 'ready': return !s.ready[p];
      case 'intend': return !late && CT_NUMS.includes(m.num);
      case 'plan': return !s.acted[p] && !s.ready[p] && CT_NUMS.includes(m.num) && Array.isArray(m.req);
      case 'final': return !s.ready[p] && CT_NUMS.includes(m.num);
      case 'offer': return !late && canOffer(s, p, m as CtReq);
      case 'deliver': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.from === p && o.round === s.round && !o.delivered; }
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer);
        if (!o || o.round !== s.round || !o.to.includes(p) || o.replies[p] !== 'pending' || !o.delivered) return false;
        if (m.answer && m.answer !== 'secret' && !CT_NUMS.includes(m.answer.num)) return false;
        return true;
      }
      default: return false;
    }
  },
  defaultMove(s, p) {
    if (s.phase === 'pick') { const tb = s.tables[s.seat[p]]; const st = stockOf(tb); return { t: 'pick', num: CT_NUMS.find((n) => st[n] > 0)! }; }
    if (s.phase === 'place') {
      const tb = s.tables[s.seat[p]];
      const all = placements(boardOf(s.round), tb.picks[p], occOf(tb));
      return { t: 'place', at: all[0] ?? null, stone: null };
    }
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`ct: illegal move ${JSON.stringify(m).slice(0, 100)}`);
    if (m.t === 'unready') { s.ready[p] = false; return; }
    if (s.phase === 'lottery' || s.phase === 'result') {
      s.ready[p] = true;
      if (!s.players.every((x) => s.ready[x])) return;
      if (s.phase === 'lottery') { s.phase = 'talk'; s.ready = {}; s.stage = `talk:${s.round}`; return; }
      if (s.round >= CT_ROUNDS - 1) { s.phase = 'done'; s.stage = 'done'; return; }
      s.round += 1;
      startRound(s);
      return;
    }
    if (s.phase === 'pick' && m.t === 'pick') {
      const tb = s.tables[s.seat[p]];
      tb.picks[p] = m.num;
      tb.turn += 1;
      s.stage = `pick:${s.round}:${s.tables.map((x) => x.turn).join(',')}`;
      if (s.tables.every((x) => x.turn >= x.order.length)) finishPicks(s);
      return;
    }
    if (s.phase === 'place' && m.t === 'place') {
      const tb = s.tables[s.seat[p]];
      const num = tb.picks[p];
      const cells = m.at ? cellsAt(boardOf(s.round), num, m.at, occOf(tb)) : null;
      tb.placed.push({ who: p, num, cells, at: m.at ? { ...m.at } : null, stone: m.stone, gain: cells ? num : 0 });
      tb.turn += 1;
      s.stage = `place:${s.round}:${s.tables.map((x) => x.turn).join(',')}`;
      if (s.tables.every((x) => x.turn >= x.placeOrder.length)) finishPlacing(s);
      return;
    }
    switch (m.t) {
      case 'intend': s.intent[p] = m.num; return;
      case 'plan':
        s.acted[p] = true;
        s.intent[p] = m.num;
        for (const r of m.req) if (r && canOffer(s, p, r)) place(s, p, r, !s.live || p === 'hero');
        if (m.wait && s.live) { (s.waiting ??= {})[p] = true; return; }
        return;
      case 'final':
        s.intent[p] = m.num;
        s.acted[p] = true;
        s.ready[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'ready':
        s.ready[p] = true;
        s.acted[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'offer': { const { t: _t, ...r } = m; place(s, p, r as CtReq, !s.live || p === 'hero'); return; }
      case 'deliver': s.offers.find((x) => x.id === m.offer)!.delivered = true; return;
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.replies[p] = m.yes ? 'yes' : 'no';
        o.tone[p] = m.tone ?? (m.yes ? 'yes' : 'no');
        if (o.kind === 'propose' || o.kind === 'block') noteManner(s, o.manner, o.from, p, m.yes);
        if (o.kind === 'ask') o.answer = m.answer === undefined ? null : m.answer;
        if (m.yes && m.keep !== undefined) s.resolve[`${o.id}:${p}`] = m.keep;
        return;
      }
    }
    if (s.players.every((x) => s.ready[x])) { s.phase = 'pick'; s.ready = {}; s.stage = `pick:${s.round}:0`; }
  },
  view: viewOf,
  ai: ctAi,
  settle: (game, s) => settleTalkJudge(game, s),
  intent(v, ctx) {
    const n = v.intent ?? intentOf(v, ctx);
    return { code: String(n), label: String(n) };
  },
  done(s) { return s.phase === 'done'; },
  scores(s) { return { ...s.totals }; },
  ranking(s) {
    if (s.priority.length) return rowsOf(s).map((r) => [r.id]);
    return sortGroups(s.players, (p) => s.totals[p]);
  },
};

/** 成立した作戦の、各人が守ったか（結果が出たラウンドだけ。番号と、決めた場所・石） */
export function dealOutcome(s: Pick<CtState, 'history'>, d: Pick<CtDeal, 'round' | 'kind' | 'terms' | 'members' | 'about'>): Record<string, boolean> | null {
  const h = s.history.find((x) => x.round === d.round);
  if (!h) return null;
  const out: Record<string, boolean> = {};
  for (const m of d.members) {
    const tb = h.tables.find((x) => x.members.includes(m));
    if (!tb) continue;
    const pl = tb.placed.find((x) => x.who === m);
    if (d.kind === 'propose') {
      const tm = d.terms?.[m];
      if (!tm) continue;
      let ok = tb.picks[m] === tm.num;
      if (ok && tm.at && pl?.at) ok = pl.at.rot === tm.at.rot && pl.at.x === tm.at.x && pl.at.y === tm.at.y;
      if (ok && tm.stone !== undefined) ok = pl?.stone === tm.stone;
      out[m] = ok;
    }
  }
  return out;
}
