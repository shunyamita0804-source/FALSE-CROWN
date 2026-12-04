/**
 * クラウン・クエスト（DAY2）の問題の生成と検証（docs/quest.md、仕様 04_GENERATION）。
 * 大会の種から 1 度だけ作り、競技の状態に丸ごと残す（ロードで作り直さない）。絵は固定、変わるのは順序・ヒント・法則・数字・重さ。
 *
 * - A ストーリー・リカバリー：固定 8 枚の絵の正しい順。ヒント（前後・直後・位置など）は正解と矛盾せず、全部そろえると順が 1 つに決まる（8! を全部調べる）。
 * - B シークレット・ルート：6×4 の大きいマスの床（2026-12-04 に 8×6 から簡単にした）。3 色、色ごとの法則は「直前のマスの数字 → 移動先の数字」の関係で、
 *   毎回同じ 4 つの候補（大きく・小さく・近い・遠い）から 3 つ。全員の経路を（マス, 必須の通過）の幅優先で確かめる。
 * - C シークレット・ウェイト：未知のおもり 8 個（全員共通）と人ごとの指定重量。指定重量はどれも、未知のおもりの組で作れる。
 */
import { Rng } from '../core/rng';
import CONF from '../data/quest.json';

export const GEN_VERSION = CONF.generator;
const AP = CONF.approved;
const PV = CONF.provisional;

// ---------------- A ----------------

/** 固定の絵 8 枚（全周回共通。絵に時刻・順番は描かない） */
export const A_EVENTS = ['letter', 'phone', 'luggage', 'cafe', 'watch', 'key', 'station', 'mansion'] as const;
export type AEvent = (typeof A_EVENTS)[number];

export type AClue =
  | { k: 'next'; a: number; b: number }
  | { k: 'before'; a: number; b: number }
  | { k: 'pos'; a: number; p: number }
  | { k: 'gap'; a: number; b: number }
  | { k: 'half'; a: number; first: boolean };

const N = 8;
let PERMS: Uint8Array | null = null;
let POS: Uint8Array | null = null;
export const PERM_COUNT = 40320;
const WORDS = Math.ceil(PERM_COUNT / 32);

