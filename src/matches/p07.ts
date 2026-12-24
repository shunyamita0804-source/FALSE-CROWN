/**
 * P07 ブラック＆ホワイト（v11、3 人）
 * 半径 3 の六角盤（37 マス。真ん中の 1 マスは穴で、置けるのは 36 マス）。3 色の駒を 3 個ずつ、120 度回しても同じになる形に置いて始める。
 * 手番に空きマスへ駒を 1 個置く。置いた駒と自分の駒の間に、まっすぐ並んだ他の色の駒（色が混ざっていてもよい。空きマスがあると不可）があれば、すべて自分の色に返す。
 * 返せる場所がある時は、必ず返せる場所に置く。無い時は、自分の駒の隣の空きマスに置ける。それも無ければパス。
 * 12 巡。盤面が埋まるか、全員が続けてパスしたら終わる。順位は駒の数、同数は穴を囲む 6 マスにある自分の駒の数。
 * 先手は巡ごとに交代する。3 巡ごとに 30 秒の相談時間がある。メダルで買える補助はない。
 *
 * 相談の時間は、全競技共通の会話の札（docs/talk_cards.md、matches/talkcore.ts）で話す：
 *  - 聞く「誰を狙うつもり？」（ask）：相手は、狙う人を答える（嘘・言わないもある）。
 *  - 頼む・組む「2 人で［誰］を狙おう」（pact）：乗った 2 人は、対戦の終わりまで、狙う人の駒を優先して返し、相手の駒は返しにくい。
 *    序盤に返し合っても後で返されるだけなので、効くのは終盤（空きマス PACT_LATE 以下）。守るかどうかは本人次第（will）。
 *    終わった時に答え合わせ（終盤に、相手の駒を、狙う人の駒より多く返したら「破った」）。別の人の誘いに乗り換えると、前の約束は破る。
 *  - 破った人の誘いには、その対戦の間は乗らない。結果の一言は p07Reactions。
 */
import type { CharId } from '../data/characters';
import { DIRS, cellAt, hexGrid, ringOf, type HexGrid } from './hex';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';
import { pickReactions, wordWeight } from './talkcore';

export const RADIUS = 3;
export const ROUNDS = 12;
export const MOVE_MS = 30_000;
export const BREAK_MS = 30_000;
/** 約束が続く巡の数（対戦の終わりまで。盤面は 9 巡ほどで埋まる） */
export const PACT_ROUNDS = ROUNDS;
/** 約束を守る人の重み：狙う人の駒 1 個の上乗せ、相手の駒 1 個の差し引き */
export const PACT_AIM = 3;
export const PACT_SPARE = 3;
/** 狙う人に返させない重み（狙う人が返せる、自分と相手の駒 1 個につき） */
export const PACT_DENY = 1.2;
/** 約束が効き始める空きマスの数（これより少なくなるほど強く効き、6 以下で最大） */
export const PACT_LATE = 12;
export const G: HexGrid = hexGrid(RADIUS);
/** 真ん中の 1 マスは穴で、誰も置けない（空きマスが 27 になり、全員が同じ回数だけ置ける） */
export const HOLE = cellAt(G, 0, 0);
export const HOLE_V = -2;
export const isCenter = (c: number) => ringOf(G, c) === 1;
/** 角の 6 マス（どの方向からも挟まれないので、返されない） */
export const isCorner = (c: number) => { const [q, r] = G.cells[c]; return ringOf(G, c) === RADIUS && (q === 0 || r === 0 || q + r === 0); };

/** 最初の配置。3 人：中心の周りの 6 マスに A C B A C B、その外側に 1 個ずつ。2 人：中心の周りに交互 */
export function startBoard(n: number): number[] {
  const b = new Array<number>(G.cells.length).fill(-1);
  b[HOLE] = HOLE_V;
  if (n === 2) { DIRS.forEach(([q, r], i) => { b[cellAt(G, q, r)] = i % 2; }); return b; }
  const ring = [0, 2, 1, 0, 2, 1];
  DIRS.forEach(([q, r], i) => { b[cellAt(G, q, r)] = ring[i]; });
  [1, 3, 5].forEach((d, k) => { b[cellAt(G, DIRS[d][0] * 2, DIRS[d][1] * 2)] = k; });
  return b;
}

