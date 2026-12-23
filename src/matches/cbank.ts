/**
 * クラウン・バンク（DAY6・7人のクラウン・マッチ。docs/cbank.md）。
 *
 * - 毎回、くじの順に1人ずつ席を立ち、受付室の奥へ入る。A の扉＝共同金庫に必ず50ゴールド貯める。B の扉＝3段の金庫から引き出す。
 * - 帰りに帳簿へ書く。A の人は「50」、B の人も同じ「50」と嘘を書く。帳簿の合計より金庫が少なければ、だれかが盗んでいる。
 * - 1人が入っている間に、残りの人で相談し、見る・見ないを多数決で決める。見る費用は金庫の半額。
 *   映されて B なら、受付室へ戻った所で床が開いて落ちる（その日の奈落棟行きが確定。持ち金は金庫へ）。シロなら費用の半分がその人へのお詫び。
 * - 3人落ちるか、4〜6回目のどこか（秘密）で終わる。金庫は最後に増え、残った人で同じ額ずつ分ける。奈落棟の人数に足りない分は、合計の少ない順。
 * - 見えるのは自分の持ち金だけ。毎回の終わりに「危ない3人」の名前だけを出し、額は最後に発表する。
 * - NPC は自分の view だけで考える（中に入った時に見た残高・帳簿、出がけの様子、中にいた秒数、聞いた話）。
 */