/** 8 枚の並び全部（と、各並びでの絵の位置） */
function perms(): { perm: Uint8Array; pos: Uint8Array } {
  if (PERMS && POS) return { perm: PERMS, pos: POS };
  const perm = new Uint8Array(PERM_COUNT * N);
  const pos = new Uint8Array(PERM_COUNT * N);
  const a = [0, 1, 2, 3, 4, 5, 6, 7];
  let k = 0;
  const rec = (i: number) => {
    if (i === N) {
      for (let j = 0; j < N; j++) { perm[k * N + j] = a[j]; pos[k * N + a[j]] = j; }
      k++;
      return;
    }
    for (let j = i; j < N; j++) {
      [a[i], a[j]] = [a[j], a[i]];
      rec(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
  };
  rec(0);
  PERMS = perm;
  POS = pos;
  return { perm, pos };
}

/** 並び（絵の番号の配列）の中で、ヒントが正しいか */
export function clueHolds(c: AClue, order: readonly number[]): boolean {
  const at = (e: number) => order.indexOf(e);
  switch (c.k) {
    case 'next': return at(c.b) - at(c.a) === 1;
    case 'before': return at(c.a) < at(c.b);
    case 'pos': return at(c.a) === c.p;
    case 'gap': return at(c.b) - at(c.a) === 2;
    case 'half': return c.first ? at(c.a) < 4 : at(c.a) >= 4;
  }
}

function holdsAt(c: AClue, pos: Uint8Array, k: number): boolean {
  const at = (e: number) => pos[k * N + e];
  switch (c.k) {
    case 'next': return at(c.b) - at(c.a) === 1;
    case 'before': return at(c.a) < at(c.b);
    case 'pos': return at(c.a) === c.p;
    case 'gap': return at(c.b) - at(c.a) === 2;
    case 'half': return c.first ? at(c.a) < 4 : at(c.a) >= 4;
  }
}

/** ヒントを満たす並びの集合（40320 ビット） */
export function clueBits(c: AClue): Uint32Array {
  const { pos } = perms();
  const out = new Uint32Array(WORDS);
  for (let k = 0; k < PERM_COUNT; k++) if (holdsAt(c, pos, k)) out[k >>> 5] |= 1 << (k & 31);
  return out;
}

export const fullBits = (): Uint32Array => {
  const out = new Uint32Array(WORDS).fill(0xffffffff);
  const extra = WORDS * 32 - PERM_COUNT;
  if (extra) out[WORDS - 1] = 0xffffffff >>> extra;
  return out;
};

export function andBits(a: Uint32Array, b: Uint32Array): Uint32Array {
  const out = new Uint32Array(WORDS);
  for (let i = 0; i < WORDS; i++) out[i] = a[i] & b[i];
  return out;
}

export function countBits(a: Uint32Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) {
    let v = a[i];
    v = v - ((v >>> 1) & 0x55555555);
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    n += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  return n;
}

/** 集合の中の並び（多い時は先頭 limit 個） */
export function orderOfBits(a: Uint32Array, limit = 8): number[][] {
  const { perm } = perms();
  const out: number[][] = [];
  for (let i = 0; i < WORDS && out.length < limit; i++) {
    if (!a[i]) continue;
    for (let b = 0; b < 32 && out.length < limit; b++) {
      if (!(a[i] & (1 << b))) continue;
      const k = i * 32 + b;
      if (k >= PERM_COUNT) break;
      out.push(Array.from(perm.subarray(k * N, k * N + N)));
    }
  }
  return out;
}

/** 正解の並びと矛盾しないヒントを全部 */
function trueClues(order: number[]): AClue[] {
  const out: AClue[] = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (i === j) continue;
    const a = order[i];
    const b = order[j];
    if (j === i + 1) out.push({ k: 'next', a, b });
    if (j === i + 2) out.push({ k: 'gap', a, b });
    if (j >= i + 2) out.push({ k: 'before', a, b });
  }
  for (let i = 0; i < N; i++) {
    out.push({ k: 'pos', a: order[i], p: i });
    out.push({ k: 'half', a: order[i], first: i < 4 });
  }
  return out;
}

/** 種類の重み（直後・位置は強いので少なめ。答えを全部言うだけのヒントにしない） */
const KIND_W: Record<AClue['k'], number> = { before: 5, next: 2, gap: 2, half: 2, pos: 1 };

export interface APoint { id: number; clue: number | null; dud: number }
export interface APuzzle { order: number[]; clues: AClue[]; points: APoint[] }

export function genA(rng: Rng): APuzzle {
  const ap = PV.a;
  for (let tries = 0; tries < 400; tries++) {
    const order = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
    const pool = trueClues(order);
    // 重み付きの並べ替え
    const keyed = pool.map((c) => ({ c, key: -Math.log(rng.next() + 1e-9) / KIND_W[c.k] })).sort((x, y) => x.key - y.key).map((x) => x.c);
    let set = fullBits();
    let cnt = PERM_COUNT;
    const chosen: AClue[] = [];
    const kinds = { pos: 0, next: 0 } as Record<string, number>;
    for (const c of keyed) {
      if (chosen.length >= ap.validMax) break;
      if (c.k === 'pos' && kinds.pos >= ap.maxPos) continue;
      if (c.k === 'next' && kinds.next >= ap.maxNext) continue;
      if (chosen.some((x) => sameClue(x, c))) continue;
      const nx = andBits(set, clueBits(c));
      const nc = countBits(nx);
      if (nc >= cnt) continue;
      set = nx;
      cnt = nc;
      chosen.push(c);
      kinds[c.k] = (kinds[c.k] ?? 0) + 1;
      if (cnt === 1) break;
    }
    if (cnt !== 1) continue;
    // 1 つに決まるまでのヒントが少なすぎる時は作り直す（すぐ解ける回を作らない）
    if (chosen.length < ap.validMin - 2) continue;
    // 足りない分は、もう決まっている並びと矛盾しない「確かめ」のヒントで埋める（弱い種類から）
    for (const c of keyed) {
      if (chosen.length >= ap.validMin) break;
      if (c.k === 'pos' || chosen.some((x) => sameClue(x, c))) continue;
      chosen.push(c);
    }
    // どれか 1 枚を抜いても 1 つに決まってしまう枚数が多すぎないか（全部を探す意味を残す）：必要なヒントが 4 枚以上
    const need = chosen.filter((_, i) => countBits(chosen.filter((__, j) => j !== i).reduce((acc, x) => andBits(acc, clueBits(x)), fullBits())) > 1).length;
    if (need < 4) continue;
    const clues = rng.shuffle(chosen);
    const slots = rng.shuffle(Array.from({ length: ap.points }, (_, i) => i));
    const points: APoint[] = Array.from({ length: ap.points }, (_, i) => ({ id: i, clue: null, dud: 0 }));
    clues.forEach((_, ci) => { points[slots[ci]].clue = ci; });
    let d = 0;
    for (const p of points) if (p.clue === null) p.dud = d++;
    return { order, clues, points };
  }
  throw new Error('quest: A を作れませんでした');
}

function sameClue(a: AClue, b: AClue): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 並びが 1 つに決まるか（検証用） */
export function aSolutions(clues: AClue[]): number {
  return countBits(clues.reduce((acc, c) => andBits(acc, clueBits(c)), fullBits()));
}

// ---------------- B ----------------

export const B_RULES = ['inc', 'dec', 'div', 'mul', 'odd', 'even', 'near', 'far', 'big'] as const;
export type BRule = (typeof B_RULES)[number];
/** 床の色（2026-12-04 に 4 色 → 3 色。黄は使わない） */
export const B_COLORS = ['red', 'blue', 'green'] as const;
export type BColor = (typeof B_COLORS)[number];

/** 直前のマスの数字 p から、数字 n のマスへ進めるか */
export function ruleOk(r: BRule, p: number, n: number): boolean {
  switch (r) {
    case 'inc': return n > p;
    case 'dec': return n < p;
    case 'div': return p % n === 0;
    case 'mul': return n % p === 0;
    case 'odd': return (p + n) % 2 === 1;
    case 'even': return (p + n) % 2 === 0;
    case 'near': return Math.abs(p - n) <= 2;
    case 'far': return Math.abs(p - n) >= 3;
    case 'big': return p + n >= 10;
  }
}

export interface BCell { c: number; n: number }
export interface BPuzzle {
  cols: number;
  rows: number;
  /** cells[y * cols + x] */
  cells: BCell[];
  /** 色（B_COLORS の番号）ごとの法則 */
  rules: BRule[];
  /** 端末に出す法則の候補（毎回同じ 4 つ・同じ並び。本物 3 ＋外れ 1。正解の印は付けない） */
  cands: BRule[];
  startNum: number;
  /** 入口のマスは (startCol, rows) ＝床の下の 1 段。最初の 1 歩は (startCol, rows-1) へ */
  startCol: number;
  goalCol: number;
  /** 人ごとの必須マス（cells の番号。いまは 1 つ。人と重なってもよい） */
  req: Record<string, number[]>;
  /** 人ごとの最短の歩数（検証の記録） */
  dist: Record<string, number>;
}

/** 隣（上下左右）の床の番号 */
export function bNeighbors(b: Pick<BPuzzle, 'cols' | 'rows'>, i: number): number[] {
  const x = i % b.cols;
  const y = Math.floor(i / b.cols);
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < b.cols - 1) out.push(i + 1);
  if (y > 0) out.push(i - b.cols);
  if (y < b.rows - 1) out.push(i + b.cols);
  return out;
}