/** cell に seat の駒を置いた時に返る駒 */
export function flipsFor(board: number[], seat: number, cell: number): number[] {
  if (board[cell] !== -1) return [];
  const out: number[] = [];
  const [q0, r0] = G.cells[cell];
  for (const [dq, dr] of DIRS) {
    const run: number[] = [];
    let q = q0 + dq;
    let r = r0 + dr;
    for (;;) {
      const c = cellAt(G, q, r);
      if (c < 0 || board[c] < 0) break;
      if (board[c] === seat) { out.push(...run); break; }
      run.push(c);
      q += dq;
      r += dr;
    }
  }
  return out;
}

export interface Legal { kind: 'flip' | 'free' | 'pass'; cells: number[] }

/** 置ける場所：返せる場所があればそれだけ。無ければ自分の駒の隣の空きマス。それも無ければパス */
export function legalFor(board: number[], seat: number): Legal {
  const flip: number[] = [];
  const free: number[] = [];
  board.forEach((o, c) => {
    if (o !== -1) return;
    if (flipsFor(board, seat, c).length) flip.push(c);
    else if (G.adj[c].some((n) => board[n] === seat)) free.push(c);
  });
  if (flip.length) return { kind: 'flip', cells: flip };
  if (free.length) return { kind: 'free', cells: free };
  return { kind: 'pass', cells: [] };
}

export const countOf = (board: number[], seat: number) => board.filter((o) => o === seat).length;
export const centerOf = (board: number[], seat: number) => board.filter((o, c) => o === seat && isCenter(c)).length;

export type P07Move =
  | { t: 'put'; cell: number } | { t: 'pass' } | { t: 'ready' }
  /** 相談：2 人で target を狙おう */ | { t: 'pact'; to: CharId; target: CharId; will?: boolean }
  /** 相談：誘いへの返事（will は守るつもりか。NPC だけが使う） */ | { t: 'reply'; id: number; yes: boolean; will?: boolean }
  /** 相談：誰を狙うつもり？ */ | { t: 'ask'; to: CharId }
  /** 相談：聞かれた答え（target が null なら言わない） */ | { t: 'answer'; id: number; target: CharId | null; sincere?: boolean };
export interface P07Log { round: number; seat: number; cell: number | null; flipped: number[]; /** 返した駒の、元の色（flipped と同じ並び） */ was?: number[] }

/** 2 人で狙う約束 */
export interface P07Pact {
  id: number;
  /** 結んだ相談の巡（この巡から PACT_ROUNDS 巡のあいだ続く） */ round: number;
  from: CharId; to: CharId; target: CharId;
  reply: 'yes' | 'no' | null;
  /** 守るつもりか（本人にしか見えない） */ will: Record<string, boolean>;
  /** 答え合わせ：その間に返した駒の数（相手の駒・狙う人の駒） */ flips?: Record<string, { partner: number; target: number }>;
  /** 答え合わせ：守ったか */ kept?: Record<string, boolean>;
}
/** 誰を狙うつもり？ */
export interface P07Ask { id: number; round: number; from: CharId; to: CharId; answered: boolean; answer: CharId | null; /** 本心を答えたか（本人にしか見えない） */ sincere?: boolean; /** 答え合わせ：言った人より、もう 1 人の駒を多く返した */ wrong?: boolean }

export interface P07State {
  players: CharId[];
  board: number[];
  round: number;
  turn: number;
  phase: 'play' | 'break' | 'done';
  passes: number;
  ready: Record<string, boolean>;
  log: P07Log[];
  stage: string;
  pacts: P07Pact[];
  asks: P07Ask[];
  /** この相談で、自分から話を出し終えた NPC */ acted: Record<string, boolean>;
  nextId: number;
}

