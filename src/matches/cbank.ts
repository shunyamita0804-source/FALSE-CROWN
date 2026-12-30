/**
 * クラウン・バンク（DAY6・7人のクラウン・マッチ。docs/cbank.md）。
 *
 * - 毎周、くじの順に1人ずつ席を立ち、受付室の奥へ入る。A の扉＝共同金庫に50ゴールド貯める。B の扉＝3段の金庫から引き出す。
 * - 帰りに帳簿へ書く。A の人は「50」、B の人も同じ「50」と嘘を書く。帳簿の合計より金庫が少なければ、だれかが盗んでいる。
 * - 中にいた秒数は毎回、全員に見える。A だけなのにわざと長くいて疑わせ、外れの中継のお詫びをもらう作戦も、手早く盗む作戦もある。
 *   行きと帰りの様子（ためらう・振り返る・汗など）は手がかりになるが、正直な人にも出るので決め手にはならない。
 * - 1人が入っている間に、残りの人で相談し、見る・見ないを多数決で決める。見る費用は金庫の半額。
 *   映されて B なら、受付室へ戻った所で床が開いて落ちる（その日の奈落棟行きが確定。持ち金は金庫へ）。シロなら費用の半分がその人へのお詫び。
 * - 2ラウンド。1ラウンドは2周か3周で、どちらで終わるかは秘密。ラウンドの終わりに金庫を開け、「帳簿では○○、金庫には○○、○○が消えた」と
 *   発表してから、残りを増やして残った人に同じ額ずつ配る（後のラウンドほど大きく増える）。だれが盗んだかは分からない。
 * - 3人落ちるか、2ラウンド目が終わると試合が終わり、奈落棟の人数に足りない分は手持ちの少ない順。手持ちは最後の結果発表まで本人だけが知る。
 * - NPC は自分の view だけで考える（中に入った時に見た残高・帳簿、出がけの様子、中にいた秒数、聞いた話）。
 */