export const bEntry = (b: Pick<BPuzzle, 'cols' | 'rows' | 'startCol'>) => (b.rows - 1) * b.cols + b.startCol;
export const bExit = (b: Pick<BPuzzle, 'cols' | 'rows' | 'goalCol'>) => (b.rows - 1) * b.cols + b.goalCol;
/** 必須マスの数と、全部通った時の印（ビット） */
export const B_REQ = AP.b.required;
export const B_FULL = (1 << B_REQ) - 1;
/** マス i が必須マスの何番目か（ビット。必須でなければ 0） */
export const bMaskOf = (req: number[], i: number) => req.reduce((m, r, k) => (r === i ? m | (1 << k) : m), 0);

/** u（-1 は入口）から v へ進めるか */
export function bMoveOk(b: Pick<BPuzzle, 'cells' | 'rules' | 'startNum'>, u: number, v: number): boolean {
  const p = u < 0 ? b.startNum : b.cells[u].n;
  const cell = b.cells[v];
  return ruleOk(b.rules[cell.c], p, cell.n);
}

/** 入口から、必須マスを全部通って出口から出るまでの最短の歩数（入れない時は -1） */
export function bShortest(b: BPuzzle, req: number[]): number {
  const total = b.cells.length;
  const entry = bEntry(b);
  const exit = bExit(b);
  if (!bMoveOk(b, -1, entry)) return -1;
  const maskOf = (i: number) => bMaskOf(req, i);
  const W = 1 << req.length;
  const seen = new Int16Array(total * W).fill(-1);
  const q: number[] = [];
  const full = W - 1;
  const s0 = entry * W + maskOf(entry);
  seen[s0] = 1;
  q.push(s0);
  while (q.length) {
    const s = q.shift()!;
    const i = Math.floor(s / W);
    const m = s % W;
    if (i === exit && m === full) return seen[s] + 1;
    for (const v of bNeighbors(b, i)) {
      if (!bMoveOk(b, i, v)) continue;
      const ns = v * W + (m | maskOf(v));
      if (seen[ns] >= 0) continue;
      seen[ns] = seen[s] + 1;
      q.push(ns);
    }
  }
  return -1;
}