export interface P07View {
  self: CharId | 'spectator';
  players: CharId[];
  seat: number;
  board: number[];
  round: number;
  rounds: number;
  phase: P07State['phase'];
  order: CharId[];
  toMove: CharId | null;
  /** 手番の人が置ける場所 */
  legal: Legal;
  counts: Record<string, number>;
  centers: Record<string, number>;
  ready: Record<string, boolean>;
  log: P07Log[];
  /** 自分が関わる約束（相手の will は入れない） */
  pacts: (Omit<P07Pact, 'will'> & { myWill?: boolean })[];
  /** 自分が聞いた・聞かれた話 */
  asks: Omit<P07Ask, 'sincere'>[];
  /** 返事を待っている、自分あての話 */
  inbox: ({ kind: 'pact'; id: number; from: CharId; target: CharId } | { kind: 'ask'; id: number; from: CharId })[];
  /** この相談で自分から出した話（1 人に 1 回ずつ） */
  sent: { pact: CharId[]; ask: CharId[] };
  acted: boolean;
}

export const orderAt = (players: CharId[], round: number) => players.map((_, i) => players[(i + round) % players.length]);
const moverOf = (s: P07State) => orderAt(s.players, s.round)[s.turn];

const posValue = (c: number) => (isCorner(c) ? 2.6 : ringOf(G, c) === RADIUS ? 0.7 : isCenter(c) ? 0.5 : ringOf(G, c) === RADIUS - 1 ? -0.5 : 0);

/**
 * CPU：置ける場所をすべて試し、増える駒の数、場所の良さ（角は返されない、中央は同数の時に効く）、
 * 次の人に返される駒の数で選ぶ。読みの重さは能力で変わる。
 */
/** 今続いている約束（自分が関わり、成り立った物） */
export function activePact(v: Pick<P07View, 'pacts' | 'round' | 'phase'>): P07View['pacts'][number] | undefined {
  return [...v.pacts].reverse().find((x) => x.reply === 'yes' && x.kept === undefined && v.round < x.round + PACT_ROUNDS);
}
const partnerOf = (x: { from: CharId; to: CharId }, me: CharId) => (x.from === me ? x.to : x.from);
/** 約束を破ったことのある人（自分との約束で） */
const brokeWithMe = (v: P07View, q: CharId) => v.pacts.some((x) => x.kept?.[q] === false && (x.from === q || x.to === q));

/** 守るつもりか：道徳と忠誠の高い人ほど守る。相手が首位の時は、破りたくなる */
function willKeep(v: P07View, ctx: AiCtx, partner: CharId): boolean {
  if (ctx.trueAllies?.includes(partner)) return true;
  const P = ctx.personality as AiCtx['personality'] & { scheming?: number };
  const lead = Math.max(...v.players.map((p) => v.counts[p])) === v.counts[partner];
  const keep = 0.35 + wordWeight(0.45, P) - (P.scheming ?? 40) / 400 - (lead ? 0.2 : 0);
  return ctx.rng.next() < Math.max(0.1, Math.min(0.97, keep));
}

