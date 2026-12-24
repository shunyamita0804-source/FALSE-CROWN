/**
 * クラウン・パーク（DAY8・5人のクラウン・マッチ。docs/park.md）。
 *
 * - 各自が端末で自分のパークを作る。12ラウンド、1ラウンドに1つだけ物を置き、その日に置いた物の客だけを合計に足す。
 * - 物ごとに一番よい場所（全員同じ・毎回変わる）があり、近いほど客が多い。隣どうしで増える組と減る組がある。雨の日は屋外が減り、屋内が増える。
 * - 端末に届くヒントは2ラウンドに1回だけ。あとは席を離れて、人から聞き出す（1ラウンドに全員合わせて5回まで、時計は無い。嘘もある）。
 * - 5・9ラウンド目の前に、手持ちのゴールドで競るオークション。メダルは受付でゴールドに換えられる（1枚の額は park.json の medalGold、上限なし）。
 * - 大画面の順位は10人単位で、最後の2ラウンドは伏せる。最後に一番客を集めた人の勝ち。
 * - 本当の場所と「話が嘘だったか」は truth に分け、NPC の考え（park_ai.ts）と画面には渡さない。
 */
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { deskPay } from '../core/desk';
import { Rng, type RngState } from '../core/rng';
import { t } from '../i18n/i18n';
import type { AiCtx, MatchEngine, StageInfo } from './types';
import {
  PARK_BIG, PARK_GROUPS, PARK_ITEM, PARK_ITEMS, PARK_LOTS, PARK_MINUS, PARK_PLUS, PARK_SENSE, PARK_CELLS,
  inZone, parkAnswer, parkAnswerAll, parkAnswerHint, parkClose, parkCol, parkDist, parkFree, parkKnow, parkLeft, parkLimit, parkMedals, parkNear, parkPrice, parkRow, parkSurveyPick, parkThink, parkTraits, parkUntold, parkWants,
  type ParkAllMode, type ParkAnswer, type ParkCombo, type ParkCrowd, type ParkGroup, type ParkItemId, type ParkLie, type ParkMind, type ParkPair, type ParkPub, type ParkSay, type ParkSeat, type ParkStyle, type ParkZone,
} from './park_ai';
import DATA from '../data/park.json';

export * from './park_ai';
export const PARK_ID = 'park';
export const PARK_CONF = DATA;
const A = DATA.approved, P = DATA.provisional, N = DATA.npc;

export type ParkPhase = 'prep' | 'auction' | 'place' | 'open' | 'talk' | 'result' | 'done';
/** いま競っている品 */
export interface ParkAuction {
  k: number; lot: ParkItemId; price: number; lead: CharId | null;
  /** その品に出すつもりの上限（NPC の心の中。画面には出さない） */
  limit: Partial<Record<CharId, number>>;
  /** 主人公が見送った */
  out: boolean;
  /** 声が途切れてからの間（3 で落札） */
  quiet: number;
  bids: number;
  sold: boolean;
  /** 主人公が調査員を落とした：調べる物を選ぶまで次へ進めない */
  survey: boolean;
}
/** 会話の時間に、主人公へ話しかけたい人 */
export interface ParkWant { who: CharId; it?: ParkItemId; /** 聞いた話が外れた、という文句（その話の番号） */ gripe?: number }
/** 主人公の問いかけへの返事（画面が台詞にする） */
export interface ParkReply {
  who: CharId; q: 'item' | 'all' | 'hint' | 'tell' | 'conf' | 'gripe';
  says?: number[]; mode?: ParkAllMode;
  /** 教えた・確かめた時の受け止め方。ok 信じた／doubt 疑った／refuse 断られた／wrong 主人公の見立て違い（自分の数字は確か）／few 同じく自分の数字は確かで、少なかったという話／heard 聞いたまま話しただけ／admit 嘘を認めて言い直す／slip 言い逃れ／sorry1〜3 文句への返事 */
  how?: 'ok' | 'doubt' | 'refuse' | 'wrong' | 'few' | 'heard' | 'admit' | 'slip' | 'sorry1' | 'sorry2' | 'sorry3';
}
export interface ParkTruth {
  tend: Record<ParkGroup, ParkZone>;
  best: Record<ParkItemId, number>; peak: Record<ParkItemId, number>; wob: Record<ParkItemId, number[]>;
  combos: ParkPair[];
  rain: boolean[]; fore: number[];
  rows: { day: Partial<Record<CharId, number>>; tot: Partial<Record<CharId, number>> }[];
  /** 話の番号 → どう嘘だったか（second＝本人も嘘を信じていた） */
  lies: Record<number, ParkLie | 'second'>;
}
export interface ParkState {
  players: CharId[]; priority: CharId[]; phase: ParkPhase; stage: string; serial: number; rng: RngState;
  pub: ParkPub; seats: Partial<Record<CharId, ParkSeat>>; truth: ParkTruth;
  auction: ParkAuction | null; auctioned: number[];
  said: ParkSay[]; sayNo: number;
  /** 会話の時間に、2人で話している人たち（姿を見せるため） */
  pairs: { a: CharId; b: CharId; it: ParkItemId }[];
  want: ParkWant | null; reply: ParkReply | null; talks: Partial<Record<CharId, number>>;
  bank: Partial<Record<CharId, number>>; charges: { who: CharId; r: number; paid: boolean }[]; medalPlan: Partial<Record<CharId, number>>;
  ready: Partial<Record<CharId, boolean>>;
  live: boolean;
}
export type ParkMove =
  | { t: 'ready' } | { t: 'desk' }
  | { t: 'pass' } | { t: 'place'; it: ParkItemId; c: number }
  | { t: 'bid'; v: number } | { t: 'out' } | { t: 'tick' } | { t: 'next' } | { t: 'survey'; it: ParkItemId } | { t: 'auto' }
  | { t: 'ask'; to: CharId; q: 'item'; it: ParkItemId } | { t: 'ask'; to: CharId; q: 'all' | 'hint' }
  | { t: 'tell'; to: CharId; it: ParkItemId; how: 'true' | 'zone' | 'low' | 'heard' } | { t: 'tell'; to: CharId; it: ParkItemId; how: 'cell'; c: number }
  | { t: 'refuse'; to: CharId; soft?: boolean }
  | { t: 'conf'; to: CharId; id: number } | { t: 'gripe'; k: 1 | 2 | 3 };