/**
 * 候補の全部が「進める」と言う 1 歩だけで、入口 → 必須マス → 出口まで行けてしまうか（法則を確かめなくても解ける回を作らない）
 */
export function bConsensusPath(b: BPuzzle, req: number[]): boolean {
  const safe = (u: number, v: number) => { const p = u < 0 ? b.startNum : b.cells[u].n; return b.cands.every((r) => ruleOk(r, p, b.cells[v].n)); };
  const entry = bEntry(b);
  if (!safe(-1, entry)) return false;
  const maskOf = (i: number) => bMaskOf(req, i);
  const W = 1 << req.length;
  const seen = new Set<number>([entry * W + maskOf(entry)]);
  const q = [entry * W + maskOf(entry)];
  while (q.length) {
    const st = q.shift()!;
    const i = Math.floor(st / W);
    const m = st % W;
    if (i === bExit(b) && m === W - 1) return true;
    for (const v of bNeighbors(b, i)) {
      if (!safe(i, v)) continue;
      const ns = v * W + (m | maskOf(v));
      if (!seen.has(ns)) { seen.add(ns); q.push(ns); }
    }
  }
  return false;
}

/** 候補の法則どうしを、床の上の実際の 1 歩で見分けられるか（色 c のマスへ入る 1 歩で、r と q の判定が分かれる所がある） */
export function bDistinguishable(b: BPuzzle, c: number, q: BRule): boolean {
  const r = b.rules[c];
  for (let v = 0; v < b.cells.length; v++) {
    if (b.cells[v].c !== c) continue;
    const from = bNeighbors(b, v);
    if (v === bEntry(b)) from.push(-1);
    for (const u of from) {
      const p = u < 0 ? b.startNum : b.cells[u].n;
      if (ruleOk(r, p, b.cells[v].n) !== ruleOk(q, p, b.cells[v].n)) return true;
    }
  }
  return false;
}

/** v から行ける床（入口 -1 は含めない） */
function bReach(b: BPuzzle, from: number, back = false): Set<number> {
  const total = b.cells.length;
  const seen = new Set<number>([from]);
  const q = [from];
  while (q.length) {
    const i = q.shift()!;
    for (const v of bNeighbors(b, i)) {
      if (seen.has(v)) continue;
      if (back ? !bMoveOk(b, v, i) : !bMoveOk(b, i, v)) continue;
      seen.add(v);
      q.push(v);
    }
  }
  return seen.size > total ? seen : seen;
}

/** 入口から入れて、出口へ抜けられ、中で自由に行き来できる床の集まり（強連結成分）。入口のマスを含む物 */
export function bCore(b: BPuzzle): Set<number> {
  if (!bMoveOk(b, -1, bEntry(b))) return new Set();
  const e = bEntry(b);
  const f = bReach(b, e);
  const g = bReach(b, e, true);
  const core = new Set([...f].filter((x) => g.has(x)));
  return core.has(bExit(b)) ? core : new Set();
}