/** 相談の時間の NPC：あての話に答える → 自分から 1 回だけ話を出す → 準備完了 */
function breakAi(v: P07View, ctx: AiCtx): P07Move {
  const me = v.self as CharId;
  const P = ctx.personality as AiCtx['personality'] & { scheming?: number; honesty?: number; initiative?: number };
  const others = v.players.filter((p) => p !== me);
  const inb = v.inbox[0];
  if (inb?.kind === 'pact') {
    // 乗るか：狙う人が、誘ってきた人より多く持っているほど乗る。破られた相手には乗らない。もう別の約束があれば乗らない
    if (brokeWithMe(v, inb.from)) return { t: 'reply', id: inb.id, yes: false };
    // もう約束がある時：乗り換えるのは、前の約束を守る気の無い人・腹黒い人だけ（乗り換えると、前の約束は破ることになる）
    const cur = activePactNow(v);
    if (cur && !(cur.myWill === false || ((P.scheming ?? 40) >= 60 && ctx.rng.next() < 0.5))) return { t: 'reply', id: inb.id, yes: false };
    const gap = v.counts[inb.target] - v.counts[inb.from];
    const rel = ctx.relation(inb.from);
    const sc = 0.25 + gap * 0.3 + (rel.trust - 50) / 60 - rel.hostility / 80 + ctx.rng.gauss(0, 0.5);
    if (sc <= 0) return { t: 'reply', id: inb.id, yes: false };
    return { t: 'reply', id: inb.id, yes: true, will: willKeep(v, ctx, inb.from) };
  }
  if (inb?.kind === 'ask') {
    const pact = activePactNow(v);
    // 本心：約束があればその相手、無ければ駒の多い方
    const real = pact && pact.myWill !== false ? pact.target : [...others].sort((a, b) => v.counts[b] - v.counts[a])[0];
    const sincere = ctx.rng.next() < 0.45 + (P.honesty ?? 50) / 200;
    if (sincere) return { t: 'answer', id: inb.id, target: real, sincere: true };
    // 本心を言わない：腹黒い人は別の人の名前を言い、そうでない人は言葉を濁す
    if ((P.scheming ?? 40) >= 55) return { t: 'answer', id: inb.id, target: others.find((p) => p !== real) ?? null, sincere: false };
    return { t: 'answer', id: inb.id, target: null, sincere: false };
  }
  if (!v.acted && !activePactNow(v)) {
    // 自分から：首位でなければ、もう 1 人に「首位を狙おう」。首位なら、腹黒い人だけが 2 位を狙わせに行く
    const top = [...v.players].sort((a, b) => v.counts[b] - v.counts[a])[0];
    const target = top !== me ? top : [...others].sort((a, b) => v.counts[b] - v.counts[a])[0];
    const to = others.find((p) => p !== target);
    const want = top !== me ? 0.3 + (P.initiative ?? 50) / 200 : ((P.scheming ?? 40) - 40) / 120;
    if (to && !brokeWithMe(v, to) && ctx.rng.next() < want) return { t: 'pact', to, target, will: willKeep(v, ctx, to) };
    return { t: 'ready' }; // acted は submit で立つ
  }
  return { t: 'ready' };
}
const activePactNow = (v: P07View) => activePact(v);