import { NEUTRAL_PERSONALITY, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { deskPay } from '../core/desk';
import { Rng, type RngState } from '../core/rng';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import { skill, type AiCtx, type MatchEngine, type StageInfo } from './types';
import DATA from '../data/cbank.json';
import { CBANK_LEVEL } from '../data/difficulty';

export const CBANK_ID = 'cbank';
export const CBANK_CONF = DATA;
const A = DATA.approved, P = DATA.provisional, N = DATA.npc;

export type CbankPhase = 'round' | 'plan' | 'meet' | 'show' | 'claim' | 'open' | 'done';
export type CbankDoor = 'A' | 'B';
export interface CbankAct { door: CbankDoor; /** B で開けた段（1〜3） */ tiers: number; /** 扉の前で、反対の扉へ行きかける */ feint: boolean; /** 時間の作戦：stay＝A だけなのにわざと長くいて疑わせる、quick＝手早く盗んで時間でばれにくくする */ style?: CbankStyle }
export type CbankStyle = 'stay' | 'quick';
/** 席を立って扉へ行くまでの様子：立つのをためらう・扉の前で振り返る・話を急にそらす・早足 */
export type CbankGoCue = 'hesitate' | 'lookback' | 'dodge' | 'hurry';
/** 戻って席に着くまでの様子：目を合わせない・汗・ポケットを気にする・妙に明るい・早口 */
export type CbankBackCue = 'gaze' | 'sweat' | 'pocket' | 'glad' | 'fast';
export type CbankCue = CbankGoCue | CbankBackCue;
/** 帳簿の1行。who＝書いた人（void＝落ちて線を引かれた）、fee＝中継の費用、add＝中継の後に金庫へ戻った額 */
export interface CbankLedger { who?: CharId; round?: number; lap?: number; wrote?: number; void?: boolean; fee?: number; add?: number }
export interface CbankRec {
  i: number; who: CharId; /** 何ラウンド目の何周目か */ round: number; lap: number; act: CbankAct; watched: boolean;
  /** 見るに入れた人（投票は公開） */
  votes: CharId[];
  /** 中にいた秒数（公開） */
  time: number;
  /** 行き・帰りの様子（出なければ無し。どちらの扉でも出るので、決め手にはならない） */
  go?: CbankGoCue; cue?: CbankBackCue;
  /** 戻った時の言い方（どちらの扉でも両方ありうるので、決め手にはならない） */
  tone: 'back' | 'lie';
  /** 中に入った時の金庫の残高・帳簿の合計 */
  potSee: number; bookIn: number;
  ledger: CbankLedger[];
  dep: number; took: number; wrote: number;
  /** 長居の延長料（本人だけが知る。中継されても出さず、消えた額にも入れない） */
  over?: number;
  cost?: number; sorry?: number; fell?: boolean; potOut: number; missOut: number;
}
/** ラウンドの終わりに金庫を開けた記録（全員に公開）。paid＝帳簿に書かれた貯金の合計、live＝中継の費用や、落ちた人から戻った額の差し引き、book＝帳簿どおりなら入っているはずの額、gone＝消えた額 */
export interface CbankOpen { round: number; laps: number; paid: number; live: number; book: number; pot: number; gone: number; mult: number; total: number; share: number; talk: CbankRemark[] }
/** 会議での発言 */
export type CbankTopic = 'missing' | 'ok' | 'slow' | 'late' | 'rich' | 'gone' | 'clean' | 'odd' | 'cue' | 'defend' | 'accuse' | 'cost' | 'bcount' | 'early' | 'none' | 'dodge';
export interface CbankRemark { by: CharId; k: CbankTopic; about: CharId; n?: number; /** 見た様子 */ cue?: CbankCue; /** 足りない話の時：いま入っている人が、その間に入っていたか */ inn?: boolean; /** 足りない話の時：帳簿と金庫の差の全部（n はそのうち新しく足りない分。文にはこちらを出す） */ all?: number; /** 「合っていた」の代わり：足りないままだが、前に見た時と同じ */ kept?: boolean; /** 主人公に聞かれて答えた */ reply?: boolean }
export interface CbankNote { round: number; lap: number; by: CharId | 'desk' | 'live'; k: CbankTopic | 'desk' | 'live'; about?: CharId; n?: number; cue?: CbankCue; inn?: boolean; all?: number; kept?: boolean; door?: CbankDoor; fell?: boolean }
/** 会議の発言の、台詞の鍵 */
export function remarkKey(c: CbankRemark): string {
  if (c.k === 'missing' && c.inn === false) return 'missOut';
  if (c.k === 'ok' && c.kept) return 'same';
  return ({ ok: 'okay', odd: 'odd2' } as Record<string, string>)[c.k] ?? c.k;
}
/** 台詞に入れる数。足りない話は、画面の「足りない」と同じ全部の差を言う */
export const remarkN = (c: Pick<CbankRemark, 'n' | 'all'>): number => c.all ?? c.n ?? 0;
/** 主人公が会議で言ったこと（試合の後、嘘だったと分かる） */
export interface CbankClaim { round: number; lap: number; by: CharId; k: 'ok' | 'missing' | 'accuse' | 'calm'; about: CharId; false: boolean }
/** その人が知っていること・思っていること */
interface Know { /** 最後に見た後に分かっている、足りない額 */ miss: number; /** 最後に入る前に知っていた、足りない額 */ was: number; /** 最後に入った時に見た足りない額と、その前に見た時から後に入った人（中継の後も、自分が見た事として話せるように残す） */ saw: number; sawSus: CharId[]; at: number; pot: number; newsD: number; newsSus: CharId[]; newsAt: number; okAt: number; told: boolean; bc: number; bcTold: boolean }
export interface CbankState {
  players: CharId[]; priority: CharId[]; phase: CbankPhase; stage: string; serial: number; rng: RngState;
  round: number; lap: number;
  /** ラウンドごとの周の数（秘密） */
  laps: number[];
  opens: CbankOpen[];
  /** 外れの中継をされた回数（長居を、もう怪しまれなくなる） */
  bluffed: Partial<Record<CharId, number>>;
  falls: number;
  order: CharId[]; at: number;
  pot: number; gold: Partial<Record<CharId, number>>; fallen: CharId[]; ledger: CbankLedger[]; log: CbankRec[];
  bCount: number;
  /** いま入っている人の行動（中継か、試合の後まで秘密） */
  act?: CbankAct;
  /** 出がけの様子と、それに気づいた人 */
  odd?: { cue?: CbankGoCue; saw: CharId[] };
  /** いま入っている人が出てくるまでの秒数（戻るまで秘密）と、相談を締め切る時の秒数。late＝延長料の線を過ぎても戻らない */
  clock?: { time: number; now: number; late: boolean };
  /** 主人公が今の番で、もう中にいた秒数。落として開き直しても計り直しにならない（画面が書く） */
  walked?: { stage: string; sec: number };
  /** 戻った時の様子に気づいた人（記録の番号ごと） */
  backSaw: Partial<Record<CharId, number[]>>;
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
}
export type CbankMove =
  | { t: 'ready' }
  | { t: 'desk' }
  | { t: 'act'; door: CbankDoor; tiers?: number; feint?: boolean; /** 主人公が実際に中にいた秒数 */ time?: number; style?: CbankStyle }
  | { t: 'word'; k: 'accuse' | 'calm' }
  | { t: 'word'; k: 'ask'; to: CharId }
  | { t: 'vote'; yes: boolean }
  | { t: 'claim'; k: 'ok' | 'missing' | 'accuse' | 'no' };

export interface CbankRecView { i: number; who: CharId; round: number; lap: number; time: number; watched: boolean; votes: CharId[]; tone: 'back' | 'lie'; go?: CbankGoCue; cue?: CbankBackCue; /** 中継された・自分の番・試合の後だけ */ open?: CbankRec }
/** gold＝最後の分け前の前の手持ち、pay＝最後の分け前 */
export interface CbankRow { who: CharId; gold: number; pay: number; sum: number; rank: number; out: boolean; fell: boolean }
export interface CbankView {
  players: CharId[]; me: CharId | null; phase: CbankPhase; stage: string; round: number; lap: number; order: CharId[]; at: number; cur: CharId | null;
  alive: CharId[]; fallen: CharId[]; falls: number;
  /** 自分の持ち金（人の持ち金は見えない） */
  gold: number; bank: number;
  /** いま席を立った人の、出がけの様子 */
  odd: CbankGoCue | null; clock: { now: number; late: boolean } | null; talk: CbankRemark[]; votes: Partial<Record<CharId, boolean>>; worded: number; notes: CbankNote[];
  log: CbankRecView[];
  /** 自分が中に入っている時だけ：金庫の残高・帳簿 */
  inside?: { pot: number; book: number; ledger: CbankLedger[] };
  /** 最後に金庫を見た時の残高と、足りない額（自分の番か、中継） */
  seen: { pot: number; miss: number } | null;
  /** 戻った後の話に使う：前に分かっていた時から新しく足りない額、その前に入った人 */
  after?: { gap: number; /** 帳簿と金庫の差の全部（gap はそのうち新しい分） */ miss: number; prev: CharId };
  opens: CbankOpen[];
  /** 受付で聞いた B の回数 */
  bcount: number | null;
  /** NPC の考えのもと（自分の分だけ） */
  mind?: { susp: Partial<Record<CharId, number>>; like: Partial<Record<CharId, number>>; heat: number; est: number; saw: boolean; late: boolean; /** いま入っている人の長居に、みんなが慣れた度合い */ bluffed: number; stole: boolean; justWatched: boolean; /** 同点の時に上になる順（アセンブルパズルの順位。全員が知っている） */ tie: CharId[] };
  /** 試合の後だけ */
  result?: { rows: CbankRow[]; open: CbankOpen; claims: CbankClaim[] };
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
/** みんなから見た、その人の「いつもの長さ」。毎回長い人は、それがいつものことになって怪しまれなくなる（before＝その記録より前だけで見る） */
function usualOf(s: CbankState, i: CharId, before = s.log.length): number {
  const past = s.log.slice(0, before).filter((l) => l.who === i);
  return past.reduce((n, l) => n + l.time, paceOf(i)) / (past.length + 1);
}
export const cbankAlive = (s: Pick<CbankState, 'players' | 'fallen'>) => s.players.filter((p) => !s.fallen.includes(p));
export const cbankBook = (led: CbankLedger[]) => led.reduce((n, l) => n + (l.fee !== undefined ? -l.fee : l.add !== undefined ? l.add : l.void ? 0 : l.wrote ?? 0), 0);
export const cbankMissing = (s: Pick<CbankState, 'ledger' | 'pot'>) => Math.max(0, cbankBook(s.ledger) - s.pot);
const multOf = (round: number) => P.mult[Math.min(round, P.mult.length) - 1];
/** 1人ぶんの分け前（端数は配らない） */
const share = (s: CbankState) => Math.floor((s.pot * multOf(s.round)) / Math.max(1, cbankAlive(s).length));
/** 途中の周の通し番号（1 から） */
const tick = (s: { round: number; lap: number; opens: CbankOpen[] }) => s.opens.reduce((n, o) => n + o.laps, 0) + s.lap;
const worth = (s: CbankState, p: CharId) => (s.gold[p] ?? 0) + (s.fallen.includes(p) ? 0 : share(s));
const prio = (s: CbankState, p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
const cur = (s: CbankState): CharId | null => (s.phase === 'round' || s.phase === 'done' ? null : s.order[s.at] ?? null);
const costOf = (pot: number) => Math.max(P.minCost, Math.round(pot / 2));
/** 中継の費用の目安：最後に見た残高から、後の人がみんな貯めたとして数える（全員に見えていることだけで出す） */
export function cbankCostGuess(v: CbankView): number {
  const set = v.log.filter((l) => l.round === v.round), at = set.map((l) => !!l.open).lastIndexOf(true);
  return costOf((at < 0 ? 0 : set[at].open!.potOut) + (set.length - 1 - at) * A.deposit);
}
const suspOf = (s: CbankState, i: CharId, j: CharId) => s.susp[i]?.[j] ?? 0;
function moveSusp(s: CbankState, i: CharId, j: CharId, d: number, k = 1): void { const m = (s.susp[i] ??= {}); m[j] = clamp((m[j] ?? 0) * k + d, 0, 100); }
/** その人が思っている金庫の残高（自分が最後に見た額か、中継で全員が見た額に、その後の人数ぶんを足す） */
function estPot(s: CbankState, i: CharId): number {
  const k = s.know[i]!;
  return Math.max(0, s.pub && s.pub.at > k.at ? s.pub.pot + (s.log.length - s.pub.at) * N.guessPerVisit : k.pot + (s.log.length - k.at) * N.guessPerVisit);
}
function touch(s: CbankState, phase: CbankPhase): void { s.phase = phase; s.stage = String(++s.serial); }

// ---------- 進行 ----------
function startLap(s: CbankState): void {
  s.lap++;
  s.order = new Rng(s.rng).shuffle(cbankAlive(s));
  s.at = -1;
  if (s.players.includes('hero')) touch(s, 'round'); else nextTurn(s);
}
function nextTurn(s: CbankState): void {
  s.act = undefined; s.odd = undefined; s.clock = undefined; s.talk = []; s.votes = {}; s.worded = 0;
  if (s.fallen.length >= s.falls) { finish(s); return; }
  do s.at++; while (s.at < s.order.length && s.fallen.includes(s.order[s.at]));
  const x = s.order[s.at];
  if (x) {
    s.gold[x] = (s.gold[x] ?? 0) + A.allow;
    touch(s, 'plan'); return;
  }
  endLap(s);
}
function endLap(s: CbankState): void {
  if (s.lap < s.laps[s.round - 1]) { startLap(s); return; }
  if (s.round >= P.sets) { finish(s); return; }
  openVault(s);
  Object.assign(s, { pot: 0, ledger: [], justWatched: false, pub: { pot: 0, at: s.log.length } });
  for (const p of cbankAlive(s)) Object.assign(s.know[p]!, { miss: 0, was: 0, saw: 0, sawSus: [], at: s.log.length, pot: 0, newsD: 0, newsSus: [], okAt: 0, told: true });
  if (s.players.includes('hero')) { touch(s, 'open'); return; }
  s.round++; s.lap = 0; startLap(s);
}
/** ラウンドの終わり：金庫を開けて、消えた額を発表し、残りを増やして配る */
function openVault(s: CbankState): void {
  const a = cbankAlive(s), pay = share(s), sum = (f: (l: CbankLedger) => number) => s.ledger.reduce((n, l) => n + f(l), 0), gone = cbankMissing(s), rng = new Rng(s.rng);
  for (const p of a) s.gold[p] = (s.gold[p] ?? 0) + pay;
  // 消えた額から、みんなが思い当たる人（長くいた・様子が変だった）を疑う
  if (gone) for (const i of a) {
    const sus = a.filter((j) => j !== i), w = sus.map((j) => s.log.filter((l) => l.who === j && l.round === s.round && !l.watched).reduce((n, l) => n + 0.4 + (Math.max(0, l.time - usualOf(s, j, l.i) - 10) / 12) / (1 + (s.bluffed[j] ?? 0)) + (l.cue && s.backSaw[i]?.includes(l.i) ? 0.8 : 0), 0.2)), tot = w.reduce((x, y) => x + y, 0);
    sus.forEach((j, n) => moveSusp(s, i, j, (Math.min(N.goneMax, gone * N.gone) * w[n]) / tot));
  } else for (const i of a) for (const j of a) if (i !== j) moveSusp(s, i, j, -8);
  const talk: CbankRemark[] = [], who = rng.shuffle(a.filter((i) => i !== 'hero'));
  if (who[0]) talk.push({ by: who[0], about: who[0], k: gone ? 'gone' : 'clean', n: gone });
  for (const i of who.slice(1)) {
    if (!gone || talk.length >= 3) break;
    const x = a.filter((j) => j !== i).sort((p, q) => suspOf(s, i, q) - suspOf(s, i, p))[0], l = s.log.filter((q) => q.who === x && q.round === s.round).sort((p, q) => q.time - p.time)[0];
    if (!l || talk.some((c) => c.about === x)) continue;
    talk.push(l.time >= usualOf(s, x, l.i) + 14 && !s.bluffed[x] ? { by: i, about: x, k: 'slow', n: l.time } : l.cue && s.backSaw[i]?.includes(l.i) ? { by: i, about: x, k: 'cue', cue: l.cue } : { by: i, about: x, k: 'accuse' });
  }
  s.opens.push({ round: s.round, laps: s.lap, paid: sum((l) => (l.void ? 0 : l.wrote ?? 0)), live: sum((l) => (l.add ?? 0) - (l.fee ?? 0)), book: cbankBook(s.ledger), pot: s.pot, gone, mult: multOf(s.round), total: s.pot * multOf(s.round), share: pay, talk });
}
function finish(s: CbankState): void { openVault(s); s.pot = 0; s.at = s.order.length; touch(s, 'done'); }

/** その人の癖（多くは決まった1つ、たまに別のもの）。kind 0＝行き、1＝帰り */
function habit(x: CharId, kind: 0 | 1, rng: Rng): CbankCue {
  const all: CbankCue[] = kind ? ['gaze', 'sweat', 'pocket', 'glad', 'fast'] : ['hesitate', 'lookback', 'dodge', 'hurry'], own = (DATA.habit as unknown as Record<string, CbankCue[]>)[x]?.[kind];
  return own && rng.next() < 0.7 ? own : all[rng.int(0, all.length - 1)];
}
/** 中にいた秒数でかかる延長料（A でも B でも同じ） */
export const cbankOver = (time: number) => (time > P.overSec ? A.over : 0);
/** 中にいた秒数。A でも、たまに手間取る。stay＝わざと長くいる、quick＝段を開けるのが早い */
function insideTime(x: CharId, act: CbankAct, rng: Rng): number {
  const T = P.time;
  if (act.door === 'A') {
    if (act.style === 'stay') return Math.min(P.timeMax, Math.max(P.overSec + 1 + rng.next() * 6, paceOf(x) + rng.next() * T.aSway + T.stay + rng.next() * T.staySway));
    // 貯めて戻るだけの人は、手間取っても延長料の線までには出てくる
    return Math.min(P.overSec, paceOf(x) + rng.next() * T.aSway + (rng.next() < T.slowRate ? 6 + rng.next() * 14 : 0));
  }
  return Math.min(P.timeMax, T.b + (paceOf(x) - T.a) * 0.6 + T.tier * act.tiers * (act.style === 'quick' ? T.quick : 1) + rng.next() * T.bSway);
}
/** 行動が決まって席を立つ：出がけの様子（ふだんどおり／ちょっと変）と、残った人の会話 */
function leave(s: CbankState, x: CharId, act: CbankAct, seconds?: number): void {
  const rng = new Rng(s.rng), T = traits(x);
  s.act = act;
  const cue = rng.next() < (act.door === 'B' ? N.tellB - (T.scheming - 5) * N.poise : N.tellA) ? habit(x, 0, rng) as CbankGoCue : undefined;
  s.odd = { cue, saw: cue ? cbankAlive(s).filter((i) => i !== x && rng.next() < 0.45 + traits(i).suspicion * 0.05) : [] };
  const time = Math.round(seconds ?? insideTime(x, act, rng)), usual = paceOf(x), late = time > P.overSec;
  s.clock = { time, late, now: late ? Math.min(time, P.overSec + rng.int(1, 4)) : Math.max(8, Math.min(time - 2, usual + rng.int(2, 8))) };
  discuss(s, x, rng);
  touch(s, 'meet');
}
function discuss(s: CbankState, x: CharId, rng: Rng): void {
  const cand: (CbankRemark & { w: number })[] = [], seen = s.log.filter((l) => l.who === x).at(-1);
  for (const i of cbankAlive(s)) {
    if (i === x || i === 'hero') continue;
    const k = s.know[i]!, T = traits(i), su = suspOf(s, i, x), est = estPot(s, i), add = (w: number, r: Omit<CbankRemark, 'by' | 'about'>) => cand.push({ w, by: i, about: x, ...r });
    if (k.newsD && k.newsAt >= s.log.length - 3 && !k.told) { const inn = k.newsSus.includes(x); add(60 + k.newsD * 0.5 + (inn ? 25 : 0) + rng.next() * 20, { k: 'missing', n: k.newsD, all: k.was + k.newsD, inn }); }
    else if (k.okAt >= s.log.length - 2 && k.okAt > 0 && !k.told && tick(s) > 1) add(26 + rng.next() * 20, { k: 'ok', ...(k.saw ? { kept: true } : {}) });
    if (seen && seen.time >= usualOf(s, x, seen.i) + 14 && !s.bluffed[x]) add(34 + (seen.time - usualOf(s, x, seen.i)) + rng.next() * 24, { k: 'slow', n: seen.time });
    if (s.odd?.saw.includes(i)) add(48 + rng.next() * 34, { k: rng.next() < 0.5 ? 'cue' : 'odd', cue: s.odd.cue });
    if (seen?.cue && s.backSaw[i]?.includes(seen.i)) add(40 + rng.next() * 34, { k: 'cue', cue: seen.cue });
    if (s.clock?.late) add(44 + rng.next() * 34, { k: 'late', n: s.clock.now });
    if (est >= N.richFrom) add(6 + (est - N.richFrom) * 0.09 + tick(s) * 4 + rng.next() * 30, { k: 'rich' });
    if ((s.like[i]?.[x] ?? 0) > 0.45 && su < 45) add(28 + rng.next() * 30 + T.warmth * 2, { k: 'defend' });
    if (su > 42) add(20 + su * 0.7 + rng.next() * 20, { k: 'accuse' });
    if (est > 200 && su < 40 && T.rational > 5) add(20 + rng.next() * 34, { k: 'cost' });
    if (k.bc > 0 && !k.bcTold) add(56 + rng.next() * 20, { k: 'bcount', n: k.bc - 1 });
    // 「まだ空っぽ」「始まったばかり」は、ラウンドの最初の1人の時だけ（盗んで空にした本人が、残高を言い当ててしまわないように）
    add(rng.next() * 22, { k: s.lap === 1 && s.at === 0 ? 'early' : 'none' });
  }
  cand.sort((p, q) => q.w - p.w);
  const max = s.log.length < 4 ? 1 : 2;
  for (const { w: _w, ...c } of cand) {
    if (s.talk.length >= max) break;
    if (s.talk.some((o) => o.k === c.k || o.by === c.by) || (s.talk.length && (c.k === 'none' || c.k === 'early'))) continue;
    speak(s, c);
  }
}
/** 発言の効き目：聞いた人の、話題の人への疑いが動く */
const PULL: Partial<Record<CbankTopic, number>> = { odd: 9, cue: 9, late: 9, rich: 3, slow: 9, accuse: 10, bcount: 6, defend: -9, cost: -8, ok: -6 };
function speak(s: CbankState, c: CbankRemark): void {
  s.talk.push(c);
  if (c.k !== 'none' && c.k !== 'early' && c.k !== 'rich' && c.k !== 'cost' && c.k !== 'defend') s.notes.push({ round: s.round, lap: s.lap, by: c.by, k: c.k, about: c.about, n: c.n, cue: c.cue, inn: c.inn, ...(c.all ? { all: c.all } : {}), ...(c.kept ? { kept: true } : {}) });
  const k = s.know[c.by]!, v = c.k === 'missing' ? (c.inn === false ? 3 : 10 + Math.min(26, (c.n ?? 0) * 0.18)) : PULL[c.k] ?? 0;
  if (c.k === 'missing' || c.k === 'ok') k.told = true;
  if (c.k === 'bcount') k.bcTold = true;
  for (const i of cbankAlive(s)) if (i !== c.by && i !== c.about) moveSusp(s, i, c.about, v * (1 + (s.like[i]?.[c.by] ?? 0) * 0.35) * (s.cred[c.by] ?? 1));
}
/** 主人公が言ったこと（怪しい・大丈夫・足りなかった・合っていた）の効き目 */
function claim(s: CbankState, by: CharId, k: 'ok' | 'missing' | 'accuse' | 'calm', about: CharId, n = 0): void {
  // 全員が見た様子や、戻りの遅さと重なっている時の「怪しい」は、よく通る
  const back = k === 'accuse' && about === cur(s) ? (s.odd?.cue ? 5 : 0) + (s.clock?.late ? 4 : 0) : 0;
  const f = { missing: 9 + Math.min(24, n * 0.16), accuse: 13 + back, calm: -13, ok: -7 }[k];
  for (const i of cbankAlive(s)) if (i !== by && i !== about) moveSusp(s, i, about, f * (s.cred[by] ?? 1) * (1 + (s.like[i]?.[by] ?? 0) * 0.4));
  if (k === 'accuse') moveSusp(s, about, by, 7);
}
/** 主人公が1人に「帳簿は合っていた？」と聞く。盗んだ人は「合っていた」と言い、腹黒い人は前の人のせいにする。嘘をつかない人は、答えをにごす */
function answer(s: CbankState, i: CharId, x: CharId): CbankRemark {
  const rng = new Rng(s.rng), k = s.know[i]!, last = s.log.filter((l) => l.who === i).at(-1), base = { by: i, about: x, reply: true };
  // このラウンドでまだ入っていない人は、いまの金庫を知らない（前のラウンドの話を、いまの事のように言わない）
  if (!last || last.round !== s.round) return { ...base, k: 'none' };
  const hide = last.act.door === 'B';
  if (!hide && k.saw - k.was >= P.noticeGap) return { ...base, k: 'missing', n: k.saw - k.was, all: k.saw, inn: k.sawSus.includes(x) };
  if (hide && s.honest.includes(i)) return { ...base, k: 'dodge' };
  if (hide && last.bookIn - last.potSee > P.noticeGap && traits(i).scheming >= 6 && rng.next() < 0.4) {
    const p = s.log[last.i - 1];
    if (p && p.who !== i && !s.fallen.includes(p.who)) { const n = Math.round((20 + rng.next() * 40) / 10) * 10; return { ...base, k: 'missing', about: p.who, n, all: k.was + n, inn: true }; }
  }
  // 前から足りないと知っていた人は「合っていた」とは言わない。盗んだ人も同じ言い方をする（言い方の違いで、嘘が見抜けないように）
  return { ...base, k: 'ok', ...((hide ? k.was : k.saw) ? { kept: true } : {}) };
}

/** 投票がそろった：行動を実際に起こす */
function resolve(s: CbankState): void {
  const x = cur(s)!, act = s.act!, rng = new Rng(s.rng), all = cbankAlive(s), others = all.filter((p) => p !== x);
  const votes = others.filter((p) => s.votes[p]), watched = votes.length * 2 > others.length;
  let fromPot = 0, cost = 0;
  if (watched) {
    cost = costOf(s.pot); fromPot = Math.min(cost, s.pot); s.pot -= fromPot; s.ledger.push({ fee: fromPot });
    // 金庫だけで足りない分は、残りの人で割る
    if (cost > fromPot) for (const p of others) s.gold[p] = Math.max(0, (s.gold[p] ?? 0) - Math.ceil((cost - fromPot) / others.length));
  }
  const potSee = s.pot, bookIn = cbankBook(s.ledger), missIn = Math.max(0, bookIn - potSee), ledger = s.ledger.map((l) => ({ ...l }));
  let dep = 0, took = 0;
  if (act.door === 'A') {
    dep = Math.min(A.deposit, s.gold[x]!); s.gold[x]! -= dep; s.pot += dep;
  } else {
    took = act.tiers >= 3 ? s.pot : Math.round((s.pot * act.tiers) / 3); s.pot -= took; s.gold[x]! += took; s.bCount++;
  }
  const wrote = A.deposit;   // 盗んだ人も、貯めたことにして同じ額を書く
  s.ledger.push({ who: x, round: s.round, lap: s.lap, wrote });
  const e: CbankRec = {
    i: s.log.length, who: x, round: s.round, lap: s.lap, act, watched, votes, time: s.clock!.time, go: s.odd!.cue, tone: rng.next() < (act.door === 'B' ? 0.45 : 0.72) ? 'back' : 'lie',
    potSee, bookIn, ledger, dep, took, wrote, potOut: s.pot, missOut: 0,
  };
  const fee = cbankOver(e.time);
  if (watched) {
    e.cost = cost;
    if (act.door === 'B') {
      const back = s.gold[x]!; s.gold[x] = 0; s.pot += back + fromPot;
      e.fell = true; s.fallen.push(x);
      // 落ちた人の行は線を引いて消し、戻った額を足す。残る差は、ほかの人が盗んだ分だけになる
      for (const l of s.ledger) if (l.who === x) l.void = true;
      const rest = s.log.reduce((n, l) => n + (l.round === s.round && l.act.door === 'B' && !s.fallen.includes(l.who) ? l.took + l.wrote : 0), 0);
      s.ledger.push({ add: s.pot + rest - cbankBook(s.ledger) });
    } else {
      s.bluffed[x] = (s.bluffed[x] ?? 0) + 1;
      e.sorry = Math.round(cost * P.sorry); s.gold[x]! += e.sorry;
      const ret = Math.round(fromPot * P.missBack); s.pot += ret; if (ret) s.ledger.push({ add: ret });
    }
    s.notes.push({ round: s.round, lap: s.lap, by: 'live', k: 'live', about: x, door: act.door, n: act.door === 'B' ? took : dep, fell: !!e.fell });
  }
  // 延長料は施設へ払う。金庫にも帳簿にも入れないので、消えた額の発表には混ざらない（落ちた人は、もう払う物がない）
  if (fee && !e.fell) { e.over = Math.min(fee, s.gold[x]!); s.gold[x]! -= e.over; }
  e.potOut = s.pot; e.missOut = cbankMissing(s);
  s.log.push(e);
  s.justWatched = watched;
  const rest = cbankAlive(s);
  if (watched) {
    // 中継は全員が見る：残高も帳簿も全員が知る
    s.pub = { pot: s.pot, at: s.log.length };
    look(s, x, missIn);
    for (const j of rest) {
      Object.assign(s.know[j]!, { miss: e.missOut, pot: s.pot, at: s.log.length, newsD: 0, newsSus: [] });
      if (j === x) continue;
      if (act.door === 'A') moveSusp(s, j, x, 0, 0.4);
      for (const v of rest) if (v !== j) moveSusp(s, j, v, 0, 0.86);
    }
    for (const v of votes) s.cred[v] = clamp((s.cred[v] ?? 1) + (act.door === 'B' ? 0.2 : -0.12), 0.5, 1.6);
  } else {
    if (rng.next() < (act.door === 'B' ? N.backB - (traits(x).scheming - 5) * N.poise : N.backA)) {
      e.cue = habit(x, 1, rng) as CbankBackCue;
      for (const j of rest) if (j !== x && rng.next() < 0.45 + traits(j).suspicion * 0.05) { (s.backSaw[j] ??= []).push(e.i); moveSusp(s, j, x, N.backTell); }
    }
    learn(s, x, e, missIn);
  }
  if (s.players.includes('hero')) touch(s, 'show'); else nextTurn(s);
}
/** その人の長居に、みんなが慣れた度合い：外れの中継をされた回数と、長居したのに何も起きなかった回数 */
const used = (s: CbankState, i: CharId) => (s.bluffed[i] ?? 0) + s.log.slice(0, -1).filter((l) => l.who === i && !l.watched && l.time > P.overSec).length * 0.7;
/** 自分の番に金庫の中を見た：足りない額と、前に見た時から後に入った人を覚える */
function look(s: CbankState, i: CharId, missIn: number): void {
  const k = s.know[i]!;
  k.was = k.miss; k.saw = missIn;
  k.sawSus = [...new Set(s.log.slice(k.at, -1).map((l) => l.who))].filter((j) => j !== i && !s.fallen.includes(j));
}
/** 中に入った人が気づくこと（帳簿と残高を見比べる）と、外の人が秒数から思うこと */
function learn(s: CbankState, i: CharId, e: CbankRec, missIn: number): void {
  const k = s.know[i]!;
  look(s, i, missIn);
  if (e.act.door === 'A') {
    const d = missIn - k.miss, sus = k.sawSus;
    k.told = false;
    if (d >= P.noticeGap && sus.length) {
      k.newsD = d; k.newsSus = sus; k.newsAt = s.log.length;
      const w = sus.map((j) => { const q = s.log.filter((l) => l.who === j).at(-1)!; return 1 + Math.max(0, q.time - usualOf(s, j, q.i)) / 12; }), tot = w.reduce((a, b) => a + b, 0);
      sus.forEach((j, n) => moveSusp(s, i, j, ((Math.min(N.find, d * 0.5) * w[n]) / tot) * 1.6));
    } else { k.newsD = 0; k.newsSus = []; k.okAt = d < P.noticeGap ? s.log.length : 0; sus.forEach((j) => moveSusp(s, i, j, -6)); }
  }
  Object.assign(k, { miss: cbankMissing(s), at: s.log.length, pot: s.pot });
  const over = e.time - usualOf(s, i, e.i);
  for (const j of cbankAlive(s)) if (j !== i) moveSusp(s, j, i, over > 12 ? ((over - 12) * N.slow) / (1 + used(s, i) * 1.5) : -2);
}

// ---------- NPC の考え（自分の view から） ----------
/**
 * いまのまま貯めるだけだと、下に入りそうな度合い（−0.5〜1）。自分の手持ち・みんなに見えていること・同点の順だけから見積もる。
 * だれかが盗んだと分かった時（発表で消えていた・自分の番に金庫が帳簿より少なかった）は、その人が上にいると見る。
 * 貯めただけの人どうしは手持ちが同じになるので、同点の順（アセンブルパズルの順位）が低い人ほど危なく、高い人は手を出さなくても残れる。
 */
export function peril(v: CbankView, ctx: AiCtx): number {
  const m = v.mind!, me = ctx.self, plain = m.stole ? 0 : v.opens.some((o) => o.gone > 0) ? 1 : (v.seen?.miss ?? 0) >= P.noticeGap ? 0.6 : 0;
  const base = P.start + A.allow + v.opens.reduce((n, o) => n + o.share, 0), mine = v.gold - base, need = v.falls - v.fallen.length;
  // お詫びをもらった人は、貯めただけの人より多い。だれが盗んだかは分からないので、消えた額があれば1人は上にいると見る
  const paid = new Set(v.log.filter((l) => l.watched && !v.fallen.includes(l.who)).map((l) => l.who));
  const below = v.alive.filter((p) => p !== me && (mine > 15 ? !paid.has(p) || m.stole : mine < -15 ? false : !paid.has(p) && m.tie.indexOf(p) > m.tie.indexOf(me))).length - plain * 0.6;
  // 計算の得意な人ほど、この見積もりで動く
  return plain + (clamp((need - below) * 0.5, -0.5, 1) - plain) * skill(ctx.stats.strategy) * (v.round >= P.sets ? 1 : 0.6);
}
function plan(v: CbankView, ctx: AiCtx): CbankMove {
  const T = traits(ctx.self), m = v.mind!, R = () => ctx.rng.next(), sway = 0.6 + ctx.noise * 0.8, lv = CBANK_LEVEL[ctx.level ?? 'normal'];
  // 戦略の高い人ほど、自分がどれだけ疑われているかを考えに入れて、危ない時に手を出さない
  const care = 0.64 + 0.6 * skill(ctx.stats.strategy);
  if (v.bcount === null && v.bank >= A.deskCost + 1 && ctx.pieces >= A.deskCost + 1 && T.suspicion >= 7 && v.log.length >= 7 && R() < N.deskAsk) return { t: 'desk' };
  // いまのまま貯めるだけだと下の3人に入りそうな人ほど、金庫 B に引かれる
  const danger = peril(v, ctx), heat = m.heat + (R() - 0.5) * 14 * sway;
  // 2ラウンド目の2周目からは、いつ終わってもおかしくない。貯めるだけでは落ちる人ほど、ここで勝負に出る
  // とても素直な人は、落ちそうでも盗みに踏み切りにくい
  const push = danger > 0 ? (v.round >= P.sets && v.lap > 1 ? N.lastPush : 1) * (1 - Math.max(0, T.honesty - 7) * N.scruple) : 1;
  let want = Math.min(m.est, 500) * N.potPull + N.nature * ((T.greed - 5) * 3 + (T.scheming - 5) * 3.2 - (T.honesty - 5) * 3.4 + (T.risk - 5) * 2.4)
    + danger * push * (16 + T.ambition) - Math.max(0, heat - 26) * N.fear * lv.fear * care + lv.want + (R() - 0.5) * 38 + N.byLap[Math.min(v.round, N.byLap.length) - 1][Math.min(v.lap, 3) - 1];
  if (m.stole) want -= 16;            // 一度うまくいったら、少し様子を見る
  if (m.est < 80) want -= 40;
  // ここまで1ゴールドも消えず、だれも落ちていない：みんなが気をゆるめていて、いま盗めば1人だけ上に出られる
  else if (v.round >= P.sets && v.lap > 1 && !v.fallen.length && !v.opens.some((o) => o.gone > 0) && (v.seen?.miss ?? 0) < P.noticeGap) want += N.ripe * (1 - Math.max(0, T.honesty - 7) * N.scruple);
  // 同盟の相手がいる間は盗みにくい（約束を守る人ほど。DAY6 では、ほとんどの人がだれかと組んでいるので、重くすると誰も盗まなくなる）。真同盟の相手がいる間は盗まない
  // （双子どうしは、2 人とも盗まないと分かりきってしまうので、同盟の相手と同じ重さ）
  if (ctx.trueAllies?.some((p) => (p === 'hero' || ctx.self === 'hero') && v.alive.includes(p))) want -= 90;
  else if ([...ctx.allies, ...(ctx.trueAllies ?? [])].some((p) => v.alive.includes(p))) want -= N.friendWant * (ctx.personality.loyalty / 50);
  const feint = R() < 0.5;
  const style = (k: CbankStyle) => (DATA.style[k] as string[]).includes(ctx.self);
  // わざと長くいる：延長料を払っても、外れの中継のお詫び（金庫がたまっているほど大きい）で取り返せそうな時だけ。長居に慣れられた人は、もう映してもらえない
  if (want <= N.wantCut) {
    const seen = clamp(N.staySeen + heat * 0.006, 0, 0.7) / (1 + m.bluffed * 1.5), gain = costOf(m.est) * P.sorry * seen * (0.8 + 0.4 * R()) - A.over;
    return { t: 'act', door: 'A', feint, ...(style('stay') && v.gold >= A.deposit + A.over && gain > 0 && R() < N.stay + danger * 0.2 ? { style: 'stay' as const } : {}) };
  }
  let tiers = 1;
  if (R() * 10 < T.greed * 0.55 + T.risk * 0.35 + danger * 2) tiers = 2;
  if (tiers === 2 && R() * 10 < T.greed * 0.45 + T.risk * 0.3 + danger * 1.5 - 1.5) tiers = 3;
  // 2段目からは、手早い人でなければ延長料の線を越える：取れる額が見合わない時や、もう疑われている時は、1段で切り上げる
  if (tiers > 1 && !style('quick') && (m.est / 3 < A.over * 1.5 || heat * care > N.cutHeat)) tiers = 1;
  return { t: 'act', door: 'B', tiers, feint, ...(style('quick') ? { style: 'quick' as const } : {}) };
}
function vote(v: CbankView, ctx: AiCtx): CbankMove {
  const x = v.cur!, T = traits(ctx.self), m = v.mind!, lose = (costOf(m.est) * multOf(v.round)) / v.alive.length;   // 自分の分け前がどれだけ減りそうか
  // 観察の高い人ほど、出がけの様子や戻りの遅さを重く見る
  const lv = CBANK_LEVEL[ctx.level ?? 'normal'], eye = (0.64 + 0.6 * skill(ctx.stats.observation)) * lv.eye;
  let n = (m.susp[x] ?? 0) + (m.saw ? N.tell * eye : 0) + (m.late ? (N.late * eye) / (1 + m.bluffed * 1.5) : 0) + (T.suspicion - 5) * 1.6 - lose * 0.07 * (T.rational / 7) - (m.like[x] ?? 0) * 8
    + (ctx.rng.next() - 0.5) * 16 * lv.blur * (0.6 + ctx.noise * 0.8);
  if (m.est < 60) n -= 26;
  // 自分で「怪しい」と言ったのなら、その気持ちで投票する
  for (const c of v.talk) if (c.by === ctx.self && c.about === x) n += c.k === 'accuse' ? 12 : c.k === 'defend' ? -8 : 0;
  if (m.justWatched) n -= 9;
  if (ctx.trueAllies?.includes(x)) n -= 40;
  return { t: 'vote', yes: n > N.voteCut };
}
function ai(v: CbankView, ctx: AiCtx): CbankMove {
  if (v.phase === 'plan' && v.cur === ctx.self) return plan(v, ctx);
  if (v.phase === 'meet') return vote(v, ctx);
  if (v.phase === 'claim') return { t: 'claim', k: v.after!.gap >= P.noticeGap && v.log.at(-1)?.open?.act.door === 'A' ? 'missing' : 'ok' };
  return { t: 'ready' };
}

// ---------- 見える物 ----------
function rows(s: CbankState): CbankRow[] {
  const pay = s.phase === 'done' ? s.opens.at(-1)!.share : share(s), sum = (p: CharId) => worth(s, p), a = cbankAlive(s).sort((p, q) => sum(q) - sum(p) || prio(s, p) - prio(s, q)), need = Math.max(0, s.falls - s.fallen.length);
  const f = [...s.fallen].sort((p, q) => prio(s, p) - prio(s, q));
  return [
    ...a.map((who, i) => ({ who, gold: sum(who) - pay, pay, sum: sum(who), rank: i + 1, out: i >= a.length - need, fell: false })),
    ...f.map((who, i) => ({ who, gold: 0, pay: 0, sum: 0, rank: a.length + i + 1, out: true, fell: true })),
  ];
}
/** 前に金庫の中を知った時から、新しく足りなくなった額（自分の番の前。金庫はラウンドごとに空になる） */
function gapFor(s: CbankState, i: number): number {
  const e = s.log[i], before = s.log.slice(0, i).filter((l) => l.round === e.round && (l.who === e.who || l.watched)).at(-1);
  return Math.max(0, e.bookIn - e.potSee - (before?.missOut ?? 0));
}
/** 途中で見せる記録。わざと長くいたかどうかは試合の後まで、延長料は本人だけに見せる */
function onAir(l: CbankRec, done: boolean, mine: boolean): CbankRec {
  const e = structuredClone(l);
  if (!done) delete e.act.style;
  if (!done && !mine) delete e.over;
  return e;
}
function view(s: CbankState, p: CharId | 'spectator'): CbankView {
  const me = p === 'spectator' ? null : p, x = cur(s), done = s.phase === 'done', alive = cbankAlive(s);
  const inSet = s.log.filter((l) => l.round === s.round && s.phase !== 'open'), last = inSet.filter((l) => l.watched || l.who === me).at(-1);
  // 最後に見た記録の後の残高。自分の番か中継の直後の額（後から入った人の分は入っていない）
  const seen = last ? { pot: last.potOut, miss: last.missOut } : null;
  const know = me ? s.know[me] : undefined;
  const v: CbankView = {
    players: [...s.players], me, phase: s.phase, stage: s.stage, round: s.round, lap: s.lap, order: [...s.order], at: s.at, cur: x,
    alive, fallen: [...s.fallen], falls: s.falls,
    gold: me ? s.gold[me] ?? 0 : 0, bank: me ? s.bank[me] ?? 0 : 0,
    odd: s.odd?.cue ?? null, clock: s.clock && s.phase === 'meet' ? { now: s.clock.now, late: s.clock.late } : null, talk: s.talk.map((c) => ({ ...c })), votes: s.phase === 'meet' ? {} : { ...s.votes }, worded: s.worded,
    notes: s.notes.map((n) => ({ ...n })),
    log: s.log.map((l) => ({ i: l.i, who: l.who, round: l.round, lap: l.lap, time: l.time, watched: l.watched, votes: [...l.votes], tone: l.tone, go: l.go, cue: l.cue, ...(done || l.watched || l.who === me ? { open: onAir(l, done, l.who === me) } : {}) })),
    seen, bcount: know?.bc ? know.bc - 1 : null, opens: structuredClone(s.opens),
  };
  if (s.phase === 'plan' && me && me === x) v.inside = { pot: s.pot, book: cbankBook(s.ledger), ledger: s.ledger.map((l) => ({ ...l })) };
  if (s.phase === 'claim' && me === x) { const e = s.log.at(-1)!; v.after = { gap: gapFor(s, e.i), miss: Math.max(0, e.bookIn - e.potSee), prev: prevOf(s, e)! }; }
  if (me && !done && alive.includes(me)) {
    v.mind = {
      susp: { ...s.susp[me] }, like: { ...s.like[me] }, heat: avg(alive.filter((j) => j !== me).map((j) => suspOf(s, j, me))), est: estPot(s, me),
      saw: !!s.odd?.saw.includes(me), late: !!s.clock?.late, bluffed: x ? used(s, x) : 0, stole: s.log.some((l) => l.who === me && l.act.door === 'B'), justWatched: s.justWatched,
      tie: [...alive].sort((a, b) => prio(s, a) - prio(s, b)),
    };
  }
  if (done) v.result = { rows: rows(s), open: structuredClone(s.opens.at(-1)!), claims: s.claims.map((c) => ({ ...c })) };
  return v;
}
/** 自分の前に入った、まだ残っている人 */
const prevOf = (s: CbankState, e: CbankRec): CharId | undefined => s.log.slice(0, e.i).filter((l) => l.round === e.round && l.who !== e.who && !s.fallen.includes(l.who)).at(-1)?.who;

function pending(s: CbankState): CharId[] {
  const x = cur(s), hero = s.players.includes('hero');
  switch (s.phase) {
    case 'round': case 'show': case 'open': return hero ? ['hero'] : [];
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
    case 'ready': return p === 'hero' && (s.phase === 'round' || s.phase === 'show' || s.phase === 'open');
    case 'desk': return s.phase === 'plan' && p === x && (s.bank[p] ?? 0) >= A.deskCost && k?.bc !== s.bCount + 1;
    case 'act': {
      if (s.phase !== 'plan' || p !== x || (m.door !== 'A' && m.door !== 'B')) return false;
      return (m.door === 'A' || (Number.isInteger(m.tiers) && m.tiers! >= 1 && m.tiers! <= 3)) && (m.time === undefined || (Number.isFinite(m.time) && m.time >= 0 && m.time <= P.timeMax));
    }
    case 'word': {
      if (s.phase !== 'meet' || p !== 'hero' || p === x || s.fallen.includes(p) || s.votes[p] !== undefined || s.worded >= P.wordsPerTurn) return false;
      return m.k === 'ask' ? m.to !== p && m.to !== x && cbankAlive(s).includes(m.to) && s.log.some((l) => l.who === m.to && l.round === s.round) : m.k === 'accuse' || m.k === 'calm';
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
  get rules() { return Array.from({ length: 9 }, (_, i) => t(`cbank.rules.${i}`, { s: P.overSec, g: A.over, c: A.deskCost })); },
  init(players, rng, opts = {}) {
    if (players.length < 5 || players.length > 7 || new Set(players).size !== players.length) throw Error('cbank: players');
    const seed = rng.int(0, 0xffffffff), R = new Rng({ s: seed }), like = (opts.like ?? {}) as CbankState['like'];
    const each = <T>(f: (p: CharId) => T) => Object.fromEntries(players.map((p) => [p, f(p)])) as Partial<Record<CharId, T>>;
    const pair = (f: (a: CharId, b: CharId) => number) => each((a) => Object.fromEntries(players.filter((b) => b !== a).map((b) => [b, f(a, b)])) as Partial<Record<CharId, number>>);
    const s: CbankState = {
      players: [...players], priority: [...((opts.priority as CharId[] | undefined)?.length ? (opts.priority as CharId[]) : R.shuffle([...players]))], phase: 'round', stage: '0', serial: 0, rng: { s: 0 },
      round: 1, lap: 0, laps: Array.from({ length: P.sets }, () => P.laps[R.int(0, P.laps.length - 1)]), opens: [], bluffed: {}, falls: Math.max(1, Math.min(players.length - 1, (opts.falls as number | undefined) ?? A.falls)),
      order: [], at: -1, pot: 0, gold: each((p) => (opts.start as Partial<Record<CharId, number>> | undefined)?.[p] ?? P.start), fallen: [], ledger: [], log: [], bCount: 0, backSaw: {}, talk: [], votes: {}, worded: 0, notes: [], claims: [],
      susp: pair((a) => 14 + (traits(a).suspicion - 5) * 1.5 + R.next() * 8),
      like: pair((a, b) => clamp((like[a]?.[b] ?? 0) + (R.next() - 0.5) * 0.7, -1, 1)),
      cred: each(() => 1),
      know: each(() => ({ miss: 0, was: 0, saw: 0, sawSus: [], at: 0, pot: 0, newsD: 0, newsSus: [], newsAt: 0, okAt: 0, told: false, bc: 0, bcTold: false })),
      pub: null, justWatched: false, bank: { ...((opts.bank as CbankState['bank'] | undefined) ?? {}) }, charges: [], honest: [...((opts.honest as CharId[] | undefined) ?? [])],
    };
    s.rng = { s: (seed ^ 0x9e3779b9) >>> 0 };
    startLap(s);
    return s;
  },
  settle(game: GameState, s) {
    const previous = game.match;
    if (previous?.id !== CBANK_ID || previous.state !== s) game.match = { id: CBANK_ID, day: game.day, kind: 'main', players: [...s.players], state: s, stageLeft: 0 };
    try {
      for (const c of s.charges) if (!c.paid) { if (!deskPay(game, c.who, A.deskCost, 'cbank:count')) throw Error('cbank: desk payment could not settle'); c.paid = true; }
    } finally { game.match = previous; }
  },
  pending,
  stage(s): StageInfo { return { label: s.phase === 'done' ? t('cbank.stage.done') : t('cbank.stage.round', { n: s.round, m: s.lap }) }; },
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
        if (s.phase === 'open') { s.round++; s.lap = 0; startLap(s); return; }
        const e = s.log.at(-1)!;
        if (x === 'hero' && !e.watched && prevOf(s, e)) touch(s, 'claim'); else nextTurn(s);
        return;
      }
      case 'desk': {
        s.bank[p]! -= A.deskCost; s.charges.push({ who: p, paid: false });
        const k = s.know[p]!; k.bc = s.bCount + 1; k.bcTold = s.bCount === 0;   // 0 回の時は、話の種にしない
        if (p === 'hero') s.notes.push({ round: s.round, lap: s.lap, by: 'desk', k: 'desk', n: s.bCount });
        return;
      }
      case 'act': leave(s, p, { door: m.door, tiers: m.door === 'B' ? m.tiers! : 0, feint: !!m.feint, ...(m.style ? { style: m.style } : {}) }, m.time); return;
      case 'word': {
        s.worded++;
        if (m.k === 'ask') { const c = answer(s, m.to, x!); speak(s, c); return; }
        claim(s, p, m.k, x!);
        s.claims.push({ round: s.round, lap: s.lap, by: p, k: m.k, about: x!, false: m.k === 'accuse' ? s.act!.door === 'A' : false });
        return;
      }
      case 'vote': s.votes[p] = m.yes; if (cbankAlive(s).every((i) => i === x || s.votes[i] !== undefined)) resolve(s); return;
      case 'claim': {
        const e = s.log.at(-1)!, gap = gapFor(s, e.i);
        if (m.k !== 'no') {
          const prev = prevOf(s, e)!;
          claim(s, p, m.k, prev, m.k === 'missing' ? (gap >= P.noticeGap ? gap : 40) : 0);
          s.claims.push({ round: s.round, lap: s.lap, by: p, k: m.k, about: prev, false: m.k === 'ok' ? gap >= P.noticeGap : !stoleLast(s, prev, e.i) });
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
