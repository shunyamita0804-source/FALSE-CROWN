/**
 * 決勝の競技「ヒット&ブロー」（docs/fin.md）。
 * 0〜9 から違う 4 つの数字で秘密の番号を作り、毎回 2 人同時に相手の番号を予想する。返すのはヒット（数字も場所も合う）とブロー（数字だけ合う）の個数だけ。
 * 先に 4 ヒットで 1 本。同じ回に 2 人とも当てたら、その回の回答時間が短い方の 1 本（2026-12-24 本人。時間まで同じ時だけ番号を作り直す）。先に 2 本で勝ち。
 * NPC は、自分の予想と返ってきた個数だけで考える（相手の番号は view に無い）。
 */
import DATA from '../data/fin.json';
import type { Rng } from '../core/rng';
import { t } from '../i18n/i18n';
import { diffOf, foe, rngFrom, type FinSub, type Side } from './fin_util';
import { skill, type AiCtx } from './types';

const P = DATA.provisional.hb, N = DATA.npc.hb;
export const HB_DIGITS = DATA.approved.digits;
export const HB_SETS = P.sets;

export interface HbHit { h: number; b: number }
/** 1 回ぶん。g[p] は p の予想、r[p] はその結果（相手の番号に対して） */
export interface HbRow { g: [number[], number[]]; r: [HbHit, HbHit]; /** 2 人の回答時間（ミリ秒） */ ms?: [number, number] }
export interface HbPast { secret: [number[], number[]]; winner: Side | null; rounds: number }
export type HbMove = { t: 'secret'; d: number[] } | { t: 'guess'; d: number[]; /** 予想を始めてから出すまで（ミリ秒）。無ければ時間いっぱい */ ms?: number } | { t: 'next' };

export interface HbState {
  phase: 'set' | 'guess' | 'reveal' | 'setend' | 'over';
  live: boolean; serial: number; rng: { s: number };
  sets: [number, number]; no: number;
  secret: [number[] | null, number[] | null];
  guess: [number[] | null, number[] | null];
  /** この回にもう出した人の回答時間 */ ms?: [number, number];
  log: HbRow[]; past: HbPast[]; win: Side | null;
}
export interface HbView extends Omit<HbState, 'secret' | 'guess' | 'rng' | 'ms'> {
  me: Side | null;
  secret: number[] | null; guess: number[] | null;
  /** もう出したか（中身は見えない） */
  sent: [boolean, boolean];
  /** 1 本が決まった後だけ、2 人の番号を見せる */
  open: [number[], number[]] | null;
}

export const hbValid = (d: unknown): d is number[] => Array.isArray(d) && d.length === HB_DIGITS && d.every((x) => Number.isInteger(x) && x >= 0 && x <= 9) && new Set(d).size === HB_DIGITS;
export function hbJudge(secret: number[], g: number[]): HbHit {
  let h = 0, b = 0;
  g.forEach((x, i) => { if (secret[i] === x) h++; else if (secret.includes(x)) b++; });
  return { h, b };
}
const ALL: number[][] = (() => {
  const out: number[][] = [];
  const walk = (a: number[]) => { if (a.length === HB_DIGITS) { out.push(a); return; } for (let x = 0; x < 10; x++) if (!a.includes(x)) walk([...a, x]); };
  walk([]);
  return out;
})();
const same = (a: HbHit, b: HbHit) => a.h === b.h && a.b === b.b;
export function hbCandidates(rows: { g: number[]; r: HbHit }[]): number[][] {
  return ALL.filter((c) => rows.every((x) => same(hbJudge(c, x.g), x.r)));
}

const FULL = P.guessSec * 1000;
/** 2 人とも当てた回：回答時間の短い方。同じなら決まらない */
export const hbFaster = (r: HbRow): Side | null => (!r.ms || r.ms[0] === r.ms[1] ? null : r.ms[0] < r.ms[1] ? 0 : 1);

function startSet(s: HbState): void { s.phase = 'set'; s.no = s.sets[0] + s.sets[1] + 1; s.secret = [null, null]; s.guess = [null, null]; s.log = []; s.serial++; }
function next(s: HbState): void {
  s.serial++;
  if (s.phase === 'reveal') {
    const last = s.log[s.log.length - 1], hit: [boolean, boolean] = [last.r[0].h === HB_DIGITS, last.r[1].h === HB_DIGITS];
    if (!hit[0] && !hit[1]) { s.phase = 'guess'; s.guess = [null, null]; return; }
    const w = hit[0] && hit[1] ? hbFaster(last) : hit[0] ? 0 : 1;
    if (w !== null) s.sets[w]++;
    s.past.push({ secret: [s.secret[0]!, s.secret[1]!], winner: w, rounds: s.log.length });
    s.phase = 'setend';
    if (!s.live) next(s);
    return;
  }
  const w = s.sets.findIndex((x) => x >= HB_SETS);
  if (w >= 0) { s.phase = 'over'; s.win = w as Side; } else startSet(s);
}