/** いちばん大きい強連結成分の大きさと、入口・出口のマスを含むか（Tarjan） */
function bBiggestScc(b: BPuzzle): { size: number; hasEntry: boolean; hasExit: boolean } {
  const n = b.cells.length;
  const idx = new Int16Array(n).fill(-1);
  const low = new Int16Array(n);
  const on = new Uint8Array(n);
  const st: number[] = [];
  let k = 0;
  let best = { size: 0, hasEntry: false, hasExit: false };
  const e = bEntry(b);
  const x = bExit(b);
  const visit = (v: number) => {
    idx[v] = low[v] = k++;
    st.push(v);
    on[v] = 1;
    for (const w of bNeighbors(b, v)) {
      if (!bMoveOk(b, v, w)) continue;
      if (idx[w] < 0) { visit(w); low[v] = Math.min(low[v], low[w]); }
      else if (on[w]) low[v] = Math.min(low[v], idx[w]);
    }
    if (low[v] === idx[v]) {
      let size = 0;
      let he = false;
      let hx = false;
      for (;;) {
        const w = st.pop()!;
        on[w] = 0;
        size++;
        if (w === e) he = true;
        if (w === x) hx = true;
        if (w === v) break;
      }
      const sc = size + (he ? 8 : 0) + (hx ? 8 : 0);
      if (sc > best.size + (best.hasEntry ? 8 : 0) + (best.hasExit ? 8 : 0)) best = { size, hasEntry: he, hasExit: hx };
    }
  };
  for (let v = 0; v < n; v++) if (idx[v] < 0) visit(v);
  return best;
}

function edgeRate(b: BPuzzle): number {
  let ok = 0;
  let all = 0;
  for (let i = 0; i < b.cells.length; i++) for (const v of bNeighbors(b, i)) { all++; if (bMoveOk(b, i, v)) ok++; }
  return ok / all;
}

