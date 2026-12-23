/**
 * フォールス・ハンド（id fh、DAY5 のクラウン・マッチ。2026-12-11 本人の案、12-11 夜に DAY5・8 人に決定、docs/fh.md）。
 *
 * 決まり（本人と決めた形）：
 * - 3 色（赤・青・緑）×各 4 枚＝12 枚の手札。色は輪の強弱（赤は緑に勝つ、緑は青に勝つ、青は赤に勝つ）。引き分けは無い。
 * - 毎ラウンド、自由に相手を選んで「対戦する」。相手が受ければ組が決まる。話す（何を出す？／同じ色を出し合おう／私は○を出す）は自由、嘘もあり。
 * - 同じ札を出し合うと、両者 1 枚ずつ消化。勝てば、勝者が出した札＋手札から好きな 1 枚の計 2 枚を消化。負けは消化なし（札は手札に戻る）。
 * - 12 枚を消化したら上がり。上がった順（速さ順）が上位。ラウンドの上限（仮 14）か、組める人がいなくなったら強制終了で、残り枚数の少ない順。
 * - 同じ速さ・同じ残り枚数は、アセンブルパズルの優先順位で分ける。
 * - 毎ラウンドの全員の結果（誰と誰が、何を出して、どうなったか）は全員に公開。残り枚数もいつも全員に見える。
 *   勝った人が一緒に捨てた「好きな 1 枚」の色は本人にしか見えない（枚数だけ見える。仮の決め、docs/fh.md）。
 * - メダルは使わない。競技中の個人間のメダルのやり取りも無し。
 */
import FH_DATA from '../data/fh.json';
import type { CharId } from '../data/characters';
import type { Rng } from '../core/rng';
import { lieEase } from '../core/lieEase';
import { t } from '../i18n/i18n';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';

export type FhColor = 'red' | 'blue' | 'green';
export const FH_COLORS: FhColor[] = ['red', 'blue', 'green'];
/** その色が勝つ相手（赤→緑、緑→青、青→赤） */
export const FH_BEATS: Record<FhColor, FhColor> = { red: 'green', green: 'blue', blue: 'red' };
/** その色に勝つ色 */
export const beaterOf = (c: FhColor): FhColor => FH_COLORS.find((x) => FH_BEATS[x] === c)!;

export const FH_CONF = FH_DATA;
export const FH_PER_COLOR = FH_DATA.approved.perColor;
export const FH_TOTAL = FH_PER_COLOR * FH_COLORS.length;
export const FH_ROUNDS = FH_DATA.provisional.rounds;
export const FH_TALK_MS = FH_DATA.provisional.talkSec * 1000;
/** 対戦画面（相手が上・自分が下で札を選ぶ）の時間（2026-12-12 本人：相談で相手を決め、時間が来たら対戦画面で札を選ぶ） */
export const FH_DUEL_MS = FH_DATA.provisional.duelSec * 1000;
/** 同じ相手と対戦できる回数（2026-12-12 本人「同じ人とは○回まで」、3 回に決定。友好度の高い相手とだけ組み続けると簡単に上がれてしまうため） */
export const FH_MAX_VS = FH_DATA.approved.maxVs;
const NPC = FH_DATA.npc;

export type FhHand = Record<FhColor, number>;
export type Reply = 'pending' | 'yes' | 'no';

/** 対戦の申し込み */
export interface FhChallenge { id: number; round: number; from: CharId; to: CharId; reply: Reply }
/** 「お互い ○ を出そう」の話（組んだ相手とだけ） */
export interface FhDeal { id: number; round: number; from: CharId; to: CharId; color: FhColor; reply: Reply }
/** 「私は ○ を出す」（聞かれて答えた・自分から言った）。null は「言えない」。本当とは限らない */
/** bluff：分かっていて違う色を言った（本人の画面・考えにだけ渡す） */
export interface FhClaim { round: number; from: CharId; to: CharId; color: FhColor | null; asked: boolean; bluff?: true }
/** 1 つの対戦の結果 */
export interface FhBout {
  a: CharId; b: CharId; ca: FhColor; cb: FhColor;
  /** 勝った人。同じ札なら null */
  winner: CharId | null;
  /** 消化した枚数 */
  gain: Record<string, number>;
  /** 2 人が「お互い ○ を出そう」で合意していた色（2 人にしか見えない） */
  deal?: FhColor;
  /** 勝った人が一緒に捨てた色（本人にしか見えない） */
  extra?: FhColor;
}
export interface FhRound { round: number; bouts: FhBout[]; idle: CharId[]; out: CharId[] }

export interface FhState {
  players: CharId[];
  round: number;
  /** talk＝相談（ホールを歩いて相手を決める）、duel＝対戦画面（札を選ぶ）、reveal＝結果 */
  phase: 'talk' | 'duel' | 'reveal' | 'done';
  hands: Record<string, FhHand>;
  /** このラウンドの組（a が申し込んだ側） */
  pairs: { a: CharId; b: CharId }[];
  challenges: FhChallenge[];
  deals: FhDeal[];
  claims: FhClaim[];
  nextId: number;
  pick: Record<string, FhColor | undefined>;
  ready: Record<string, boolean>;
  /** 勝って、もう 1 枚を捨てる人（reveal の間） */
  extraDue: Record<string, boolean>;
  /** 公開された消化（同じ札・勝った時に出した札）。色ごと */
  used: Record<string, FhHand>;
  /** 勝った時に捨てた、色の見えない枚数 */
  hidden: Record<string, number>;
  /** 上がったラウンド（0 から） */
  outAt: Record<string, number>;
  log: FhRound[];
  priority: CharId[];
  /** 会場の時間で遊ぶ（主人公がいる本番）。NPC の手は会場の部品が間を空けて出す */
  live?: boolean;
  /** 締切：NPC の残りの手を一度に出す */
  unheld?: boolean;
  /** 強制終了の理由 */
  end?: 'all' | 'stuck' | 'rounds';
  /**
   * 札の交換（2026-12-15 本人、メダルの使い道）：受付でメダル 1 枚の交換券を買った人（ticket）は、
   * 相談の間に 1 回だけ手札 1 枚を好きな色に替えられる（used）。替えたことは誰にも見えない（公開の消化と手札の読みが外れる）。
   */
  swap?: Record<string, 'ticket' | 'used'>;
}

