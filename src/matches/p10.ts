/**
 * P10 最後の一手（v11、2 人、5×5 の盤面）
 * 左右の端の列に、駒を 4 個ずつ置く（左右対称。真ん中の段は空ける）。手番に、駒 1 個を縦か横へ 1 マス動かす。
 * 隣に敵の駒があり、その先のマスが空いていれば、飛び越えて取れる（3 点）。飛び越しは 1 手に 1 回。取れる時でも、普通に動いてよい。
 * 巡（2 人が 1 手ずつ）の終わりに、中央の 5 マス（十字）にいる駒 1 個につき 1 点。
 * 1 ゲームは 20 巡、またはどちらかの駒が無くなるまで。先手と後手を入れ替えて 2 ゲーム行い、合計点で決める。
 * 同点は、2 ゲームの終了時に残った駒の合計、それでも同じなら共通決定戦。1 手 15 秒。パスは、動かせる手が無い時と時間切れの時だけ。
 * 5 巡ごとに 20 秒の休憩。補助はない。
 *
 * 休憩の会話（全競技共通の札、2 枚）：
 * - 伝える「次の 5 巡、中央を取りに行く／中央には行かない」。本当でもはったりでも言える。信じた相手は、行くと聞けば中央を譲り気味に、
 *   行かないと聞けば中央を取りに来る。5 巡の後に、中央にいた駒の数で答え合わせ（違えば、信じた相手からの信頼が下がる）。
 * - 組む「［回数］巡は取り合わない」。乗った相手と、その巡のあいだ駒を取らない。取ったら破った。守るかどうかは本人次第。
 */
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { catchLie, mannerDelta, noteManner, noteTj, settleTalkJudge, type Manner, type TjHolder } from '../core/talkjudge';
import { wordWeight } from './talkcore';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';

export const N = 5;
export const ROUNDS = 20;
export const GAMES = 2;
export const CAP_PTS = 3;
export const CENTER_PTS = 1;
export const MOVE_MS = 15_000;
export const BREAK_MS = 20_000;
/** 伝える札の効く巡の数（次の休憩まで） */
export const TELL_SPAN = 5;
/** 取り合わない約束の巡の数の候補 */
export const TRUCE_SPANS = [2, 3, 5];
/** 信じた話で、CPU の中央への寄り方を何倍にするか（行くと聞いた・行かないと聞いた） */
export const TALK_W = { yield: 0.75, press: 1.15, /** 「行かない」と本心で言った人 */ hold: 0.6, /** 相手も取らないと信じる信頼 */ truce: 60 };
/** 答え合わせ：中央にいた駒の 1 巡あたりの平均が、CENTER_SAID 未満なら「行く」は外れ、HOLD_SAID 以上（居座った）なら「行かない」は外れ */
export const CENTER_SAID = 0.6;
export const HOLD_SAID = 1.0;

const at = (x: number, y: number) => y * N + x;
const xy = (c: number): [number, number] => [c % N, Math.floor(c / N)];
/** 中央の 5 マス（十字） */
export const CENTERS = [at(2, 2), at(1, 2), at(3, 2), at(2, 1), at(2, 3)];
const IS_CENTER = Array.from({ length: N * N }, (_, c) => CENTERS.includes(c));
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export interface Piece { seat: number; pos: number }
/** 最初の配置：席 0 は左端、席 1 は右端 */
export const startPieces = (): Piece[] => [0, 1, 3, 4].flatMap((y) => [{ seat: 0, pos: at(0, y) }, { seat: 1, pos: at(N - 1, y) }]);

export interface Step { from: number; to: number; cap?: number }

/** その席の動かせる手（1 マス動く、または敵を飛び越えて取る） */
export function stepsOf(pieces: Piece[], seat: number): Step[] {
  const occ = new Map(pieces.map((p) => [p.pos, p.seat]));
  const out: Step[] = [];
  for (const p of pieces) {
    if (p.seat !== seat) continue;
    const [x, y] = xy(p.pos);
    for (const [dx, dy] of DIRS) {
      const a = x + dx;
      const b = y + dy;
      if (a < 0 || b < 0 || a >= N || b >= N) continue;
      const o = occ.get(at(a, b));
      if (o === undefined) { out.push({ from: p.pos, to: at(a, b) }); continue; }
      if (o === seat) continue;
      const a2 = a + dx;
      const b2 = b + dy;
      if (a2 < 0 || b2 < 0 || a2 >= N || b2 >= N || occ.has(at(a2, b2))) continue;
      out.push({ from: p.pos, to: at(a2, b2), cap: at(a, b) });
    }
  }
  return out;
}