export interface ParkView {
  players: CharId[]; me: CharId | null; phase: ParkPhase; stage: string; pub: ParkPub; seat: ParkSeat | null;
  auction: Omit<ParkAuction, 'limit'> | null;
  bank: number; medals: number; want: ParkWant | null; reply: ParkReply | null; talks: Partial<Record<CharId, number>>; pairs: ParkState['pairs'];
  ready: CharId[]; live: boolean;
  /** 自分が話した事（自分の嘘は覚えている） */
  told: (ParkSay & { lie?: boolean })[];
  /** 試合の後だけ：答え・全員の合計・聞いた話が嘘だったか */
  result?: { truth: ParkTruth; seats: Partial<Record<CharId, ParkSeat>>; said: ParkSay[] };
}

// ---------- 小さな道具 ----------
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const parkSeat = (s: ParkState, p: CharId): ParkSeat => s.seats[p]!;
const mind = (s: ParkState, p: CharId): ParkMind => ({ pub: s.pub, me: parkSeat(s, p) });
export const parkRough = (n: number) => Math.round(n / A.rough) * A.rough;
function touch(s: ParkState, phase: ParkPhase): void { s.phase = phase; s.stage = String(++s.serial); s.ready = {}; }
/** 晴れで、そのマスに置いた時の人数 */
export function parkCrowdAt(tr: ParkTruth, it: ParkItemId, c: number): number {
  if (PARK_ITEM[it].flat) return tr.peak[it];
  const d = parkDist(tr.best[it], c);
  return Math.round(tr.peak[it] * P.near[d] * (d ? tr.wob[it][c - 1] : 1));
}
const pairIs = (x: ParkPair, a: ParkItemId, b: ParkItemId) => (x[0] === a && x[1] === b) || (x[1] === a && x[0] === b);

// ---------- 準備 ----------
function setup(players: CharId[], rng: Rng, opts: Record<string, unknown>): Pick<ParkState, 'pub' | 'truth' | 'seats'> {
  const n = rng.chance(0.5) ? 3 : 2, ponds: number[] = [];
  while (ponds.length < n) { const c = rng.pick(PARK_CELLS); if (!ponds.some((p) => parkDist(p, c) < 2)) ponds.push(c); }
  const free = parkFree({ ponds });
  const tend = Object.fromEntries(PARK_GROUPS.map((g) => [g, rng.chance(P.sense) ? PARK_SENSE[g] : rng.pick(PARK_BIG.filter((z) => z !== PARK_SENSE[g]))])) as Record<ParkGroup, ParkZone>;
  const truth: ParkTruth = { tend, best: {}, peak: {}, wob: {}, combos: [], rain: Array(A.rounds + 2).fill(false), fore: [], rows: [], lies: {} };
  const spot = (id: ParkItemId, g: ParkGroup, inside: boolean) => {
    truth.best[id] = rng.pick(free.filter((c) => inZone(tend[g], c) === inside));
    truth.peak[id] = Math.round(PARK_ITEM[id].m * (P.peak[0] + rng.next() * (P.peak[1] - P.peak[0])));
    truth.wob[id] = PARK_CELLS.map(() => P.wobble[0] + rng.next() * (P.wobble[1] - P.wobble[0]));
  };
  // 仲間の傾向から外れるのは、仲間の中で1つまで
  for (const g of PARK_GROUPS) { let odd = false; for (const it of rng.shuffle(PARK_ITEMS.filter((i) => i.g === g))) { const inside = odd || rng.chance(P.inGroup); if (!inside) odd = true; spot(it.id, g, inside); } }
  for (const it of PARK_LOTS) if (!it.tool) spot(it.id, it.g, rng.chance(P.inGroup));
  const used: Record<string, number> = {};
  for (const c of rng.shuffle([...PARK_PLUS])) {
    if (truth.combos.length >= P.combosUp) break;
    if ((used[c[0]] ?? 0) < 2 && (used[c[1]] ?? 0) < 2) { truth.combos.push(c); used[c[0]] = (used[c[0]] ?? 0) + 1; used[c[1]] = (used[c[1]] ?? 0) + 1; }
  }
  truth.combos.push(...rng.shuffle([...PARK_MINUS]).slice(0, P.combosDown));
  // 雨は 2〜3 日。前の日に見込みが出る
  for (const d of [...rng.shuffle([3, 4, 5, 6, 7, 8]).slice(0, rng.chance(0.5) ? 2 : 1), rng.chance(0.75) ? rng.int(9, 12) : rng.int(2, 8)]) truth.rain[d] = true;
  truth.fore = truth.rain.map((w, r) => (r < 2 ? 0 : w ? (rng.chance(0.75) ? 80 : 50) : rng.chance(0.8) ? 10 : 50));
  const of = (k: string) => rng.shuffle(PARK_LOTS.filter((x) => x.k === k).map((x) => x.id));
  const cheap = of('cheap'), big = of('big'), mid = of('mid');
  const lots = Object.fromEntries(P.auctionAt.map((r, i) => [r, [cheap[i], big[i], mid[i * 2], mid[i * 2 + 1]]]));
  const rel = (opts.rel ?? {}) as Partial<Record<CharId, Partial<Record<CharId, number>>>>, honest = (opts.honest ?? {}) as Partial<Record<CharId, CharId[]>>, style = (opts.style ?? {}) as Partial<Record<CharId, ParkStyle>>;
  const seats: Partial<Record<CharId, ParkSeat>> = {};
  for (const id of players) {
    const others = players.filter((p) => p !== id), susp = parkTraits(id).susp, zero = () => Object.fromEntries(others.map((o) => [o, 0]));
    const r = Object.fromEntries(others.map((o) => [o, clamp(rel[id]?.[o] ?? 40, 0, 100)]));
    seats[id] = {
      id, gold: A.base, total: 0, park: {}, own: [], days: [], hist: [], hints: [], field: [], heard: [], combos: [], results: {},
      rel: r, trust: Object.fromEntries(others.map((o) => [o, clamp(0.62 - 0.35 * susp + r[o] / 160, 0.15, 0.92)])), give: zero(), asked: zero(), caught: {}, honest: honest[id] ?? [], askedAll: {},
      taste: Object.fromEntries(PARK_ITEMS.map((i) => [i.id, 0.8 + rng.next() * 0.4])), ...(style[id] ? { style: style[id] } : {}),
    };
  }
  // 物の場所のヒントは、12種のうち数種だけが自分に届く（残りは人に聞く）。5人で全部の物が1回は出る
  const deck: ParkItemId[] = [];
  while (deck.length < P.field * players.length) deck.push(...rng.shuffle(PARK_ITEMS.map((i) => i.id)));
  for (const it of deck.slice(0, P.field * players.length)) {
    const who = rng.shuffle([...players]).filter((p) => !seats[p]!.field.includes(it)).sort((a, b) => seats[a]!.field.length - seats[b]!.field.length)[0];
    if (who) seats[who]!.field.push(it);
  }
  return { truth, seats, pub: { players: [...players], r: 1, ponds, rain: false, fore: truth.fore[2], board: [], lots, sold: [], salt: rng.int(0, 999) } };
}

