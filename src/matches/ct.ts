/**
 * クラウン・テリトリー（DAY6・7 人の日のクラウン・マッチ。本人の案 2026-12-02、v2 2026-12-15、docs/ct.md）
 *
 * v2（2026-12-15 本人）：相談は「取る前」と「取った後（取った駒は公開）」の 2 回。組む相手は 1 ラウンドに 1 人（組まなくてもよい）、
 * 組んだ 2 人は会議室で番号・置く場所・石を決める。見返りは「次のラウンドは役を交代する」約束だけ（ピースは使わない）。
 * 盤は長方形でなく、端が飛び出た形の候補から大会ごとにくじで選ぶ（data/ct.json の boardPool）。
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
export const CT_ROUNDS = CONF.boardsPerMatch;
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
/** 卓の大画面で 1 人ずつ見せる間（実時間 ms）：集まる・取る・置く */
const PACE_GATHER_MS = 1800, PACE_PICK_MS = 900, PACE_PLACE_MS = 1300;
/** 受付の「1 マス削る」の代金（メダル） */
export const CT_SHAVE_COST = CONF.shave.cost;
/** v2 の相談の長さ（0＝取る前、1＝取った後） */
export const ctTalkMs = (step: 0 | 1) => (step ? CONF.postSec : CONF.preSec) * 1000;
const PCT = (v: number) => v / 100;

/** 盤。holes は置けないマス（盤の外と穴）。out は盤の外（端からつながる # ＝形の外。絵では描かない） */
export interface CtBoard { w: number; h: number; holes: boolean[]; out?: boolean[] }
export interface CtAt { rot: number; x: number; y: number }
export type CtArea = 'nw' | 'ne' | 'c' | 'sw' | 'se';
export const CT_AREAS: CtArea[] = ['nw', 'ne', 'c', 'sw', 'se'];