export const applyStep = (pieces: Piece[], seat: number, s: Step): Piece[] =>
  pieces.filter((p) => p.pos !== s.cap).map((p) => (p.pos === s.from && p.seat === seat ? { seat, pos: s.to } : p));

export const centerCount = (pieces: Piece[], seat: number) => pieces.reduce((n, p) => n + (p.seat === seat && IS_CENTER[p.pos] ? 1 : 0), 0);

export type P10Claim = 'center' | 'hold';
export type P10Move =
  | { t: 'move'; from: number; to: number } | { t: 'pass' } | { t: 'ready' }
  /** 伝える：次の 5 巡、中央へ行く／行かない（sincere=false ははったり） */
  | { t: 'tell'; to: CharId; claim: P10Claim; sincere?: boolean }
  /** 組む：n 巡は取り合わない */
  | { t: 'pact'; to: CharId; n: number; will?: boolean; manner?: Manner }
  | { t: 'reply'; id: number; yes: boolean; will?: boolean; caught?: boolean };

/** 休憩で交わした話。game と start は、話が効き始める巡 */
export interface P10Word {
  id: number;
  game: number;
  start: number;
  kind: 'tell' | 'pact';
  from: CharId;
  to: CharId;
  claim?: P10Claim;
  n?: number;
  reply: 'yes' | 'no' | null;
  /** 本心（言った人・乗った人ごと） */
  will?: Partial<Record<CharId, boolean>>;
  /** tell：はったり（聞いた人の AI は catchLie を通してだけ見る。主人公の画面には出さない） */
  lie?: boolean;
  manner?: Manner;
  /** 答え合わせ：言ったことと違った（tell） */
  wrong?: boolean;
  /** 答え合わせ：守ったか（pact） */
  kept?: Partial<Record<CharId, boolean>>;
}
export interface P10Log { game: number; round: number; seat: number; kind: 'move' | 'pass' | 'score'; from?: number; to?: number; cap?: number; gain?: number[]; pieces: Piece[]; points: number[] }

export interface P10State extends TjHolder {
  players: CharId[];
  game: number;
  round: number;
  /** この巡の何手目か（0 は先手、1 は後手） */
  k: number;
  phase: 'play' | 'break' | 'done';
  pieces: Piece[];
  /** 合計点（席の順） */
  points: number[];
  /** ゲームごとの得点 */
  gamePts: number[][];
  /** 終わったゲームで残った駒の合計 */
  remain: number[];
  caps: number[];
  ready: Record<string, boolean>;
  log: P10Log[];
  stage: string;
  words?: P10Word[];
  /** この休憩で、自分から札を出したか */
  acted?: Record<string, boolean>;
  nextId?: number;
}

export interface P10View {
  self: CharId | 'spectator';
  me: number;
  players: CharId[];
  game: number;
  games: number;
  round: number;
  rounds: number;
  phase: P10State['phase'];
  toMove: CharId | null;
  /** このゲームの先手の席 */
  first: number;
  pieces: Piece[];
  points: number[];
  gamePts: number[][];
  caps: number[];
  ready: Record<string, boolean>;
  log: P10Log[];
  /** 点の入る中央のマス */
  centers: number[];
  endBonus: number;
  /** 最初の配置（手の再生に使う） */
  start: Piece[];
  /** 自分が関わる話（他人の本心は除く） */
  words: P10Word[];
  /** 返事を待っている、自分あての話 */
  inbox: P10Word[];
  acted: boolean;
}

/** ゲーム game の、巡の k 手目に動く席 */
export const seatAt = (game: number, k: number) => (game + k) % 2;

/** 話が効いている巡か */
const spanOf = (x: P10Word) => (x.kind === 'tell' ? TELL_SPAN : x.n ?? 0);
const live = (x: P10Word, game: number, round: number) => x.reply === 'yes' && x.game === game && round >= x.start && round < x.start + spanOf(x);
/** 今効いている、取り合わない約束 */
export function activeTruce(v: Pick<P10View, 'words' | 'game' | 'round'>): P10Word | undefined {
  return v.words.find((x) => x.kind === 'pact' && live(x, v.game, v.round));
}
/** 席 seat の人が、この約束の間に駒を取ったか（皆に見える記録で分かる） */
export function truceBrokenBy(v: Pick<P10View, 'log'>, x: P10Word, seat: number): boolean {
  return v.log.some((l) => l.game === x.game && l.seat === seat && l.cap !== undefined && l.round >= x.start && l.round < x.start + spanOf(x));
}
/** 相手の言ったことで、今効いている物（信じた物だけ） */
export function heardClaim(v: Pick<P10View, 'words' | 'game' | 'round' | 'self'>): P10Claim | undefined {
  return v.words.find((x) => x.kind === 'tell' && x.to === v.self && live(x, v.game, v.round))?.claim;
}
/** 自分の言ったことから決めた、この 5 巡の動き（はったりなら逆） */
function myPlan(v: P10View): P10Claim | undefined {
  const me = v.self as CharId;
  const x = v.words.find((w) => w.kind === 'tell' && w.from === me && w.game === v.game && v.round >= w.start && v.round < w.start + TELL_SPAN);
  if (!x?.claim) return undefined;
  return x.will?.[me] === false ? (x.claim === 'center' ? 'hold' : 'center') : x.claim;
}
const brokeWithMe = (v: P10View, q: CharId) => v.words.some((x) => x.kind === 'pact' && x.kept?.[q] === false);