/** 端末のヒント（いつも本当）。r＝届いたラウンド（0＝開園前） */
function dealHints(s: ParkState, rng: Rng, r: number): void {
  for (const p of s.players) delete parkSeat(s, p).fresh;
  if (r % P.hintGap) return;
  const n = r / P.hintGap + 1, late = n >= P.fineFrom, used: ParkItemId[] = [], groups = rng.shuffle([...PARK_GROUPS]);
  s.players.forEach((p, i) => {
    const me = parkSeat(s, p), tr = s.truth;
    let h: ParkSeat['fresh'];
    if (n <= 2) {
      let g = groups[(i + n) % groups.length];
      if (me.hints.some((x) => x.g === g)) g = rng.pick(PARK_GROUPS.filter((q) => !me.hints.some((x) => x.g === q)));
      h = { r, k: 'group', g, z: tr.tend[g] };
    } else {
      const fine = late ? 1 : 0;
      const open = tr.combos.filter((c) => !me.combos.some((k) => (k.src === 'hint' || k.src === 'own') && pairIs(k.pair, c[0], c[1])));
      const items = PARK_ITEMS.filter((x) => me.field.includes(x.id) && !me.hints.some((q) => q.it === x.id && (q.fine ?? 0) >= fine));
      if (open.length && (!items.length || rng.chance(0.3))) {
        const c = rng.pick(open);
        me.combos = me.combos.filter((k) => !pairIs(k.pair, c[0], c[1]));
        me.combos.push({ pair: c, src: 'hint', r });
        h = { r, k: 'combo', pair: c };
      } else {
        const it = items.length ? rng.weighted(items, (x) => (me.results[x.id] ? 0.6 : 1.6) * (used.includes(x.id) ? 0.35 : 1) * (x.p > 7 ? 1.3 : 0.8)).id : rng.pick(me.field);
        const b = tr.best[it];
        used.push(it);
        h = { r, k: 'item', it, fine, z: rng.pick(fine ? [`r${parkRow(b)}`, `c${parkCol(b)}`] : ['back', 'front', 'left', 'right', 'mid'].filter((z) => inZone(z, b))) };
      }
    }
    me.hints.push(h);
    me.fresh = h;
  });
}

// ---------- 進行 ----------
function startRound(s: ParkState): void {
  const r = s.pub.r;
  s.pub.rain = s.truth.rain[r];
  s.pub.fore = r < A.rounds ? s.truth.fore[r + 1] : 0;
  for (const p of s.players) { const me = parkSeat(s, p); for (const o in me.asked) me.asked[o as CharId] = Math.floor(me.asked[o as CharId]! * 0.4); }
  const i = P.auctionAt.indexOf(r);
  if (i >= 0 && !s.auctioned.includes(r)) {
    s.auctioned.push(r);
    for (const p of s.players) parkSeat(s, p).gold += P.grant[i];
    openLot(s, 0);
    touch(s, 'auction');
  } else touch(s, 'place');
}
function openLot(s: ParkState, k: number): void {
  const lot = s.pub.lots[s.pub.r][k], rng = new Rng(s.rng), won = s.pub.sold.filter((x) => x.r === s.pub.r).map((x) => x.who);
  const hero = s.live && s.players.includes('hero');
  s.auction = { k, lot, price: 0, lead: null, limit: Object.fromEntries(s.players.filter((p) => !hero || p !== 'hero').map((p) => [p, won.includes(p) ? 0 : parkLimit(mind(s, p), lot, rng)])), out: won.includes('hero'), quiet: 0, bids: 0, sold: false, survey: false };
}
const bidStep = (v: number) => (v < 10 ? 1 : v < 30 ? 2 : v < 60 ? 3 : 5);
/** 次に出せる値 */
export const parkAskPrice = (a: Pick<ParkAuction, 'lead' | 'price' | 'lot'>) => (a.lead ? a.price + bidStep(a.price) : PARK_ITEM[a.lot].p);
/** 「一気に」の値 */
export const parkJumpPrice = (a: Pick<ParkAuction, 'lead' | 'price' | 'lot'>) => { const v = parkAskPrice(a); return v + bidStep(v) * 3; };
function npcBid(s: ParkState): boolean {
  const a = s.auction!, v = parkAskPrice(a), rng = new Rng(s.rng);
  const c = s.players.filter((p) => p !== a.lead && (a.limit[p] ?? 0) >= v && parkSeat(s, p).gold >= v);
  if (!c.length) return false;
  const p = rng.pick(c), room = a.limit[p]! - v;
  a.price = room > 8 && rng.chance(0.3) ? v + Math.min(room >> 1, bidStep(v) * 2) : v;
  a.lead = p; a.bids++; a.quiet = 0;
  return true;
}
function sell(s: ParkState): void {
  const a = s.auction!;
  a.sold = true;
  s.pub.sold.push({ r: s.pub.r, lot: a.lot, who: a.lead, price: a.lead ? a.price : 0 });
  if (!a.lead) return;
  const me = parkSeat(s, a.lead);
  me.gold -= a.price;
  me.own.push(a.lot);
  if (a.lot !== 'map') return;
  if (s.live && a.lead === 'hero') { a.survey = true; return; }
  const it = parkSurveyPick(mind(s, a.lead))?.[0];
  if (it) survey(s, a.lead, it);
}
function survey(s: ParkState, p: CharId, it: ParkItemId): void {
  const h = { r: s.pub.r, k: 'item' as const, it, z: `n${s.truth.best[it]}`, fine: 2 };
  parkSeat(s, p).hints.push(h);
  if (s.auction) s.auction.survey = false;
}
/** 1つ進める：誰かが値を上げるか、間があく。間が3回続けば落札 */
function tickAuction(s: ParkState): void {
  const a = s.auction!;
  if (npcBid(s)) return;
  if (!a.lead && a.out) { sell(s); return; }
  if (++a.quiet >= 3) sell(s);
}
function nextLot(s: ParkState): void {
  const k = s.auction!.k + 1;
  if (k < s.pub.lots[s.pub.r].length) openLot(s, k);
  else { s.auction = null; touch(s, 'place'); }
}

