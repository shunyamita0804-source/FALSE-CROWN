/**
 * アセンブルの順位決定テスト（DAY1 試作。docs/day1_proto.md）
 * M01 ピース・アセンブルのパズル（matches/poly.ts）を使う個人戦。チーム・相談・ピースの消費（ヒント）は無い。
 * 3 ラウンド、全員が同じ問題を同時に始める。説明の間は計らず、操作できるようになってから計る。
 * 時間は 0.1 秒単位の整数で数え、表示・得点・順位のすべてに同じ値を使う（丸めで順位が見えなくならないように）。
 * 得点はこのテストの中だけのもの。本戦の得点・ピースには足さない。最終順位は大会中の同点時の優先順位になる。
 */
import type { CharId } from '../data/characters';
import type { Rng } from '../core/rng';
import PROTO from '../data/day1_proto.json';
import { coverage, freeCount, generate, solve, STAGE_SPECS, type Placement, type Puzzle } from './poly';
import { skill, type AiCtx, type MatchEngine } from './types';
import { t } from '../i18n/i18n';
import { noiseFactor } from '../data/abilities';
import { ASM_LEVEL } from '../data/difficulty';

export const ASM = PROTO.assembly;
export const ASM_ROUNDS = ASM.rounds.length;
/** ラウンドの制限時間（0.1 秒単位） */
export const limitTenths = (round: number) => ASM.rounds[Math.min(round, ASM_ROUNDS - 1)].limitSec * 10;

export type AsmMove = { t: 'ready' } | { t: 'solve'; placed: Placement[]; tenths: number };

export interface AsmResult {
  complete: boolean;
  covered: number;
  free: number;
  /** かかった時間（0.1 秒単位）。未完成は制限時間 */
  tenths: number;
  score: number;
}

/** 一つ上の人との順位を分けた決め手 */
export type AsmBy = 'score' | 'count' | 'time' | 'round' | 'lottery';

export interface AsmRow {
  id: CharId;
  rank: number;
  total: number;
  count: number;
  /** 完成したラウンドの時間の合計（0.1 秒単位） */
  time: number;
  /** 一つ上の人との点差（1 位は 0） */
  gap: number;
  /** 一つ上の人と何で分かれたか（1 位は null） */
  by: AsmBy | null;
}

export interface AsmState {
  players: CharId[];
  round: number;
  phase: 'brief' | 'solve' | 'result' | 'done';
  puzzles: Puzzle[];
  current: Record<string, { placed: Placement[]; tenths: number } | undefined>;
  results: Record<string, AsmResult[]>;
  ready: Record<string, boolean>;
  /** 最後の手段の抽選順（テストの始めに決め、画面にも出す。セーブに残るので、やり直しても変わらない） */
  lottery: CharId[];
}

export interface AsmView {
  self: CharId | 'spectator';
  players: CharId[];
  round: number;
  rounds: number;
  phase: AsmState['phase'];
  puzzle: Puzzle;
  limitTenths: number;
  submitted: boolean;
  /** 確定したラウンドの結果（全員分。公開情報） */
  results: Record<string, AsmResult[]>;
  rows: AsmRow[];
  ready: Record<string, boolean>;
  lottery: CharId[];
}

export function scoreOf(puzzle: Puzzle, placed: Placement[], tenths: number, round: number): AsmResult {
  const cov = Math.max(0, coverage(puzzle, placed));
  const free = freeCount(puzzle);
  const lim = limitTenths(round);
  const tt = Math.max(0, Math.min(lim, Math.floor(tenths)));
  const complete = cov === free;
  return {
    complete,
    covered: cov,
    free,
    tenths: complete ? tt : lim,
    score: complete ? ASM.completeBase + (lim - tt) * ASM.perTenthLeft : Math.floor((ASM.partialMax * cov) / free),
  };
}

/**
 * テスト内の順位：合計点 → 完成した問題数 → 完成までの合計時間（短い方） → 後のラウンドの得点（第 3 → 第 2 → 第 1）
 * → 最後の手段として、始めに公開した抽選順。必ず全員の順番が 1 つに決まる。
 */