/** 守るつもりか：道徳と忠誠の高い人ほど守る。点で負けている時は、破りたくなる */
function willKeep(v: P10View, ctx: AiCtx, partner: CharId): boolean {
  if (ctx.trueAllies?.includes(partner)) return true;
  const P = ctx.personality as AiCtx['personality'] & { scheming?: number };
  const behind = v.points[v.me] < v.points[1 - v.me];
  const keep = 0.4 + wordWeight(0.45, P) - (P.scheming ?? 40) / 400 - (behind ? 0.15 : 0);
  return ctx.rng.next() < Math.max(0.1, Math.min(0.97, keep));
}

/** 休憩の NPC：あての話に答える → 自分から 1 回だけ札を出す → 準備完了 */
function breakAi(v: P10View, ctx: AiCtx): P10Move {
  const me = v.self as CharId;
  const opp = v.players.find((p) => p !== me)!;
  const P = ctx.personality as AiCtx['personality'] & { scheming?: number; honesty?: number; initiative?: number; suspicion?: number };
  const lead = v.points[v.me] - v.points[1 - v.me];
  const inb = v.inbox[0];
  if (inb?.kind === 'pact') {
    if (brokeWithMe(v, inb.from)) return { t: 'reply', id: inb.id, yes: false };
    const rel = ctx.relation(inb.from);
    // 点で勝っている人ほど、取り合わない方が得
    const sc = 0.15 + lead * 0.03 + (rel.trust - 50) / 60 - rel.hostility / 80 + mannerDelta(ctx, inb.manner, inb.from, lead < 0 ? 0.5 : 0) + ctx.rng.gauss(0, 0.45);
    if (sc <= 0) return { t: 'reply', id: inb.id, yes: false };
    return { t: 'reply', id: inb.id, yes: true, will: willKeep(v, ctx, inb.from) };
  }
  if (inb?.kind === 'tell') {
    if (catchLie(ctx, inb.from, inb.lie)) return { t: 'reply', id: inb.id, yes: false, caught: true };
    const r = ctx.relation(inb.from);
    return { t: 'reply', id: inb.id, yes: !!ctx.trueAllies?.includes(inb.from) || ctx.rng.next() < 0.35 + (r.trust - 40) / 100 + (1 - (P.suspicion ?? 50) / 100) * 0.3 };
  }
  if (!v.acted && v.phase === 'break') {
    // 組む：点で勝っている時、取り合いを避けたい
    const asked = v.words.some((x) => x.kind === 'pact' && x.from === me && x.reply === 'no' && x.game === v.game);
    if (lead >= 3 && !asked && !brokeWithMe(v, opp) && ctx.rng.next() < 0.2 + lead * 0.04 + (P.initiative ?? 50) / 300) {
      const n = TRUCE_SPANS[Math.min(TRUCE_SPANS.length - 1, Math.floor(lead / 4))];
      return { t: 'pact', to: opp, n, will: willKeep(v, ctx, opp) };
    }
    // 伝える：正直な人は本当の動きを、腹黒い人ははったりを
    if (ctx.rng.next() < 0.3 + (P.initiative ?? 50) / 300) {
      // 今中央にいる駒が多いほど「行く」
      const mine = v.pieces.filter((p) => p.seat === v.me && v.centers.includes(p.pos)).length;
      const plan: P10Claim = ctx.rng.next() < 0.7 + mine * 0.15 ? 'center' : 'hold';
      const bluff = (P.scheming ?? 40) >= 55 && !ctx.trueAllies?.includes(opp) && ctx.rng.next() < 0.3 + ((P.scheming ?? 40) - 55) / 100;
      return { t: 'tell', to: opp, claim: bluff ? (plan === 'center' ? 'hold' : 'center') : plan, sincere: !bluff };
    }
  }
  return { t: 'ready' };
}