/** その日に置いた物の客 */
function crowd(s: ParkState, p: CharId): ParkCrowd {
  const me = parkSeat(s, p), a = me.act, out: ParkCrowd = { item: 0, dry: 0, ticket: 0, rain: 0, combos: [], sum: 0 };
  if (a?.t !== 'place') return out;
  const it = PARK_ITEM[a.it], base = parkCrowdAt(s.truth, a.it, a.c);
  out.dry = base;
  let v = base;
  if (me.own.includes('ticket') && !me.ticketUsed) { me.ticketUsed = s.pub.r; v = Math.round(base * P.ticketRate); out.ticket = v - base; }
  if (s.pub.rain) { const w = Math.round(v * (it.ind ? P.rainIn : P.rainOut)); out.rain = w - v; v = w; }
  out.item = v;
  const dbl = me.own.includes('speaker');
  for (const n of parkNear(a.c)) {
    const o = me.park[n];
    if (!o) continue;
    const c = s.truth.combos.find((x) => pairIs(x, a.it, o));
    if (c) out.combos.push({ pair: dbl && c[2] > 0 ? [c[0], c[1], c[2] * 2] : c, a: a.c, b: n, double: dbl && c[2] > 0, fresh: !me.combos.some((k) => k.src === 'own' && pairIs(k.pair, a.it, o)) });
    if (a.it === 'parade' || o === 'parade') out.combos.push({ pair: [a.it === 'parade' ? o : a.it, 'parade', dbl ? P.parade * 2 : P.parade], a: a.c, b: n, double: dbl });
  }
  out.sum = Math.max(0, v + out.combos.reduce((q, c) => q + c.pair[2], 0));
  return out;
}
/** 置いてみた結果と、聞いた話を比べる */
function learn(s: ParkState, p: CharId, it: ParkItemId): void {
  const me = parkSeat(s, p), o = me.results[it], q = o.b / PARK_ITEM[it].m;
  for (const a of me.heard) {
    if (a.it !== it || a.felt || a.g) continue;
    let ex: number | null = null;
    if (a.kind === 'num' && parkDist(a.c!, o.c) <= 1) ex = a.gain !== undefined ? a.gain / PARK_ITEM[it].m : 0.85;
    else if (a.kind === 'zone' && a.good !== false && inZone(a.z!, o.c)) ex = 0.62;
    if (ex === null) continue;
    const d = q - ex;
    a.felt = d < -0.28 ? 'bad' : d > -0.14 ? 'good' : 'mid';
    if (p === 'hero' && s.live) continue; // 主人公がどう思うかは、遊ぶ人が決める
    const plain = a.felt === 'bad' && a.kind === 'num';
    me.trust[a.by] = clamp(me.trust[a.by]! + (plain ? -0.3 : a.felt === 'bad' ? -0.13 : a.felt === 'good' ? 0.12 : 0), 0.03, 0.97);
    me.rel[a.by] = clamp(me.rel[a.by]! + (plain ? -N.lieRel : a.felt === 'bad' ? -7 : a.felt === 'good' ? N.okRel : 0), 0, 100);
    // はっきりした外れは、ほかの人にも伝わる
    if (plain) for (const x of s.players) if (x !== a.by && x !== p && !(x === 'hero' && s.live)) { const y = parkSeat(s, x); y.trust[a.by] = Math.max(0.03, y.trust[a.by]! - N.rumor); y.rel[a.by] = Math.max(0, y.rel[a.by]! - 4); }
  }
}
function settleRound(s: ParkState): void {
  const r = s.pub.r, day: Partial<Record<CharId, number>> = {}, tot: Partial<Record<CharId, number>> = {};
  for (const p of s.players) {
    const me = parkSeat(s, p), a = me.act ?? { t: 'pass' };
    if (a.t === 'place') { me.gold -= parkPrice(me, a.it); if (!me.own.includes(a.it)) me.own.push(a.it); me.park[a.c] = a.it; }
    const c = (me.last = crowd(s, p));
    me.days[r] = day[p] = c.sum;
    tot[p] = me.total += c.sum;
    if (a.t === 'place') {
      for (const x of c.combos) if (x.pair[1] !== 'parade') { me.combos = me.combos.filter((k) => !pairIs(k.pair, x.pair[0], x.pair[1])); me.combos.push({ pair: s.truth.combos.find((k) => pairIs(k, x.pair[0], x.pair[1]))!, src: 'own', r } as ParkCombo); }
      me.results[a.it] = { c: a.c, b: c.dry, gain: c.sum, r, rain: s.pub.rain };
      learn(s, p, a.it);
      // 隣に置いてみて何も起きなかった組は、聞いた話が違っていた
      for (const n of parkNear(a.c)) { const o = me.park[n]; if (o && !s.truth.combos.some((x) => pairIs(x, a.it, o))) me.combos = me.combos.filter((k) => !pairIs(k.pair, a.it, o)); }
    }
    me.hist.push({ r, ...a });
  }
  s.truth.rows.push({ day, tot });
  const rough = (o: Partial<Record<CharId, number>>) => (r >= A.hideFrom ? null : Object.fromEntries(s.players.map((p) => [p, parkRough(o[p]!)])));
  s.pub.board.push({ r, rain: s.pub.rain, day: rough(day), tot: rough(tot) });
  if (r < A.rounds) dealHints(s, new Rng(s.rng), r);
  touch(s, 'open');
}