export function standings(s: Pick<AsmState, 'players' | 'results' | 'lottery'>): AsmRow[] {
  const stat = (p: CharId) => {
    const r = s.results[p] ?? [];
    return {
      total: r.reduce((n, x) => n + x.score, 0),
      count: r.filter((x) => x.complete).length,
      time: r.reduce((n, x) => n + (x.complete ? x.tenths : 0), 0),
      rounds: r.map((x) => x.score),
      lot: s.lottery.indexOf(p),
    };
  };
  const st = new Map(s.players.map((p) => [p, stat(p)]));
  const by = (a: CharId, b: CharId): { d: number; by: AsmBy } => {
    const x = st.get(a)!;
    const y = st.get(b)!;
    if (x.total !== y.total) return { d: y.total - x.total, by: 'score' };
    if (x.count !== y.count) return { d: y.count - x.count, by: 'count' };
    if (x.time !== y.time) return { d: x.time - y.time, by: 'time' };
    for (let i = Math.max(x.rounds.length, y.rounds.length) - 1; i >= 0; i--) {
      const d = (y.rounds[i] ?? 0) - (x.rounds[i] ?? 0);
      if (d) return { d, by: 'round' };
    }
    return { d: x.lot - y.lot, by: 'lottery' };
  };
  const order = [...s.players].sort((a, b) => by(a, b).d);
  return order.map((id, i) => {
    const x = st.get(id)!;
    const up = i ? order[i - 1] : null;
    return { id, rank: i + 1, total: x.total, count: x.count, time: x.time, gap: up ? st.get(up)!.total - x.total : 0, by: up ? by(up, id).by : null };
  });
}

function resolveRound(s: AsmState): void {
  const puzzle = s.puzzles[s.round];
  for (const p of s.players) {
    const c = s.current[p] ?? { placed: [], tenths: limitTenths(s.round) };
    s.results[p].push(scoreOf(puzzle, c.placed, c.tenths, s.round));
  }
  s.current = {};
  s.phase = s.round >= ASM_ROUNDS - 1 ? 'done' : 'result';
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
}

/**
 * CPU：見えている盤面とピースだけで解く（解は見ない）。論理で探索の速さ、観察で置き間違いの少なさが変わる。
 * 所要時間は計算時間ではなく、能力から決めた所要時間に毎回のぶれを足したもの。順位は固定しない。
 */
function asmAi(v: AsmView, ctx: AiCtx): AsmMove {
  if (v.phase !== 'solve') return { t: 'ready' };
  const logic = skill(ctx.stats.logic);
  const obs = skill(ctx.stats.observation);
  const lim = v.limitTenths / 10;
  const pieces = v.puzzle.pieces.length;
  // 探索にかかる時間は、試す手の数の平方根に比例するとみなす（人は総当たりをしない。形の見当で大きく絞る）
  let k = 0.9 / ((0.55 + logic * 0.9) / Math.max(0.6, ctx.noise * 0.55 + 0.45));
  const read = 4 + (1 - logic) * 3.5;
  const perPiece = 2.2 + (1 - logic) * 1.0 + (1 - obs) * 0.6;
  // 置き間違えて戻す手間（観察が低いほど起きやすい）
  const slip = ctx.rng.chance(0.12 + (1 - obs) * 0.2) ? ctx.rng.int(30, 150) / 10 : 0;
  const jitter = Math.max(0.6, 1 + ctx.rng.gauss(0, 0.25));
  // 難易度で全体の速さを変える（2026-11-29 本人の指摘：みんな速い、やさしいでも難しい）。やさしい 約 2.0 倍、ふつう 約 1.4 倍、むずかしい 約 1.2 倍の時間
  // 難易度だけの分（能力の分は上の k と、論理・観察の項で効く。ぶれの倍率を割り戻す）
  const slow = (0.8 + 0.62 * (ctx.noise / noiseFactor('asm', ctx.stats))) * ASM_LEVEL[ctx.level ?? 'normal'].slow;
  const fixed = (read + pieces * perPiece + slip) * slow;
  k *= slow;
  const budget = Math.max(1, Math.min(400_000, Math.floor(Math.pow(Math.max(0, lim - fixed) * jitter / k, 2))));
  const r = solve(v.puzzle, budget, ctx.rng);
  if (r.solved) {
    const sec = fixed + (k * Math.sqrt(r.nodes)) / jitter;
    const tenths = Math.round(Math.max(60, sec * 10));
    if (tenths < v.limitTenths) return { t: 'solve', placed: r.placed, tenths };
  }
  return { t: 'solve', placed: r.best, tenths: v.limitTenths };
}