export interface P10Cfg {
  id: string;
  name: string;
  kind: 'prison' | 'hidden';
  rounds: number;
  games: number;
  centers: number[];
  start: () => Piece[];
  /** 終わった時に残っている駒 1 個の点 */
  endBonus: number;
  /** 何巡ごとに休憩を入れるか（0 は休憩なし） */
  breakEvery: number;
  /** CPU が近づきたいマス（省略時は盤の真ん中。点の入るマスが中央でない競技で使う） */
  aiTargets?: number[];
  summary: string;
  rules: string[];
}

/** 同じ駒の動きで、盤面の設定だけを変えた競技を作る（P10 最後の一手、H06 影の対戦者） */
export function makeP10(cfg: P10Cfg): MatchEngine<P10State, P10Move, P10View> {
  const isCenter = Array.from({ length: N * N }, (_, c) => cfg.centers.includes(c));
  const cc = (pieces: Piece[], seat: number) => pieces.reduce((n, p) => n + (p.seat === seat && isCenter[p.pos] ? 1 : 0), 0);

  // ---- CPU ----

  interface Sim { pieces: Piece[]; diff: number; round: number; k: number; game: number }
  /** 会話で変わる読み：席ごとの、駒を取らない巡の終わり（この巡より前は取らない）と、中央への寄り方の倍率 */
  interface Mod { noCap: [number, number]; cw: [number, number] }
  const NO_MOD: Mod = { noCap: [0, 0], cw: [1, 1] };
  let mod: Mod = NO_MOD;

  /** 席 0 から見た評価（得点の差、駒の数の差、中央に近い駒） */
  function evalSim(s: Sim): number {
    let v = s.diff;
    const left = cfg.rounds - s.round;
    for (const p of s.pieces) {
      const [x, y] = xy(p.pos);
      const d = cfg.aiTargets ? Math.min(...cfg.aiTargets.map((c) => { const [a, b] = xy(c); return Math.abs(x - a) + Math.abs(y - b); })) : Math.abs(x - 2) + Math.abs(y - 2);
      const w = 2.0 + (d <= 1 ? Math.min(left, 4) * 0.55 : d === 2 ? 0.35 : 0) * mod.cw[p.seat];
      v += p.seat === 0 ? w : -w;
    }
    return v;
  }

  function search(s: Sim, depth: number, alpha: number, beta: number): number {
    const n0 = s.pieces.reduce((n, p) => n + (p.seat === 0 ? 1 : 0), 0);
    if (s.round >= cfg.rounds || n0 === 0 || n0 === s.pieces.length) return s.diff + (n0 - (s.pieces.length - n0)) * (0.01 + cfg.endBonus);
    if (depth <= 0) return evalSim(s);
    const seat = seatAt(s.game, s.k);
    let steps = stepsOf(s.pieces, seat);
    if (s.round < mod.noCap[seat]) { const quiet = steps.filter((x) => x.cap === undefined); if (quiet.length) steps = quiet; }
    const next = (pieces: Piece[], gain: number): Sim => {
      let diff = s.diff + (seat === 0 ? gain : -gain);
      let round = s.round;
      let k = s.k + 1;
      // 中央の点は、会話で変わる寄り方の倍率を掛けて読む（譲るつもりの人は、中央の点を軽く見る）
      if (k >= 2) { k = 0; round += 1; diff += (cc(pieces, 0) * mod.cw[0] - cc(pieces, 1) * mod.cw[1]) * CENTER_PTS; }
      return {
  pieces, diff, round, k, game: s.game };
    };
    if (!steps.length) return search(next(s.pieces, 0), depth - 1, alpha, beta);
    // 取る手、中央へ入る手から先に読む
    steps.sort((a, b) => (b.cap !== undefined ? 2 : 0) + (isCenter[b.to] ? 1 : 0) - (a.cap !== undefined ? 2 : 0) - (isCenter[a.to] ? 1 : 0));
    if (seat === 0) {
      let best = -Infinity;
      for (const st of steps) {
        best = Math.max(best, search(next(applyStep(s.pieces, seat, st), st.cap !== undefined ? CAP_PTS : 0), depth - 1, alpha, beta));
        alpha = Math.max(alpha, best);
        if (alpha >= beta) break;
      }
      return best;
    }
    let best = Infinity;
    for (const st of steps) {
      best = Math.min(best, search(next(applyStep(s.pieces, seat, st), st.cap !== undefined ? CAP_PTS : 0), depth - 1, alpha, beta));
      beta = Math.min(beta, best);
      if (alpha >= beta) break;
    }
    return best;
  }

  /** CPU：相手の応手まで数手先を読む（読む深さは能力で変わる）。中央、取る手、取られない位置を評価する */
  function p10Ai(v: P10View, ctx: AiCtx): P10Move {
    if (v.phase === 'break') return breakAi(v, ctx);
    if (v.phase !== 'play') return { t: 'ready' };
    const seat = v.me;
    let steps = stepsOf(v.pieces, seat);
    if (!steps.length) return { t: 'pass' };
    // 会話の効き目：取り合わない約束（守るつもりなら取らない。相手を信じていれば、相手も取らない前提で読む）、聞いた話と自分の言った話
    const me = v.self as CharId;
    const opp = v.players[1 - seat];
    const m: Mod = { noCap: [0, 0], cw: [1, 1] };
    const tr = activeTruce(v);
    // 約束の途中で相手が先に取ったら、その約束はもう守らない
    if (tr && !truceBrokenBy(v, tr, 1 - seat)) {
      const end = tr.start + (tr.n ?? 0);
      if (tr.will?.[me] !== false) m.noCap[seat] = end;
      if (ctx.trueAllies?.includes(opp) || ctx.relation(opp).trust >= TALK_W.truce) m.noCap[1 - seat] = end;
    }
    const heard = heardClaim(v);
    if (heard) m.cw[seat] *= heard === 'center' ? TALK_W.yield : TALK_W.press;
    const plan = myPlan(v);
    if (plan) m.cw[seat] *= plan === 'center' ? TALK_W.press : TALK_W.hold;
    if (m.noCap[seat] > v.round) { const quiet = steps.filter((x) => x.cap === undefined); if (quiet.length) steps = quiet; }
    mod = m;
    try { return pickStep(v, ctx, steps, seat); } finally { mod = NO_MOD; }
  }

  function pickStep(v: P10View, ctx: AiCtx, steps: Step[], seat: number): P10Move {
    const st = skill(ctx.stats.strategy);
    const lg = skill(ctx.stats.observation); // 副：盤面の脅威（観察）
    const depth = Math.max(1, Math.min(5, Math.round(1.6 + st * 2.2 + lg * 1.0 + ctx.rng.gauss(0, 0.4))));
    const sd = 0.2 + ctx.noise * 0.9 + (1 - st) * 0.9;
    const k = seatAt(v.game, 0) === seat ? 0 : 1;
    const sign = seat === 0 ? 1 : -1;
    let best = steps[0];
    let bestVal = -Infinity;
    for (const s of steps) {
      const pieces = applyStep(v.pieces, seat, s);
      let diff = (v.points[0] - v.points[1]) + sign * (s.cap !== undefined ? CAP_PTS : 0);
      let round = v.round;
      let kk = k + 1;
      if (kk >= 2) { kk = 0; round += 1; diff += (cc(pieces, 0) * mod.cw[0] - cc(pieces, 1) * mod.cw[1]) * CENTER_PTS; }
      const val = sign * search({ pieces, diff, round, k: kk, game: v.game }, depth - 1, -Infinity, Infinity) + ctx.rng.gauss(0, sd);
      if (val > bestVal) { bestVal = val; best = s; }
    }
    return { t: 'move', from: best.from, to: best.to };
  }

  /** 答え合わせ：効く巡の終わった話を、記録と比べる（upto より前の巡まで） */
  function settleTalk(s: P10State, game: number, upto: number): void {
    for (const x of s.words ?? []) {
      if (x.game !== game || x.reply === null) continue;
      const end = Math.min(upto, x.start + spanOf(x));
      if (x.kind === 'tell' && x.wrong === undefined) {
        const seat = s.players.indexOf(x.from);
        const rows = s.log.filter((l) => l.game === game && l.kind === 'score' && l.round >= x.start && l.round < end);
        if (!rows.length) continue;
        const avg = rows.reduce((a, l) => a + (l.gain?.[seat] ?? 0), 0) / rows.length / CENTER_PTS;
        x.wrong = x.claim === 'center' ? avg < CENTER_SAID : avg >= HOLD_SAID;
        // 皆に見える盤面で違いが分かった：信じた人からの信頼が下がる（見抜かれなかったはったりも）
        if (x.wrong && x.reply === 'yes') noteTj(s, { kind: 'caught', a: x.from, b: x.to });
      }
      if (x.kind === 'pact' && x.reply === 'yes' && !x.kept) {
        x.kept = {};
        for (const p of [x.from, x.to]) {
          const seat = s.players.indexOf(p);
          x.kept[p] = !s.log.some((l) => l.game === game && l.seat === seat && l.cap !== undefined && l.round >= x.start && l.round < end);
          noteTj(s, { kind: x.kept[p] ? 'kept' : 'broke', a: p, b: p === x.from ? x.to : x.from });
        }
      }
    }
  }

  function endGame(s: P10State): void {
    settleTalk(s, s.game, Infinity);
    for (const seat of [0, 1]) {
      const left = s.pieces.filter((p) => p.seat === seat).length;
      s.remain[seat] += left;
      // 終わった時に残っている駒の点（影の対戦者だけ）
      if (cfg.endBonus) { s.points[seat] += left * cfg.endBonus; s.gamePts[s.game][seat] += left * cfg.endBonus; }
    }
    if (s.game >= cfg.games - 1) { s.phase = 'done'; return; }
    s.game += 1;
    s.round = 0;
    s.k = 0;
    s.pieces = cfg.start();
    s.phase = 'break';
    s.ready = Object.fromEntries(s.players.map((x) => [x, false]));
    s.acted = {};
    s.stage = `g${s.game}-break`;
  }

  const inboxOf = (s: P10State, p: CharId) => (s.phase === 'break' ? (s.words ?? []).filter((x) => x.to === p && x.reply === null && x.game === s.game && x.start === s.round) : []);
  const maybeStart = (s: P10State) => {
    if (s.phase === 'break' && s.players.every((x) => s.ready[x] && !inboxOf(s, x).length)) { s.phase = 'play'; s.stage = `g${s.game}-${s.round}-0`; }
  };

    return {
    id: cfg.id,
    name: cfg.name,
    kind: cfg.kind,
    minPlayers: 2,
    maxPlayers: 2,
    summary: cfg.summary,
    rules: cfg.rules,
    init(players) {
      return {
        players: [...players], game: 0, round: 0, k: 0, phase: 'play', pieces: cfg.start(),
        points: [0, 0], gamePts: [[0, 0], [0, 0]], remain: [0, 0], caps: [0, 0],
        ready: Object.fromEntries(players.map((p) => [p, false])), log: [], stage: 'g0-0', words: [], acted: {}, nextId: 1,
      };
    },
    pending(s) {
      if (s.phase === 'done') return [];
      if (s.phase === 'break') {
        const inb = s.players.filter((p) => inboxOf(s, p).length);
        return inb.length ? inb : s.players.filter((p) => !s.ready[p]);
      }
      return [s.players[seatAt(s.game, s.k)]];
    },
    stage(s) {
      if (s.phase === 'done') return { label: '終了' };
      if (s.phase === 'break') return { label: s.round === 0 ? `休憩（次はゲーム ${s.game + 1}）` : `休憩（次は ${s.round + 1} 巡目）`, time: BREAK_MS, negotiation: true };
      return { label: cfg.games > 1 ? `ゲーム ${s.game + 1} / ${cfg.games}　${s.round + 1} 巡目 / ${cfg.rounds}` : `${s.round + 1} 巡目 / ${cfg.rounds}`, time: MOVE_MS };
    },
    validate(s, p, m) {
      if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
      if (s.phase === 'break') {
        if (m.t === 'ready') return !s.ready[p];
        if (m.t === 'reply') return inboxOf(s, p).some((x) => x.id === m.id);
        if (m.t !== 'tell' && m.t !== 'pact') return false;
        // 休憩ごとの札は、使える休憩（breakEvery のある競技）だけ。同じ札は 1 回の休憩で 1 回
        if (!cfg.breakEvery || s.ready[p] || m.to === p || !s.players.includes(m.to) || (m.to === 'hero' && s.ready.hero)) return false;
        if ((s.words ?? []).some((x) => x.game === s.game && x.start === s.round && x.kind === m.t && (x.from === p || (m.t === 'pact' && x.to === p)))) return false;
        if (m.t === 'tell') return m.claim === 'center' || m.claim === 'hold';
        return TRUCE_SPANS.includes(m.n);
      }
      const seat = seatAt(s.game, s.k);
      if (s.players[seat] !== p) return false;
      if (m.t === 'pass') return true;
      return m.t === 'move' && stepsOf(s.pieces, seat).some((x) => x.from === m.from && x.to === m.to);
    },
    defaultMove(s) {
      return s.phase === 'break' ? { t: 'ready' } : { t: 'pass' };
    },
    submit(s, p, m) {
      if (!this.validate(s, p, m)) throw new Error(`p10: illegal move ${JSON.stringify(m)}`);
      const words = (s.words ??= []);
      if (m.t === 'tell' || m.t === 'pact') {
        const x: P10Word = { id: (s.nextId = (s.nextId ?? 1) + 1) - 1, game: s.game, start: s.round, kind: m.t, from: p, to: m.to, reply: null };
        if (m.t === 'tell') { x.claim = m.claim; x.will = { [p]: m.sincere ?? true }; if (m.sincere === false) x.lie = true; if (m.to === 'hero') x.reply = 'yes'; }
        else { x.n = m.n; x.will = { [p]: m.will ?? true }; if (m.manner && m.manner !== 'equal') x.manner = m.manner; }
        words.push(x);
        (s.acted ??= {})[p] = true;
        return;
      }
      if (m.t === 'reply') {
        const x = words.find((y) => y.id === m.id)!;
        x.reply = m.yes ? 'yes' : 'no';
        if (x.kind === 'pact') { if (m.yes) (x.will ??= {})[p] = m.will ?? true; noteManner(s, x.manner, x.from, p, m.yes); }
        if (x.kind === 'tell' && m.caught && x.lie && !m.yes) noteTj(s, { kind: 'caught', a: x.from, b: p });
        maybeStart(s);
        return;
      }
      if (m.t === 'ready') {
        s.ready[p] = true;
        (s.acted ??= {})[p] = true;
        // 準備完了の主人公あての、返事の無い話は流れる
        if (p === 'hero') for (const x of inboxOf(s, p)) x.reply = 'no';
        maybeStart(s);
        return;
      }
      const seat = s.players.indexOf(p);
      const g = s.game;
      if (m.t === 'pass') s.log.push({ game: g, round: s.round, seat, kind: 'pass', pieces: s.pieces, points: [...s.points] });
      else {
        const st = stepsOf(s.pieces, seat).find((x) => x.from === m.from && x.to === m.to)!;
        s.pieces = applyStep(s.pieces, seat, st);
        if (st.cap !== undefined) { s.points[seat] += CAP_PTS; s.gamePts[g][seat] += CAP_PTS; s.caps[seat] += 1; }
        s.log.push({ game: g, round: s.round, seat, kind: 'move', from: st.from, to: st.to, cap: st.cap, pieces: s.pieces, points: [...s.points] });
      }
      s.k += 1;
      s.stage = `g${g}-${s.round}-${s.k}`;
      if (s.k < 2) {
        // 先手の手で相手の駒が無くなった時は、後手の手番を待たずに巡を終える
        if (s.pieces.some((x) => x.seat === 1 - seat)) return;
      }
      // 巡の終わり：中央の点
      const gain = [cc(s.pieces, 0) * CENTER_PTS, cc(s.pieces, 1) * CENTER_PTS];
      for (const i of [0, 1]) { s.points[i] += gain[i]; s.gamePts[g][i] += gain[i]; }
      s.log.push({ game: g, round: s.round, seat: -1, kind: 'score', gain, pieces: s.pieces, points: [...s.points] });
      s.round += 1;
      s.k = 0;
      s.stage = `g${g}-${s.round}-0`;
      const n0 = s.pieces.filter((x) => x.seat === 0).length;
      if (s.round >= cfg.rounds || n0 === 0 || n0 === s.pieces.length) { endGame(s); return; }
      if (cfg.breakEvery > 0 && s.round % cfg.breakEvery === 0) {
        settleTalk(s, g, s.round);
        s.phase = 'break';
        s.ready = Object.fromEntries(s.players.map((x) => [x, false]));
        s.acted = {};
        s.stage = `g${g}-${s.round}-break`;
      }
    },
    view(s, p) {
      return {
        self: p, me: p === 'spectator' ? -1 : s.players.indexOf(p), players: s.players, game: s.game, games: cfg.games, round: s.round, rounds: cfg.rounds, phase: s.phase,
        toMove: s.phase === 'play' ? s.players[seatAt(s.game, s.k)] : null, first: seatAt(s.game, 0),
        pieces: s.pieces, points: [...s.points], gamePts: s.gamePts.map((x) => [...x]), caps: [...s.caps], ready: { ...s.ready }, log: s.log,
        centers: cfg.centers, endBonus: cfg.endBonus, start: cfg.start(),
        // 自分が関わる話だけ。他人の本心と、主人公にははったりの印を見せない
        words: (s.words ?? []).filter((x) => x.from === p || x.to === p).map((x) => {
          const c: P10Word = { ...x, will: x.will && x.will[p as CharId] !== undefined ? { [p]: x.will[p as CharId] } : undefined };
          if (p === 'hero' && x.from !== 'hero') delete c.lie;
          return c;
        }),
        inbox: p === 'spectator' ? [] : inboxOf(s, p).map((x) => { const c = { ...x, will: undefined }; if (p === 'hero') delete c.lie; return c; }),
        acted: p !== 'spectator' && !!s.acted?.[p],
      };
    },
    ai: p10Ai,
    settle(game: GameState, s: P10State) { settleTalkJudge(game, s); },
    done(s) {
      return s.phase === 'done';
    },
    scores(s) {
      return Object.fromEntries(s.players.map((p, i) => [p, s.points[i]]));
    },
    ranking(s) {
      return sortGroups(s.players, (p) => s.points[s.players.indexOf(p)], (p) => s.remain[s.players.indexOf(p)]);
    },
  };
}