/** a と b がこれまでに対戦した回数（このラウンドの組を含めない） */
export function timesMet(log: FhRound[], a: CharId, b: CharId): number {
  let n = 0;
  for (const r of log) for (const x of r.bouts) if ((x.a === a && x.b === b) || (x.a === b && x.b === a)) n++;
  return n;
}
/** a と b がまだ対戦できるか（同じ相手は FH_MAX_VS 回まで） */
export const canMeet = (log: FhRound[], a: CharId, b: CharId): boolean => timesMet(log, a, b) < FH_MAX_VS;

export type FhMove =
  | { t: 'challenge'; to: CharId }
  | { t: 'answer'; id: number; yes: boolean }
  | { t: 'deal'; to: CharId; color: FhColor }
  | { t: 'dealAnswer'; id: number; yes: boolean }
  | { t: 'claim'; to: CharId; color: FhColor | null; asked?: boolean; bluff?: boolean }
  | { t: 'pick'; color: FhColor }
  | { t: 'extra'; color: FhColor }
  | { t: 'swap'; from: FhColor; to: FhColor }
  | { t: 'ready' }
  | { t: 'unready' };

export interface FhRow { id: CharId; left: number; out: number | null; rank: number }

export interface FhView {
  me: CharId | null;
  round: number;
  rounds: number;
  phase: FhState['phase'];
  players: CharId[];
  hand: FhHand | null;
  left: Record<string, number>;
  used: Record<string, FhHand>;
  hidden: Record<string, number>;
  outAt: Record<string, number>;
  pairs: { a: CharId; b: CharId }[];
  partner: CharId | null;
  myPick: FhColor | null;
  ready: Record<string, boolean>;
  /** 自分あて・自分からの申し込み（このラウンド） */
  challenges: FhChallenge[];
  /** 自分が入っている話（このラウンド） */
  deals: FhDeal[];
  /** 自分が聞いた・言った「○ を出す」（全ラウンド） */
  claims: FhClaim[];
  /** 公開の結果（deal と extra は本人たちにだけ） */
  log: FhRound[];
  extraDue: boolean;
  rows: FhRow[];
  live: boolean;
  /** 会場の時間の締切の後（NPC は主人公へ話を持ちかけない） */
  late: boolean;
  /** 自分がその人とこれまでに対戦した回数（このラウンドを含めない） */
  met: Record<string, number>;
  /** 対戦画面で、自分が札を出し終えたか（締切を待たずに出した） */
  locked: boolean;
  end?: FhState['end'];
  /** 自分の札の交換：交換券がある（ticket）・使った（used）・無い（null） */
  swap: 'ticket' | 'used' | null;
}

const empty = (): FhHand => ({ red: 0, blue: 0, green: 0 });
/** 札の交換ができるか（交換券があり、相談の間で、替える札を持っていて、別の色へ） */
export function canSwap(s: FhState, p: CharId, from: FhColor, to: FhColor): boolean {
  return s.phase === 'talk' && s.swap?.[p] === 'ticket' && FH_COLORS.includes(from) && FH_COLORS.includes(to) && from !== to && (s.hands[p]?.[from] ?? 0) > 0;
}
/** 受付で交換券を渡す（代金は呼び出し側が受付で払う。core/desk.ts の deskPay） */
export function giveSwapTicket(s: FhState, p: CharId): boolean {
  if (!s.players.includes(p) || s.swap?.[p]) return false;
  (s.swap ??= {})[p] = 'ticket';
  return true;
}
/**
 * CPU の札の交換：いちばん多い色が残りの 1/3 より 2 枚以上多い（読まれやすい）か、終盤に 1 色だけになった時、
 * いちばん多い色を、いちばん少ない色へ替える。急がない人は様子を見る（毎回は使わない）
 */
export function aiSwap(v: FhView, ctx: AiCtx): { from: FhColor; to: FhColor } | null {
  if (v.swap !== 'ticket' || !v.hand) return null;
  const h = v.hand;
  const total = handTotal(h);
  if (total < 2) return null;
  const byCount = [...FH_COLORS].sort((a, b) => h[b] - h[a]);
  const hi = byCount[0], lo = byCount[byCount.length - 1];
  const kinds = FH_COLORS.filter((c) => h[c] > 0).length;
  const lopsided = h[hi] - total / 3 >= 2 || (kinds === 1 && total >= 2);
  if (!lopsided || hi === lo) return null;
  // 終盤（残り 4 枚以下）は迷わず使う。それまでは慎重さで割り引く
  const p = total <= 4 ? 0.9 : 0.35 + ctx.personality.risk / 250;
  return ctx.rng.chance(p) ? { from: hi, to: lo } : null;
}
export const handTotal = (h: FhHand | null | undefined): number => (h ? h.red + h.blue + h.green : 0);
const hasCards = (s: FhState, p: CharId) => handTotal(s.hands[p]) > 0;
export const partnerOf = (pairs: { a: CharId; b: CharId }[], p: CharId): CharId | null => {
  const x = pairs.find((q) => q.a === p || q.b === p);
  return x ? (x.a === p ? x.b : x.a) : null;
};
/** 2 人の、このラウンドの合意した色 */
export function agreedColor(deals: FhDeal[], round: number, a: CharId, b: CharId): FhColor | null {
  const d = [...deals].reverse().find((x) => x.round === round && x.reply === 'yes' && ((x.from === a && x.to === b) || (x.from === b && x.to === a)));
  return d?.color ?? null;
}
/** 札の勝ち負け：x を出して y と当たった時の自分の消化 */
export const gainOf = (x: FhColor, y: FhColor): number => (x === y ? FH_DATA.approved.matchConsume : FH_BEATS[x] === y ? FH_DATA.approved.winConsume : 0);