// ---------- 話す ----------
function hear(s: ParkState, x: ParkAnswer, lie?: ParkLie | 'second'): ParkSay {
  const say: ParkSay = { id: ++s.sayNo, ...x.say, ...(x.say.gain !== undefined && x.say.pr && s.pub.board[x.say.pr - 1]?.rain ? { wet: true } : {}) }, me = parkSeat(s, say.to), rng = new Rng(s.rng);
  const mark = x.lie ?? lie;
  if (mark) s.truth.lies[say.id] = mark;
  s.said.push(say);
  if (say.kind === 'no' || say.kind === 'unk') return say;
  me.give[say.by] = (me.give[say.by] ?? 0) + 1;
  if (say.kind === 'combo') {
    if (!me.combos.some((k) => pairIs(k.pair, say.pair![0], say.pair![1]))) me.combos.push({ pair: say.pair!, src: say.by, r: say.r });
    return say;
  }
  // 前に番号まで聞いた話と食い違わない、もっと大まかな話で、覚えている番号を消さない
  const old = me.heard.find((a) => a.by === say.by && a.it === say.it && !a.g);
  const rough = !say.g && old?.kind === 'num' && (say.kind === 'zone' ? inZone(say.z!, old.c!) : say.c === old.c && say.gain === undefined && old.gain !== undefined);
  if (!rough) {
    me.heard = me.heard.filter((a) => !(a.by === say.by && a.it === say.it && !!a.g === !!say.g));
    me.heard.push({ ...say });
  }
  if (say.to === 'hero' && s.live) return say;
  const t0 = parkTraits(say.to), drop = (v: number) => { me.trust[say.by] = Math.max(0.03, me.trust[say.by]! - v); };
  // もう自分で置いてみた場所の話が、数字と合わない
  const o = me.results[say.it!];
  if (o && say.gain !== undefined && o.c === say.c && Math.abs(o.b - say.gain) / PARK_ITEM[say.it!].m > 0.25) drop(0.25);
  // 大画面の人数と合わない話に気づく
  const b = say.pr ? s.pub.board[say.pr - 1] : undefined;
  if (say.gain !== undefined && b?.day && !b.rain && Math.abs(b.day[say.by]! - say.gain) > 18 && rng.next() < t0.smart * 0.7) drop(0.3);
  return say;
}
/** その話をまた聞きした時、元が嘘だったか */
const second = (s: ParkState, me: ParkSeat, it: ParkItemId, c?: number) => { const a = [...me.heard].reverse().find((x) => x.it === it && x.kind === 'num' && x.c === c); return a && s.truth.lies[a.id] ? ('second' as const) : undefined; };
function ask(s: ParkState, by: CharId, to: CharId, q: 'item' | 'all' | 'hint', it?: ParkItemId): ParkReply {
  const m = mind(s, by), rng = new Rng(s.rng);
  m.me.asked[to] = (m.me.asked[to] ?? 0) + 1;
  if (q === 'all') {
    const o = parkAnswerAll(m, to, rng), me = parkSeat(s, to), t0 = me.trust[by]!, g0 = me.give[by]!;
    me.askedAll[by] = s.pub.r;
    const says = o.list.map((x) => hear(s, x).id);
    if (says.length) me.give[by] = g0 + 1;
    me.trust[by] = Math.max(t0 - 0.35, me.trust[by]!);
    return { who: by, q, mode: o.mode, says };
  }
  let x = q === 'hint' ? parkAnswerHint(m, to, rng) : parkAnswer(m, to, it!, rng);
  // もう番号を話した物を聞かれて「言えない」とは言わない。前の話を繰り返す
  if (q === 'item' && (x.say.kind === 'no' || x.say.kind === 'unk')) {
    const b = [...s.said].reverse().find((a) => a.by === by && a.to === to && a.it === it && a.kind === 'num' && a.src === 'own');
    if (b) { const { id, all: _all, ...say } = b, lie = s.truth.lies[id]; x = { say: { ...say, r: s.pub.r }, ...(lie && lie !== 'second' ? { lie } : {}) }; }
  }
  return { who: by, q, says: [hear(s, x, x.say.src === 'hear' ? second(s, m.me, x.say.it!, x.say.c) : undefined).id] };
}
/** NPC どうしの会話（主人公が画面で遊ばない時は、主人公の席も同じように話す） */
function mingle(s: ParkState): void {
  const rng = new Rng(s.rng), ids = s.players.filter((p) => !(p === 'hero' && s.live) && !parkSeat(s, p).style?.mute);
  s.pairs = [];
  for (const a of rng.shuffle([...ids])) {
    const me = parkSeat(s, a), n = me.style?.asks ?? (rng.chance(0.5) ? 3 : 2);
    const o = ids.filter((b) => b !== a).map((b): [CharId, number] => [b, me.trust[b]! * 60 + me.rel[b]! * 0.5 + rng.next() * 30]).sort((x, y) => y[1] - x[1]).map((x) => x[0]);
    for (let j = 0; j < Math.min(n, o.length * 2); j++) {
      const b = o[j % o.length], w = parkWants(mind(s, a)), x = rng.next(), it = w.length ? rng.pick(w.slice(0, 2)) : null;
      if (!it && s.pub.r >= A.rounds - 1) break;
      if (x < 0.5 && me.askedAll[b] !== s.pub.r && Object.keys(parkSeat(s, b).park).length > 1) ask(s, b, a, 'all');
      else if (x < 0.75 && parkUntold(parkSeat(s, b), a)) ask(s, b, a, 'hint');
      else if (it) ask(s, b, a, 'item', it);
      else continue;
      s.pairs.push({ a, b, it: it ?? rng.pick(PARK_ITEMS).id });
    }
  }
}
function startTalk(s: ParkState): void {
  touch(s, 'talk');
  mingle(s);
  s.want = null; s.reply = null; s.talks = {};
  if (!s.live || !s.players.includes('hero')) return;
  // 主人公に話しかけたい人：聞いた話が外れた人が先、次に場所を知りたい人
  const rng = new Rng(s.rng), npc = s.players.filter((p) => p !== 'hero');
  for (const p of npc) { const a = parkSeat(s, p).heard.find((x) => x.by === 'hero' && x.felt === 'bad' && !x.conf); if (a) { a.conf = true; s.want = { who: p, gripe: a.id }; return; } }
  if (!rng.chance(0.7)) return;
  const who = rng.pick(npc.filter((p) => !s.pairs[0] || (s.pairs[0].a !== p && s.pairs[0].b !== p))), w = who ? parkWants(mind(s, who)).filter((it) => !parkSeat(s, who).heard.some((a) => a.by === 'hero' && a.it === it && !a.g)) : [];
  if (w.length) s.want = { who, it: rng.pick(w.slice(0, 2)) };
}
function talkMove(s: ParkState, m: Extract<ParkMove, { to: CharId } | { t: 'gripe' }>): void {
  const rng = new Rng(s.rng), r = s.pub.r;
  if (m.t === 'gripe') {
    const w = s.want!, me = parkSeat(s, w.who), add = (v: number) => { me.rel.hero = clamp(me.rel.hero! + v, 0, 100); };
    if (m.k === 1) add(4);
    else if (m.k === 2) me.trust.hero = clamp(me.trust.hero! + (rng.chance(0.5) ? 0.12 : -0.1), 0.03, 0.97);
    // 勝負だから、と言い切るのは、駆け引きの好きな人には受けがよい
    else add(parkTraits(w.who).lie > 0.35 ? 3 : -6);
    s.want = null;
    s.reply = { who: w.who, q: 'gripe', how: `sorry${m.k}` as ParkReply['how'] };
    return;
  }
  const npc = parkSeat(s, m.to), hero = parkSeat(s, 'hero');
  // 相手から聞かれて答える分は、こちらから話せる回数に数えない
  if (!answering(s, m)) s.talks[m.to] = (s.talks[m.to] ?? 0) + 1;
  if (s.want?.who === m.to) s.want = null;
  if (m.t === 'ask') { s.reply = ask(s, m.to, 'hero', m.q, 'it' in m ? m.it : undefined); return; }
  if (m.t === 'refuse') { if (!m.soft) npc.rel.hero = clamp(npc.rel.hero! - 3, 0, 100); s.reply = { who: m.to, q: 'tell', how: 'refuse' }; return; }
  if (m.t === 'conf') {
    const a = hero.heard.find((x) => x.id === m.id)!, k = parkKnow(npc, a.it!);
    a.conf = true;
    if (!s.truth.lies[a.id]) { npc.rel.hero = clamp(npc.rel.hero! - 4, 0, 100); s.reply = { who: m.to, q: 'conf', how: a.src !== 'own' || a.kind !== 'num' ? 'heard' : k?.t === 'own' && k.r.b / PARK_ITEM[a.it!].m < 0.45 ? 'few' : 'wrong' }; return; }
    npc.caught.hero = r;
    if (s.truth.lies[a.id] !== 'second' && (k?.t === 'own' || k?.t === 'hint') && rng.next() < (npc.rel.hero! + 20) / 110) {
      const base = { r, by: m.to, to: 'hero' as CharId, it: a.it };
      const say = hear(s, { say: k.t === 'own' ? { ...base, kind: 'num', c: k.r.c, gain: k.r.b, pr: k.r.r, src: 'own' } : { ...base, kind: 'zone', z: k.h.z, src: 'hint', good: true } });
      s.reply = { who: m.to, q: 'conf', how: 'admit', says: [say.id] };
    } else s.reply = { who: m.to, q: 'conf', how: 'slip' };
    return;
  }
  // 教える
  const o = parkTellSay(hero, m, r)!, t0 = npc.trust.hero!;
  hear(s, { say: o.say, lie: o.lie }, m.how === 'heard' ? second(s, hero, m.it, o.say.c) : undefined);
  npc.rel.hero = clamp(npc.rel.hero! + 3, 0, 100);
  s.reply = { who: m.to, q: 'tell', how: npc.trust.hero! >= t0 && rng.next() < npc.trust.hero! + 0.2 ? 'ok' : 'doubt' };
}
/** 主人公が伝える中身。言えない組み合わせは null */
export function parkTellSay(hero: ParkSeat, m: Extract<ParkMove, { t: 'tell' }>, r: number): ParkAnswer | null {
  const base = { r, by: 'hero' as CharId, to: m.to, it: m.it }, o = hero.results[m.it], k = parkKnow(hero, m.it, m.to), item = PARK_ITEM[m.it];
  if (m.how === 'cell') {
    // 知らない場所でも言える。本当に置いた番号や、届いたヒントに合う番号なら嘘ではない
    const right = o ? o.c === m.c : k?.t === 'hint' ? inZone(k.h.z!, m.c) : false;
    return { say: { ...base, kind: 'num', c: m.c, src: 'own', ...(o ? { gain: o.b, pr: o.r, ...(o.rain ? { wet: true } : {}) } : {}) }, ...(right ? {} : { lie: 'num' as const }) };
  }
  if (m.how === 'low') return o && o.b / item.m > 0.5 ? { say: { ...base, kind: 'num', c: o.c, gain: Math.round(item.m * 0.27), pr: o.r, src: 'own', ...(o.rain ? { wet: true } : {}) }, lie: 'num' } : null;
  if (m.how === 'zone') return o ? { say: { ...base, kind: 'zone', z: inZone('back', o.c) ? 'back' : 'front', src: 'own', good: o.b / item.m > 0.5 } } : null;
  if (m.how === 'heard') { const a = [...hero.heard].reverse().find((x) => x.it === m.it && x.kind === 'num' && x.by !== m.to); return a ? { say: { ...base, kind: 'num', c: a.c, src: 'hear' } } : null; }
  if (o) return { say: { ...base, kind: 'num', c: o.c, gain: o.b, pr: o.r, src: 'own', ...(o.rain ? { wet: true } : {}) } };
  if (k?.t === 'hint') return { say: { ...base, kind: 'zone', z: k.h.z, src: 'hint', good: true } };
  const g = hero.hints.find((x) => x.k === 'group' && x.g === item.g);
  return g ? { say: { ...base, kind: 'zone', g: item.g, z: g.z, src: 'grp', good: true } } : null;
}