export const P10 = makeP10({
  id: 'p10', name: '最後の一手', kind: 'prison', rounds: ROUNDS, games: GAMES, centers: CENTERS, start: startPieces, endBonus: 0, breakEvery: 5,
  summary: '5×5 の盤面で駒を 1 マスずつ動かす。敵を飛び越えて取り、中央の十字に駒を置いて点を重ねる。',
  rules: [
    '5×5 の盤面です。左右の端の列に、駒を 4 個ずつ置いて始めます。',
    '手番に、駒 1 個を、縦か横へ 1 マス動かします。',
    `隣に敵の駒があり、その先のマスが空いていれば、飛び越えて取れます（${CAP_PTS} 点）。飛び越しは 1 手に 1 回です。取れる時でも、普通に動いて構いません。`,
    `巡（2 人が 1 手ずつ）の終わりに、中央の 5 マス（十字）にいる駒 1 個につき ${CENTER_PTS} 点が入ります。`,
    `1 ゲームは ${ROUNDS} 巡、またはどちらかの駒が無くなるまで。先手と後手を入れ替えて、2 ゲーム行います。`,
    '1 手 15 秒。パスは、動かせる手が無い時と、時間切れの時だけです。',
    '5 巡ごとに 20 秒の休憩があり、札で話せます。「次の 5 巡、中央を取りに行く／行かない」を伝える（はったりも可）か、「［回数］巡は取り合わない」と持ちかけます。守るかどうかは本人次第で、後で盤面と見比べられます。',
    'メダルで買える補助はありません。',
    '2 ゲームの合計点の低い人が脱落します。同点は、2 ゲームの終了時に残った駒の合計で決めます。それでも同じなら共通決定戦です。',
  ],
});