function boardRows(round: number, ids?: number[]): string[] {
  if (ids?.length) { const b = CONF.boardPool[ids[Math.min(round, ids.length - 1)]]; if (b) return b.rows; }
  return CONF.boards[Math.min(round, CONF.boards.length - 1)];
}
/** ラウンドの盤。ids は大会ごとのくじ（CtState.boardIds）。無ければ v2 より前の固定の盤 */
export function boardOf(round: number, ids?: number[]): CtBoard {
  const rows = boardRows(round, ids);
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  const holes: boolean[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) holes.push((rows[y][x] ?? '#') === '#');
  // 盤の外：端の # からつながる #（形の外側）。内側の # は穴として描く
  const out = holes.map(() => false);
  const st: number[] = [];
  for (let i = 0; i < holes.length; i++) { const x = i % w, y = Math.floor(i / w); if (holes[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) { out[i] = true; st.push(i); } }
  while (st.length) {
    const i = st.pop()!;
    const x = i % w, y = Math.floor(i / w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (holes[j] && !out[j]) { out[j] = true; st.push(j); }
    }
  }
  return { w, h, holes, out };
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

/** マスの組がつながっているか（上下左右） */
function connected(cells: Cell[]): boolean {
  if (!cells.length) return false;
  const key = (c: Cell) => `${c[0]},${c[1]}`;
  const set = new Set(cells.map(key));
  const seen = new Set([key(cells[0])]);
  const st = [cells[0]];
  while (st.length) {
    const [x, y] = st.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${y + dy}`;
      if (set.has(k) && !seen.has(k)) { seen.add(k); st.push([x + dx, y + dy]); }
    }
  }
  return seen.size === set.size;
}

/** 1 マス削れる駒か（2 マスの 1 番は削れない。2026-12-15 本人の決定） */
export const canCutNum = (num: number) => sizeOf(num) > 2;

/**
 * 1 マス削って置いた時に覆うマス（v2・受付で「1 マス削る」を買った人だけ）。cut は向きのマスの番号。
 * 削ったマスは盤の外・穴・ふさがったマスでもよい。残りがつながっていて、盤の空きに収まる時だけ。点は番号のまま
 */
export function cellsCut(b: CtBoard, num: number, at: CtAt, cut: number, occ?: Set<number>): number[] | null {
  const o = orientsOf(num).find((x) => x.rot === at.rot);
  if (!o || !canCutNum(num) || !Number.isInteger(cut) || cut < 0 || cut >= o.cells.length) return null;
  const rest = o.cells.filter((_, i) => i !== cut);
  if (!connected(rest)) return null;
  const out: number[] = [];
  for (const [cx, cy] of rest) {
    const x = at.x + cx;
    const y = at.y + cy;
    if (x < 0 || y < 0 || x >= b.w || y >= b.h) return null;
    const i = y * b.w + x;
    if (b.holes[i] || occ?.has(i)) return null;
    out.push(i);
  }
  return out;
}

/** 削った時に削るマスの盤の番号（盤の外なら null） */
export function cutCellAt(b: CtBoard, num: number, at: CtAt, cut: number): number | null {
  const c = orientsOf(num).find((x) => x.rot === at.rot)?.cells[cut];
  if (!c) return null;
  const x = at.x + c[0], y = at.y + c[1];
  if (x < 0 || y < 0 || x >= b.w || y >= b.h) return null;
  const i = y * b.w + x;
  return b.out?.[i] ? null : i;
}

/** 1 マス削って置ける置き方（覆うマスが同じ物は 1 つにまとめる。削らずに置ける置き方と同じマスの物は除かない） */
export function cutPlacements(b: CtBoard, num: number, occ: Set<number>): { at: CtAt; cut: number; cells: number[] }[] {
  if (!canCutNum(num)) return [];
  const out: { at: CtAt; cut: number; cells: number[] }[] = [];
  const seen = new Map<string, number>();
  for (const o of orientsOf(num)) {
    for (let y = -2; y < b.h + 2; y++) for (let x = -2; x < b.w + 2; x++) {
      for (let k = 0; k < o.cells.length; k++) {
        const at = { rot: o.rot, x, y };
        const cells = cellsCut(b, num, at, k, occ);
        if (!cells) continue;
        const key = [...cells].sort((a, c) => a - c).join(',');
        const j = seen.get(key);
        // 同じマスなら、削るマスが盤の中にある形を残す（×印が見える）
        if (j !== undefined) { if (cutCellAt(b, num, out[j].at, out[j].cut) === null && cutCellAt(b, num, at, k) !== null) out[j] = { at, cut: k, cells }; continue; }
        seen.set(key, out.length);
        out.push({ at, cut: k, cells });
      }
    }
  }
  return out;
}

/** 置く番に置ける場所の数（削る権利があれば、削った置き方も） */
export function placeCount(b: CtBoard, num: number, occ: Set<number>, shave: boolean): number {
  const n = placements(b, num, occ).length;
  return n || !shave ? n : cutPlacements(b, num, occ).length;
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

/** 交代の約束（v2）：このラウンドで大きい番号を譲ってもらった人（debtor）が、次のラウンドは creditor より小さい番号を取る */
export interface CtSwap { offer: number; round: number; debtor: CharId; creditor: CharId }

export interface CtOffer {
  id: number;
  round: number;
  from: CharId;
  /** ask＝どの駒をどこに？／tell＝私は［n］番を取る／propose＝作戦（各人の番号・場所・石）／block＝2 人で［誰］の置き場所をふさごう／team＝このラウンド組もう（v2） */
  kind: 'ask' | 'tell' | 'propose' | 'block' | 'team';
  /** 相談の何回目か（v2。0＝取る前、1＝取った後） */
  step?: 0 | 1;
  /** propose（v2）：大きい番号を譲ってもらう人が、次のラウンドは役を交代すると約束する */
  swap?: boolean;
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
  | { kind: 'propose'; to: CharId[]; terms: Record<string, CtTerm>; board?: boolean; swap?: boolean }
  | { kind: 'block'; to: CharId; about: CharId }
  | { kind: 'team'; to: CharId }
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
  /** 受付で「1 マス削る」を買った（v2・取った後の相談の間。メダルは呼び出し側が受付で払う。1 試合 1 回） */
  | { t: 'shave' }
  /** 置く。石は置いても置かなくてもよい（2026-12-15 本人）。cut は削る権利を買った人だけ：削る 1 マス（向きのマスの番号） */
  | { t: 'place'; at: CtAt | null; stone: number | null; cut?: number };

export interface CtPlaced {
  who: CharId; num: number; cells: number[] | null; at: CtAt | null; stone: number | null; gain: number;
  /** 1 マス削って置いた（向きのマスの番号） */
  cut?: number;
  /** 作戦で決めた場所が、置く番の時にもう置けなかった（ほかの人の駒や石でふさがれた）。約束を破った扱いにしない（2026-12-15 本人） */
  blocked?: true;
  /** 置いた時点でいちばん新しい作戦の場所（取る前の作戦を取った後に決め直した時は、新しい方で守った・破ったを見る） */
  agreed?: CtAt;
}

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
  /** 取った時に棚に残っていた一番小さい番号（交代の約束を守れたかの判定に使う） */
  minAt?: Record<string, number>;
}

export interface CtRoundResult { round: number; tables: { members: CharId[]; order: CharId[]; picks: Record<string, number>; placed: CtPlaced[]; minAt?: Record<string, number> }[]; gain: Record<string, number> }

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
  /** v2（2026-12-15）で始めた大会。無ければ前の流れ（相談 1 回・固定の盤） */
  v2?: boolean;
  /** 相談の何回目か（v2。0＝取る前、1＝取った後） */
  talkStep?: 0 | 1;
  /** ラウンドごとの盤（data/ct.json の boardPool の番号） */
  boardIds?: number[];
  /** ラウンド → 人 → 組んだ相手（相互） */
  teams?: Record<string, CharId>[];
  /** 交代の約束 */
  swaps?: CtSwap[];
  /** 受付で「1 マス削る」を買った人 → 買ったラウンド（v2。1 試合 1 回、買ったラウンドの置く番で使う。周りには見えない） */
  shaved?: Record<string, number>;
  /** 卓の大画面で、次の NPC が取る・置くまでの時刻（実時間 ms。会場で遊ぶ本番だけ。1 人ずつ見せる） */
  paceAt?: number;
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
  /** v2 の相談の何回目か（0＝取る前、1＝取った後）。v2 でなければ null */
  talkStep: 0 | 1 | null;
  /** このラウンドに組んだ相手（v2） */
  partner: CharId | null;
  /** 自分が関わる交代の約束 */
  swaps: CtSwap[];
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
  /** 置く段階で、自分の駒が置ける場所の数（自分の番の時だけ。削る権利があれば削った置き方も数える） */
  canPlace: number;
  /** このラウンドに「1 マス削る」を買ってある（自分の分だけ） */
  shave: boolean;
  /** 今「1 マス削る」を買える（取った後の相談の間・この試合でまだ買っていない・2 マスの駒でない） */
  canShave: boolean;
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

/** そのラウンドの盤（大会のくじで選んだ盤。古いセーブは固定の盤） */
export const boardFor = (s: Pick<CtState, 'round' | 'boardIds'>, round = s.round): CtBoard => boardOf(round, s.boardIds);
/** そのラウンドに組んだ相手（v2） */
export const partnerOf = (s: Pick<CtState, 'teams' | 'round'>, p: CharId, round = s.round): CharId | null => s.teams?.[round]?.[p] ?? null;

/** 交代の約束を守ったか（次のラウンドの駒が出そろってから。null はまだ分からない） */
/** 交代の約束が生きているか：約束したラウンドで、譲った側（creditor）が本当に小さい番号を取った時だけ、次のラウンドに借りが残る */
export function swapEarned(s: Pick<CtState, 'history'>, sw: CtSwap): boolean {
  const tb = s.history.find((x) => x.round === sw.round)?.tables.find((x) => x.members.includes(sw.creditor));
  if (!tb) return false;
  const pc = tb.picks[sw.creditor];
  const pd = tb.picks[sw.debtor];
  return pc !== undefined && pd !== undefined && pc < pd;
}

export function swapKept(s: Pick<CtState, 'history' | 'tables' | 'round' | 'phase'>, sw: CtSwap): boolean | null {
  const r = sw.round + 1;
  const h = s.history.find((x) => x.round === r);
  const tb = h?.tables.find((x) => x.members.includes(sw.debtor)) ?? (s.round === r && s.phase !== 'lottery' ? s.tables.find((x) => x.members.includes(sw.debtor)) : undefined);
  if (!tb) return null;
  const pd = tb.picks[sw.debtor];
  const pc = tb.picks[sw.creditor];
  if (pd === undefined || pc === undefined) return null;
  return pd < pc || pd === tb.minAt?.[sw.debtor];
}

function startRound(s: CtState): void {
  const rng = Rng.derive(s.seed, `ct:lottery:${s.round}`);
  for (const tb of s.tables) {
    tb.order = rng.shuffle([...tb.members]);
    tb.picks = {};
    tb.placeOrder = [];
    tb.turn = 0;
    tb.placed = [];
    if (s.v2) tb.minAt = {};
  }
  if (s.v2) { s.talkStep = 0; (s.teams ??= [])[s.round] = {}; }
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
  const step = s.talkStep ?? 0;
  switch (r.kind) {
    case 'ask': return !now.some((o) => o.kind === 'ask' && o.to[0] === r.to && (o.step ?? 0) === step);
    // 取った後（v2）は駒が公開なので、番号を伝える話は無い
    case 'tell': return (!s.v2 || step === 0) && CT_NUMS.includes(r.num);
    case 'team': return !!s.v2 && tableOfP(s, r.to) === tableOfP(s, from) && !partnerOf(s, from) && !partnerOf(s, r.to)
      && !now.some((o) => o.kind === 'team' && o.to[0] === r.to && (o.step ?? 0) === step);
    // 「2 人でふさごう」は v2 では無い（2026-12-15 本人「組んでないのに塞ごうとかできていいの？」→ ふさぐ話は組んだ相手との会議の中だけ）
    case 'block': return !s.v2 && r.about !== from && r.about !== r.to && s.players.includes(r.about) && tableOfP(s, r.about) === tableOfP(s, from) && tableOfP(s, r.to) === tableOfP(s, from);
    case 'propose': {
      const mem = [from, ...r.to];
      if (mem.length > 4 || mem.some((x) => tableOfP(s, x) !== tableOfP(s, from))) return false;
      // v2：作戦は組んだ 2 人だけ。取った後は番号は取った駒のまま。交代の約束は最後のラウンドでは結べない
      if (s.v2) {
        if (r.to.length !== 1 || partnerOf(s, from) !== r.to[0]) return false;
        if (step === 1) return mem.every((m) => r.terms[m]?.num === s.tables[s.seat[m]].picks[m]) && Object.keys(r.terms).every((k) => mem.includes(k as CharId)) && !r.swap;
        if (r.swap && (s.round >= CT_ROUNDS - 1 || r.terms[from]?.num === r.terms[r.to[0]]?.num)) return false;
      } else if (r.swap) return false;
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
  if (s.v2) o.step = s.talkStep ?? 0;
  if (r.kind === 'propose') { o.terms = structuredClone(r.terms); if (r.board) o.board = true; if (r.swap) o.swap = true; }
  if (r.kind === 'tell') { o.num = r.num; o.lie = s.intent[from] !== undefined && s.intent[from] !== r.num; }
  if (r.kind === 'block') o.about = r.about;
  if (r.manner && r.manner !== 'equal') o.manner = r.manner;
  s.offers.push(o);
  return o;
}

function finishPicks(s: CtState): void {
  for (const tb of s.tables) { tb.placeOrder = placeOrderOf(tb); tb.turn = 0; }
  // v2：取った駒が出そろったら、置く前の 2 回目の相談
  if (s.v2) {
    s.phase = 'talk';
    s.talkStep = 1;
    s.ready = {};
    s.acted = {};
    s.intent = {};
    s.waiting = s.live ? {} : undefined;
    s.stage = `talk:${s.round}:1`;
    return;
  }
  s.phase = 'place';
  s.stage = `place:${s.round}:0`;
}

function finishPlacing(s: CtState): void {
  const gain: Record<string, number> = Object.fromEntries(s.players.map((p) => [p, 0]));
  for (const tb of s.tables) for (const p of tb.placed) { gain[p.who] += p.gain; s.totals[p.who] += p.gain; }
  s.history.push({ round: s.round, tables: s.tables.map((tb) => ({ members: [...tb.members], order: [...tb.order], picks: { ...tb.picks }, placed: structuredClone(tb.placed), ...(tb.minAt ? { minAt: { ...tb.minAt } } : {}) })), gain });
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
  // 組んだ相手（v2）は味方として扱う（裏切るかは作戦を受けた時の本心で決まる）
  if (v.partner === q && r.hostility < 40) w = Math.max(w, 0.9);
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

/** この競技で q が自分との約束（作戦・交代）を破った回数（結果が出た分だけ） */
export function brokeBy(v: Pick<CtView, 'deals' | 'history' | 'round' | 'swaps' | 'tables' | 'phase'>, q: CharId): number {
  let n = 0;
  for (const d of v.deals) {
    if (d.round >= v.round || d.kind !== 'propose' || !d.members.includes(q)) continue;
    if (dealOutcome({ history: v.history }, d)?.[q] === false) n++;
  }
  for (const sw of v.swaps) if (sw.debtor === q && swapKept({ history: v.history, tables: v.tables, round: v.round, phase: v.phase }, sw) === false) n++;
  return n;
}

/** 前のラウンドの交代の約束で、今回は自分が小さい番号を取る番か（守るつもりの時だけ。本心は約束ごとに 1 回で決まる） */
function owesSwap(v: CtView, ctx: AiCtx): CtSwap | null {
  const me = v.self as CharId;
  const sw = v.swaps.find((x) => x.round === v.round - 1 && x.debtor === me);
  if (!sw || !swapEarned(v, sw)) return null;
  if (principled(ctx) || ctx.trueAllies?.includes(sw.creditor)) return sw;
  const keep = Rng.derive(sw.offer * 7919 + sw.round, `ct:swap:${me}`).chance(keepChance(ctx, [sw.creditor], 0));
  return keep ? sw : null;
}

function intentOf(v: CtView, ctx: AiCtx): number {
  const me = v.self as CharId;
  const mt = myTerm(v);
  const tb = v.tables[v.myTable];
  // 取った後の相談では、番号はもう決まっている
  if (tb.picks[me] !== undefined) return tb.picks[me];
  const stock = stockOf(tb);
  if (mt && stock[mt.term.num] > 0) return mt.term.num;
  // 交代の約束：今回は相手より小さい番号（残っている一番小さい番号）
  if (owesSwap(v, ctx)) { const lo = CT_NUMS.find((n) => stock[n] > 0); if (lo !== undefined) return lo; }
  const vals = pickValues(v, ctx);
  const opts = CT_NUMS.filter((n) => stock[n] > 0);
  return argmaxNoisy(opts, (n) => vals[n], ctx, 0.8);
}

/** 置く手：作戦の場所 → 味方の場所を残し、競争相手の場所を減らす */
function bestPlace(v: CtView, ctx: AiCtx): { at: CtAt | null; stone: number | null; cut?: number } {
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const b = v.board;
  const num = tb.picks[me];
  const occ = occOf(tb);
  const idx = tb.placeOrder.indexOf(me);
  const later = tb.placeOrder.slice((idx < 0 ? tb.turn : idx) + 1);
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
  // 削らずに置けない時だけ、買ってあれば 1 マス削った置き方を探す
  const full = placements(b, num, occ).map((at) => ({ at, cells: cellsAt(b, num, at, occ)!, cut: undefined as number | undefined }));
  const all = full.length || !v.shave ? full : cutPlacements(b, num, occ);
  type Cand = { at: CtAt | null; cells: number[]; u: number; cut?: number };
  const cands: Cand[] = [];
  const sk = skill(ctx.stats.logic);
  for (const { at, cells, cut } of all) {
    const o2 = new Set(occ);
    for (const c of cells) o2.add(c);
    let u = value(o2) + snug(b, cells, occ) * 0.05;
    if (mt?.term.at && mt.term.at.rot === at.rot && mt.term.at.x === at.x && mt.term.at.y === at.y) u += 6;
    cands.push({ at, cells, u: u + ctx.rng.gauss(0, ctx.noise * (1.2 - sk)), ...(cut !== undefined ? { cut } : {}) });
  }
  if (!cands.length) cands.push({ at: null, cells: [], u: 0 });
  cands.sort((a, c) => c.u - a.u);
  let best: { at: CtAt | null; stone: number | null; cut?: number } = { at: cands[0].at, stone: null, ...(cands[0].cut !== undefined ? { cut: cands[0].cut } : {}) };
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
      if (u > bu) { bu = u; best = { at: c.at, stone: st, ...(c.cut !== undefined ? { cut: c.cut } : {}) }; }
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
export function planVerdict(v: CtView, ctx: AiCtx, from: CharId, terms: Record<string, CtTerm>, swap = false): PlanVerdict {
  const me = v.self as CharId;
  const mine = terms[me];
  if (!mine) return { verdict: 'no', reason: 'loss', loss: 99 };
  const tb = v.tables[v.myTable];
  const stock = stockOf(tb);
  const others = Object.keys(terms).filter((x) => x !== me) as CharId[];
  const rl = ctx.relation(from);
  // 取った後（v2）：番号は決まっているので、置く場所・石の相談。仲が悪くなければ乗る（守るかは受けた時の本心）
  if (tb.picks[me] !== undefined) {
    if (mine.num !== tb.picks[me]) return { verdict: 'no', reason: 'taken', loss: 99 };
    if (rl.hostility >= 45 || rl.wary >= 70) return { verdict: 'no', reason: 'hostile', loss: 0 };
    if (brokeBy(v, from) >= 2 && !ctx.trueAllies?.includes(from)) return { verdict: 'no', reason: 'distrust', loss: 0 };
    return { verdict: 'yes', loss: 0 };
  }
  if (stock[mine.num] <= 0) return { verdict: 'no', reason: 'taken', loss: 99 };
  if (rl.hostility >= 45 || rl.wary >= 70) return { verdict: 'no', reason: 'hostile', loss: 0 };
  const vals = pickValues(v, ctx);
  const best = Math.max(...CT_NUMS.filter((n) => stock[n] > 0).map((n) => vals[n]));
  const loss = best - vals[mine.num];
  // 作戦の中の仲間は自分の場所をふさがないので、その分の見返りがある
  const friendBonus = others.length * 0.6 + (rl.like / 100) * 1.5 + (rl.trust - 50) / 50 + PCT(ctx.personality.followership) * 1.2 - PCT(ctx.personality.independence) * 0.8;
  // 交代の約束（v2）：小さい番号を引き受ける側は、次のラウンドの得を見込む（相手を信じられるほど大きい）。約束を破られたことがあれば信じない
  let swapBonus = 0;
  if (swap && others.length === 1) {
    const other = others[0];
    // 次のラウンドに同じだけ返ってくる見込み（今回の損と同じくらい）を、相手を信じられる分だけ
    if ((terms[other]?.num ?? 0) > mine.num) swapBonus = Math.max(CONF.swap.value, best - vals[mine.num]) * Math.max(0, Math.min(1.1, 0.35 + rl.trust / 100 + rl.like / 200)) * (brokeBy(v, from) ? 0.2 : 1);
  }
  const tol = 0.8 + friendBonus + swapBonus - brokeBy(v, from) * 1.5 + ctx.rng.gauss(0, 0.4);
  if (ctx.trueAllies?.includes(from)) return { verdict: 'yes', reason: 'friend', loss };
  // 守るかの見込みに使う損は、交代で返ってくる見込みを引いた分
  if (loss <= tol) return { verdict: 'yes', loss: Math.max(0, loss - swapBonus) };
  // 1 か所だけ変えた案：自分の番号を、いちばん良い番号に（ほかの人と取り合いにならない時だけ）
  const altNum = CT_NUMS.filter((n) => stock[n] > 0 && Object.entries(terms).filter(([m, tm]) => m !== me && tm.num === n).length < stock[n]).sort((a, c) => vals[c] - vals[a])[0];
  if (altNum !== undefined && altNum !== mine.num && PCT(ctx.personality.initiative) + ctx.rng.next() * 0.5 > 0.55) return { verdict: 'alt', alt: altNum, reason: 'loss', loss };
  return { verdict: 'no', reason: rl.trust < 35 || brokeBy(v, from) ? 'distrust' : 'loss', loss };
}

/** 取った後（v2）に聞かれた時の、置くつもりの場所（盤の 5 つの区分） */
function areaIntent(v: CtView, ctx: AiCtx): CtArea | null {
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const at = bestPlace(v, ctx).at;
  const cells = at ? cellsAt(v.board, tb.picks[me], at) : null;
  return cells ? areaOf(v.board, cells) : null;
}

function answerAsk(v: CtView, ctx: AiCtx, q: CharId): { answer: { num: number; area?: CtArea } | null | 'secret'; tone: string } {
  const P = ctx.personality;
  const rl = ctx.relation(q);
  const num = v.intent ?? intentOf(v, ctx);
  if (v.talkStep === 1) {
    const friendly1 = rl.like >= 20 || rl.trust >= 60 || ctx.trueAllies?.includes(q) || v.partner === q;
    if (!friendly1 && (rl.hostility >= 40 || (PCT(P.suspicion) > 0.6 && rl.trust < 40))) return { answer: 'secret', tone: 'ask_secret' };
    const area = areaIntent(v, ctx);
    if (!area) return { answer: null, tone: 'ask_vague' };
    if (!principled(ctx) && !friendly1 && PCT(P.scheming) - PCT(P.honesty) * 0.6 + ctx.rng.gauss(0, 0.2) > 0.25) {
      const fake = CT_AREAS.filter((x) => x !== area);
      return { answer: { num, area: fake[ctx.rng.int(0, fake.length - 1)] }, tone: 'ask_say' };
    }
    return { answer: { num, area }, tone: 'ask_say' };
  }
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

/** 組もうと言われた時（v2）：仲・信用・この競技での約束破り・前のラウンドの交代の約束で決める */
export function answerTeam(v: CtView, ctx: AiCtx, from: CharId): { yes: boolean; tone: string } {
  if (v.partner) return { yes: false, tone: 'team_taken' };
  if (ctx.trueAllies?.includes(from)) return { yes: true, tone: 'team_yes' };
  const rl = ctx.relation(from);
  const P = ctx.personality;
  const broke = brokeBy(v, from);
  if (rl.hostility >= 45 || rl.wary >= 70) return { yes: false, tone: 'team_no' };
  // 前のラウンドに交代を約束し合った 2 人は、組み直しやすい（約束を果たす／果たしてもらうため）
  const tie = v.swaps.some((x) => x.round === v.round - 1 && (x.debtor === from || x.creditor === from)) ? 1.2 : 0;
  const sc = rl.like / 35 + (rl.trust - 40) / 30 - rl.hostility / 25 - rl.wary / 90 + PCT(P.followership) * 0.6 - PCT(P.independence) * 0.4 - broke * 1.2 + tie + ctx.rng.gauss(0, 0.5);
  if (sc > -0.5) return { yes: true, tone: 'team_yes' };
  return { yes: false, tone: broke ? 'team_distrust' : 'team_no' };
}

/** 組んだ相手への作戦（v2・取る前）：ふつうは自分が狙いの番号、相手に小さい番号。交代の約束で返す番なら逆。譲ってもらう時は交代を約束することがある */
function teamPlan(v: CtView, ctx: AiCtx, partner: CharId): CtReq | null {
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const stock = stockOf(tb);
  const P = ctx.personality;
  const debt = owesSwap(v, ctx);
  const mine = intentOf(v, ctx);
  let theirs: number | undefined;
  if (debt && debt.creditor === partner) {
    // 前のラウンドに譲ってもらった：今回は自分が小さい番号、相手に大きい番号
    stock[mine] -= 1;
    theirs = [...CT_NUMS].reverse().find((n) => stock[n] > 0 && n > mine);
  } else {
    stock[mine] -= 1;
    const small = CT_NUMS.filter((n) => stock[n] > 0 && n < mine);
    // 相手に一番小さい番号（先に置いて場所を空けてもらう役）を頼み、代わりに次のラウンドの交代を約束することがある（2026-12-15 本人の例）。
    // 最後のラウンドは交代が約束できないので、すぐ下の番号を頼む
    const sacrifice = small.length > 1 && v.round < CT_ROUNDS - 1 && ctx.rng.chance(0.3 + PCT(P.risk) * 0.2);
    theirs = small.length ? (sacrifice ? small[0] : small[small.length - 1]) : CT_NUMS.find((n) => stock[n] > 0 && n !== mine);
  }
  if (theirs === undefined) return null;
  const big = mine - theirs;
  const swap = !debt && v.round < CT_ROUNDS - 1 && big > 1 && ctx.rng.chance(Math.min(0.95, (big >= 4 ? 0.55 : 0.15) + PCT(P.morality) * 0.25 + PCT(P.honesty) * 0.15 + (ctx.relation(partner).trust < 50 ? 0.15 : 0)));
  return { kind: 'propose', to: [partner], terms: { [me]: { num: mine }, [partner]: { num: theirs } }, ...(swap ? { swap: true } : {}) };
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
  if (v.talkStep !== null) {
    // v2：取る前の相談で、1 人に「組もう」と持ちかける（組まずに 1 人で動くこともある）。前のラウンドに交代を約束し合った相手が先
    if (v.talkStep === 0 && !v.partner) {
      const tie = v.swaps.find((x) => x.round === v.round - 1 && (x.debtor === me || x.creditor === me));
      const tieWith = tie ? (tie.debtor === me ? tie.creditor : tie.debtor) : null;
      const pick = tieWith && mates.includes(tieWith) ? tieWith : f;
      if (pick && (pick === tieWith ? ctx.rng.chance(0.85) : score(pick) > 5 && ctx.rng.chance(0.3 + PCT(P.initiative) * 0.45 + PCT(P.followership) * 0.15))) req.push({ kind: 'team', to: pick });
    }
    return { num, req };
  }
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
    if (o.kind === 'team') { const a = answerTeam(v, ctx, o.from); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone }; }
    const pv = planVerdict(v, ctx, o.from, o.terms!, !!o.swap);
    const yes = pv.verdict === 'yes';
    return { t: 'reply', offer: o.id, yes, tone: yes ? 'plan_yes' : `plan_no_${pv.reason ?? 'loss'}`, ...(yes ? { keep: ctx.rng.chance(keepChance(ctx, membersOf(o).filter((x) => x !== me), pv.loss)) } : {}) };
  }
  if (!v.acted) { const p = planOf(v, ctx); return { t: 'plan', num: p.num, req: p.req, ...(v.live && me !== 'hero' ? { wait: true } : {}) }; }
  // v2：組んだ 2 人のうち、組もうと言った側が取る前の作戦を持ちかける（相手から作戦が来ていれば待たない）
  // 主人公と組んだ時は、作戦は会議室の画面で相方として出す（会場で別に持ちかけない。2026-12-15 会議の作り直し）
  if (v.talkStep === 0 && v.partner && v.partner !== 'hero' && me !== 'hero') {
    const leader = v.sent.some((x) => x.kind === 'team' && x.to[0] === v.partner && x.replies[v.partner!] === 'yes');
    const done = v.sent.some((x) => x.kind === 'propose' && (x.step ?? 0) === 0) || v.deals.some((d) => d.round === v.round && d.kind === 'propose');
    if (leader && !done) { const r = teamPlan(v, ctx, v.partner); if (r) return { t: 'offer', ...r }; }
  }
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
  const board = boardFor(s);
  const tb = s.tables[myTable];
  const turn = tb ? turnOfTable(s, tb) : null;
  let canPlace = 0;
  const shave = !!me && s.shaved?.[me] === s.round;
  if (me && s.phase === 'place' && turn === me) canPlace = placeCount(board, tb.picks[me], occOf(tb), shave);
  return {
    self: p,
    players: s.players,
    round: s.round,
    rounds: CT_ROUNDS,
    phase: s.phase,
    talkStep: s.v2 ? s.talkStep ?? 0 : null,
    partner: me ? partnerOf(s, me) : null,
    swaps: me ? (s.swaps ?? []).filter((x) => x.debtor === me || x.creditor === me).map((x) => ({ ...x })) : [],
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
    shave,
    canShave: !!me && shaveOk(s, me),
  };
}

/** 「1 マス削る」を買えるか：v2 の取った後の相談の間、この試合でまだ買っていない、取った駒が 2 マスでない */
function shaveOk(s: CtState, p: CharId): boolean {
  if (!s.v2 || s.phase !== 'talk' || s.talkStep !== 1 || s.shaved?.[p] !== undefined || (s.ready[p] && !s.live)) return false;
  const n = s.tables[s.seat[p]]?.picks[p];
  return n !== undefined && canCutNum(n);
}

/** その人が、このラウンドに成立した作戦で決めた置く場所（いちばん新しい物。無ければ null） */
function agreedAt(s: CtState, p: CharId): CtAt | null {
  for (let i = s.offers.length - 1; i >= 0; i--) {
    const o = s.offers[i];
    if (o.round !== s.round || o.kind !== 'propose' || !o.terms?.[p]?.at || !membersOf(o).includes(p)) continue;
    if (o.to.every((x) => o.replies[x] === 'yes')) return o.terms[p].at!;
  }
  return null;
}

export const CT: MatchEngine<CtState, CtMove, CtView> = {
  id: 'ct',
  get name() { return t('eng.ct.name'); },
  kind: 'main',
  minPlayers: 3,
  maxPlayers: 12,
  get summary() { return t('eng.ct.summary'); },
  get rules() {
    return t('eng.ct.rules2', { rounds: CT_ROUNDS, pre: CONF.preSec, post: CONF.postSec, copies: copiesText(), max: CT_NUMS[CT_NUMS.length - 1] }).split('\n');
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
      // v2（2026-12-15）：盤は候補からくじで選ぶ（同じ大会で同じ盤は出さない）
      v2: true, talkStep: 0, teams: [], swaps: [],
      boardIds: Rng.derive(seed, 'ct:boards').shuffle(CONF.boardPool.map((_, i) => i)).slice(0, CT_ROUNDS),
    };
    startRound(s);
    return s;
  },
  live(s) { s.live = true; s.waiting ??= {}; },
  waiting(s) { return s.phase !== 'talk' ? [] : s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]); },
  // 取る・置くは、卓の大画面で 1 人ずつ見せる（2026-12-15 本人「みんな集まって順番通り置く・大画面」）
  held(s, p) { return !!s.live && !!s.v2 && (s.phase === 'pick' || s.phase === 'place') && p !== 'hero' && (s.paceAt ?? 0) > Date.now(); },
  unhold(s) { delete s.paceAt; },
  pace(s) {
    if (!s.live || !s.v2 || (s.phase !== 'pick' && s.phase !== 'place') || s.paceAt === undefined || s.paceAt > Date.now()) return false;
    const tb = s.tables[0];
    const p = tb ? turnOfTable(s, tb) : null;
    return !!p && p !== 'hero';
  },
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
      case 'talk': return s.v2 ? { label: t(s.talkStep ? 'eng.ct.stTalk2' : 'eng.ct.stTalk1', { n }), time: ctTalkMs(s.talkStep ?? 0), hall: true } : { label: t('eng.ct.stTalk', { n }), time: CT_CONSULT_MS, hall: true };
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
      const b = boardFor(s);
      const occ = occOf(tb);
      const num = tb.picks[p];
      const shave = s.shaved?.[p] === s.round;
      let cells: number[] | null = null;
      if (m.cut !== undefined) {
        if (!shave || !m.at) return false;
        cells = cellsCut(b, num, m.at, m.cut, occ);
        if (!cells) return false;
      } else if (m.at) { cells = cellsAt(b, num, m.at, occ); if (!cells) return false; }
      else if (placeCount(b, num, occ, shave)) return false;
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
      case 'shave': return shaveOk(s, p);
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
      const b = boardFor(s);
      const all = placements(b, tb.picks[p], occOf(tb));
      if (!all.length && s.shaved?.[p] === s.round) { const c = cutPlacements(b, tb.picks[p], occOf(tb))[0]; if (c) return { t: 'place', at: c.at, stone: null, cut: c.cut }; }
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
      if (s.phase === 'lottery') { s.phase = 'talk'; s.ready = {}; s.stage = s.v2 ? `talk:${s.round}:0` : `talk:${s.round}`; return; }
      if (s.round >= CT_ROUNDS - 1) { s.phase = 'done'; s.stage = 'done'; return; }
      s.round += 1;
      startRound(s);
      return;
    }
    if (s.phase === 'pick' && m.t === 'pick') {
      const tb = s.tables[s.seat[p]];
      if (tb.minAt) { const st = stockOf(tb); const lo = CT_NUMS.find((n) => st[n] > 0); if (lo !== undefined) tb.minAt[p] = lo; }
      tb.picks[p] = m.num;
      tb.turn += 1;
      if (s.live && s.v2) s.paceAt = Date.now() + PACE_PICK_MS;
      s.stage = `pick:${s.round}:${s.tables.map((x) => x.turn).join(',')}`;
      if (s.tables.every((x) => x.turn >= x.order.length)) finishPicks(s);
      return;
    }
    if (s.phase === 'place' && m.t === 'place') {
      const tb = s.tables[s.seat[p]];
      const num = tb.picks[p];
      const b = boardFor(s);
      const occ = occOf(tb);
      const cells = !m.at ? null : m.cut !== undefined ? cellsCut(b, num, m.at, m.cut, occ) : cellsAt(b, num, m.at, occ);
      // 作戦で決めた場所が、もう置けなかったか（ほかの人の駒や石で。2026-12-15 本人「その場合は相方は怒らない」）
      const agreed = agreedAt(s, p);
      const blocked = !!agreed && !cellsAt(b, num, agreed, occ);
      tb.placed.push({ who: p, num, cells, at: m.at ? { ...m.at } : null, stone: m.stone, gain: cells ? num : 0, ...(m.cut !== undefined && cells ? { cut: m.cut } : {}), ...(blocked ? { blocked: true as const } : {}), ...(agreed ? { agreed: { ...agreed } } : {}) });
      tb.turn += 1;
      if (s.live && s.v2) s.paceAt = Date.now() + PACE_PLACE_MS;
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
      case 'shave': (s.shaved ??= {})[p] = s.round; return;
      case 'deliver': s.offers.find((x) => x.id === m.offer)!.delivered = true; return;
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.replies[p] = m.yes ? 'yes' : 'no';
        o.tone[p] = m.tone ?? (m.yes ? 'yes' : 'no');
        if (o.kind === 'propose' || o.kind === 'block') noteManner(s, o.manner, o.from, p, m.yes);
        if (o.kind === 'ask') o.answer = m.answer === undefined ? null : m.answer;
        if (m.yes && m.keep !== undefined) s.resolve[`${o.id}:${p}`] = m.keep;
        // 組む（v2）：2 人ともまだ相手がいない時だけ成立（返事の間に別の人と組んだら不成立）
        if (o.kind === 'team' && m.yes) {
          const tm = ((s.teams ??= [])[s.round] ??= {});
          if (tm[o.from] || tm[p]) { o.replies[p] = 'no'; o.tone[p] = 'team_taken'; }
          else { tm[o.from] = p; tm[p] = o.from; }
        }
        // 交代の約束（v2）：作戦が成立したら、大きい番号の人が次のラウンドに譲る側になる
        if (o.kind === 'propose' && o.swap && o.terms && o.to.every((x) => o.replies[x] === 'yes')) {
          const [a, b] = membersOf(o);
          const debtor = o.terms[a].num > o.terms[b].num ? a : b;
          (s.swaps ??= []).push({ offer: o.id, round: o.round, debtor, creditor: debtor === a ? b : a });
        }
        return;
      }
    }
    if (s.players.every((x) => s.ready[x])) {
      // v2：取った後の相談が済んだら置く
      // 卓に集まる間（大画面が開いて、席がそろうまで）を空けてから始める
      if (s.live && s.v2) s.paceAt = Date.now() + PACE_GATHER_MS;
      if (s.v2 && s.talkStep === 1) { s.phase = 'place'; s.ready = {}; s.stage = `place:${s.round}:0`; return; }
      s.phase = 'pick'; s.ready = {}; s.stage = `pick:${s.round}:0`;
    }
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
      // 場所：決めた場所が置く番にもう置けなかった時（ふさがれていた）は破った扱いにしない。石は置いても置かなくてもよいので数えない（2026-12-15 本人）
      // 同じラウンドで作戦を決め直した時（取る前→取った後）は、いちばん新しい作戦の場所と比べる
      const want = pl?.agreed ?? tm.at;
      if (ok && tm.at && want && pl?.at && !pl.blocked) ok = pl.at.rot === want.rot && pl.at.x === want.x && pl.at.y === want.y;
      out[m] = ok;
    }
  }
  return out;
}

/** 会議室の作戦ボード（v2）で、組んだ NPC が最初に出す案：取る前は取りたい番号、取った後は置きたい場所と石 */
export function ctIdea(v: CtView, ctx: AiCtx): CtTerm {
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const num = intentOf(v, ctx);
  if (tb.picks[me] === undefined) return { num };
  const p = bestPlace(v, ctx);
  return { num, ...(p.at ? { at: p.at } : {}), ...(p.stone !== null ? { stone: p.stone } : {}) };
}

/** 読み合わせの 1 人分（置く順に） */
export interface CtStep {
  who: CharId;
  num: number;
  /** 置いた場所（予想。置けなければ null） */
  at: CtAt | null;
  cells: number[] | null;
  /** 削って置いた時の削ったマスの番号 */
  cut?: number;
  /** その人の番に、置ける場所が何か所あるか */
  count: number;
  /** 石 1 つで、どこにも置けなくなるマス（全部の置き方が通るマス。無ければ null） */
  choke: number | null;
  /** 決めた場所があったか・その場所がもうふさがれていたか */
  fixed: boolean;
  lost: boolean;
  /** その人の番の後に置く石（作戦の石だけ。ほかの人の石は予想しない） */
  stone: number | null;
}

/** 置き方の一覧から、全部が通るマス（石 1 つで止まるマス） */
function chokeOf(b: CtBoard, num: number, all: CtAt[], occ: Set<number>): number | null {
  if (!all.length || all.length > 24) return null;
  let common: number[] = cellsAt(b, num, all[0], occ) ?? [];
  for (const at of all.slice(1)) {
    const cs = new Set(cellsAt(b, num, at, occ) ?? []);
    common = common.filter((c) => cs.has(c));
    if (!common.length) return null;
  }
  return common.length ? Math.min(...common) : null;
}

/**
 * 置く前の相談の「読み合わせ」（2026-12-15 本人と決めた形）：まだ置いていない人を置く順に、決めた場所か、隙間を作らない場所へ置いてみる。
 * 各人の番に「置ける場所が何か所か」「石 1 つで止まるか」も出す。石は作戦で決めた分（stones：人 → マス）だけ置く。ほかの人の石は予想しない
 */
export function ctReadout(b: CtBoard, tb: Pick<CtTable, 'placeOrder' | 'picks' | 'placed'>, fixed: Record<string, CtAt | undefined>, stones: Record<string, number | undefined> = {}, shave: Record<string, boolean> = {}): CtStep[] {
  const occ = occOf(tb);
  const out: CtStep[] = [];
  const done = new Set(tb.placed.map((x) => x.who));
  for (const p of tb.placeOrder) {
    if (done.has(p)) continue;
    const num = tb.picks[p];
    const all = placements(b, num, occ);
    const f = fixed[p];
    let at: CtAt | null = null;
    let cells: number[] | null = null;
    let cut: number | undefined;
    const lost = !!f && !cellsAt(b, num, f, occ);
    if (f && !lost) { at = f; cells = cellsAt(b, num, f, occ); }
    if (!cells) {
      let bv = -Infinity;
      for (const a of all) {
        const c = cellsAt(b, num, a, occ)!;
        const v = snug(b, c, occ) - (a.y * b.w + a.x) * 0.001;
        if (v > bv) { bv = v; cells = c; at = a; }
      }
    }
    if (!cells && shave[p]) {
      let bv = -Infinity;
      for (const c of cutPlacements(b, num, occ)) {
        const v = snug(b, c.cells, occ);
        if (v > bv) { bv = v; cells = c.cells; at = c.at; cut = c.cut; }
      }
    }
    const count = all.length || !shave[p] ? all.length : cutPlacements(b, num, occ).length;
    const choke = all.length ? chokeOf(b, num, all, occ) : null;
    if (cells) for (const c of cells) occ.add(c);
    const st = stones[p];
    const stone = st !== undefined && !occ.has(st) && !b.holes[st] ? st : null;
    if (stone !== null) occ.add(stone);
    out.push({ who: p, num, at, cells, ...(cut !== undefined ? { cut } : {}), count, choke, fixed: !!f, lost, stone });
  }
  return out;
}

/**
 * 取る前の相談で、組んだ 2 人の置く場所の案（盤はまだ空。ほかの人がどこに置くかは分からないので、大きい駒から隙間を作らない場所へ）。
 * 戻り値は人 → 置き方
 */
export function ctPairSpots(b: CtBoard, nums: Record<string, number>, occ0: Set<number> = new Set()): Record<string, CtAt> {
  const occ = new Set(occ0);
  const out: Record<string, CtAt> = {};
  for (const [p, num] of Object.entries(nums).sort((a, c) => sizeOf(c[1]) - sizeOf(a[1]) || c[1] - a[1])) {
    let best: CtAt | null = null;
    let bv = -Infinity;
    for (const a of placements(b, num, occ)) {
      const c = cellsAt(b, num, a, occ)!;
      // 端に寄せて、もう 1 人の駒の隣に（2 人の場所をまとめると、ほかの人が入る隙間が減る）
      let near = 0;
      for (const i of c) for (const j of occ) if (!occ0.has(j) && Math.abs((i % b.w) - (j % b.w)) + Math.abs(Math.floor(i / b.w) - Math.floor(j / b.w)) === 1) near++;
      const v = snug(b, c, occ) + near * 0.6 - (a.y * b.w + a.x) * 0.001;
      if (v > bv) { bv = v; best = a; }
    }
    if (best) { out[p] = best; for (const c of cellsAt(b, num, best, occ)!) occ.add(c); }
  }
  return out;
}

/**
 * 守りの石（取る前・取った後の相談）：先に置く 1 人が置く石で、後に置く相方の場所に、ほかの駒が掛かる置き方をいちばん減らすマス。
 * 減り方が小さければ null（石は置かなくてよい）
 */
export function ctGuardStone(b: CtBoard, occ0: Set<number>, guard: number[], threats: number[]): number | null {
  const count = (o: Set<number>) => threats.reduce((a, n) => a + placements(b, n, o).filter((at) => cellsAt(b, n, at, o)!.some((c) => guard.includes(c))).length, 0);
  const base = count(occ0);
  if (!base) return null;
  let best: number | null = null;
  let bv = base;
  for (const c of freeCells(b, occ0)) {
    if (guard.includes(c)) continue;
    const o = new Set(occ0);
    o.add(c);
    const v = count(o);
    if (v < bv) { bv = v; best = c; }
  }
  return best !== null && bv <= base * 0.75 ? best : null;
}

/** NPC が受付で「1 マス削る」を買いたい度合い（0〜1）：読み合わせで自分の番に置ける場所が無い・少ない時 */
export function ctShaveNeed(v: CtView): number {
  if (!v.canShave) return 0;
  const me = v.self as CharId;
  const tb = v.tables[v.myTable];
  const fixed: Record<string, CtAt | undefined> = {};
  for (const d of v.deals) if (d.round === v.round && d.kind === 'propose') for (const [m, tm] of Object.entries(d.terms ?? {})) if (tm.at) fixed[m] = tm.at;
  const mine = ctReadout(v.board, tb, fixed).find((x) => x.who === me);
  if (!mine) return 0;
  if (!mine.cells) return 0.85;
  if (mine.count <= 2 || mine.choke !== null) return 0.4;
  return 0.03;
}

/** 組んだ相手への取る前の作戦（会議室の相方の案。teamPlan と同じ考え） */
export function ctTeamPlan(v: CtView, ctx: AiCtx, partner: CharId): CtReq | null { return teamPlan(v, ctx, partner); }

/**
 * 置く前の相談の「予想」：まだ置いていない人を、置く順に、隙間を作らない場所へ置いてみる（会議室のシミュレーション。本当の手とは限らない）。
 * fixed は作戦で決めた人の場所（その人は決めた場所に置いたことにする）
 */
export function ctForecast(b: CtBoard, tb: Pick<CtTable, 'placeOrder' | 'picks' | 'placed'>, fixed: Record<string, CtAt | undefined>, stones: number[] = []): Record<string, number[] | null> {
  const occ = occOf(tb);
  for (const st of stones) occ.add(st);
  const out: Record<string, number[] | null> = {};
  const done = new Set(tb.placed.map((x) => x.who));
  for (const p of tb.placeOrder) {
    if (done.has(p)) continue;
    const num = tb.picks[p];
    const f = fixed[p];
    let cells = f ? cellsAt(b, num, f, occ) : null;
    if (!cells) {
      let best: number[] | null = null;
      let bv = -Infinity;
      for (const at of placements(b, num, occ)) {
        const c = cellsAt(b, num, at, occ)!;
        const v = snug(b, c, occ) - (at.y * b.w + at.x) * 0.001;
        if (v > bv) { bv = v; best = c; }
      }
      cells = best;
    }
    out[p] = cells;
    if (cells) for (const c of cells) occ.add(c);
  }
  return out;
}

/** 作戦を守る見込み（会議の画面で、主人公が押し通した案を相方が受けた時に使う） */
export const ctKeepChance = (ctx: AiCtx, partners: CharId[], loss: number) => keepChance(ctx, partners, loss);