// ---------- 手 ----------
/** このラウンドに、主人公からあと何回話せるか（全員合わせて） */
export const parkTalksLeft = (s: Pick<ParkState, 'talks'>): number => Math.max(0, A.asks - Object.values(s.talks).reduce((a, n) => a + (n ?? 0), 0));
/** 相手から場所を聞かれて、それに答える手か */
const answering = (s: ParkState, m: ParkMove): boolean => (m.t === 'refuse' || (m.t === 'tell' && m.it === s.want?.it)) && !!s.want?.it && s.want.who === m.to;
const canTalk = (s: ParkState, to: CharId, free = false) => s.phase === 'talk' && s.live && to !== 'hero' && s.players.includes(to) && s.players.includes('hero') && !s.ready.hero && (free || parkTalksLeft(s) > 0);
function validate(s: ParkState, p: CharId, m: ParkMove): boolean {
  if (!s.players.includes(p) || !m || typeof m !== 'object') return false;
  const me = parkSeat(s, p), a = s.auction, isItem = (it: unknown): it is ParkItemId => typeof it === 'string' && PARK_ITEMS.some((i) => i.id === it);
  switch (m.t) {
    case 'ready': return (s.phase === 'prep' || s.phase === 'open' || s.phase === 'talk' || s.phase === 'result') && !s.ready[p];
    case 'desk': return (s.phase === 'prep' || s.phase === 'talk') && !s.ready[p] && (s.bank[p] ?? 0) >= A.medalCost;
    case 'pass': return s.phase === 'place' && !me.act;
    case 'place': return s.phase === 'place' && !me.act && Number.isInteger(m.c) && parkFree(s.pub).includes(m.c) && !me.park[m.c] && parkLeft(me).some((i) => i.id === m.it) && parkPrice(me, m.it) <= me.gold;
    case 'bid': return s.phase === 'auction' && !!a && !a.sold && !a.out && a.lead !== p && (m.v === parkAskPrice(a) || m.v === parkJumpPrice(a)) && m.v <= me.gold;
    case 'out': return s.phase === 'auction' && !!a && !a.sold && !a.out && a.lead !== p;
    case 'tick': return s.phase === 'auction' && !!a && !a.sold;
    case 'next': return s.phase === 'auction' && !!a && a.sold && !a.survey;
    case 'survey': return s.phase === 'auction' && !!a && a.survey && a.lead === p && parkLeft(me).some((i) => i.id === m.it && !i.flat);
    case 'auto': return s.phase === 'auction';
    case 'ask': return p === 'hero' && canTalk(s, m.to) && (m.q === 'item' ? isItem(m.it) : m.q === 'all' ? me.askedAll[m.to] !== s.pub.r : m.q === 'hint' && !!parkUntold(parkSeat(s, m.to), 'hero'));
    case 'tell': return p === 'hero' && canTalk(s, m.to, answering(s, m)) && isItem(m.it) && (m.how !== 'cell' || parkFree(s.pub).includes(m.c)) && !!parkTellSay(me, m, s.pub.r);
    case 'refuse': return p === 'hero' && answering(s, m) && canTalk(s, m.to, true);
    case 'conf': return p === 'hero' && canTalk(s, m.to) && me.heard.some((x) => x.id === m.id && x.by === m.to && !x.conf && !x.g);
    case 'gripe': return p === 'hero' && s.phase === 'talk' && !!s.want?.gripe && [1, 2, 3].includes(m.k);
  }
  return false;
}
function runAuction(s: ParkState): void {
  const r = s.pub.r;
  // 途中から任せる時は、主人公は見送る
  if (s.live && s.players.includes('hero') && s.auction?.lead !== 'hero') s.auction!.out = true;
  while (s.phase === 'auction' && s.pub.r === r) {
    const a = s.auction!;
    if (s.live) a.out ||= a.lead !== 'hero';
    if (!a.sold) tickAuction(s);
    else { if (a.survey) survey(s, 'hero', parkSurveyPick(mind(s, 'hero'))?.[0] ?? PARK_ITEMS[0].id); nextLot(s); }
  }
}
const allReady = (s: ParkState) => s.players.every((p) => s.ready[p]);

