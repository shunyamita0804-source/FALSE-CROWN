/**
 * クラウン・パーク（park）の NPC の考え：どこに何を置くか・オークションでいくらまで出すか・聞かれて何と答えるか。
 *
 * ここへ渡すのは、全員に見えている事（ParkPub）と自分の端末・覚えている事（ParkSeat）だけ。
 * 一番よい場所・ほかの人の軍資金・話が嘘かどうかは、この中からは見えない（matches/park.ts の truth に分けてある）。
 */
import { NEUTRAL_PERSONALITY, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { hashString, type Rng } from '../core/rng';
import { skill, type AiCtx } from './types';
import DATA from '../data/park.json';

const A = DATA.approved, P = DATA.provisional, N = DATA.npc;

export type ParkGroup = 'thrill' | 'calm' | 'shop' | 'mascot';
export type ParkItemId = string;
export interface ParkItem { id: ParkItemId; g: ParkGroup; p: number; m: number; ind?: number; flat?: number; tool?: number; k?: 'big' | 'cheap' | 'mid' }
export const PARK_ITEMS = DATA.items as ParkItem[];
export const PARK_LOTS = DATA.lots as ParkItem[];
export const PARK_ITEM: Record<ParkItemId, ParkItem> = Object.fromEntries([...PARK_ITEMS, ...PARK_LOTS].map((i) => [i.id, i]));
export const PARK_GROUPS: ParkGroup[] = ['thrill', 'calm', 'shop', 'mascot'];
export type ParkPair = [ParkItemId, ParkItemId, number];
export const PARK_PLUS = DATA.plus as ParkPair[];
export const PARK_MINUS = DATA.minus as ParkPair[];

// ---------- 地図 ----------
const W = A.cols, H = A.rows;
export const PARK_CELLS = Array.from({ length: W * H }, (_, i) => i + 1);
export const parkRow = (c: number) => Math.floor((c - 1) / W);
export const parkCol = (c: number) => (c - 1) % W;
export const parkDist = (a: number, b: number) => Math.abs(parkRow(a) - parkRow(b)) + Math.abs(parkCol(a) - parkCol(b));
export const parkNear = (c: number) => PARK_CELLS.filter((x) => parkDist(x, c) === 1);
/**
 * 場所の言い方。大きい順に：back・front・left・right・center・mid（真ん中の列）、r0〜（横の列）、c0〜（縦の列）、n番号。
 */
export type ParkZone = string;
export function inZone(z: ParkZone, c: number): boolean {
  const r = parkRow(c), k = parkCol(c), n = Number(z.slice(1));
  switch (z) {
    case 'back': return r < 2;
    case 'front': return r > 1;
    case 'left': return k < 2;
    case 'right': return k > 2;
    case 'center': return k > 0 && k < 4 && (r === 1 || r === 2);
    case 'mid': return k === 2;
    default: return z[0] === 'r' ? r === n : z[0] === 'c' ? k === n : z[0] === 'n' ? c === n : false;
  }
}
export const zoneCells = (z: ParkZone) => PARK_CELLS.filter((c) => inZone(z, c));
export const PARK_BIG: ParkZone[] = ['back', 'front', 'left', 'right', 'center'];
const OPPOSITE: Record<ParkZone, ParkZone> = { back: 'front', front: 'back', left: 'right', right: 'left', center: 'front' };
/** ふつうに考えて向いていそうな場所（当たるとは限らない） */
export const PARK_SENSE: Record<ParkGroup, ParkZone> = { thrill: 'back', calm: 'center', shop: 'front', mascot: 'front' };

// ---------- 見えている事・覚えている事 ----------
/** 端末に届いたヒント（いつも本当） */
export interface ParkHint { r: number; k: 'group' | 'item' | 'combo'; g?: ParkGroup; it?: ParkItemId; z?: ParkZone; /** 0＝大まか、1＝行か列まで、2＝番号（調査員） */ fine?: number; pair?: ParkPair; told?: CharId[] }
/** 人が話した事 */
export interface ParkSay {
  id: number; r: number; by: CharId; to: CharId;
  kind: 'num' | 'zone' | 'combo' | 'no' | 'unk';
  it?: ParkItemId; g?: ParkGroup; c?: number; z?: ParkZone;
  /** 増えたと言った人数 */
  gain?: number;
  /** その物を置いたと言ったラウンド */
  pr?: number;
  /** その日は雨だった（言う人数は晴れの日の数なので、「晴れなら」と付ける。大画面で全員に見えている事だけで決まる） */
  wet?: boolean;
  /** 何をもとに話したか（own＝自分が置いた、hint＝届いたヒント、hear＝人から聞いた、grp＝仲間のヒント） */
  src?: 'own' | 'hint' | 'hear' | 'grp';
  good?: boolean;
  pair?: ParkPair;
  /** 「全部教えて」への答えの1つ */
  all?: boolean;
  /** 聞かれた物を知らないので、代わりに話した（聞かれた物） */
  alt?: ParkItemId;
  /** 自分が置いてみた後の感じ方 */
  felt?: 'good' | 'mid' | 'bad';
  /** 本人に確かめた */
  conf?: boolean;
}
export interface ParkCombo { pair: ParkPair; src: 'hint' | 'own' | CharId; r: number }
export interface ParkResult { c: number; /** 晴れで、ふつうに置いた時の人数 */ b: number; /** その日に実際に増えた人数（隣の分も） */ gain: number; r: number; rain: boolean }
export type ParkAct = { t: 'pass' } | { t: 'place'; it: ParkItemId; c: number };
export interface ParkCrowd { item: number; /** 天気の前・前売り券の前の人数 */ dry: number; ticket: number; rain: number; combos: { pair: ParkPair; a: number; b: number; double?: boolean; fresh?: boolean }[]; sum: number }
/** ためしに遊ばせる時の決まった遊び方（自動対戦の確認だけ） */
export interface ParkStyle { mute?: boolean; noAuction?: boolean; rush?: boolean; hold?: number; random?: boolean; asks?: number }
export interface ParkSeat {
  id: CharId; gold: number; total: number;
  /** 番号 → 置いた物 */
  park: Record<number, ParkItemId>;
  /** オークションで落とした物・代金を払った物 */
  own: ParkItemId[];
  days: number[]; act?: ParkAct; hist: ({ r: number } & ParkAct)[]; last?: ParkCrowd;
  hints: ParkHint[]; fresh?: ParkHint; field: ParkItemId[];
  heard: ParkSay[]; combos: ParkCombo[]; results: Record<ParkItemId, ParkResult>;
  trust: Partial<Record<CharId, number>>; rel: Partial<Record<CharId, number>>; give: Partial<Record<CharId, number>>; asked: Partial<Record<CharId, number>>;
  /** 嘘を言い当てられた相手とラウンド（しばらく正直になる） */
  caught: Partial<Record<CharId, number>>;
  /** 嘘をつかない相手（真同盟・恋人・正直な宿敵） */
  honest: CharId[];
  /** 「全部教えて」と聞いたラウンド */
  askedAll: Partial<Record<CharId, number>>;
  taste: Record<ParkItemId, number>;
  ticketUsed?: number;
  style?: ParkStyle;
}
export interface ParkPub {
  players: CharId[]; r: number; ponds: number[]; rain: boolean; /** 次のラウンドの雨の見込み（%） */ fore: number;
  /** 大画面（10人単位。伏せた回は null） */
  board: { r: number; rain: boolean; day: Partial<Record<CharId, number>> | null; tot: Partial<Record<CharId, number>> | null }[];
  lots: Record<number, ParkItemId[]>;
  sold: { r: number; lot: ParkItemId; who: CharId | null; price: number }[];
  salt: number;
}
export interface ParkMind { pub: ParkPub; me: ParkSeat }

export const parkFree = (pub: Pick<ParkPub, 'ponds'>) => PARK_CELLS.filter((c) => !pub.ponds.includes(c));
export const parkCellOf = (s: Pick<ParkSeat, 'park'>, it: ParkItemId): number => { for (const c in s.park) if (s.park[c] === it) return Number(c); return 0; };
export const parkPrice = (s: Pick<ParkSeat, 'own'>, it: ParkItemId) => (s.own.includes(it) ? 0 : PARK_ITEM[it].p);
/** まだ置いていない物 */
export const parkLeft = (s: ParkSeat) => [...PARK_ITEMS, ...PARK_LOTS.filter((x) => !x.tool && s.own.includes(x.id))].filter((i) => !parkCellOf(s, i.id));

// ---------- 人柄 ----------
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export interface ParkTraits { lie: number; open: number; susp: number; auc: number; show: number; bluff: number; save: number; smart: number }
export function parkTraits(id: CharId, ctx?: Pick<AiCtx, 'stats' | 'noise'>): ParkTraits {
  const def = NPC_BY_ID[id as NpcId];
  const p = def?.personality ?? NEUTRAL_PERSONALITY;
  const v = (n: number) => n / 10;
  return {
    lie: v(p.honesty) >= N.lie.honest || !def ? 0 : clamp(N.lie.a + v(p.scheming) * N.lie.s - v(p.honesty) * N.lie.h, 0, N.lie.max),
    open: (v(p.warmth) - 5) * 3,
    susp: 0.1 + v(p.suspicion) * 0.07,
    auc: 0.85 + v(p.risk) * 0.02,
    show: 0.78 + v(p.dominance) * 0.03,
    bluff: clamp((v(p.scheming) - 4) * 0.08, 0, 0.4),
    save: N.keepRoom * (0.6 + v(p.rational) * 0.08),
    // 推理の力：論理。難易度と競技の主な能力のぶれ（noise）が分かる時はそちら
    smart: clamp(ctx ? 0.95 - ctx.noise * 0.4 + 0.1 * skill(ctx.stats.logic) : 0.5 + 0.45 * skill(def?.stats.logic ?? 6), 0.35, 0.97),
  };
}

// ---------- 読み ----------
const CACHE = new WeakMap<ParkSeat, { key: string; bel: Record<string, number[]>; ev: Record<string, Record<number, number>> }>();
function memo(m: ParkMind) {
  const s = m.me;
  const key = [m.pub.r, s.hints.length, s.heard.length, s.heard[s.heard.length - 1]?.id ?? 0, s.hist.length, Object.values(s.trust).reduce((a, b) => a! + b!, 0)].join('|');
  let c = CACHE.get(s);
  if (!c || c.key !== key) { c = { key, bel: {}, ev: {} }; CACHE.set(s, c); }
  return c;
}
/** その物の一番よい場所が、空いているマスのどれらしいか（合計 1） */
export function parkBelief(m: ParkMind, it: ParkItemId): number[] {
  const c0 = memo(m);
  if (c0.bel[it]) return c0.bel[it];
  const s = m.me, item = PARK_ITEM[it];
  const w = parkFree(m.pub).map((c) => {
    let v = inZone(PARK_SENSE[item.g], c) ? 1.8 : 1;
    for (const h of s.hints) {
      if (h.k === 'group' && h.g === item.g) v *= inZone(h.z!, c) ? 3 : 0.8;
      if (h.k === 'item' && h.it === it) v *= inZone(h.z!, c) ? 1 : 0.004;
    }
    for (const a of s.heard) {
      if (a.kind !== 'num' && a.kind !== 'zone') continue;
      if (a.g ? a.g !== item.g : a.it !== it) continue;
      const t = clamp((s.trust[a.by] ?? 0.4) * (a.src === 'hear' ? 0.75 : 1), 0.02, 0.97);
      if (a.kind === 'num' && a.gain !== undefined) v *= (1 - t) * 0.35 + t * Math.exp(-((P.near[parkDist(c, a.c!)] - a.gain / item.m) ** 2) / 0.03);
      else if (a.kind === 'num') v *= (1 - t) * 0.35 + t * [1, 0.75, 0.45, 0.22, 0.1, 0.06, 0.05, 0.05][parkDist(c, a.c!)];
      else v *= inZone(a.z!, c) ? 1 : 1 - t * (a.g ? 0.55 : 0.85);
    }
    const o = s.results[it];
    if (o) v *= Math.exp(-((P.near[parkDist(c, o.c)] - o.b / item.m) ** 2) / 0.02) + 0.002;
    return v;
  });
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return (c0.bel[it] = w.map((x) => x / sum));
}
/** そのマスに置いた時に見こめる人数 */
export function parkExpect(m: ParkMind, it: ParkItemId): Record<number, number> {
  const c0 = memo(m);
  if (c0.ev[it]) return c0.ev[it];
  const free = parkFree(m.pub), item = PARK_ITEM[it], out: Record<number, number> = {};
  if (item.flat) for (const c of free) out[c] = item.m;
  else {
    const b = parkBelief(m, it);
    for (const c of free) out[c] = item.m * free.reduce((v, q, i) => v + b[i] * P.near[parkDist(c, q)], 0);
  }
  return (c0.ev[it] = out);
}
const maxOf = (o: Record<number, number>) => Math.max(...Object.values(o));
/** 一番よさそうだと思っているマス */
function guessCell(m: ParkMind, it: ParkItemId): number {
  const free = parkFree(m.pub), b = parkBelief(m, it);
  return free[b.indexOf(Math.max(...b))];
}
const samePair = (x: ParkPair, a: ParkItemId, b: ParkItemId) => (x[0] === a && x[1] === b) || (x[1] === a && x[0] === b);
function synergy(m: ParkMind, it: ParkItemId, c: number): number {
  const s = m.me;
  let v = 0;
  for (const n of parkNear(c)) {
    const o = s.park[n];
    if (!o) continue;
    if (it === 'parade' || o === 'parade') v += P.parade;
    for (const k of s.combos) if (samePair(k.pair, it, o)) { const t = k.src === 'hint' || k.src === 'own' ? 1 : s.trust[k.src] ?? 0.4; if (t > 0.4) v += k.pair[2] * t; }
  }
  return v;
}

// ---------- 置く ----------
const roundsLeft = (m: ParkMind) => A.rounds - m.pub.r + 1;
/** 次のオークションまで残しておくゴールド */
function keepGold(m: ParkMind, t: ParkTraits): number {
  if (m.me.style?.noAuction) return 0;
  const n = P.auctionAt.find((r) => r > m.pub.r);
  return n ? t.save * (n === P.auctionAt[0] ? 1 : 0.6) : 0;
}
/** 残りの回と軍資金で、客の合計が一番多くなる組（いま思っている場所での見こみで数える） */
export function spread(m: ParkMind, left: number, gold: number): ParkItem[] {
  const w = Math.max(0, Math.floor(gold)), T = Array.from({ length: left + 1 }, () => Array.from({ length: w + 1 }, () => ({ v: 0, set: [] as ParkItem[] })));
  for (const it of parkLeft(m.me)) {
    const v = Math.max(maxOf(parkExpect(m, it.id)), it.m * 0.72) * (m.me.taste[it.id] ?? 1), pr = parkPrice(m.me, it.id);
    for (let l = left; l > 0; l--) for (let q = w; q >= pr; q--) { const o = T[l - 1][q - pr]; if (o.v + v > T[l][q].v) T[l][q] = { v: o.v + v, set: [...o.set, it] }; }
  }
  return T[left][w].set;
}
/** 天気の見込みで、あしたの集まり方が何倍になりそうか */
const tomorrow = (m: ParkMind, it: ParkItem) => 1 + (m.pub.fore / 100) * ((it.ind ? P.rainIn : P.rainOut) - 1);
/**
 * 残りの回と軍資金で置ける物を選び、その中で「あとに回しても得が小さい物」から置く。
 * 場所をもう知っている物ほど今置き、まだ分からない大物は話を集めてから置く。
 */
export function parkThink(m: ParkMind, ctx: AiCtx): ParkAct {
  const s = m.me, st = s.style ?? {}, t = parkTraits(s.id, ctx), r = m.pub.r, left = roundsLeft(m);
  const cells = parkFree(m.pub).filter((c) => !s.park[c]);
  const nz = () => 1 + (ctx.rng.next() - 0.5) * (1 - t.smart) * 1.2;
  let gold = s.gold - keepGold(m, t);
  const plan: ParkItem[] = [];
  // 軍資金の割り振りを考える人は、高い物で使い切って後の回に何も置けなくなる買い方をしない
  if (!st.rush && !st.random && ctx.rng.next() < t.smart * 0.55) plan.push(...spread(m, left, gold));
  if (!plan.length) for (const it of parkLeft(s).sort((a, b) => b.m * (s.taste[b.id] ?? 1) - a.m * (s.taste[a.id] ?? 1))) {
    if (plan.length >= left) break;
    const pr = parkPrice(s, it.id);
    if (pr === 0 || pr <= gold) { plan.push(it); gold -= pr; }
  }
  const opts: { it: ParkItemId; c: number; s: number }[] = [];
  for (const it of plan) {
    if (st.hold && st.hold > r && it.m >= 46) continue;
    const e = parkExpect(m, it.id);
    let bv = -1, bc = 0;
    for (const c of cells) {
      const v = (e[c] * (1 + ((hashString(`${m.pub.salt}|${s.id}|${c}`) % 11) - 5) * 0.012) + synergy(m, it.id, c)) * nz();
      if (v > bv) { bv = v; bc = c; }
    }
    if (!bc) continue;
    const now = bv * (m.pub.rain ? (it.ind ? P.rainIn : P.rainOut) : 1);
    const q = bv / it.m;
    // 戦略の高い人ほど、大物を場所が分かるまで取っておく
    const wait = 0.7 + 0.35 * skill(ctx.stats.strategy);
    let fut = 0;
    for (let w = 1; w <= 5 && r + w <= A.rounds; w++) fut = Math.max(fut, (q + Math.max(0, 0.85 - q) * Math.min(1, w / Math.max(1, 9 - r)) * 0.85) * it.m * (w === 1 ? 1 + (tomorrow(m, it) - 1) * t.smart : 1));
    const v = now - fut * wait + (s.own.includes('ticket') && !s.ticketUsed ? now * (P.ticketRate - 1) : 0);
    opts.push({ it: it.id, c: bc, s: st.rush ? it.m : st.random ? ctx.rng.next() : v });
  }
  opts.sort((a, b) => b.s - a.s);
  return opts[0] ? { t: 'place', it: opts[0].it, c: opts[0].c } : { t: 'pass' };
}

// ---------- オークション ----------
/** 残りの回と軍資金で見こめる客の合計（[置く数][ゴールド]） */
function outlook(m: ParkMind): number[][] {
  const L = roundsLeft(m), w = Math.max(0, m.me.gold);
  const T = Array.from({ length: L + 1 }, () => new Array<number>(w + 1).fill(0));
  for (const it of parkLeft(m.me)) {
    const v = Math.max(maxOf(parkExpect(m, it.id)), it.m * 0.72), pr = parkPrice(m.me, it.id);
    for (let l = L; l > 0; l--) for (let q = w; q >= pr; q--) T[l][q] = Math.max(T[l][q], T[l - 1][q - pr] + v);
  }
  for (let l = 1; l <= L; l++) for (let q = 0; q <= w; q++) T[l][q] = Math.max(T[l][q], T[l - 1][q], q ? T[l][q - 1] : 0);
  return T;
}
function lotWorth(m: ParkMind, lot: ParkItemId): number {
  const s = m.me, x = PARK_ITEM[lot];
  if (lot === 'ticket') return (P.ticketRate - 1) * Math.max(0, ...parkLeft(s).filter((i) => parkPrice(s, i.id) <= s.gold).map((i) => Math.max(maxOf(parkExpect(m, i.id)), i.m * 0.7)));
  if (lot === 'speaker') return Math.min(3, (roundsLeft(m) - 1) / 2) * 13 * (s.combos.length > 1 ? 1 : 0.75);
  if (lot === 'map') return parkSurveyPick(m)?.[1] ?? 0;
  return Math.max(maxOf(parkExpect(m, lot)), x.m * 0.66) + (lot === 'parade' ? 2.6 * P.parade : 0);
}
/** 調査員に調べてもらう物（知らない分が一番大きい物）と、その得 */
export function parkSurveyPick(m: ParkMind): [ParkItemId, number] | null {
  const s = m.me;
  return parkLeft(s).filter((i) => !i.flat && parkPrice(s, i.id) <= s.gold).map((i): [ParkItemId, number] => [i.id, i.m - maxOf(parkExpect(m, i.id))]).sort((a, b) => b[1] - a[1])[0] ?? null;
}
/** その品に、いくらまで出すか */
export function parkLimit(m: ParkMind, lot: ParkItemId, rng: Rng): number {
  const s = m.me, t = parkTraits(s.id), x = PARK_ITEM[lot];
  if (s.style?.noAuction || s.gold < x.p) return 0;
  const T = outlook(m), L = roundsLeft(m), w = s.gold, V = T[L][w], worth = lotWorth(m, lot), l = x.tool ? L : L - 1;
  let b = 0;
  for (let q = x.p; q <= w; q++) if (T[l][w - q] + worth >= V) b = q;
  b *= t.auc * (x.k === 'big' ? t.show : 1) * (0.88 + rng.next() * 0.24);
  const lots = m.pub.lots[m.pub.r] ?? [];
  if (x.k !== 'big' && lots.indexOf(lot) < lots.length - 1) b *= 0.7;
  // 駆け引きの好きな人は、欲しくない品でも値をつり上げる
  if (rng.next() < t.bluff) b = Math.max(b, Math.min(s.gold * 0.4, x.k === 'big' ? 28 : 9));
  return Math.min(s.gold, Math.round(b));
}
/** オークションの前に口にする「気になる品」（腹黒い人は半分ほどはぐらかす） */
export function parkFancy(m: ParkMind, rng: Rng): ParkItemId | null {
  const r = P.auctionAt.find((x) => x > m.pub.r), lots = r ? m.pub.lots[r] : undefined;
  if (!lots) return null;
  const w = lots.map((l): [ParkItemId, number] => [l, lotWorth(m, l)]).sort((a, b) => b[1] - a[1]);
  return parkTraits(m.me.id).lie > 0.3 && rng.next() < 0.5 ? w[rng.int(1, w.length - 1)][0] : w[0][0];
}

// ---------- 話す ----------
/** 大画面で自分より上にいる首位の人には、よい場所を渡したくない（差が大きいほど。真同盟・恋人は別） */
function ahead(m: ParkMind, to: CharId): number {
  const s = m.me, tot = [...m.pub.board].reverse().find((b) => b.tot)?.tot;
  if (!tot || m.pub.r < 4 || s.honest.includes(to)) return 0;
  const top = Math.max(...Object.values(tot).map((v) => v ?? 0)), gap = (tot[to] ?? 0) - (tot[s.id] ?? 0);
  return (tot[to] ?? 0) >= top && gap > 0 ? Math.min(18, 6 + gap * 0.15) : 0;
}
/** 話してもよいと思う度合い（0〜100） */
export function parkClose(m: ParkMind, to: CharId): number {
  const s = m.me, give = s.give[to] ?? 0, wary = ahead(m, to);
  return clamp(-wary + (s.rel[to] ?? 40) + ((s.trust[to] ?? 0.4) - 0.62) * 150 + Math.min(24, give * 10) - Math.max(0, (s.asked[to] ?? 0) - 1 - give * 2) * 6, 0, 100);
}
function lieRate(m: ParkMind, to: CharId): number {
  const s = m.me, t = parkTraits(s.id);
  if (!t.lie || s.honest.includes(to)) return 0;
  const k = Math.min(1, parkClose(m, to) / 80);
  let v = t.lie * (1 - k * (1 - N.friendLie)) + Math.max(0, 0.55 - (s.trust[to] ?? 0.4)) * N.back;
  if ((s.caught[to] ?? -9) >= m.pub.r - 2) v *= 0.35;
  return Math.min(0.9, v);
}
type Know = { t: 'own'; r: ParkResult } | { t: 'hint'; h: ParkHint } | { t: 'hear'; a: ParkSay } | { t: 'grp'; h: ParkHint } | null;
/** その物について知っている事。to がいる時は、その人から聞いた話を本人へ返さない */
export function parkKnow(s: ParkSeat, it: ParkItemId, to?: CharId): Know {
  const r = s.results[it];
  if (r) return { t: 'own', r };
  const h = s.hints.filter((x) => x.k === 'item' && x.it === it).sort((a, b) => (b.fine ?? 0) - (a.fine ?? 0))[0];
  if (h) return { t: 'hint', h };
  const a = [...s.heard].reverse().find((x) => x.it === it && x.kind === 'num' && x.by !== to && (s.trust[x.by] ?? 0) > 0.45);
  if (a) return { t: 'hear', a };
  const g = s.hints.find((x) => x.k === 'group' && x.g === PARK_ITEM[it].g);
  return g ? { t: 'grp', h: g } : null;
}
export type ParkLie = 'num' | 'zone' | 'combo';
/** 返事。lie は話した本人だけが知っている */
export interface ParkAnswer { say: Omit<ParkSay, 'id'>; lie?: ParkLie }
const roughZone = (c: number, rng: Rng): ParkZone => rng.pick([...['back', 'front'].filter((z) => inZone(z, c)), ...['left', 'right', 'mid'].filter((z) => inZone(z, c))]);
/** 細かい場所を、大まかな言い方に直す */
function blur(m: ParkMind, z: ParkZone): ParkZone {
  if (PARK_BIG.includes(z) || z === 'mid') return z;
  const cs = zoneCells(z).filter((c) => !m.pub.ponds.includes(c));
  return ['back', 'front', 'left', 'right', 'mid'].find((q) => cs.every((c) => inZone(q, c))) ?? 'back';
}
type Base = Pick<ParkSay, 'r' | 'by' | 'to'>;
/** 嘘：自分が良いと思う場所から遠い番号か、反対の方角 */
function fake(m: ParkMind, it: ParkItemId, base: Base, k: Know, rng: Rng): ParkAnswer {
  const ref = k?.t === 'own' ? k.r.c : guessCell(m, it);
  // 自分がよく伸びた場所を「伸びなかった」と言って遠ざける（「伸びなかった」が必ず本当、と読まれないように）
  if (k?.t === 'own' && k.r.b / PARK_ITEM[it].m > 0.6 && rng.next() < 0.22) return { say: { ...base, kind: 'zone', it, z: roughZone(ref, rng), src: 'own', good: false }, lie: 'zone' };
  const far = parkFree(m.pub).filter((c) => parkDist(c, ref) >= 3 && !(k?.t === 'hint' && inZone(k.h.z!, c)));
  if (rng.next() < 0.68 && far.length) return { say: { ...base, kind: 'num', it, c: rng.pick(far), src: 'own', ...(k?.t === 'own' ? { gain: k.r.b, pr: k.r.r } : {}) }, lie: 'num' };
  const z = k && k.t !== 'own' && k.t !== 'hear' && OPPOSITE[k.h.z!] ? OPPOSITE[k.h.z!] : rng.pick(['back', 'front', 'left', 'right'].filter((q) => !inZone(q, ref)));
  return { say: { ...base, kind: 'zone', it, z, src: 'own', good: true }, lie: 'zone' };
}
const untold = (s: ParkSeat, to: CharId) => [...s.hints].reverse().find((h) => !h.told?.includes(to) && h.fine !== 2);
export const parkUntold = untold;
/** 「○○はどこがいい？」 */
export function parkAnswer(m: ParkMind, to: CharId, it: ParkItemId, rng: Rng): ParkAnswer {
  const s = m.me, base: Base = { r: m.pub.r, by: s.id, to }, k = parkKnow(s, it, to), lie = lieRate(m, to), c = parkClose(m, to) + parkTraits(s.id).open;
  const no: ParkAnswer = { say: { ...base, kind: 'no', it } };
  if (!k || (k.t === 'grp' && s.hints.length > 2)) {
    if (rng.next() < lie * 0.35) return fake(m, it, base, null, rng);
    const alt = c >= 30 && rng.next() < 0.7 ? rng.shuffle(s.hints.filter((h) => h.k === 'item' && h.fine !== 2 && h.it !== it && !h.told?.includes(to)))[0] : undefined;
    if (alt) { (alt.told ??= []).push(to); return { say: { ...base, kind: 'zone', it: alt.it, alt: it, z: c >= 55 ? alt.z! : blur(m, alt.z!), src: 'hint', good: true } }; }
    if (!k) return { say: { ...base, kind: 'unk', it } };
  }
  const good = k!.t === 'own' && (k as { r: ParkResult }).r.b / PARK_ITEM[it].m > 0.6;
  if (rng.next() < lie * (good || k!.t !== 'own' ? 1 : 0.6)) return fake(m, it, base, k, rng);
  const q = rng.next();
  if (k!.t === 'own') {
    const r = (k as { r: ParkResult }).r;
    const zone: ParkAnswer = { say: { ...base, kind: 'zone', it, z: roughZone(r.c, rng), src: 'own', good } };
    const num: ParkAnswer = { say: { ...base, kind: 'num', it, c: r.c, src: 'own', pr: r.r } };
    if (c >= 74 || (!good && c >= 30 && q < 0.6)) return { say: { ...num.say, gain: r.b } };
    if (c >= 46) return q < 0.42 ? num : q < 0.9 ? zone : no;
    return q < (c >= 24 ? 0.55 : 0.22) ? zone : no;
  }
  if (k!.t === 'hint') {
    const h = (k as { h: ParkHint }).h;
    if (h.fine === 2) return c >= 60 ? { say: { ...base, kind: 'zone', it, z: h.z!, src: 'hint', good: true } } : no;
    if (c >= 60 || (c >= 30 && q < 0.55)) { (h.told ??= []).push(to); return { say: { ...base, kind: 'zone', it, z: h.z!, src: 'hint', good: true } }; }
    return c >= 30 || q < 0.2 ? { say: { ...base, kind: 'zone', it, z: blur(m, h.z!), src: 'hint', good: true } } : no;
  }
  if (k!.t === 'hear') return c >= 50 || q < 0.3 ? { say: { ...base, kind: 'num', it, c: (k as { a: ParkSay }).a.c, src: 'hear' } } : no;
  return c >= 30 || q < 0.4 ? { say: { ...base, kind: 'zone', it, g: PARK_ITEM[it].g, z: (k as { h: ParkHint }).h.z!, src: 'grp', good: true } } : { say: { ...base, kind: 'unk', it } };
}
export type ParkAllMode = 'all' | 'some' | 'no' | 'none';
/** 「今までに、何をどこに置いた？」 */
export function parkAnswerAll(m: ParkMind, to: CharId, rng: Rng): { mode: ParkAllMode; list: ParkAnswer[] } {
  const s = m.me, base: Base = { r: m.pub.r, by: s.id, to }, c = parkClose(m, to) + parkTraits(s.id).open * 0.6;
  const own = Object.values(s.park).filter((it) => s.results[it]).sort((a, b) => s.results[a].r - s.results[b].r);
  if (!own.length) return { mode: 'none', list: [] };
  const num = (it: ParkItemId, gain: boolean): ParkAnswer => { const r = s.results[it]; return { say: { ...base, all: true, kind: 'num', it, c: r.c, src: 'own', pr: r.r, ...(gain ? { gain: r.b } : {}) } }; };
  const lie = lieRate(m, to);
  const cheat = (it: ParkItemId): ParkAnswer => { const f = fake(m, it, base, parkKnow(s, it), rng); return { say: { ...f.say, all: true }, lie: f.lie }; };
  // 全部話すと言いながら、腹黒い人は1つか2つ混ぜる
  if (c >= N.allAt || (s.honest.includes(to) && c >= N.allAt - 20)) return { mode: 'all', list: own.map((it) => (rng.next() < lie * N.lieInAll ? cheat(it) : num(it, true))) };
  if (c < 14 && rng.next() > lie) return { mode: 'no', list: [] };
  const n = clamp(Math.round(own.length * (c >= 34 ? 0.6 : 0.35) + rng.next() - 0.5), 1, own.length);
  const list = rng.shuffle([...own]).slice(0, n).sort((a, b) => s.results[a].r - s.results[b].r).map((it): ParkAnswer => {
    if (rng.next() < lie) return cheat(it);
    const r = s.results[it], q = rng.next();
    if (c >= 34 ? q < 0.6 : false) return num(it, true);
    if (q < (c >= 34 ? 0.75 : 0.25)) return num(it, false);
    return { say: { ...base, all: true, kind: 'zone', it, z: roughZone(r.c, rng), src: 'own', pr: r.r, good: r.b / PARK_ITEM[it].m > 0.6 } };
  });
  return { mode: 'some', list };
}
/** 「最近届いたヒント、何だった？」 */
export function parkAnswerHint(m: ParkMind, to: CharId, rng: Rng): ParkAnswer {
  const s = m.me, base: Base = { r: m.pub.r, by: s.id, to }, c = parkClose(m, to) + parkTraits(s.id).open, h = untold(s, to);
  if (!h) return { say: { ...base, kind: 'no' } };
  (h.told ??= []).push(to);
  if (rng.next() < lieRate(m, to)) {
    if (h.k === 'combo' && rng.next() < 0.6) {
      const x = rng.pick(PARK_PLUS.filter((q) => !s.combos.some((k) => samePair(k.pair, q[0], q[1]))));
      return { say: { ...base, kind: 'combo', pair: x, it: x[0], src: 'hint' }, lie: 'combo' };
    }
    if (h.k === 'group') return { say: { ...base, kind: 'zone', g: h.g, it: PARK_ITEMS.find((i) => i.g === h.g)!.id, z: OPPOSITE[h.z!] ?? 'front', src: 'grp', good: true }, lie: 'zone' };
    const it = h.it ?? rng.pick(PARK_ITEMS.filter((i) => i.p > 5)).id;
    const avoid = h.it ? zoneCells(h.z!) : [guessCell(m, it)];
    const zs = (h.fine ? ['r0', 'r1', 'r2', 'r3', 'c0', 'c1', 'c2', 'c3', 'c4'] : PARK_BIG).filter((z) => !avoid.some((x) => inZone(z, x)));
    if (zs.length) return { say: { ...base, kind: 'zone', it, z: rng.pick(zs), src: 'hint', good: true }, lie: 'zone' };
  }
  if (c < 18 || (c < 34 && rng.next() < 0.5)) return { say: { ...base, kind: 'no' } };
  if (h.k === 'combo') return { say: { ...base, kind: 'combo', pair: h.pair, it: h.pair![0], src: 'hint' } };
  if (h.k === 'group') return { say: { ...base, kind: 'zone', g: h.g, it: PARK_ITEMS.find((i) => i.g === h.g)!.id, z: h.z, src: 'grp', good: true } };
  return { say: { ...base, kind: 'zone', it: h.it, z: c >= 48 ? h.z! : blur(m, h.z!), src: 'hint', good: true } };
}
/** いま場所を知りたい物（大きくて、まだ場所がはっきりしない物から） */
export function parkWants(m: ParkMind): ParkItemId[] {
  return PARK_ITEMS.filter((i) => !m.me.results[i.id] && i.p <= m.me.gold)
    .map((i): [ParkItemId, number] => [i.id, (1 - Math.max(...parkBelief(m, i.id))) * i.m]).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
}
/** 開園前とオークションの前に、窓口でゴールドに換えるメダルの枚数 */
export function parkMedals(ctx: AiCtx, bank: number, rounds: number): number {
  const p = ctx.personality, want = (p.ambition + p.risk - p.greed) / 100;
  const share = clamp(0.2 + want * 0.2 + (ctx.rng.next() - 0.5) * 0.2, 0, 0.6) * (rounds > 10 ? 1 : 0.5);
  return Math.round(bank * share);
}