function startRound(s: FhState): void {
  s.phase = 'talk';
  s.pairs = [];
  s.pick = {};
  s.extraDue = {};
  s.unheld = false;
  // 上がった人は相談に加わらない（準備完了のまま）
  s.ready = Object.fromEntries(s.players.map((p) => [p, !hasCards(s, p)]));
}

export function canChallenge(s: FhState, from: CharId, to: CharId): boolean {
  if (s.phase !== 'talk' || from === to || !s.players.includes(to)) return false;
  if (!hasCards(s, from) || !hasCards(s, to) || partnerOf(s.pairs, from) || partnerOf(s.pairs, to)) return false;
  if (s.ready[from] && !s.live) return false;
  if (!canMeet(s.log, from, to)) return false;
  // 同じ相手への申し込みは 1 ラウンドに 1 回（断られたら、ほかを当たる）
  return !s.challenges.some((c) => c.round === s.round && c.from === from && c.to === to);
}

export function canDeal(s: FhState, from: CharId, to: CharId): boolean {
  if (s.phase !== 'talk' || partnerOf(s.pairs, from) !== to) return false;
  if (s.deals.some((d) => d.round === s.round && d.reply === 'pending' && ((d.from === from && d.to === to) || (d.from === to && d.to === from)))) return false;
  if (agreedColor(s.deals, s.round, from, to)) return false;
  return s.deals.filter((d) => d.round === s.round && d.from === from).length < FH_DATA.provisional.maxDealTries;
}

/** 札をまだ出していない組の人の、既定の札（いちばん多く持っている色。同じなら赤・青・緑の順） */
export function defaultColor(h: FhHand): FhColor {
  return [...FH_COLORS].sort((a, b) => h[b] - h[a])[0];
}

function consume(h: FhHand, c: FhColor, n = 1): void {
  h[c] = Math.max(0, h[c] - n);
}

/** 相談の締切：組んだ人だけが対戦画面で札を選ぶ。組がひとつも無ければ、そのまま結果へ */
function startDuel(s: FhState): void {
  for (const c of s.challenges) if (c.round === s.round && c.reply === 'pending') c.reply = 'no';
  for (const d of s.deals) if (d.round === s.round && d.reply === 'pending') d.reply = 'no';
  if (!s.pairs.length) { lock(s); return; }
  s.phase = 'duel';
  s.pick = {};
  s.ready = Object.fromEntries(s.players.map((p) => [p, !partnerOf(s.pairs, p)]));
}

/** 締切：組ごとに札を開いて消化する */
function lock(s: FhState): void {
  const r: FhRound = { round: s.round, bouts: [], idle: s.players.filter((p) => hasCards(s, p) && !partnerOf(s.pairs, p)), out: [] };
  for (const { a, b } of s.pairs) {
    const ca = s.pick[a] && s.hands[a][s.pick[a]!] > 0 ? s.pick[a]! : defaultColor(s.hands[a]);
    const cb = s.pick[b] && s.hands[b][s.pick[b]!] > 0 ? s.pick[b]! : defaultColor(s.hands[b]);
    const winner = ca === cb ? null : FH_BEATS[ca] === cb ? a : b;
    const gain: Record<string, number> = { [a]: gainOf(ca, cb), [b]: gainOf(cb, ca) };
    const deal = agreedColor(s.deals, s.round, a, b);
    const bout: FhBout = { a, b, ca, cb, winner, gain, ...(deal ? { deal } : {}) };
    // 同じ札：両者 1 枚。勝ち：出した札（残りの 1 枚は reveal で選ぶ）
    for (const [p, c] of [[a, ca], [b, cb]] as [CharId, FhColor][]) {
      if (winner && winner !== p) continue;
      consume(s.hands[p], c);
      (s.used[p] ??= empty())[c] += 1;
    }
    if (winner && hasCards(s, winner)) s.extraDue[winner] = true;
    r.bouts.push(bout);
  }
  s.log.push(r);
  s.phase = 'reveal';
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
  markOut(s);
}

function markOut(s: FhState): void {
  const r = s.log[s.log.length - 1];
  for (const p of s.players) {
    if (s.outAt[p] !== undefined || hasCards(s, p) || s.extraDue[p]) continue;
    s.outAt[p] = s.round;
    if (r && !r.out.includes(p)) r.out.push(p);
  }
}

function nextRound(s: FhState): void {
  const holders = s.players.filter((p) => hasCards(s, p));
  if (!holders.length) { s.phase = 'done'; s.end = 'all'; return; }
  if (holders.length < 2 || !holders.some((a, i) => holders.slice(i + 1).some((b) => canMeet(s.log, a, b)))) { s.phase = 'done'; s.end = 'stuck'; return; }
  if (s.round >= FH_ROUNDS - 1) { s.phase = 'done'; s.end = 'rounds'; return; }
  s.round += 1;
  startRound(s);
}