function p07Ai(v: P07View, ctx: AiCtx): P07Move {
  if (v.phase !== 'play') return v.phase === 'break' ? breakAi(v, ctx) : { t: 'ready' };
  if (v.legal.kind === 'pass') return { t: 'pass' };
  const seat = v.seat;
  const n = v.players.length;
  const st = skill(ctx.stats.strategy);
  const lg = skill(ctx.stats.observation); // 副：反転される危険に気づく（観察）
  const order = v.order.map((p) => v.players.indexOf(p));
  // 先手は巡ごとに交代する：巡の最後の人の次は、次の巡の先手
  const at = order.indexOf(seat), next = at === n - 1 ? (v.round + 1) % n : order[(at + 1) % n];
  const sd = 0.4 + ctx.noise * 1.2 + (1 - st) * 1.5;
  let best = v.legal.cells[0];
  let bestVal = -Infinity;
  const pact = activePact(v);
  const tSeat = pact ? v.players.indexOf(pact.target) : -1;
  const pSeat = pact ? v.players.indexOf(partnerOf(pact, v.self as CharId)) : -1;
  const keeping = !!pact && pact.myWill !== false;
  // 序盤に駒を返し合っても後で返されるだけなので、約束は終盤（空きマスが少ない時）ほど強く効かせる
  const empty = v.board.filter((o) => o === -1).length;
  const late = Math.max(0, Math.min(1, (PACT_LATE - empty) / (PACT_LATE - 6)));
  for (const c of v.legal.cells) {
    const fl = flipsFor(v.board, seat, c);
    const b = [...v.board];
    b[c] = seat;
    for (const x of fl) b[x] = seat;
    let val = 1 + fl.length + posValue(c) * (0.5 + st);
    // 約束：守るつもりなら、狙う人の駒を優先して返し、相手の駒は返しにくい
    if (keeping) for (const x of fl) val += (v.board[x] === tSeat ? PACT_AIM : v.board[x] === pSeat ? -PACT_SPARE : 0) * late;
    // 次の人の一番痛い返し
    let worst = 0;
    for (const m of legalFor(b, next).cells) { const lost = flipsFor(b, next, m).filter((x) => b[x] === seat).length; if (lost > worst) worst = lost; }
    // 次の人が約束の相手なら、返される心配は小さい（相手も守ると見る）
    val -= worst * (0.25 + lg * 0.75) * (keeping && next === pSeat ? 1 - 0.7 * late : 1);
    // 約束：狙う人に返させない（自分と相手の駒を、狙う人が一番多く返せる手の分だけ引く）
    if (keeping && late > 0) {
      let tBest = 0;
      for (const m of legalFor(b, tSeat).cells) { const got = flipsFor(b, tSeat, m).filter((x) => b[x] === seat || b[x] === pSeat).length; if (got > tBest) tBest = got; }
      val -= tBest * PACT_DENY * late;
    }
    val += ctx.rng.gauss(0, sd);
    if (val > bestVal) { bestVal = val; best = c; }
  }
  return { t: 'put', cell: best };
}

/** 返事を待っている、p あての話 */
function inboxOf(s: P07State, p: CharId): P07View['inbox'] {
  if (s.phase !== 'break') return [];
  return [
    ...s.pacts.filter((x) => x.to === p && x.reply === null).map((x) => ({ kind: 'pact' as const, id: x.id, from: x.from, target: x.target })),
    ...s.asks.filter((x) => x.to === p && !x.answered).map((x) => ({ kind: 'ask' as const, id: x.id, from: x.from })),
  ];
}

/** 全員が準備完了で、返事待ちの話も無ければ、対戦を再開する */
function resumeIfReady(s: P07State): void {
  if (s.phase === 'break' && s.players.every((x) => s.ready[x] && !inboxOf(s, x).length)) { s.phase = 'play'; s.stage = `${s.round}-0`; }
}

/** 答え合わせ：続きの終わった約束と、聞いた答えを、実際に返した駒と比べる（force は対戦の終わり） */
function settleTalk(s: P07State, force: boolean): void {
  // 終盤（空きマスが PACT_LATE 以下になってから）に返した駒だけを数える。序盤は、約束があっても普通に打つ
  let empty = startBoard(s.players.length).filter((o) => o === -1).length;
  const lateAt = s.log.map((l) => { const e = empty; if (l.cell != null) empty--; return e <= PACT_LATE; });
  const took = (seat: number, from: number, r0: number, r1: number) => {
    let n = 0;
    s.log.forEach((l, i) => { if (l.seat === seat && l.round >= r0 && l.round < r1 && lateAt[i]) for (const w of l.was ?? []) if (w === from) n++; });
    return n;
  };
  const seatOf = (p: CharId) => s.players.indexOf(p);
  for (const x of s.pacts) {
    if (x.reply !== 'yes' || x.kept || !(force || s.round >= x.round + PACT_ROUNDS)) continue;
    x.flips = {}; x.kept = {};
    for (const [m, o] of [[x.from, x.to], [x.to, x.from]] as [CharId, CharId][]) {
      const f = { partner: took(seatOf(m), seatOf(o), x.round, x.round + PACT_ROUNDS), target: took(seatOf(m), seatOf(x.target), x.round, x.round + PACT_ROUNDS) };
      x.flips[m] = f;
      // やむを得ず 1 個返すことはあるので、1 個多い所までは破ったことにしない
      x.kept[m] = f.partner <= f.target + 1;
    }
  }
  for (const x of s.asks) {
    if (x.wrong !== undefined || !x.answered || !x.answer || !(force || s.round >= x.round + PACT_ROUNDS)) continue;
    const other = s.players.find((p) => p !== x.to && p !== x.answer);
    x.wrong = !!other && took(seatOf(x.to), seatOf(other), x.round, x.round + PACT_ROUNDS) > took(seatOf(x.to), seatOf(x.answer), x.round, x.round + PACT_ROUNDS);
  }
}