/**
 * H06 影の対戦者（奈落棟の裏ゲーム。第零牢で仮面の対戦者と 1 対 1）。
 * P10 と同じ駒の動き（1 マス、飛び越えて取る）のまま、盤面と目標を変える：
 * - 盤面：駒 3 個ずつの矢じりの形（端の 2 個と、1 列内側の真ん中の 1 個）
 * - 目標：点の入るマスは中央ではなく「合図のマス」（上の端と下の端の真ん中の 2 か所）。中央の取り合いではなく、上下へ散る勝負になる
 * - 生き残り：終わった時に残っている駒 1 個につき 2 点（取られない形を保つほど有利）
 * - 12 巡の 1 ゲーム。休憩なし
 */
export const h06Start = (): Piece[] => [
  { seat: 0, pos: at(0, 1) }, { seat: 0, pos: at(0, 3) }, { seat: 0, pos: at(1, 2) },
  { seat: 1, pos: at(N - 1, 1) }, { seat: 1, pos: at(N - 1, 3) }, { seat: 1, pos: at(N - 2, 2) },
];
/** 合図のマス（上の端の真ん中、下の端の真ん中） */
export const H06_SIGNALS = [at(2, 0), at(2, N - 1)];
export const H06_ROUNDS = 12;
export const H06_KEEP = 2;