import { NEUTRAL_PERSONALITY, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { deskPay } from '../core/desk';
import { Rng, type RngState } from '../core/rng';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import type { AiCtx, MatchEngine, StageInfo } from './types';
import DATA from '../data/cbank.json';

export const CBANK_ID = 'cbank';
export const CBANK_CONF = DATA;
const A = DATA.approved, P = DATA.provisional, N = DATA.npc;

export type CbankPhase = 'round' | 'plan' | 'meet' | 'show' | 'claim' | 'done';
export type CbankDoor = 'A' | 'B';
export interface CbankAct { door: CbankDoor; /** B で開けた段（1〜3） */ tiers: number; /** 扉の前で、反対の扉へ行きかける */ feint: boolean; /** ダイヤルを外した回数 */ misses: number }
/** 帳簿の1行。who＝書いた人（void＝落ちて線を引かれた）、fee＝中継の費用、add＝中継の後に金庫へ戻った額 */
export interface CbankLedger { who?: CharId; round?: number; wrote?: number; void?: boolean; fee?: number; add?: number }
export interface CbankRec {
  i: number; who: CharId; round: number; act: CbankAct; watched: boolean;
  /** 見るに入れた人（投票は公開） */
  votes: CharId[];
  /** 中にいた秒数（公開） */
  time: number;
  /** 戻った時の言い方（どちらの扉でも両方ありうるので、決め手にはならない） */
  tone: 'back' | 'lie';
  /** 中に入った時の金庫の残高・帳簿の合計 */
  potSee: number; bookIn: number;
  ledger: CbankLedger[];
  dep: number; took: number; wrote: number;
  cost?: number; sorry?: number; fell?: boolean; potOut: number;
}
/** 会議での発言 */
export type CbankTopic = 'missing' | 'ok' | 'slow' | 'danger' | 'jump' | 'odd' | 'defend' | 'accuse' | 'cost' | 'bcount' | 'early' | 'none' | 'dodge';
export interface CbankRemark { by: CharId; k: CbankTopic; about: CharId; n?: number; /** 足りない話の時：いま入っている人が、その間に入っていたか */ inn?: boolean; /** 主人公に聞かれて答えた */ reply?: boolean }
export interface CbankNote { round: number; by: CharId | 'desk' | 'live'; k: CbankTopic | 'desk' | 'live'; about?: CharId; n?: number; inn?: boolean; door?: CbankDoor; fell?: boolean }
/** 主人公が会議で言ったこと（試合の後、嘘だったと分かる） */
export interface CbankClaim { round: number; by: CharId; k: 'ok' | 'missing' | 'accuse' | 'calm'; about: CharId; false: boolean }
/** その人が知っていること・思っていること */
interface Know { miss: number; at: number; pot: number; newsD: number; newsSus: CharId[]; newsAt: number; okAt: number; told: boolean; bc: number; bcTold: boolean }
export interface CbankState {
  players: CharId[]; priority: CharId[]; phase: CbankPhase; stage: string; serial: number; rng: RngState;
  round: number;
  /** 何回目で終わるか（秘密） */
  last: number;
  falls: number;
  order: CharId[]; at: number;
  pot: number; gold: Partial<Record<CharId, number>>; fallen: CharId[]; ledger: CbankLedger[]; log: CbankRec[];
  danger: CharId[]; jumped?: CharId; bCount: number;
  /** いま入っている人の行動（中継か、試合の後まで秘密） */
  act?: CbankAct;
  odd?: { shown: boolean; saw: CharId[] };
  talk: CbankRemark[]; votes: Partial<Record<CharId, boolean>>; worded: number;
  notes: CbankNote[]; claims: CbankClaim[];
  susp: Partial<Record<CharId, Partial<Record<CharId, number>>>>;
  like: Partial<Record<CharId, Partial<Record<CharId, number>>>>;
  cred: Partial<Record<CharId, number>>;
  know: Partial<Record<CharId, Know>>;
  pub: { pot: number; at: number } | null; justWatched: boolean;
  bank: Partial<Record<CharId, number>>; charges: { who: CharId; paid: boolean }[];
  /** 主人公に嘘をつかない人（真同盟・正直な宿敵） */
  honest: CharId[];
  live: boolean;
}
export type CbankMove =
  | { t: 'ready' }
  | { t: 'desk' }
  | { t: 'act'; door: CbankDoor; tiers?: number; feint?: boolean; misses?: number }
  | { t: 'word'; k: 'accuse' | 'calm' }
  | { t: 'word'; k: 'ask'; to: CharId }
  | { t: 'vote'; yes: boolean }
  | { t: 'claim'; k: 'ok' | 'missing' | 'accuse' | 'no' };

export interface CbankRecView { i: number; who: CharId; round: number; time: number; watched: boolean; votes: CharId[]; tone: 'back' | 'lie'; /** 中継された・自分の番・試合の後だけ */ open?: CbankRec }
export interface CbankRow { who: CharId; gold: number; pay: number; sum: number; rank: number; out: boolean; fell: boolean }
export interface CbankView {
  players: CharId[]; me: CharId | null; phase: CbankPhase; stage: string; round: number; order: CharId[]; at: number; cur: CharId | null;
  alive: CharId[]; fallen: CharId[]; falls: number; danger: CharId[];
  /** 自分の持ち金（人の持ち金は見えない） */
  gold: number; bank: number;
  odd: boolean; talk: CbankRemark[]; votes: Partial<Record<CharId, boolean>>; worded: number; notes: CbankNote[];
  log: CbankRecView[];
  /** 自分が中に入っている時だけ：金庫の残高・帳簿 */
  inside?: { pot: number; book: number; ledger: CbankLedger[] };
  /** 最後に金庫を見た時の残高と、足りない額（自分の番か、中継） */
  seen: { pot: number; miss: number } | null;
  /** 戻った後の話に使う：前に分かっていた時から新しく足りない額、その前に入った人 */
  after?: { gap: number; prev: CharId };
  /** 受付で聞いた B の回数 */
  bcount: number | null;
  /** NPC の考えのもと（自分の分だけ） */
  mind?: { susp: Partial<Record<CharId, number>>; like: Partial<Record<CharId, number>>; heat: number; est: number; saw: boolean; stole: boolean; justWatched: boolean };
  /** 試合の後だけ */
  result?: { rows: CbankRow[]; pot: number; last: number };
  live: boolean;
}

// ---------- 小さな道具 ----------
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
/** 裏の性格を 1〜10 で（NPC の考えの数は 1〜10 で合わせてある） */
function traits(id: CharId) {
  const p = NPC_BY_ID[id as NpcId]?.personality ?? NEUTRAL_PERSONALITY;
  return { honesty: p.honesty / 10, scheming: p.scheming / 10, rational: p.rational / 10, ambition: p.ambition / 10, risk: p.risk / 10, greed: p.greed / 10, suspicion: p.suspicion / 10, warmth: p.warmth / 10 };
}
const paceOf = (id: CharId) => P.time.a + ((DATA.pace as unknown as Record<string, number>)[id] ?? 5);
export const cbankPace = paceOf;
export const cbankAlive = (s: Pick<CbankState, 'players' | 'fallen'>) => s.players.filter((p) => !s.fallen.includes(p));
export const cbankBook = (led: CbankLedger[]) => led.reduce((n, l) => n + (l.fee !== undefined ? -l.fee : l.add !== undefined ? l.add : l.wrote ?? 0), 0);
export const cbankMissing = (s: Pick<CbankState, 'ledger' | 'pot'>) => Math.max(0, cbankBook(s.ledger) - s.pot);
const share = (s: CbankState) => Math.round((s.pot * P.interest) / Math.max(1, cbankAlive(s).length));
const worth = (s: CbankState, p: CharId) => (s.gold[p] ?? 0) + (s.fallen.includes(p) ? 0 : share(s));
const prio = (s: CbankState, p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
const cur = (s: CbankState): CharId | null => (s.phase === 'round' || s.phase === 'done' ? null : s.order[s.at] ?? null);
const costOf = (pot: number) => Math.max(P.minCost, Math.round(pot / 2));
const suspOf = (s: CbankState, i: CharId, j: CharId) => s.susp[i]?.[j] ?? 0;
function moveSusp(s: CbankState, i: CharId, j: CharId, d: number, k = 1): void { const m = (s.susp[i] ??= {}); m[j] = clamp((m[j] ?? 0) * k + d, 0, 100); }
/** その人が思っている金庫の残高（自分が最後に見た額か、中継で全員が見た額に、その後の人数ぶんを足す） */
function estPot(s: CbankState, i: CharId): number {
  const k = s.know[i]!;
  return Math.max(0, s.pub && s.pub.at > k.at ? s.pub.pot + (s.log.length - s.pub.at) * N.guessPerVisit : k.pot + (s.log.length - k.at) * N.guessPerVisit);
}
function touch(s: CbankState, phase: CbankPhase): void { s.phase = phase; s.stage = String(++s.serial); }

// ---------- 進行 ----------
function startRound(s: CbankState): void {
  s.round++;
  s.order = new Rng(s.rng).shuffle(cbankAlive(s));
  s.at = -1;
  if (s.players.includes('hero')) touch(s, 'round'); else nextTurn(s);
}
function nextTurn(s: CbankState): void {
  s.act = undefined; s.odd = undefined; s.talk = []; s.votes = {}; s.worded = 0;
  if (s.fallen.length >= s.falls) { finish(s); return; }
  do s.at++; while (s.at < s.order.length && s.fallen.includes(s.order[s.at]));
  if (s.at < s.order.length) { touch(s, 'plan'); return; }
  endRound(s);
}
function endRound(s: CbankState): void {
  const a = cbankAlive(s).sort((p, q) => worth(s, p) - worth(s, q) || prio(s, q) - prio(s, p)), was = s.danger;
  s.danger = a.slice(0, Math.min(3, a.length));
  s.jumped = was.find((p) => a.includes(p) && !s.danger.includes(p));
  for (const i of a) {
    for (const j of s.danger) if (i !== j) moveSusp(s, i, j, 4);
    if (s.jumped && i !== s.jumped) moveSusp(s, i, s.jumped, 7);
  }
  if (s.round >= s.last) finish(s); else startRound(s);
}
function finish(s: CbankState): void { s.at = s.order.length; touch(s, 'done'); }

/** 行動が決まって席を立つ：出がけの様子（ふだんどおり／ちょっと変）と、残った人の会話 */
function leave(s: CbankState, x: CharId, act: CbankAct): void {
  const rng = new Rng(s.rng), T = traits(x);
  s.act = act;
  const shown = rng.next() < (act.door === 'B' ? N.tellB - (T.scheming - 5) * 0.04 : N.tellA);
  s.odd = { shown, saw: shown ? cbankAlive(s).filter((i) => i !== x && rng.next() < 0.45 + traits(i).suspicion * 0.05) : [] };
  discuss(s, x, rng);
  touch(s, 'meet');
}
function discuss(s: CbankState, x: CharId, rng: Rng): void {
  const cand: (CbankRemark & { w: number })[] = [], seen = s.log.filter((l) => l.who === x).at(-1);
  for (const i of cbankAlive(s)) {
    if (i === x || i === 'hero') continue;
    const k = s.know[i]!, T = traits(i), su = suspOf(s, i, x), est = estPot(s, i), add = (w: number, r: Omit<CbankRemark, 'by' | 'about'>) => cand.push({ w, by: i, about: x, ...r });
    if (k.newsD && k.newsAt >= s.log.length - 3 && !k.told) { const inn = k.newsSus.includes(x); add(60 + k.newsD * 0.5 + (inn ? 25 : 0) + rng.next() * 20, { k: 'missing', n: k.newsD, inn }); }
    else if (k.okAt >= s.log.length - 2 && k.okAt > 0 && !k.told && s.round > 1) add(26 + rng.next() * 20, { k: 'ok' });
    if (seen && seen.time >= paceOf(x) + 14) add(34 + (seen.time - paceOf(x)) + rng.next() * 24, { k: 'slow', n: seen.time });
    if (s.danger.includes(x)) add(30 + rng.next() * 30 + T.suspicion * 2, { k: 'danger' });
    if (s.jumped === x) add(50 + rng.next() * 30, { k: 'jump' });
    if (s.odd?.saw.includes(i)) add(48 + rng.next() * 34, { k: 'odd' });
    if ((s.like[i]?.[x] ?? 0) > 0.45 && su < 45) add(28 + rng.next() * 30 + T.warmth * 2, { k: 'defend' });
    if (su > 42) add(20 + su * 0.7 + rng.next() * 20, { k: 'accuse' });
    if (est > 200 && su < 40 && T.rational > 5) add(20 + rng.next() * 34, { k: 'cost' });
    if (k.bc > 0 && !k.bcTold) add(56 + rng.next() * 20, { k: 'bcount', n: k.bc - 1 });
    add(rng.next() * 22, { k: est < 60 ? 'early' : 'none' });
  }
  cand.sort((p, q) => q.w - p.w);
  const max = s.round === 1 && s.log.length < 4 ? 1 : 2;
  for (const { w: _w, ...c } of cand) {
    if (s.talk.length >= max) break;
    if (s.talk.some((o) => o.k === c.k || o.by === c.by) || (s.talk.length && (c.k === 'none' || c.k === 'early'))) continue;
    speak(s, c);
  }
}
/** 発言の効き目：聞いた人の、話題の人への疑いが動く */
const PULL: Partial<Record<CbankTopic, number>> = { odd: 9, slow: 9, danger: 7, jump: 15, accuse: 10, bcount: 6, defend: -9, cost: -8, ok: -6 };
function speak(s: CbankState, c: CbankRemark): void {
  s.talk.push(c);
  if (c.k !== 'none' && c.k !== 'early' && c.k !== 'cost' && c.k !== 'defend' && c.k !== 'danger' && c.k !== 'jump') s.notes.push({ round: s.round, by: c.by, k: c.k, about: c.about, n: c.n, inn: c.inn });
  const k = s.know[c.by]!, v = c.k === 'missing' ? (c.inn === false ? 3 : 10 + Math.min(26, (c.n ?? 0) * 0.18)) : PULL[c.k] ?? 0;
  if (c.k === 'missing' || c.k === 'ok') k.told = true;
  if (c.k === 'bcount') k.bcTold = true;
  for (const i of cbankAlive(s)) if (i !== c.by && i !== c.about) moveSusp(s, i, c.about, v * (1 + (s.like[i]?.[c.by] ?? 0) * 0.35) * (s.cred[c.by] ?? 1));
}
/** 主人公が言ったこと（怪しい・大丈夫・足りなかった・合っていた）の効き目 */
function claim(s: CbankState, by: CharId, k: CbankClaim['k'], about: CharId, n = 0): void {
  const f = { missing: 9 + Math.min(24, n * 0.16), accuse: 13, calm: -13, ok: -7 }[k];
  for (const i of cbankAlive(s)) if (i !== by && i !== about) moveSusp(s, i, about, f * (s.cred[by] ?? 1) * (1 + (s.like[i]?.[by] ?? 0) * 0.4));
  if (k === 'accuse') moveSusp(s, about, by, 7);
}
/** 主人公が1人に「帳簿は合っていた？」と聞く。盗んだ人は「合っていた」と言い、腹黒い人は前の人のせいにする。嘘をつかない人は、答えをにごす */
function answer(s: CbankState, i: CharId, x: CharId): CbankRemark {
  const rng = new Rng(s.rng), k = s.know[i]!, last = s.log.filter((l) => l.who === i).at(-1), base = { by: i, about: x, reply: true };
  if (!last) return { ...base, k: 'none' };
  const hide = last.act.door === 'B';
  if (k.newsD && !hide) return { ...base, k: 'missing', n: k.newsD, inn: k.newsSus.includes(x) };
  if (hide && s.honest.includes(i)) return { ...base, k: 'dodge' };
  if (hide && last.bookIn - last.potSee > P.noticeGap && traits(i).scheming >= 6 && rng.next() < 0.4) {
    const p = s.log[last.i - 1];
    if (p && p.who !== i && !s.fallen.includes(p.who)) return { ...base, k: 'missing', about: p.who, n: Math.round((20 + rng.next() * 40) / 10) * 10, inn: true };
  }
  return { ...base, k: 'ok' };
}

/** 投票がそろった：行動を実際に起こす */
function resolve(s: CbankState): void {
  const x = cur(s)!, act = s.act!, rng = new Rng(s.rng), all = cbankAlive(s), others = all.filter((p) => p !== x);
  const votes = others.filter((p) => s.votes[p]), watched = votes.length * 2 > others.length;
  s.gold[x] = (s.gold[x] ?? 0) + P.allow;
  let fromPot = 0, cost = 0;
  if (watched) {
    cost = costOf(s.pot); fromPot = Math.min(cost, s.pot); s.pot -= fromPot; s.ledger.push({ fee: fromPot });
    // 金庫だけで足りない分は、残りの人で割る
    if (cost > fromPot) for (const p of others) s.gold[p] = Math.max(0, (s.gold[p] ?? 0) - Math.ceil((cost - fromPot) / others.length));
  }
  const potSee = s.pot, bookIn = cbankBook(s.ledger), missIn = Math.max(0, bookIn - potSee), ledger = s.ledger.map((l) => ({ ...l }));
  let dep = 0, took = 0, time: number;
  if (act.door === 'A') {
    dep = Math.min(A.deposit, s.gold[x]!); s.gold[x]! -= dep; s.pot += dep;
    time = paceOf(x) + rng.next() * P.time.aSway;
  } else {
    took = act.tiers >= 3 ? s.pot : Math.round((s.pot * act.tiers) / 3); s.pot -= took; s.gold[x]! += took; s.bCount++;
    time = P.time.b + (paceOf(x) - P.time.a) * 0.6 + P.time.tier * act.tiers + rng.next() * P.time.bSway;
  }
  const wrote = act.door === 'A' ? dep : A.deposit;   // 盗んだ人は、貯めたことにして同じ額を書く
  s.ledger.push({ who: x, round: s.round, wrote });
  const e: CbankRec = {
    i: s.log.length, who: x, round: s.round, act, watched, votes, time: Math.round(time + act.misses * P.dialPenalty), tone: rng.next() < (act.door === 'B' ? 0.45 : 0.72) ? 'back' : 'lie',
    potSee, bookIn, ledger, dep, took, wrote, potOut: s.pot,
  };
  if (watched) {
    e.cost = cost;
    if (act.door === 'B') {
      const back = s.gold[x]!; s.gold[x] = 0; s.pot += back + fromPot; s.ledger.push({ add: back - took + fromPot });
      e.fell = true; s.fallen.push(x);
      for (const l of s.ledger) if (l.who === x) l.void = true;
    } else {
      e.sorry = Math.round(cost * P.sorry); s.gold[x]! += e.sorry;
      const ret = Math.round(fromPot * P.missBack); s.pot += ret; if (ret) s.ledger.push({ add: ret });
    }
    s.notes.push({ round: s.round, by: 'live', k: 'live', about: x, door: act.door, n: act.door === 'B' ? took : dep, fell: !!e.fell });
  }
  e.potOut = s.pot;
  s.log.push(e);
  s.justWatched = watched;
  const rest = cbankAlive(s);
  if (watched) {
    // 中継は全員が見る：残高も帳簿も全員が知る
    s.pub = { pot: s.pot, at: s.log.length };
    for (const j of rest) {
      Object.assign(s.know[j]!, { miss: cbankMissing(s), at: s.log.length, pot: s.pot, newsD: 0, newsSus: [] });
      if (j === x) continue;
      if (act.door === 'A') moveSusp(s, j, x, 0, 0.4);
      for (const v of rest) if (v !== j) moveSusp(s, j, v, 0, 0.86);
    }
    for (const v of votes) s.cred[v] = clamp((s.cred[v] ?? 1) + (act.door === 'B' ? 0.2 : -0.12), 0.5, 1.6);
  } else learn(s, x, e, missIn);
  if (s.players.includes('hero')) touch(s, 'show'); else nextTurn(s);
}
/** 中に入った人が気づくこと（帳簿と残高を見比べる）と、外の人が秒数から思うこと */
function learn(s: CbankState, i: CharId, e: CbankRec, missIn: number): void {
  const k = s.know[i]!;
  if (e.act.door === 'A') {
    const d = missIn - k.miss, sus = [...new Set(s.log.slice(k.at, -1).map((l) => l.who))].filter((j) => j !== i && !s.fallen.includes(j));
    k.told = false;
    if (d >= P.noticeGap && sus.length) {
      k.newsD = d; k.newsSus = sus; k.newsAt = s.log.length;
      const w = sus.map((j) => 1 + Math.max(0, s.log.filter((q) => q.who === j).at(-1)!.time - paceOf(j)) / 12), tot = w.reduce((a, b) => a + b, 0);
      sus.forEach((j, n) => moveSusp(s, i, j, ((Math.min(N.find, d * 0.5) * w[n]) / tot) * 1.6));
    } else { k.newsD = 0; k.newsSus = []; k.okAt = s.log.length; sus.forEach((j) => moveSusp(s, i, j, -6)); }
  }
  Object.assign(k, { miss: cbankMissing(s), at: s.log.length, pot: s.pot });
  const over = e.time - paceOf(i);
  for (const j of cbankAlive(s)) if (j !== i) moveSusp(s, j, i, over > 12 ? (over - 12) * 0.62 : -2);
}

// ---------- NPC の考え（自分の view から） ----------
function plan(v: CbankView, ctx: AiCtx): CbankMove {
  const T = traits(ctx.self), m = v.mind!, R = () => ctx.rng.next(), sway = 0.6 + ctx.noise * 0.8;
  if (v.bcount === null && v.bank >= A.deskCost + 1 && ctx.pieces >= A.deskCost + 1 && T.suspicion >= 7 && v.round >= 2 && R() < N.deskAsk) return { t: 'desk' };
  const danger = v.danger.includes(ctx.self) ? 1 : 0, heat = m.heat + (R() - 0.5) * 14 * sway;
  let want = Math.min(m.est, 500) * N.potPull + N.nature * ((T.greed - 5) * 3 + (T.scheming - 5) * 3.2 - (T.honesty - 5) * 3.4 + (T.risk - 5) * 2.4)
    + danger * (16 + T.ambition) + (v.round >= A.rounds[0] ? 9 : 0) - Math.max(0, heat - 26) * N.fear + (R() - 0.5) * 38;
  if (v.round === 1) want -= 16;
  if (m.stole) want -= 16;            // 一度うまくいったら、少し様子を見る
  if (m.est < 80) want -= 40;
  // 同盟の相手がいる間は盗みにくい。真同盟の相手がいる間は盗まない
  if (ctx.trueAllies?.some((p) => v.alive.includes(p))) want -= 90;
  else if (ctx.allies.some((p) => v.alive.includes(p))) want -= N.friendWant;
  const feint = R() < 0.5;
  if (want <= N.wantCut) return { t: 'act', door: 'A', feint };
  let tiers = 1;
  if (R() * 10 < T.greed * 0.55 + T.risk * 0.35 + danger * 2) tiers = 2;
  if (tiers === 2 && R() * 10 < T.greed * 0.45 + T.risk * 0.3 + danger * 1.5 - 1.5) tiers = 3;
  return { t: 'act', door: 'B', tiers, feint };
}
function vote(v: CbankView, ctx: AiCtx): CbankMove {
  const x = v.cur!, T = traits(ctx.self), m = v.mind!, lose = (costOf(m.est) * P.interest) / v.alive.length;   // 自分の分け前がどれだけ減りそうか
  let n = (m.susp[x] ?? 0) + (m.saw ? N.tell : 0) + (v.danger.includes(x) ? 6 : 0) + (T.suspicion - 5) * 1.6 - lose * 0.07 * (T.rational / 7) - (m.like[x] ?? 0) * 8
    + (ctx.rng.next() - 0.5) * 16 * (0.6 + ctx.noise * 0.8);
  if (m.est < 60) n -= 26;
  if (v.danger.includes(ctx.self)) n += 5;   // 自分が危ないほど、だれかに落ちてほしい
  if (m.justWatched) n -= 9;
  if (ctx.trueAllies?.includes(x)) n -= 40;
  return { t: 'vote', yes: n > N.voteCut };
}
function ai(v: CbankView, ctx: AiCtx): CbankMove {
  if (v.phase === 'plan' && v.cur === ctx.self) return plan(v, ctx);
  if (v.phase === 'meet') return vote(v, ctx);
  if (v.phase === 'claim') return { t: 'claim', k: v.after && v.after.gap >= P.noticeGap && v.log.at(-1)?.open?.act.door === 'A' ? 'missing' : 'ok' };
  return { t: 'ready' };
}

// ---------- 見える物 ----------
function rows(s: CbankState): CbankRow[] {
  const a = cbankAlive(s).sort((p, q) => worth(s, q) - worth(s, p) || prio(s, p) - prio(s, q)), need = Math.max(0, s.falls - s.fallen.length);
  const f = [...s.fallen].sort((p, q) => prio(s, p) - prio(s, q));
  return [
    ...a.map((who, i) => ({ who, gold: s.gold[who] ?? 0, pay: share(s), sum: worth(s, who), rank: i + 1, out: i >= a.length - need, fell: false })),
    ...f.map((who, i) => ({ who, gold: 0, pay: 0, sum: 0, rank: a.length + i + 1, out: true, fell: true })),
  ];
}
/** 前に金庫の中を知った時から、新しく足りなくなった額（自分の番の前） */
function gapFor(s: CbankState, i: number): number {
  const e = s.log[i], before = s.log.slice(0, i).filter((l) => l.who === e.who || l.watched).at(-1);
  return Math.max(0, e.bookIn - e.potSee - (before ? missAfter(s, before.i) : 0));
}
function view(s: CbankState, p: CharId | 'spectator'): CbankView {
  const me = p === 'spectator' ? null : p, x = cur(s), done = s.phase === 'done', alive = cbankAlive(s);
  const last = me ? s.log.filter((l) => l.watched || l.who === me).at(-1) : s.log.filter((l) => l.watched).at(-1);
  // 最後に見た記録の後の残高。自分の番か中継の直後の額（後から入った人の分は入っていない）
  const seen = last ? { pot: last.potOut, miss: missAfter(s, last.i) } : null;
  const know = me ? s.know[me] : undefined;
  const v: CbankView = {
    players: [...s.players], me, phase: s.phase, stage: s.stage, round: s.round, order: [...s.order], at: s.at, cur: x,
    alive, fallen: [...s.fallen], falls: s.falls, danger: [...s.danger],
    gold: me ? s.gold[me] ?? 0 : 0, bank: me ? s.bank[me] ?? 0 : 0,
    odd: !!s.odd?.shown, talk: s.talk.map((c) => ({ ...c })), votes: s.phase === 'meet' ? {} : { ...s.votes }, worded: s.worded,
    notes: s.notes.map((n) => ({ ...n })),
    log: s.log.map((l) => ({ i: l.i, who: l.who, round: l.round, time: l.time, watched: l.watched, votes: [...l.votes], tone: l.tone, ...(done || l.watched || l.who === me ? { open: structuredClone(l) } : {}) })),
    seen, bcount: know?.bc ? know.bc - 1 : null, live: s.live,
  };
  if (s.phase === 'plan' && me && me === x) v.inside = { pot: s.pot, book: cbankBook(s.ledger), ledger: s.ledger.map((l) => ({ ...l })) };
  if (s.phase === 'claim' && me === x) { const e = s.log.at(-1)!, prev = prevOf(s, e); if (prev) v.after = { gap: gapFor(s, e.i), prev }; }
  if (me && !done && alive.includes(me)) {
    v.mind = {
      susp: { ...s.susp[me] }, like: { ...s.like[me] }, heat: avg(alive.filter((j) => j !== me).map((j) => suspOf(s, j, me))), est: estPot(s, me),
      saw: !!s.odd?.saw.includes(me), stole: s.log.some((l) => l.who === me && l.act.door === 'B'), justWatched: s.justWatched,
    };
  }
  if (done) v.result = { rows: rows(s), pot: s.pot, last: s.last };
  return v;
}
/** i 番目の記録が終わった後の、帳簿に足りない額 */
function missAfter(s: CbankState, i: number): number {
  const next = s.log[i + 1];
  if (!next) return cbankMissing(s);
  // 次の人の時に中継の費用を引いていても、残高と帳簿の両方から同じ額が減るので差は変わらない
  return Math.max(0, next.bookIn - next.potSee);
}
/** 自分の前に入った、まだ残っている人 */
const prevOf = (s: CbankState, e: CbankRec): CharId | undefined => s.log.slice(0, e.i).filter((l) => l.who !== e.who && !s.fallen.includes(l.who)).at(-1)?.who;

function pending(s: CbankState): CharId[] {
  const x = cur(s), hero = s.players.includes('hero');
  switch (s.phase) {
    case 'round': case 'show': return hero ? ['hero'] : [];
    case 'plan': return x ? [x] : [];
    case 'claim': return ['hero'];
    case 'meet': {
      const a = cbankAlive(s).filter((p) => p !== x && s.votes[p] === undefined);
      return a.includes('hero') ? ['hero'] : a;   // 主人公のひとことの後で、ほかの人が決める
    }
  }
  return [];
}
function validate(s: CbankState, p: CharId, m: CbankMove): boolean {
  if (!m || typeof m !== 'object' || !s.players.includes(p) || s.phase === 'done') return false;
  const x = cur(s), k = s.know[p];
  switch (m.t) {
    case 'ready': return p === 'hero' && (s.phase === 'round' || s.phase === 'show');
    case 'desk': return s.phase === 'plan' && p === x && (s.bank[p] ?? 0) >= A.deskCost && k?.bc !== s.bCount + 1;
    case 'act': {
      if (s.phase !== 'plan' || p !== x || (m.door !== 'A' && m.door !== 'B')) return false;
      const n = m.misses ?? 0;
      return (m.door === 'A' || (Number.isInteger(m.tiers) && m.tiers! >= 1 && m.tiers! <= 3)) && Number.isInteger(n) && n >= 0 && n <= P.dialMissMax;
    }
    case 'word': {
      if (s.phase !== 'meet' || p !== 'hero' || p === x || s.fallen.includes(p) || s.votes[p] !== undefined || s.worded >= P.wordsPerTurn) return false;
      return m.k === 'ask' ? m.to !== p && m.to !== x && cbankAlive(s).includes(m.to) && s.log.some((l) => l.who === m.to) : m.k === 'accuse' || m.k === 'calm';
    }
    case 'vote': return s.phase === 'meet' && p !== x && cbankAlive(s).includes(p) && s.votes[p] === undefined && typeof m.yes === 'boolean';
    case 'claim': return s.phase === 'claim' && p === 'hero' && ['ok', 'missing', 'accuse', 'no'].includes(m.k);
  }
  return false;
}
/** 言ったことが本当か（試合の後、答え合わせで分かる）。その人が最後に入った時に盗んでいたか */
const stoleLast = (s: CbankState, p: CharId, before = s.log.length) => s.log.slice(0, before).filter((l) => l.who === p).at(-1)?.act.door === 'B';

export const CBANK: MatchEngine<CbankState, CbankMove, CbankView> = {
  id: CBANK_ID,
  get name() { return t('eng.cbank.name'); },
  kind: 'main',
  minPlayers: 5,
  maxPlayers: 7,
  get summary() { return t('eng.cbank.summary'); },
  get rules() { return Array.from({ length: 8 }, (_, i) => t(`cbank.rules.${i}`)); },
  init(players, rng, opts = {}) {
    if (players.length < 5 || players.length > 7 || new Set(players).size !== players.length) throw Error('cbank: players');
    const seed = rng.int(0, 0xffffffff), R = new Rng({ s: seed }), like = (opts.like ?? {}) as CbankState['like'];
    const each = <T>(f: (p: CharId) => T) => Object.fromEntries(players.map((p) => [p, f(p)])) as Partial<Record<CharId, T>>;
    const pair = (f: (a: CharId, b: CharId) => number) => each((a) => Object.fromEntries(players.filter((b) => b !== a).map((b) => [b, f(a, b)])) as Partial<Record<CharId, number>>);
    const s: CbankState = {
      players: [...players], priority: [...((opts.priority as CharId[] | undefined)?.length ? (opts.priority as CharId[]) : R.shuffle([...players]))], phase: 'round', stage: '0', serial: 0, rng: { s: 0 },
      round: 0, last: A.rounds[R.int(0, A.rounds.length - 1)], falls: Math.max(1, Math.min(players.length - 1, (opts.falls as number | undefined) ?? A.falls)),
      order: [], at: -1, pot: 0, gold: each(() => P.start), fallen: [], ledger: [], log: [], danger: [], bCount: 0, talk: [], votes: {}, worded: 0, notes: [], claims: [],
      susp: pair((a) => 14 + (traits(a).suspicion - 5) * 1.5 + R.next() * 8),
      like: pair((a, b) => clamp((like[a]?.[b] ?? 0) + (R.next() - 0.5) * 0.7, -1, 1)),
      cred: each(() => 1),
      know: each(() => ({ miss: 0, at: 0, pot: 0, newsD: 0, newsSus: [], newsAt: 0, okAt: 0, told: false, bc: 0, bcTold: false })),
      pub: null, justWatched: false, bank: { ...((opts.bank as CbankState['bank'] | undefined) ?? {}) }, charges: [], honest: [...((opts.honest as CharId[] | undefined) ?? [])], live: false,
    };
    s.rng = { s: (seed ^ 0x9e3779b9) >>> 0 };
    startRound(s);
    return s;
  },
  settle(game: GameState, s) {
    const previous = game.match;
    if (previous?.id !== CBANK_ID || previous.state !== s) game.match = { id: CBANK_ID, day: game.day, kind: 'main', players: [...s.players], state: s, stageLeft: 0 };
    try {
      for (const c of s.charges) if (!c.paid) { if (!deskPay(game, c.who, A.deskCost, 'cbank:count')) throw Error('cbank: desk payment could not settle'); c.paid = true; }
    } finally { game.match = previous; }
  },
  live(s) { s.live = true; },
  pending,
  stage(s): StageInfo { return { label: s.phase === 'done' ? t('cbank.stage.done') : t('cbank.stage.round', { n: s.round }) }; },
  validate,
  defaultMove(s, p) {
    if (s.phase === 'plan' && p === cur(s)) return { t: 'act', door: 'A' };
    if (s.phase === 'meet') return { t: 'vote', yes: false };
    if (s.phase === 'claim') return { t: 'claim', k: 'no' };
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!validate(s, p, m)) throw Error(`cbank: illegal move ${p} ${JSON.stringify(m)} in ${s.phase}`);
    const x = cur(s);
    switch (m.t) {
      case 'ready': {
        if (s.phase === 'round') { nextTurn(s); return; }
        const e = s.log.at(-1)!;
        if (x === 'hero' && !e.watched && prevOf(s, e)) touch(s, 'claim'); else nextTurn(s);
        return;
      }
      case 'desk': {
        s.bank[p]! -= A.deskCost; s.charges.push({ who: p, paid: false });
        const k = s.know[p]!; k.bc = s.bCount + 1; k.bcTold = s.bCount === 0;   // 0 回の時は、話の種にしない
        if (p === 'hero') s.notes.push({ round: s.round, by: 'desk', k: 'desk', n: s.bCount });
        return;
      }
      case 'act': leave(s, p, { door: m.door, tiers: m.door === 'B' ? m.tiers! : 0, feint: !!m.feint, misses: m.misses ?? 0 }); return;
      case 'word': {
        s.worded++;
        if (m.k === 'ask') { const c = answer(s, m.to, x!); speak(s, c); return; }
        claim(s, p, m.k, x!);
        s.claims.push({ round: s.round, by: p, k: m.k, about: x!, false: m.k === 'accuse' ? s.act!.door === 'A' : false });
        return;
      }
      case 'vote': s.votes[p] = m.yes; if (cbankAlive(s).every((i) => i === x || s.votes[i] !== undefined)) resolve(s); return;
      case 'claim': {
        const e = s.log.at(-1)!, prev = prevOf(s, e)!, gap = gapFor(s, e.i);
        if (m.k !== 'no') {
          claim(s, p, m.k, prev, m.k === 'missing' ? (gap >= P.noticeGap ? gap : 40) : 0);
          s.claims.push({ round: s.round, by: p, k: m.k, about: prev, false: m.k === 'ok' ? gap >= P.noticeGap : !stoleLast(s, prev, e.i) });
        }
        nextTurn(s); return;
      }
    }
  },
  view,
  ai,
  done: (s) => s.phase === 'done',
  scores: (s) => Object.fromEntries(rows(s).map((r) => [r.who, r.sum])),
  ranking: (s) => rows(s).map((r) => [r.who]),
};