export const FIN_HB: FinSub<HbState, HbMove, HbView> = {
  init(rng, live) {
    const s: HbState = { phase: 'set', live, serial: 0, rng: { s: rng.int(1, 2 ** 31) }, sets: [0, 0], no: 0, secret: [null, null], guess: [null, null], log: [], past: [], win: null };
    startSet(s);
    return s;
  },
  pending(s) {
    if (s.phase === 'over') return [];
    if (s.phase === 'reveal' || s.phase === 'setend') return [0];
    const a = s.phase === 'set' ? s.secret : s.guess;
    return ([0, 1] as Side[]).filter((p) => !a[p]);
  },
  time: (s) => (s.phase === 'set' ? P.setSec * 1000 : s.phase === 'guess' ? P.guessSec * 1000 : undefined),
  key: (s) => `hb${s.serial}`,
  label: (s) => t(s.phase === 'set' ? 'fin.hb.st.set' : 'fin.hb.st.guess', { n: s.no, k: s.log.length + (s.phase === 'guess' ? 1 : 0) }),
  validate(s, p, m) {
    if (!FIN_HB.pending(s).includes(p)) return false;
    if (m?.t === 'next') return s.phase === 'reveal' || s.phase === 'setend';
    return m?.t === (s.phase === 'set' ? 'secret' : 'guess') && (s.phase === 'set' || s.phase === 'guess') && hbValid(m.d) && (m.t !== 'guess' || m.ms === undefined || (Number.isFinite(m.ms) && m.ms >= 0));
  },
  fallback(s, p) {
    if (s.phase === 'reveal' || s.phase === 'setend') return { t: 'next' };
    if (s.phase === 'set') return { t: 'secret', d: [...rngFrom(s).pick(ALL)] };
    // 時間切れ：まだ試していない番号を、小さい順の始めから
    return { t: 'guess', d: [...(ALL.find((c) => !s.log.some((x) => x.g[p].join() === c.join())) ?? ALL[0])] };
  },
  submit(s, p, m) {
    if (m.t === 'next') { next(s); return; }
    if (m.t === 'secret') {
      s.secret[p] = [...m.d];
      if (s.secret[0] && s.secret[1]) { s.phase = 'guess'; s.serial++; }
      return;
    }
    s.guess[p] = [...m.d];
    (s.ms ??= [FULL, FULL])[p] = Math.min(FULL, Math.round(m.ms ?? FULL));
    if (!s.guess[0] || !s.guess[1]) return;
    s.log.push({ g: [s.guess[0], s.guess[1]], r: [hbJudge(s.secret[1]!, s.guess[0]), hbJudge(s.secret[0]!, s.guess[1])], ms: [...s.ms] });
    s.ms = undefined;
    s.phase = 'reveal'; s.serial++;
    if (!s.live) next(s);
  },
  view(s, p) {
    const { secret, guess, rng: _r, ms: _ms, ...pub } = s;
    const a = s.phase === 'set' ? secret : guess;
    return structuredClone({ ...pub, me: p, secret: p === null ? null : secret[p], guess: p === null ? null : guess[p], sent: [!!a[0], !!a[1]] as [boolean, boolean], open: s.phase === 'setend' || s.phase === 'over' ? s.past[s.past.length - 1].secret : null });
  },
  ai(v, ctx) {
    if (v.phase === 'reveal' || v.phase === 'setend') return { t: 'next' };
    if (v.phase === 'set') return { t: 'secret', d: [...ctx.rng.pick(ALL)] };
    return { t: 'guess', d: hbGuess(v.log.map((x) => ({ g: x.g[v.me!], r: x.r[v.me!] })), ctx), ms: hbTime(v.log.length, ctx) };
  },
  winner: (s) => s.win,
};

/** 予想を出すまでの時間：難易度と論理力で決まる。相手の様子は見ない（主人公が先に出しても、この時間は変えない） */
function hbTime(done: number, ctx: AiCtx): number {
  const T = N.time, sec = T.base[diffOf(ctx)] * (T.slow - skill(ctx.stats.logic) * T.skill) * (done ? 1 : T.first) * Math.max(0.4, 1 + ctx.rng.gauss(0, T.spread));
  return Math.round(Math.max(T.min, Math.min(P.guessSec - 2, sec)) * 1000);
}

/** 論理力が低いほど、前の結果を 1 つ見落とした予想を出す。高い人は、残りを一番よく分ける予想を選ぶ */
function hbGuess(rows: { g: number[]; r: HbHit }[], ctx: AiCtx): number[] {
  const rng: Rng = ctx.rng, d = diffOf(ctx), k = skill(ctx.stats.logic);
  const slip = (N.slip + (1 - k) * N.slipSkill) * N.slipBy[d] + N.slipAdd[d];
  const cand = hbCandidates(rows), tried = new Set(rows.map((x) => x.g.join()));
  // 見落とすのは前の方の結果だけ。直前の結果と、「1つも無い」「4つとも合っている」のようにはっきりした結果は忘れない
  const faint = rows.flatMap((x, i) => (i < rows.length - 1 && x.r.h + x.r.b > 0 && x.r.h + x.r.b < HB_DIGITS ? [i] : []));
  if (faint.length && rng.chance(slip)) {
    const drop = rng.pick(faint), loose = hbCandidates(rows.filter((_, i) => i !== drop)).filter((c) => !tried.has(c.join()));
    if (loose.length) return [...rng.pick(loose)];
  }
  if (cand.length <= 2 || rows.length === 0 || ctx.stats.logic < N.sharpFrom - (d === 'hard' ? 4 : 0) || d === 'easy') return [...rng.pick(cand)];
  const pool = cand.length > N.sample ? Array.from({ length: N.sample }, () => rng.pick(cand)) : cand;
  let best = pool[0], bv = Infinity;
  for (const g of pool.slice(0, 24)) {
    const n: Record<string, number> = {};
    for (const c of pool) { const r = hbJudge(c, g), key = `${r.h}${r.b}`; n[key] = (n[key] ?? 0) + 1; }
    const e = Object.values(n).reduce((a, b) => a + b * b, 0);
    if (e < bv) { bv = e; best = g; }
  }
  return [...best];
}
export const hbFoeRows = (v: HbView, p: Side) => v.log.map((x) => ({ g: x.g[foe(p)], r: x.r[foe(p)] }));