export const B_DIAG = { core: 0, rate: 0, dist: 0, upper: 0, pairs: 0, ok: 0 };
export function genB(rng: Rng, players: string[]): BPuzzle {
  const bc = AP.b;
  const pv = PV.b;
  const cols = bc.cols;
  const rows = bc.rows;
  const total = cols * rows;
  for (let tries = 0; tries < 400; tries++) {
    // 法則は毎回同じ候補（pool、並びも同じ）から色の数だけ。外れの候補も毎回同じ並びで端末に出す
    const pool = pv.pool as BRule[];
    const rules = rng.shuffle([...pool]).slice(0, bc.colors);
    const colorDeck = rng.shuffle(Array.from({ length: total }, (_, i) => i % bc.colors));
    const cells: BCell[] = colorDeck.map((c) => ({ c, n: rng.int(bc.numMin, bc.numMax) }));
    const b: BPuzzle = { cols, rows, cells, rules, cands: [], startNum: rng.int(bc.numMin, bc.numMax), startCol: 1, goalCol: cols - 2, req: {}, dist: {} };
    // 床の数字と色を少しずつ入れ替えて、入口から入って自由に行き来できる広さ（強連結）を育てる。
    // 1 歩の通れる割合は 4〜6 割に保つ（気まぐれに歩くと半分ほど失敗する）
    const score = () => {
      const r = edgeRate(b);
      const { size, hasEntry, hasExit } = bBiggestScc(b);
      return size + (hasEntry ? 8 : 0) + (hasExit ? 8 : 0) + (bMoveOk(b, -1, bEntry(b)) ? 6 : 0) - (r < 0.4 ? (0.4 - r) * 200 : r > 0.62 ? (r - 0.62) * 200 : 0);
    };
    let cur = score();
    for (let it = 0; it < 2500; it++) {
      if (it % 50 === 0 && bCore(b).size >= pv.coreMin) break;
      const i = rng.int(0, total - 1);
      const swap = rng.chance(0.25);
      const j = rng.int(0, total - 1);
      const before = { n: cells[i].n, ci: cells[i].c, cj: cells[j].c, s: b.startNum };
      if (swap) { const tc = cells[i].c; cells[i].c = cells[j].c; cells[j].c = tc; }
      else if (rng.chance(0.05)) b.startNum = rng.int(bc.numMin, bc.numMax);
      else cells[i].n = rng.int(bc.numMin, bc.numMax);
      const next = score();
      if (next >= cur || rng.chance(0.01)) cur = next;
      else { cells[i].n = before.n; cells[i].c = before.ci; cells[j].c = before.cj; b.startNum = before.s; }
    }
    const core = bCore(b);
    if (core.size < pv.coreMin) { B_DIAG.core++; continue; }
    const rate = edgeRate(b);
    if (rate < 0.38 || rate > 0.64) { B_DIAG.rate++; continue; }
    // 候補：毎回同じ並び。どの色の本物も、ほかの候補と床の上で見分けられること
    const cands = [...pool];
    if (!rules.every((_, c) => cands.every((q) => q === rules[c] || bDistinguishable(b, c, q)))) { B_DIAG.dist++; continue; }
    b.cands = cands;
    // 必須マス：下の 1 段を除く、自由に行き来できる床から。最短の歩数が pathMin〜pathMax で、
    // 法則を確かめなくても通れる道が無いマス。全員の歩数の差は 3 以内。人数よりマスが少なければ人と重なってよい
    const upper = [...core].filter((i) => Math.floor(i / cols) <= rows - 2);
    const sets: { pair: number[]; d: number }[] = [];
    if (B_REQ === 1) for (const i of upper) sets.push({ pair: [i], d: 0 });
    else for (let t2 = 0; t2 < 60; t2++) { const pick = rng.shuffle([...upper]).slice(0, B_REQ); if (pick.length === B_REQ) sets.push({ pair: pick, d: 0 }); }
    const ok = sets
      .filter((x) => !(pv.consensusFree && bConsensusPath(b, x.pair)))
      .map((x) => ({ ...x, d: bShortest(b, x.pair) }))
      .filter((x) => x.d >= pv.pathMin && x.d <= pv.pathMax)
      .sort((x, y) => x.d - y.d);
    const need = pv.uniqueRequired ? players.length : Math.min(players.length, 4);
    let win: typeof ok = [];
    for (let k = 0; k < ok.length; k++) {
      const w = ok.filter((x) => x.d >= ok[k].d && x.d - ok[k].d <= 3);
      if (w.length > win.length) win = w;
    }
    if (win.length < need) { B_DIAG.pairs++; continue; }
    // 人ごとに配る（同じマスばかりにならないよう、マスを順に回す）
    const deck = rng.shuffle([...win]);
    rng.shuffle([...players]).forEach((p, i) => { const x = deck[i % deck.length]; b.req[p] = [...x.pair]; b.dist[p] = x.d; });
    B_DIAG.ok++;
    return b;
  }
  throw new Error('quest: B を作れませんでした');
}

// ---------------- C ----------------

export const C_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

export interface CPuzzle {
  weights: number[];
  /** 人ごとの指定重量 */
  target: Record<string, number>;
  /** 人ごとの、答えになるおもりの組の数（検証の記録） */
  sols: Record<string, number>;
}

/** 指定重量を作る未知のおもりの組（ビット）をすべて */
export function cSubsets(weights: number[], target: number): number[] {
  const out: number[] = [];
  for (let m = 1; m < 1 << weights.length; m++) {
    let s = 0;
    for (let i = 0; i < weights.length; i++) if (m & (1 << i)) s += weights[i];
    if (s === target) out.push(m);
  }
  return out;
}

const popcount = (m: number) => { let n = 0; while (m) { n += m & 1; m >>= 1; } return n; };

/** 基準おもり（両方の皿に置ける）で k グラムと比べられるか（左右の差として作れるか） */
export function refMakes(refs: number[], k: number): boolean {
  const rec = (i: number, d: number): boolean => (i === refs.length ? d === k : rec(i + 1, d) || rec(i + 1, d + refs[i]) || rec(i + 1, d - refs[i]));
  return rec(0, 0);
}