export const H06 = makeP10({
  id: 'h06', name: '影の対戦者', kind: 'hidden', rounds: H06_ROUNDS, games: 1, centers: H06_SIGNALS, start: h06Start, endBonus: H06_KEEP, breakEvery: 0, aiTargets: H06_SIGNALS,
  summary: '仮面の対戦者との 5×5 の盤面の勝負。駒 3 個ずつ。上下の端の「合図のマス」を押さえ、駒を残す。',
  rules: [
    '5×5 の盤面です。駒 3 個ずつ、矢じりの形に並べて始めます。',
    '手番に、駒 1 個を、縦か横へ 1 マス動かします。',
    `隣に敵の駒があり、その先のマスが空いていれば、飛び越えて取れます（${CAP_PTS} 点）。飛び越しは 1 手に 1 回です。`,
    `巡（2 人が 1 手ずつ）の終わりに、上の端と下の端の真ん中にある「合図のマス」にいる駒 1 個につき ${CENTER_PTS} 点が入ります。`,
    `${H06_ROUNDS} 巡、またはどちらかの駒が無くなるまで。終わった時に残っている駒 1 個につき ${H06_KEEP} 点が入ります。`,
    '1 手 15 秒。パスは、動かせる手が無い時と、時間切れの時だけです。',
    '合計点の多い方が勝ち。同点の時は、もう一度勝負します。',
    'メダルで買える補助はありません。仮面の対戦者も、あなたと同じ決まりで動きます。',
  ],
});