export function rowsOf(s: Pick<FhState, 'players' | 'hands' | 'outAt' | 'priority'>): FhRow[] {
  const prio = (p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
  const key = (p: CharId) => (s.outAt[p] !== undefined ? s.outAt[p] : 100 + handTotal(s.hands[p]));
  const sorted = [...s.players].sort((a, b) => key(a) - key(b) || prio(a) - prio(b));
  return sorted.map((id, i) => ({ id, left: handTotal(s.hands[id]), out: s.outAt[id] ?? null, rank: i + 1 }));
}

function viewOf(s: FhState, p: CharId | 'spectator'): FhView {
  const me = p === 'spectator' || !s.players.includes(p) ? null : p;
  const mine = (x: { from: CharId; to: CharId }) => !!me && (x.from === me || x.to === me);
  return {
    me,
    round: s.round,
    rounds: FH_ROUNDS,
    phase: s.phase,
    players: [...s.players],
    hand: me ? { ...s.hands[me] } : null,
    left: Object.fromEntries(s.players.map((x) => [x, handTotal(s.hands[x])])),
    used: structuredClone(s.used),
    hidden: { ...s.hidden },
    outAt: { ...s.outAt },
    pairs: s.pairs.map((x) => ({ ...x })),
    partner: me ? partnerOf(s.pairs, me) : null,
    myPick: me ? s.pick[me] ?? null : null,
    ready: { ...s.ready },
    challenges: s.challenges.filter((c) => c.round === s.round && mine(c)).map((c) => ({ ...c })),
    deals: s.deals.filter((d) => d.round === s.round && mine(d)).map((d) => ({ ...d })),
    claims: s.claims.filter(mine).map(({ bluff, ...c }) => (bluff && c.from === me ? { ...c, bluff } : c)),
    log: s.log.map((r) => ({ ...r, idle: [...r.idle], out: [...r.out], bouts: r.bouts.map((b) => {
      const c: FhBout = { ...b, gain: { ...b.gain } };
      if (!me || (b.a !== me && b.b !== me)) delete c.deal;
      if (b.winner !== me) delete c.extra;
      return c;
    }) })),
    extraDue: !!me && !!s.extraDue[me],
    rows: rowsOf(s),
    live: !!s.live,
    late: !!s.live && !!s.unheld,
    met: me ? Object.fromEntries(s.players.filter((x) => x !== me).map((x) => [x, timesMet(s.log, me, x)])) : {},
    locked: !!me && s.phase === 'duel' && !!s.ready[me],
    end: s.end,
    swap: me ? s.swap?.[me] ?? null : null,
  };
}

// ---------------- CPU ----------------

/** 相手の残りの色の見込み（公開の消化から。色の見えない分は残りに比例して割り引く） */
export function guessHand(v: Pick<FhView, 'used' | 'hidden' | 'left'>, q: CharId): Record<FhColor, number> {
  const used = v.used[q] ?? empty();
  const base = Object.fromEntries(FH_COLORS.map((c) => [c, Math.max(0, FH_PER_COLOR - used[c])])) as Record<FhColor, number>;
  const sum = base.red + base.blue + base.green;
  const left = v.left[q] ?? 0;
  if (sum <= 0 || left <= 0) return { red: 0, blue: 0, green: 0 };
  const k = left / sum;
  return Object.fromEntries(FH_COLORS.map((c) => [c, base[c] * k])) as Record<FhColor, number>;
}

/** 相手が出す札の見込み（確率）。合意・言った色・その人の守り方を混ぜる */
function predict(v: FhView, ctx: AiCtx, q: CharId): Record<FhColor, number> {
  const g = guessHand(v, q);
  const sum = g.red + g.blue + g.green || 1;
  let P = Object.fromEntries(FH_COLORS.map((c) => [c, g[c] / sum])) as Record<FhColor, number>;
  const mix = (target: Record<FhColor, number>, w: number) => { P = Object.fromEntries(FH_COLORS.map((c) => [c, P[c] * (1 - w) + target[c] * w])) as Record<FhColor, number>; };
  const deal = v.me ? agreedColor(v.deals, v.round, v.me, q) : null;
  const trust = trustIn(v, ctx, q);
  if (deal && g[deal] > 0.01) {
    // 守るなら deal、破るなら deal に勝つ色
    const tgt = { red: 0, blue: 0, green: 0 } as Record<FhColor, number>;
    tgt[deal] += trust;
    tgt[beaterOf(deal)] += 1 - trust;
    mix(tgt, 0.85);
  } else {
    const said = [...v.claims].reverse().find((c) => c.round === v.round && c.from === q && c.to === v.me && c.color);
    if (said?.color) { const tgt = { red: 0, blue: 0, green: 0 } as Record<FhColor, number>; tgt[said.color] = 1; mix(tgt, NPC.claimWeight * trust); }
  }
  // 手札に無い色は出せない（見込みで 0 の色は外す）
  for (const c of FH_COLORS) if (g[c] < 0.01) P[c] = 0;
  const z = P.red + P.blue + P.green || 1;
  return { red: P.red / z, blue: P.blue / z, green: P.green / z };
}

/** この競技で q がこれまでに約束を破った回数（自分が見た範囲：自分との対戦の合意だけ） */
function brokeTo(v: FhView, q: CharId): number {
  let n = 0;
  for (const r of v.log) for (const b of r.bouts) {
    if (!b.deal || (b.a !== q && b.b !== q)) continue;
    const c = b.a === q ? b.ca : b.cb;
    if (c !== b.deal) n++;
  }
  return n;
}

/** q が約束を守ると見込む度合い（0〜1） */
function trustIn(v: FhView, ctx: AiCtx, q: CharId): number {
  const r = ctx.relation(q);
  let x = NPC.trustPrior + (r.trust - 50) / 200 - r.hostility / 300;
  if (ctx.trueAllies?.includes(q)) x = Math.max(x, 0.95);
  // 観察力の高い人ほど、破った前歴と見抜かれた嘘を重く見る
  const obs = skill(ctx.stats.observation);
  x -= brokeTo(v, q) * (0.25 + obs * 0.2);
  x -= (ctx.liesCaught?.(q) ?? 0) * (0.05 + obs * 0.06);
  const P = ctx.personality;
  // 疑い深い人は割り引く
  x -= (P.suspicion - 50) / 250;
  return Math.max(0.05, Math.min(0.97, x));
}

/** 自分が約束を守る気持ち（0〜1）。高いほど裏切らない */
function keepWill(v: FhView, ctx: AiCtx, q: CharId): number {
  const P = ctx.personality;
  if (ctx.trueAllies?.includes(q) || ctx.honestTo?.includes(q)) return 1;
  let x = NPC.keepBase + ((P.honesty + P.morality + P.loyalty) / 300) * NPC.keepWeight - (P.scheming / 100) * NPC.schemeWeight - (P.greed / 100) * 0.15;
  const fr = ctx.friendship?.(q);
  if (fr !== undefined && q === 'hero') x += ((fr - 40) / 100) * NPC.friendWeight * (0.5 + P.warmth / 100);
  else x += (ctx.relation(q).like / 100) * 0.4;
  // 相手が前に破っていたら、こちらも守る気が薄れる
  x -= brokeTo(v, q) * 0.4;
  // 順位が下の人ほど、2 枚の勝ちを取りに行く
  // （素直な人ほど、追い込まれても揺れにくい）
  const sway = Math.max(0.1, 1.2 - P.honesty / 100);
  const row = v.rows.find((r) => r.id === v.me);
  if (row) x -= ((row.rank - 1) / Math.max(1, v.rows.length - 1) - 0.5) * NPC.betrayRank * sway;
  // 終盤ほど、なりふり構わない
  x -= Math.max(0, v.round - (v.rounds - 4)) * 0.06 * sway;
  return Math.max(0, Math.min(1, x));
}

/** 原則の人（素直さ 9 以上・約束 8 以上）。嘘をつかない */
const straight = (ctx: AiCtx): boolean => ctx.personality.honesty >= 90 && ctx.personality.loyalty >= 80;

/** 出す札を選ぶ（期待する消化＋約束を守る気持ち）。depth が 2 以上なら、相手の裏の読み（裏切りに勝つ色）も少し考える */
export function choosePick(v: FhView, ctx: AiCtx): FhColor {
  const me = v.me!;
  const hand = v.hand!;
  const q = v.partner;
  const opts = FH_COLORS.filter((c) => hand[c] > 0);
  if (!q) return opts[0];
  const P = predict(v, ctx, q);
  const deal = agreedColor(v.deals, v.round, me, q);
  // 原則の人は、約束した色を必ず出す（2026-12-23）
  if (deal && hand[deal] > 0 && straight(ctx)) return deal;
  // 正直に答えた後は、言った色をそのまま出す（考え直して違う札を出すと、嘘をついたのと同じに見えるため。2026-12-23）。
  // 原則の人のほかは、素直でない人ほど、たまに気が変わる
  const told = deal ? undefined : [...v.claims].reverse().find((c) => c.round === v.round && c.from === me);
  if (told?.color && !told.bluff && hand[told.color] > 0 && (straight(ctx) || !ctx.rng.chance((1 - ctx.personality.honesty / 100) * NPC.changeMind))) return told.color;
  const keep = deal ? keepWill(v, ctx, q) : 0;
  const theirLeft = v.left[q] ?? 0;
  let best = opts[0];
  let bv = -Infinity;
  for (const x of opts) {
    let ev = 0;
    for (const y of FH_COLORS) ev += P[y] * (gainOf(x, y) - NPC.rivalWeight * gainOf(y, x) * (theirLeft <= 3 ? 1.5 : 1));
    if (deal) ev += x === deal ? keep * NPC.keepValue : -keep * NPC.keepValue;
    // 先読み：相手が「こちらの裏切り」に備えるなら、合意の色に勝つ色は危ない
    if (deal && ctx.depth >= 2 && x === beaterOf(deal)) ev -= 0.25 * (ctx.personality.suspicion / 100);
    // 手札の偏りを減らす（1 色だけ残ると読まれる）
    ev += (hand[x] - (handTotal(hand) / 3)) * 0.05;
    ev += ctx.rng.gauss(0, ctx.noise * (0.7 - skill(ctx.stats.observation) * 0.4));
    if (ev > bv) { bv = ev; best = x; }
  }
  return best;
}

/** 勝った時に捨てるもう 1 枚：残りの色が偏らないよう、いちばん多い色から */
export function chooseExtra(h: FhHand, rng?: Rng): FhColor {
  const max = Math.max(h.red, h.blue, h.green);
  const top = FH_COLORS.filter((c) => h[c] === max && h[c] > 0);
  return top.length > 1 && rng ? rng.pick(top) : top[0] ?? defaultColor(h);
}

/** 申し込む相手の点（高いほど組みたい）。null は申し込まない */
export function opponentScore(v: FhView, ctx: AiCtx, q: CharId): number {
  const r = ctx.relation(q);
  const g = guessHand(v, q);
  const hand = v.hand!;
  // 読みやすい相手（色が偏っている）ほど、勝てる見込みが高い
  const sum = g.red + g.blue + g.green || 1;
  let edge = 0;
  for (const x of FH_COLORS) if (hand[x] > 0) edge = Math.max(edge, (g[FH_BEATS[x]] / sum) * 2 + (g[x] / sum) - (g[beaterOf(x)] / sum) * 0.5);
  let sc = edge + trustIn(v, ctx, q) * 0.8 + r.like / 200 - r.hostility / 150;
  if (ctx.trueAllies?.includes(q)) sc += 0.8;
  if (ctx.pledged?.includes(q)) sc += 0.3;
  const fr = ctx.friendship?.(q);
  if (fr !== undefined && q === 'hero') sc += (fr - 40) / 120;
  sc -= brokeTo(v, q) * 0.6;
  return sc + ctx.rng.gauss(0, 0.35 + ctx.noise * 0.3);
}

/** 申し込みを受けるか */
export function acceptChallenge(v: FhView, ctx: AiCtx, from: CharId): boolean {
  if (ctx.trueAllies?.includes(from)) return true;
  const r = ctx.relation(from);
  let p = NPC.acceptBase - r.hostility / 200 - brokeTo(v, from) * 0.3;
  const fr = ctx.friendship?.(from);
  if (fr !== undefined && from === 'hero') p += (fr - 40) / 200;
  // ほかに組める人が少ないほど、断れない（あぶれると 1 ラウンド何もできない）
  // （同じ相手の上限に達した人は数えない）
  const others = v.players.filter((x) => x !== from && x !== v.me && (v.left[x] ?? 0) > 0 && !partnerOf(v.pairs, x) && (v.met[x] ?? 0) < FH_MAX_VS).length;
  // 残りが 2 人だけなら、断ると 2 人ともあぶれて何も減らない。嫌いな相手でも受ける（8 人の日に余りを出さない）
  if (others === 0) return true;
  if (others <= 1) p += 0.3;
  return ctx.rng.chance(Math.max(0.05, Math.min(0.99, p)));
}

/** 「お互い ○ を出そう」を持ちかける色（持っていない色は言わない）。腹黒い人は、合意の色に勝つ色も持っている色を選ぶ */
export function dealColor(v: FhView, ctx: AiCtx): FhColor | null {
  const h = v.hand!;
  const opts = FH_COLORS.filter((c) => h[c] > 0);
  if (!opts.length) return null;
  const sch = ctx.personality.scheming / 100;
  return [...opts].sort((a, b) => (h[b] + (h[beaterOf(b)] > 0 ? sch * 3 : 0)) - (h[a] + (h[beaterOf(a)] > 0 ? sch * 3 : 0)))[0];
}

/** 持ちかけられた色に乗るか（持っていれば、たいてい乗る。乗っても出す札は自由） */
export function acceptDeal(v: FhView, ctx: AiCtx, from: CharId, color: FhColor): boolean {
  if (!v.hand || v.hand[color] <= 0) return false;
  if (ctx.trueAllies?.includes(from)) return true;
  const p = 0.85 - brokeTo(v, from) * 0.35 - ctx.relation(from).hostility / 200;
  return ctx.rng.chance(Math.max(0.1, p));
}

/** 前に正直に答えたせいで to に負けた回数（自分との対戦だけ） */
function burnedBy(v: FhView, to: CharId): number {
  return v.log.filter((r) => r.bouts.some((b) => (b.a === v.me || b.b === v.me) && b.winner === to)
    && v.claims.some((c) => c.round === r.round && c.from === v.me && c.to === to && c.color && !c.bluff)).length;
}

/** 「何を出す？」への答え：素直な人は今の考え、腹黒い人は相手をはめる色、慎重な人や前に答えて負けた人は「言えない」（null） */
export function answerFull(v: FhView, ctx: AiCtx, to: CharId): { color: FhColor | null; bluff: boolean } {
  const P = ctx.personality;
  const plan = v.partner ? choosePick(v, ctx) : defaultColor(v.hand!);
  if (ctx.honestTo?.includes(to) || ctx.trueAllies?.includes(to)) return { color: plan, bluff: false };
  // 原則の人は嘘をつかない。ほかの人も、主人公と親しいほど嘘が減る（2026-12-23）
  const ease = lieEase(to === 'hero' ? ctx.friendship?.(to) ?? 0 : 0);
  const lie = straight(ctx) ? 0 : (P.scheming / 100) * 0.8 - (P.honesty / 100) * 0.5 + (v.partner === to ? 0.15 : -0.1);
  if (ctx.rng.chance(Math.max(0, lie) * ease)) {
    // 言った色に勝つ色を相手が出すと読み、その色に勝つ自分の札が通るように言う
    const bait = FH_COLORS.find((c) => beaterOf(c) === FH_BEATS[plan]);
    if (bait && v.hand![bait] > 0) return { color: bait, bluff: bait !== plan };
  }
  const shy = (P.suspicion - 40) / 150 + (v.partner === to ? burnedBy(v, to) * NPC.burned * ease : 0);
  if (ctx.rng.chance(Math.max(0, Math.min(0.9, shy)))) return { color: null, bluff: false };
  return { color: plan, bluff: false };
}
export const answerAsk = (v: FhView, ctx: AiCtx, to: CharId): FhColor | null => answerFull(v, ctx, to).color;

function fhAi(v: FhView, ctx: AiCtx): FhMove {
  const me = v.me!;
  if (v.phase === 'reveal') {
    if (v.extraDue) return { t: 'extra', color: chooseExtra(v.hand!, ctx.rng) };
    return { t: 'ready' };
  }
  // 対戦画面：札を選んで出す
  if (v.phase === 'duel') {
    if (!v.partner || !v.hand) return { t: 'ready' };
    if (!v.myPick) return { t: 'pick', color: choosePick(v, ctx) };
    return { t: 'ready' };
  }
  const inC = v.challenges.find((c) => c.to === me && c.reply === 'pending');
  if (inC) return { t: 'answer', id: inC.id, yes: acceptChallenge(v, ctx, inC.from) };
  const inD = v.deals.find((d) => d.to === me && d.reply === 'pending');
  if (inD) return { t: 'dealAnswer', id: inD.id, yes: acceptDeal(v, ctx, inD.from, inD.color) };
  if (!v.hand || handTotal(v.hand) <= 0) return { t: 'ready' };
  // 札の交換（交換券を買った人だけ。1 試合 1 回、相談の間に）
  const sw = aiSwap(v, ctx);
  if (sw) return { t: 'swap', ...sw };
  if (!v.partner) {
    const tried = new Set(v.challenges.filter((c) => c.from === me).map((c) => c.to));
    const cands = v.players.filter((q) => q !== me && !(v.late && q === 'hero') && !tried.has(q) && (v.left[q] ?? 0) > 0 && !partnerOf(v.pairs, q) && (v.met[q] ?? 0) < FH_MAX_VS);
    if (!cands.length) return { t: 'ready' };
    let best = cands[0];
    let bv = -Infinity;
    for (const q of cands) { const sc = opponentScore(v, ctx, q); if (sc > bv) { bv = sc; best = q; } }
    return { t: 'challenge', to: best };
  }
  const q = v.partner;
  // 組んだ相手に、同じ色を出し合う話を持ちかける（主導性と腹黒さ。申し込んだ側から）
  const asked = v.deals.some((d) => d.from === me);
  const agreed = agreedColor(v.deals, v.round, me, q);
  if (!asked && !agreed && !(v.late && q === 'hero') && v.deals.every((d) => d.reply !== 'pending')) {
    const P = ctx.personality;
    const want = NPC.dealPropose + (P.initiative - 50) / 200 + (P.scheming - 50) / 250 + (trustIn(v, ctx, q) - 0.5) * 0.4 + (skill(ctx.stats.negotiation) - 0.5) * 0.3;
    const c = dealColor(v, ctx);
    // （12-12 まで札を選ぶ前と後の 2 回考えていた。札を対戦画面へ移しても、話を持ちかける割合は変えない）
    const w = Math.max(0.05, Math.min(0.95, want));
    if (c && ctx.rng.chance(1 - (1 - w) * (1 - w))) return { t: 'deal', to: q, color: c };
  }
  // 札は相談では選ばない（対戦画面で選ぶ）
  return { t: 'ready' };
}

/** 主人公が締切まで何もしなかった時の手（届いた話は断る、組んでいれば多い色を出す） */
function fhDefault(s: FhState, p: CharId): FhMove {
  if (s.phase === 'reveal') {
    if (s.extraDue[p]) return { t: 'extra', color: chooseExtra(s.hands[p]) };
    return { t: 'ready' };
  }
  const inC = s.challenges.find((c) => c.round === s.round && c.to === p && c.reply === 'pending');
  if (inC) return { t: 'answer', id: inC.id, yes: false };
  const inD = s.deals.find((d) => d.round === s.round && d.to === p && d.reply === 'pending');
  if (inD) return { t: 'dealAnswer', id: inD.id, yes: false };
  return { t: 'ready' };
}

export const FH: MatchEngine<FhState, FhMove, FhView> = {
  id: 'fh',
  get name() { return t('eng.fh.name'); },
  kind: 'main',
  minPlayers: 2,
  maxPlayers: 12,
  get summary() { return t('eng.fh.summary'); },
  get rules() {
    return t('eng.fh.rules', { per: FH_PER_COLOR, total: FH_TOTAL, rounds: FH_ROUNDS, talk: FH_DATA.provisional.talkSec, duel: FH_DATA.provisional.duelSec, max: FH_MAX_VS }).split('\n');
  },
  init(players, _rng: Rng, opts) {
    const pri = Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((x) => players.includes(x)) : [];
    const s: FhState = {
      players: [...players],
      round: 0,
      phase: 'talk',
      hands: Object.fromEntries(players.map((p) => [p, { red: FH_PER_COLOR, blue: FH_PER_COLOR, green: FH_PER_COLOR }])),
      pairs: [],
      challenges: [],
      deals: [],
      claims: [],
      nextId: 1,
      pick: {},
      ready: {},
      extraDue: {},
      used: Object.fromEntries(players.map((p) => [p, empty()])),
      hidden: Object.fromEntries(players.map((p) => [p, 0])),
      outAt: {},
      log: [],
      priority: pri.length ? [...pri, ...players.filter((x) => !pri.includes(x))] : [...players],
    };
    startRound(s);
    return s;
  },
  live(s) { s.live = true; },
  /** 会場の時間：主人公が札を持っている間、NPC の相談の手は会場の部品が間を空けて出す（締切で一度に） */
  held(s, p) { return !!s.live && !s.unheld && s.phase === 'talk' && p !== 'hero' && s.players.includes('hero') && hasCards(s, 'hero'); },
  unhold(s) { s.unheld = true; },
  open(s, p) { return !!s.live && s.phase === 'talk' && p === 'hero' && hasCards(s, p); },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'reveal') {
      const due = s.players.filter((p) => s.extraDue[p]);
      return [...due, ...s.players.filter((p) => !s.ready[p] && !due.includes(p))];
    }
    const answer = s.players.filter((p) => s.challenges.some((c) => c.round === s.round && c.to === p && c.reply === 'pending') || s.deals.some((d) => d.round === s.round && d.to === p && d.reply === 'pending'));
    const rest = s.players.filter((p) => !s.ready[p] && !answer.includes(p));
    return [...answer, ...rest];
  },
  stage(s) {
    const n = t('fh.roundN', { n: s.round + 1, max: FH_ROUNDS });
    if (s.phase === 'done') return { label: t('match.done') };
    if (s.phase === 'reveal') return { label: t('eng.fh.stReveal', { n }) };
    if (s.phase === 'duel') return { label: t('eng.fh.stDuel', { n }), time: FH_DUEL_MS, deadline: true };
    return { label: t('eng.fh.stTalk', { n }), time: FH_TALK_MS, hall: true };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (s.phase === 'reveal') {
      if (m.t === 'extra') return !!s.extraDue[p] && s.hands[p][m.color] > 0;
      return m.t === 'ready' && !s.ready[p] && !s.extraDue[p];
    }
    if (s.phase === 'duel') {
      if (m.t === 'pick') return !s.ready[p] && !!partnerOf(s.pairs, p) && FH_COLORS.includes(m.color) && s.hands[p][m.color] > 0;
      return m.t === 'ready' && !s.ready[p];
    }
    switch (m.t) {
      case 'ready': return !s.ready[p];
      case 'unready': return !!s.live && !!s.ready[p] && hasCards(s, p);
      case 'challenge': return canChallenge(s, p, m.to);
      case 'answer': {
        const c = s.challenges.find((x) => x.id === m.id);
        return !!c && c.round === s.round && c.to === p && c.reply === 'pending';
      }
      case 'deal': return canDeal(s, p, m.to) && FH_COLORS.includes(m.color);
      case 'dealAnswer': {
        const d = s.deals.find((x) => x.id === m.id);
        return !!d && d.round === s.round && d.to === p && d.reply === 'pending';
      }
      case 'claim': return m.to !== p && s.players.includes(m.to) && (m.color === null || FH_COLORS.includes(m.color));
      case 'swap': return canSwap(s, p, m.from, m.to);
      default: return false;
    }
  },
  defaultMove: fhDefault,
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`fh: illegal move ${JSON.stringify(m).slice(0, 100)}`);
    if (s.phase === 'reveal') {
      if (m.t === 'extra') {
        consume(s.hands[p], m.color);
        s.hidden[p] = (s.hidden[p] ?? 0) + 1;
        const b = s.log[s.log.length - 1]?.bouts.find((x) => x.winner === p);
        if (b) b.extra = m.color;
        delete s.extraDue[p];
        markOut(s);
        return;
      }
      s.ready[p] = true;
      if (s.players.every((x) => s.ready[x])) nextRound(s);
      return;
    }
    if (s.phase === 'duel') {
      if (m.t === 'pick') { s.pick[p] = m.color; return; }
      s.ready[p] = true;
      if (s.players.every((x) => s.ready[x])) lock(s);
      return;
    }
    switch (m.t) {
      case 'ready': s.ready[p] = true; break;
      case 'unready': s.ready[p] = false; return;
      case 'challenge': s.challenges.push({ id: s.nextId++, round: s.round, from: p, to: m.to, reply: 'pending' }); return;
      case 'answer': {
        const c = s.challenges.find((x) => x.id === m.id)!;
        // 受けた時に、どちらかがもう別の人と組んでいたら流れる
        const ok = m.yes && !partnerOf(s.pairs, c.from) && !partnerOf(s.pairs, c.to) && hasCards(s, c.from) && hasCards(s, c.to);
        c.reply = ok ? 'yes' : 'no';
        if (ok) {
          s.pairs.push({ a: c.from, b: c.to });
          // 組が決まった 2 人への、ほかの申し込みは流れる
          for (const x of s.challenges) if (x.round === s.round && x.reply === 'pending' && [x.from, x.to].some((y) => y === c.from || y === c.to)) x.reply = 'no';
          // 組めたら、準備完了は取り消す（札を選ぶ）
          s.ready[c.from] = false;
          s.ready[c.to] = false;
        }
        break;
      }
      case 'deal': s.deals.push({ id: s.nextId++, round: s.round, from: p, to: m.to, color: m.color, reply: 'pending' }); return;
      case 'dealAnswer': {
        const d = s.deals.find((x) => x.id === m.id)!;
        d.reply = m.yes ? 'yes' : 'no';
        // 話がまとまったら、2 人とも相談を続ける（NPC は準備完了を取り消す）
        if (m.yes) for (const x of [d.from, d.to]) if (x !== 'hero' || !s.live) s.ready[x] = false;
        break;
      }
      case 'claim': s.claims.push({ round: s.round, from: p, to: m.to, color: m.color, asked: !!m.asked, ...(m.bluff ? { bluff: true as const } : {}) }); return;
      case 'swap': {
        s.hands[p][m.from]--;
        s.hands[p][m.to]++;
        (s.swap ??= {})[p] = 'used';
        return;
      }
    }
    // 全員がそろった：対戦画面へ（組が無ければ結果へ）
    if (s.players.every((x) => s.ready[x])) startDuel(s);
  },
  view: viewOf,
  ai: fhAi,
  done(s) { return s.phase === 'done'; },
  scores(s) {
    // 得点の表示：消化した枚数（上がった人は 12 に、速さの分を足す）
    return Object.fromEntries(s.players.map((p) => [p, FH_TOTAL - handTotal(s.hands[p]) + (s.outAt[p] !== undefined ? FH_ROUNDS - s.outAt[p] : 0)]));
  },
  ranking(s) {
    if (s.priority.length) return rowsOf(s).map((r) => [r.id]);
    return sortGroups(s.players, (p) => (s.outAt[p] !== undefined ? 1000 - s.outAt[p] : -handTotal(s.hands[p])));
  },
  intent(v, ctx) {
    if (!v.hand || !v.partner) return null;
    const c = choosePick(v, ctx);
    return { code: c, label: t(`fh.color.${c}`) };
  },
};

/** 対戦の結果の 1 行（ログ・会場の知らせ） */
export function boutText(b: FhBout, name: (id: CharId) => string): string {
  const cn = (c: FhColor) => t(`fh.color.${c}`);
  if (!b.winner) return t('fh.res.same', { a: name(b.a), b: name(b.b), c: cn(b.ca) });
  const lo = b.winner === b.a ? b.b : b.a;
  return t('fh.res.win', { w: name(b.winner), l: name(lo), cw: cn(b.winner === b.a ? b.ca : b.cb), cl: cn(b.winner === b.a ? b.cb : b.ca) });
}