export function genC(rng: Rng, players: string[]): CPuzzle {
  const pv = PV.c;
  for (let tries = 0; tries < 2000; tries++) {
    const range = Array.from({ length: pv.weightMax - pv.weightMin + 1 }, (_, i) => pv.weightMin + i);
    const weights = rng.shuffle(range).slice(0, AP.c.unknown);
    const options: { t: number; n: number }[] = [];
    for (let t = pv.targetMin; t <= pv.targetMax; t++) {
      const subs = cSubsets(weights, t);
      // 答えの組が 1〜maxSolutions 個、どの組も minSubsetSize 個以上のおもり
      if (subs.length >= 1 && subs.length <= pv.maxSolutions && subs.every((m) => popcount(m) >= pv.minSubsetSize)) options.push({ t, n: subs.length });
    }
    if (options.length < players.length) continue;
    const picked = rng.shuffle(options).slice(0, players.length);
    const target: Record<string, number> = {};
    const sols: Record<string, number> = {};
    players.forEach((p, i) => { target[p] = picked[i].t; sols[p] = picked[i].n; });
    return { weights, target, sols };
  }
  throw new Error('quest: C を作れませんでした');
}

// ---------------- まとめ ----------------

export interface QuestPuzzle { version: number; seed: number; a: APuzzle; b: BPuzzle; c: CPuzzle }

/** 前の周回と同じ問題を避けるための印 */
export const questSig = (q: QuestPuzzle) => `${q.a.order.join('')}|${q.b.rules.join(',')}|${[...q.c.weights].sort((x, y) => x - y).join(',')}`;

export function genQuest(seed: number, players: string[], past: string[] = []): QuestPuzzle {
  for (let i = 0; i < 20; i++) {
    const rng = Rng.derive(seed + i, 'quest');
    const q: QuestPuzzle = { version: GEN_VERSION, seed: seed + i, a: genA(rng), b: genB(rng, players), c: genC(rng, players) };
    const sig = questSig(q).split('|');
    // 前の周回と、A の順・B の法則の割り当て・C の重さのどれかが同じなら作り直す
    if (past.some((p) => p.split('|').some((x, k) => x === sig[k]))) continue;
    return q;
  }
  const rng = Rng.derive(seed, 'quest:last');
  return { version: GEN_VERSION, seed, a: genA(rng), b: genB(rng, players), c: genC(rng, players) };
}

/** 生成した問題の検証（自動テストと、ゲームの中の念のための確認） */
export function validateQuest(q: QuestPuzzle, players: string[]): string[] {
  const errs: string[] = [];
  const ap = PV.a;
  // A
  if (aSolutions(q.a.clues) !== 1) errs.push('A: 並びが 1 つに決まらない');
  if (!q.a.clues.every((c) => clueHolds(c, q.a.order))) errs.push('A: 正解と矛盾するヒント');
  if (q.a.clues.length < ap.validMin || q.a.clues.length > ap.validMax) errs.push(`A: ヒントの数 ${q.a.clues.length}`);
  if (q.a.points.length !== ap.points || q.a.points.filter((p) => p.clue !== null).length !== q.a.clues.length) errs.push('A: 探索点');
  // B
  const b = q.b;
  for (const p of players) {
    const r = b.req[p];
    if (!r || r.length !== B_REQ || new Set(r).size !== r.length) { errs.push(`B: ${p} の必須マス`); continue; }
    if (bShortest(b, r) < 0) errs.push(`B: ${p} がゴールできない`);
  }
  const allReq = players.flatMap((p) => b.req[p] ?? []);
  if (PV.b.uniqueRequired && new Set(allReq).size !== allReq.length) errs.push('B: 必須マスが重なる');
  if (b.rules.length !== AP.b.colors || new Set(b.rules).size !== b.rules.length) errs.push('B: 法則の数');
  if (PV.b.consensusFree) for (const p of players) if (b.req[p] && bConsensusPath(b, b.req[p])) errs.push(`B: ${p} は法則を確かめずに解ける`);
  if (!b.rules.every((r) => b.cands.includes(r)) || b.cands.length !== PV.b.candidates) errs.push('B: 候補');
  if (!b.rules.every((_, c) => b.cands.every((x) => x === b.rules[c] || bDistinguishable(b, c, x)))) errs.push('B: 見分けられない法則');
  // C
  if (new Set(q.c.weights).size !== q.c.weights.length) errs.push('C: 同じ重さ');
  for (const p of players) if (!cSubsets(q.c.weights, q.c.target[p]).length) errs.push(`C: ${p} の指定重量が作れない`);
  for (let k = PV.c.weightMin; k <= PV.c.weightMax; k++) if (!refMakes(PV.c.refs, k)) errs.push(`C: 基準で ${k}g と比べられない`);
  return errs;
}