/** 結果の一言（誰が、どの場面の台詞を言うか）。その人の view だけから作る */
export interface P07Reaction { who: CharId; key: string; about?: CharId; n?: number }

/**
 * 相談の結果の一言（全競技共通の「結果の手応え」）。round は、答え合わせの済んだ相談の巡。
 * 約束を守った・破った・狙った人が落ちそうか、聞いた答えが違ったか、を重い順に 1 人 1 言で返す。
 */
export function p07Reactions(v: P07View, round: number, opts: { max?: number; cold?: (q: CharId) => boolean } = {}): P07Reaction[] {
  const me = v.self as CharId;
  if (v.self === 'spectator') return [];
  const out: (P07Reaction & { w: number })[] = [];
  // 同数の時は、順位と同じく真ん中の駒の数で比べる
  const mid = (p: CharId) => centerOf(v.board, v.players.indexOf(p));
  const last = [...v.players].sort((a, b) => v.counts[a] - v.counts[b] || mid(a) - mid(b))[0];
  for (const x of v.pacts) {
    if (x.round !== round || !x.kept || !x.flips) continue;
    const q = x.from === me ? x.to : x.from;
    if (!x.kept[me]) out.push({ w: 10, who: q, key: 'r_broken', n: x.flips[me].partner });
    else if (!x.kept[q]) out.push({ w: 9, who: q, key: opts.cold?.(q) ? 'r_mybreak_cold' : 'r_mybreak_sorry', n: x.flips[q].partner });
    else out.push({ w: 6, who: q, key: last === x.target ? 'r_kept' : 'r_kept_over', about: x.target });
  }
  // 狙う相手を聞いただけで、約束はしていない。「約束？」とは言わせない
  for (const x of v.asks) if (x.round === round && x.from === me && x.wrong) out.push({ w: 5, who: x.to, key: 'r_changed', about: x.answer ?? undefined });
  return pickReactions(out, me, { max: opts.max });
}