export const PARK: MatchEngine<ParkState, ParkMove, ParkView> = {
  id: PARK_ID,
  get name() { return t('eng.park.name'); },
  kind: 'main',
  minPlayers: 3,
  maxPlayers: 6,
  get summary() { return t('eng.park.summary'); },
  get rules() { return Array.from({ length: 8 }, (_, i) => t(`park.rules.${i}`, { gold: A.medalGold })); },
  init(players, rng, opts = {}) {
    if (players.length < 3 || players.length > 6 || new Set(players).size !== players.length) throw Error('park: players');
    const own = new Rng({ s: rng.int(0, 0xffffffff) });
    const s: ParkState = {
      players: [...players], priority: [...((opts.priority as CharId[] | undefined) ?? players)], phase: 'prep', stage: '0', serial: 0, rng: own.state,
      ...setup(players, own, opts), auction: null, auctioned: [], said: [], sayNo: 0, pairs: [], want: null, reply: null, talks: {},
      bank: { ...((opts.bank as Partial<Record<CharId, number>> | undefined) ?? {}) }, charges: [], medalPlan: {}, ready: {}, live: false,
    };
    dealHints(s, own, 0);
    return s;
  },
  settle(game: GameState, s) {
    const previous = game.match;
    if (previous?.id !== PARK_ID || previous.state !== s) game.match = { id: PARK_ID, day: game.day, kind: 'main', players: [...s.players], state: s, stageLeft: 0 };
    try {
      for (const c of s.charges) if (!c.paid) { if (!deskPay(game, c.who, A.medalCost, 'park:gold')) throw Error('park: payment could not settle'); c.paid = true; }
    } finally { game.match = previous; }
  },
  live(s) { s.live = true; },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'auction') return [s.players.includes('hero') ? 'hero' : s.players[0]];
    if (s.phase === 'place') return s.players.filter((p) => !parkSeat(s, p).act);
    return s.players.filter((p) => !s.ready[p]);
  },
  stage(s): StageInfo {
    const n = s.pub.r;
    switch (s.phase) {
      case 'prep': return { label: t('park.stage.prep'), time: P.prepSec * 1000, hall: true };
      case 'auction': return { label: t('park.stage.auction') };
      case 'place': return { label: t('park.stage.place', { n }), time: (n === 1 ? P.placeFirstSec : P.placeSec) * 1000 };
      case 'open': return { label: t('park.stage.open', { n }), time: P.openSec * 1000 };
      case 'talk': return { label: t('park.stage.talk', { n }), hall: true };
      default: return { label: t('park.stage.result') };
    }
  },
  validate,
  defaultMove: (s) => (s.phase === 'auction' ? { t: 'auto' } : s.phase === 'place' ? { t: 'pass' } : { t: 'ready' }),
  submit(s, p, m) {
    if (!validate(s, p, m)) throw Error(`park: illegal move ${JSON.stringify(m)}`);
    switch (m.t) {
      case 'desk': s.bank[p]! -= A.medalCost; parkSeat(s, p).gold += A.medalGold; s.charges.push({ who: p, r: s.phase === 'prep' ? 0 : s.pub.r, paid: false }); return;
      case 'place': case 'pass':
        parkSeat(s, p).act = m.t === 'place' ? { t: 'place', it: m.it, c: m.c } : { t: 'pass' };
        if (s.players.every((x) => parkSeat(s, x).act)) settleRound(s);
        return;
      case 'bid': { const a = s.auction!; a.price = m.v; a.lead = p; a.bids++; a.quiet = 0; return; }
      case 'out': s.auction!.out = true; return;
      case 'tick': tickAuction(s); return;
      case 'next': nextLot(s); return;
      case 'survey': survey(s, p, m.it); return;
      case 'auto': runAuction(s); return;
      case 'ready':
        s.ready[p] = true;
        if (!allReady(s)) return;
        if (s.phase === 'prep') { startRound(s); return; }
        if (s.phase === 'result') { touch(s, 'done'); return; }
        for (const x of s.players) delete parkSeat(s, x).act;
        if (s.phase === 'open') { if (s.pub.r >= A.rounds) touch(s, 'result'); else startTalk(s); return; }
        s.pub.r++;
        startRound(s);
        return;
      default: talkMove(s, m);
    }
  },
  view(s, p): ParkView {
    const seat = p === 'spectator' ? null : s.seats[p] ?? null, hero = p === 'hero';
    const over = s.phase === 'result' || s.phase === 'done';
    let auction: ParkView['auction'] = null;
    if (s.auction) { const { limit: _limit, ...rest } = s.auction; auction = rest; }
    return {
      players: s.players, me: seat ? (p as CharId) : null, phase: s.phase, stage: s.stage, pub: s.pub, seat, auction,
      bank: seat ? s.bank[p as CharId] ?? 0 : 0, medals: s.charges.filter((c) => c.who === p).length,
      want: hero ? s.want : null, reply: hero ? s.reply : null, talks: hero ? s.talks : {}, pairs: s.pairs, ready: s.players.filter((x) => s.ready[x]), live: s.live,
      told: s.said.filter((x) => x.by === p).map((x) => ({ ...x, ...(s.truth.lies[x.id] ? { lie: true } : {}) })),
      ...(over ? { result: { truth: s.truth, seats: s.seats, said: s.said } } : {}),
    };
  },
  ai(v, ctx: AiCtx): ParkMove {
    const me = v.seat!;
    if (v.phase === 'auction') return { t: 'auto' };
    if (v.phase === 'place') return parkThink({ pub: v.pub, me }, ctx);
    // メダルは開園前と、オークションの前の会話の時間に換える
    const buy = v.phase === 'prep' || (v.phase === 'talk' && P.auctionAt.includes(v.pub.r + 1));
    if (buy && v.bank > 0) {
      const want = parkMedals({ ...ctx, rng: Rng.derive(v.pub.salt * 131 + v.pub.r, `medal:${me.id}`) }, v.bank + (v.phase === 'prep' ? v.medals : 0), A.rounds - v.pub.r);
      if (v.phase === 'prep' ? v.medals < want : want > 0 && ctx.rng.chance(want / (want + 1))) return { t: 'desk' };
    }
    return { t: 'ready' };
  },
  done: (s) => s.phase === 'done',
  scores: (s) => Object.fromEntries(s.players.map((p) => [p, parkSeat(s, p).total])),
  ranking(s) {
    const pr = (p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
    return [...s.players].sort((a, b) => parkSeat(s, b).total - parkSeat(s, a).total || pr(a) - pr(b) || s.players.indexOf(a) - s.players.indexOf(b)).map((p) => [p]);
  },
};
/** 主人公から見た、その人の打ち解け具合（会話の画面の表示） */
export const parkMood = (s: ParkState, npc: CharId) => parkSeat(s, npc).rel.hero ?? 40;
export { parkClose };
