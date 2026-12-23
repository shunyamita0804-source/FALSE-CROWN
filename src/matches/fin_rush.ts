/**
 * 決勝の競技「直感の早解き勝負」（docs/fin.md）。同じ問題が 2 人に同時に出て、先に正解した方へ王冠が 1 目盛り動く。
 * 間違えると相手の側へ 1 目盛り。自分の端（5 目盛り）に着けば勝ち。25 問で決まらなければ、王冠が近い方の勝ち（真ん中ならもう 1 問）。
 * NPC の解く時間は、問題が出た時に一度だけ決める（王冠の位置では変えない）。
 */
import DATA from '../data/fin.json';
import { t } from '../i18n/i18n';
import { diffOf, foe, rngFrom, type FinSub, type Side } from './fin_util';
import { genPuzzle, RUSH_KINDS, rushMiss, rushRight, rushSolve, strokeOk, type Puzzle, type RushAnswer, type RushKind } from './fin_rush_puzzle';
import type { AiCtx } from './types';

const P = DATA.provisional.rush, N = DATA.npc.rush;
export const RUSH_RAIL = DATA.approved.rail, RUSH_MAX = P.maxQ, RUSH_SEC = P.solveSec;
/** ms はその答えを出すまでの時間（NPC は出した時に決まっている。画面はその時刻に出す） */
export type RushMove = { t: 'ans'; a: RushAnswer; ms: number } | { t: 'none' } | { t: 'next' };
export interface RushLast { who: Side | null; ok: boolean; a: RushAnswer | null; answer: RushAnswer; to: Side | null; ms: number }
export interface RushState {
  phase: 'ready' | 'solve' | 'show' | 'over';
  live: boolean; serial: number; rng: { s: number };
  /** 王冠の位置。−5 が左（0）の端、＋5 が右（1）の端 */
  pos: number; q: number; puzzle: Puzzle; sent: [RushMove | null, RushMove | null];
  last: RushLast | null; score: { ok: [number, number]; miss: [number, number] }; win: Side | null;
}
export interface RushView extends Omit<RushState, 'rng' | 'sent'> { me: Side | null }

export const rushLevel = (q: number) => (q <= 4 ? 0 : q <= 10 ? 1 : q <= 17 ? 2 : 3);
function deal(s: RushState, prev?: RushKind): void {
  const rng = rngFrom(s);
  s.q++; s.sent = [null, null]; s.last = null; s.serial++;
  s.puzzle = genPuzzle(rng.pick(RUSH_KINDS.filter((k) => k !== prev)), rng, rushLevel(s.q));
  s.phase = s.live ? 'ready' : 'solve';
}
function next(s: RushState): void {
  s.serial++;
  if (s.phase === 'ready') { s.phase = 'solve'; return; }
  const far = Math.abs(s.pos) >= RUSH_RAIL || (s.q >= RUSH_MAX && s.pos !== 0);
  if (far) { s.win = s.pos < 0 ? 0 : 1; s.phase = 'over'; } else deal(s, s.puzzle.kind);
}
/** 解いている途中のセーブから開き直した時：考える時間を足せないように、同じ番号の問題を出し直す */
export function rushRedeal(s: RushState): void {
  if (s.phase !== 'solve' && s.phase !== 'ready') return;
  s.q--; deal(s, s.puzzle.kind);
}
function settle(s: RushState, who: Side | null, m: RushMove | null): void {
  const answer = rushSolve(s.puzzle);
  if (who === null || m?.t !== 'ans') s.last = { who: null, ok: false, a: null, answer, to: null, ms: RUSH_SEC * 1000 };
  else {
    const ok = rushRight(s.puzzle, m.a), to = ok ? who : foe(who);
    s.pos += to ? 1 : -1;
    s.score[ok ? 'ok' : 'miss'][who]++;
    s.last = { who, ok, a: m.a, answer, to, ms: m.ms };
  }
  s.phase = 'show'; s.serial++;
  if (!s.live) next(s);
}

export const FIN_RUSH: FinSub<RushState, RushMove, RushView> = {
  init(rng, live) {
    const s: RushState = { phase: 'ready', live, serial: 0, rng: { s: rng.int(1, 2 ** 31) }, pos: 0, q: 0, puzzle: null as never, sent: [null, null], last: null, score: { ok: [0, 0], miss: [0, 0] }, win: null };
    deal(s);
    return s;
  },
  pending(s) {
    if (s.phase === 'over') return [];
    return s.phase === 'solve' ? ([0, 1] as Side[]).filter((p) => !s.sent[p]) : [0];
  },
  time: (s) => (s.phase === 'solve' ? RUSH_SEC * 1000 : undefined),
  key: (s) => `rush${s.serial}`,
  label: (s) => t('fin.rush.st', { n: s.q }),
  validate(s, p, m) {
    if (!m || !FIN_RUSH.pending(s).includes(p)) return false;
    if (m.t === 'next') return s.phase !== 'solve';
    if (s.phase !== 'solve') return false;
    if (m.t === 'none') return true;
    if (m.t !== 'ans' || !(m.ms >= 0)) return false;
    // 一筆は、全部通るまで答えにならない（間違いは無い）
    return s.puzzle.kind === 'stroke' ? Array.isArray(m.a) && strokeOk(s.puzzle, m.a) : Number.isInteger(m.a) && (m.a as number) >= 0 && (m.a as number) < 4;
  },
  fallback: (s) => (s.phase === 'solve' ? { t: 'none' } : { t: 'next' }),
  submit(s, p, m) {
    if (m.t === 'next') { next(s); return; }
    s.sent[p] = m;
    // 画面で遊ぶ時は、先に出した答えで決まる。主人公の時間切れは 2 人とも時間切れ
    if (s.live) { settle(s, m.t === 'ans' ? p : null, m); return; }
    const [a, b] = s.sent;
    if (!a || !b) return;
    const ms = (x: RushMove) => (x.t === 'ans' && x.ms < RUSH_SEC * 1000 ? x.ms : Infinity), w: Side = ms(a) <= ms(b) ? 0 : 1;
    settle(s, ms(s.sent[w]!) === Infinity ? null : w, s.sent[w]);
  },
  view(s, p) {
    const { rng: _r, sent: _s, ...pub } = s;
    return structuredClone({ ...pub, me: p });
  },
  ai(v, ctx) {
    return v.phase === 'solve' ? rushPlan(v.puzzle, v.q, ctx) : { t: 'next' };
  },
  winner: (s) => s.win,
};

/** その人が、この問題を何ミリ秒で解き、どう答えるか。積み木・かけらは観察力、一筆・歯車は論理力 */
export function rushPlan(p: Puzzle, q: number, ctx: AiCtx): RushMove {
  const d = diffOf(ctx), a = p.kind === 'blocks' || p.kind === 'shard' ? ctx.stats.observation : ctx.stats.logic;
  const sec = N.base[p.kind] * N.speed[d] * (1 - N.skill * (a - 7)) * (1 + N.grow * q) * Math.exp(ctx.rng.gauss(0, N.spread));
  const ms = Math.round(Math.max(2.2, sec) * 1000);
  const miss = p.kind !== 'stroke' && ctx.rng.chance(N.miss[d] + N.missSkill * (10 - a));
  return { t: 'ans', a: miss ? rushMiss(p, ctx.rng) : rushSolve(p), ms };
}