export const P07: MatchEngine<P07State, P07Move, P07View> = {
  id: 'p07',
  name: 'ブラック＆ホワイト',
  kind: 'prison',
  minPlayers: 2,
  maxPlayers: 3,
  summary: '六角形の盤面に駒を置き、挟んだ他の色の駒を自分の色に返す。最後に駒が一番多い人が上位。',
  rules: [
    '盤面は六角形 36 マス（真ん中の 1 マスは穴で、置けません）。3 色の駒が 3 個ずつ置かれた状態から始めます。色はくじで決まります。',
    '手番に、空きマスへ自分の駒を 1 個置きます。置いた駒と自分の駒の間に、まっすぐ並んだ他の色の駒があれば、すべて自分の色に返します。色が混ざっていても返せます。間に空きマスがあると返せません。',
    '返せる場所がある時は、必ず返せる場所に置きます。',
    '返せる場所が無い時は、自分の駒の隣の空きマスに置けます。それも無ければパスです。',
    `全 ${ROUNDS} 巡。盤面が埋まった時、全員が続けてパスした時は、その時点で終わります。先手は巡ごとに交代します。`,
    '3 巡ごとに 30 秒の相談時間があります。「誰を狙うつもり？」と聞くことと、「2 人で〇〇を狙おう」と組むことができます。組んだ約束は対戦の終わりまで続き、盤面が埋まってくる終盤に効きます。守るかどうかは本人次第です。メダルで買える補助はありません。',
    '駒の数の最下位が脱落します。同数は、穴を囲む 6 マスにある自分の駒の数で決めます。それでも同じなら共通決定戦です。',
    '時間切れの場合：置ける場所のうち、返せる数が一番少ない場所に自動で置きます。',
  ],
  init(players, rng) {
    // 色（席）はくじで決める
    const seated = rng.shuffle([...players]);
    return {
      players: seated, board: startBoard(players.length), round: 0, turn: 0, phase: 'play', passes: 0,
      ready: Object.fromEntries(seated.map((p) => [p, false])), log: [], stage: '0-0',
      pacts: [], asks: [], acted: {}, nextId: 1,
    };
  },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'break') {
      // あての話に答えていない人が先（準備完了の後でも答える）
      const inb = s.players.filter((p) => inboxOf(s, p).length > 0);
      return [...inb, ...s.players.filter((p) => !s.ready[p] && !inb.includes(p))];
    }
    return [moverOf(s)];
  },
  stage(s) {
    if (s.phase === 'done') return { label: '終了' };
    if (s.phase === 'break') return { label: `相談（次は第 ${s.round + 1} 巡）`, time: BREAK_MS, negotiation: true };
    return { label: `第 ${s.round + 1} 巡 / ${ROUNDS}`, time: MOVE_MS };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (s.phase === 'break') {
      if (m.t === 'ready') return !s.ready[p];
      if (m.t === 'reply') return s.pacts.some((x) => x.id === m.id && x.to === p && x.reply === null);
      if (m.t === 'answer') return s.asks.some((x) => x.id === m.id && x.to === p && !x.answered) && (m.target === null || (s.players.includes(m.target) && m.target !== p));
      if (s.ready[p]) return false;
      // 再開を押した主人公には、もう話しかけない（返事を待って止まらないように）
      if ((m.t === 'ask' || m.t === 'pact') && m.to === 'hero' && s.ready[m.to]) return false;
      if (m.t === 'ask') return s.players.length >= 3 && s.players.includes(m.to) && m.to !== p && !s.asks.some((x) => x.round === s.round && x.from === p && x.to === m.to);
      if (m.t === 'pact') {
        return s.players.length >= 3 && s.players.includes(m.to) && s.players.includes(m.target) && m.to !== p && m.target !== p && m.target !== m.to
          && !s.pacts.some((x) => x.round === s.round && x.from === p && x.to === m.to);
      }
      return false;
    }
    if (m.t !== 'put' && m.t !== 'pass') return false;
    if (moverOf(s) !== p) return false;
    const lg = legalFor(s.board, s.players.indexOf(p));
    if (m.t === 'pass') return lg.kind === 'pass';
    return m.t === 'put' && Number.isInteger(m.cell) && lg.cells.includes(m.cell);
  },
  defaultMove(s, p) {
    if (s.phase === 'break') return { t: 'ready' };
    const seat = s.players.indexOf(p);
    const lg = legalFor(s.board, seat);
    if (lg.kind === 'pass') return { t: 'pass' };
    let best = lg.cells[0];
    let n = Infinity;
    for (const c of lg.cells) { const k = flipsFor(s.board, seat, c).length; if (k < n) { n = k; best = c; } }
    return { t: 'put', cell: best };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`p07: illegal move ${JSON.stringify(m)}`);
    if (m.t === 'pact') { s.pacts.push({ id: s.nextId++, round: s.round, from: p, to: m.to, target: m.target, reply: null, will: { [p]: m.will ?? true } }); s.acted[p] = true; return; }
    if (m.t === 'reply') {
      const x = s.pacts.find((y) => y.id === m.id)!;
      x.reply = m.yes ? 'yes' : 'no';
      if (m.yes) {
        x.will[p] = m.will ?? true;
        // 乗り換え：前から続いている別の約束は、守らない
        for (const y of s.pacts) if (y !== x && y.reply === 'yes' && !y.kept && (y.from === p || y.to === p)) y.will[p] = false;
      }
      resumeIfReady(s);
      return;
    }
    if (m.t === 'ask') { s.asks.push({ id: s.nextId++, round: s.round, from: p, to: m.to, answered: false, answer: null }); return; }
    if (m.t === 'answer') { const x = s.asks.find((y) => y.id === m.id)!; x.answered = true; x.answer = m.target; x.sincere = m.sincere ?? true; resumeIfReady(s); return; }
    if (m.t === 'ready') {
      s.ready[p] = true;
      s.acted[p] = true;
      // 準備完了の人あての、返事の無い話は流れる（主人公が答えずに再開した時）
      if (p === 'hero') { for (const x of s.pacts) if (x.to === p && x.reply === null) x.reply = 'no'; for (const x of s.asks) if (x.to === p && !x.answered) x.answered = true; }
      resumeIfReady(s);
      return;
    }
    if (m.t !== 'put' && m.t !== 'pass') return;
    const seat = s.players.indexOf(p);
    if (m.t === 'put') {
      const flipped = flipsFor(s.board, seat, m.cell);
      const was = flipped.map((c) => s.board[c]);
      s.board[m.cell] = seat;
      for (const c of flipped) s.board[c] = seat;
      s.log.push({ round: s.round, seat, cell: m.cell, flipped, was });
      s.passes = 0;
    } else {
      s.log.push({ round: s.round, seat, cell: null, flipped: [] });
      s.passes += 1;
    }
    s.turn += 1;
    s.stage = `${s.round}-${s.turn}`;
    if (s.passes >= s.players.length || s.board.every((o) => o !== -1)) { s.phase = 'done'; settleTalk(s, true); return; }
    if (s.turn < s.players.length) return;
    s.turn = 0;
    s.round += 1;
    s.stage = `${s.round}-0`;
    settleTalk(s, s.round >= ROUNDS);
    if (s.round >= ROUNDS) { s.phase = 'done'; return; }
    if (s.round % 3 === 0) {
      s.phase = 'break';
      s.ready = Object.fromEntries(s.players.map((x) => [x, false]));
      s.acted = {};
      s.stage = `${s.round}-break`;
    }
  },
  view(s, p) {
    const mover = s.phase === 'play' ? moverOf(s) : null;
    return {
      self: p, players: s.players, seat: p === 'spectator' ? -1 : s.players.indexOf(p), board: [...s.board],
      round: s.round, rounds: ROUNDS, phase: s.phase, order: orderAt(s.players, Math.min(s.round, ROUNDS - 1)), toMove: mover,
      legal: mover ? legalFor(s.board, s.players.indexOf(mover)) : { kind: 'pass', cells: [] },
      counts: Object.fromEntries(s.players.map((x, i) => [x, countOf(s.board, i)])),
      centers: Object.fromEntries(s.players.map((x, i) => [x, centerOf(s.board, i)])),
      ready: { ...s.ready }, log: s.log,
      pacts: p === 'spectator' ? [] : s.pacts.filter((x) => x.from === p || x.to === p).map(({ will, ...x }) => ({ ...x, myWill: will[p] })),
      asks: p === 'spectator' ? [] : s.asks.filter((x) => x.from === p || x.to === p).map(({ sincere: _s, ...x }) => x),
      inbox: p === 'spectator' ? [] : inboxOf(s, p),
      sent: {
        pact: s.pacts.filter((x) => x.round === s.round && x.from === p).map((x) => x.to),
        ask: s.asks.filter((x) => x.round === s.round && x.from === p).map((x) => x.to),
      },
      acted: p !== 'spectator' && !!s.acted[p],
    };
  },
  ai: p07Ai,
  done(s) {
    return s.phase === 'done';
  },
  scores(s) {
    return Object.fromEntries(s.players.map((p, i) => [p, countOf(s.board, i)]));
  },
  ranking(s) {
    return sortGroups(s.players, (p) => countOf(s.board, s.players.indexOf(p)), (p) => centerOf(s.board, s.players.indexOf(p)));
  },
};