export const ASM_ENGINE: MatchEngine<AsmState, AsmMove, AsmView> = {
  id: 'asm',
  get name() { return t('eng.asm.name'); },
  kind: 'main',
  minPlayers: 2,
  maxPlayers: 12,
  get summary() { return t('eng.asm.summary'); },
  get rules() {
    return t('eng.asm.rules', { rounds: ASM_ROUNDS, limits: ASM.rounds.map((r) => `${r.limitSec}`).join(t('eng.listSep')), base: ASM.completeBase, per: ASM.perTenthLeft, part: ASM.partialMax }).split('\n');
  },
  init(players, rng: Rng) {
    const gens = ASM.rounds.map((r) => generate(rng, STAGE_SPECS[r.spec]));
    return {
      players: [...players],
      round: 0,
      phase: 'brief',
      puzzles: gens.map((g) => g.puzzle),
      current: {},
      results: Object.fromEntries(players.map((p) => [p, []])),
      ready: Object.fromEntries(players.map((p) => [p, false])),
      lottery: rng.shuffle([...players]),
    };
  },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'solve') return s.players.filter((p) => !s.current[p]);
    return s.players.filter((p) => !s.ready[p]);
  },
  stage(s) {
    const n = t('asm.roundN', { n: s.round + 1, max: ASM_ROUNDS });
    if (s.phase === 'done') return { label: t('asm.final') };
    if (s.phase === 'brief') return { label: t('eng.asm.stBrief', { n }) };
    if (s.phase === 'result') return { label: t('eng.asm.stResult', { n }) };
    return { label: n, time: limitTenths(s.round) * 100 };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (s.phase !== 'solve') return m.t === 'ready' && !s.ready[p];
    if (m.t !== 'solve' || s.current[p]) return false;
    if (typeof m.tenths !== 'number' || !Number.isFinite(m.tenths) || m.tenths < 0) return false;
    return coverage(s.puzzles[s.round], m.placed) >= 0;
  },
  defaultMove(s) {
    return s.phase === 'solve' ? { t: 'solve', placed: [], tenths: limitTenths(s.round) } : { t: 'ready' };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`asm: illegal move ${JSON.stringify(m).slice(0, 80)}`);
    if (m.t === 'ready') {
      s.ready[p] = true;
      if (!s.players.every((x) => s.ready[x])) return;
      if (s.phase === 'result') s.round += 1;
      s.phase = 'solve';
      return;
    }
    if (m.t !== 'solve') return;
    s.current[p] = { placed: m.placed.map((x) => ({ piece: x.piece, rot: ((x.rot % 4) + 4) % 4, x: x.x, y: x.y })), tenths: Math.min(limitTenths(s.round), Math.floor(m.tenths)) };
    if (s.players.every((x) => s.current[x])) resolveRound(s);
  },
  view(s, p) {
    const idx = Math.min(s.round, ASM_ROUNDS - 1);
    return {
      self: p,
      players: s.players,
      round: s.round,
      rounds: ASM_ROUNDS,
      phase: s.phase,
      puzzle: s.puzzles[idx],
      limitTenths: limitTenths(idx),
      submitted: p !== 'spectator' && !!s.current[p],
      results: Object.fromEntries(s.players.map((x) => [x, s.results[x].map((r) => ({ ...r }))])),
      rows: standings(s),
      ready: { ...s.ready },
      lottery: [...s.lottery],
    };
  },
  ai: asmAi,
  done(s) {
    return s.phase === 'done';
  },
  scores(s) {
    return Object.fromEntries(standings(s).map((r) => [r.id, r.total]));
  },
  ranking(s) {
    // テストの中で必ず 1 人ずつに決まる（共通決定戦は使わない）
    return standings(s).map((r) => [r.id]);
  },
};
