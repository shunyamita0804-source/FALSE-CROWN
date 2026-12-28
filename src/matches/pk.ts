/**
 * クラウン・ホールデム（id pk、名前は仮。DAY9・4 人のクラウン・マッチの試作。docs/pk.md）。
 *
 * 本人の決定（2026-12-22）：
 * - テキサスホールデムが元。チップを賭ける。最初は全員 100 枚。競技の前にメダル 1 枚をチップ 1 枚に替えられる。
 * - 手札は見せない。代わりに「あなたが賭けたら降りる」「次はブラフで賭ける」の口約束。約束は次の相談まで（4 回の勝負の間）効く。
 * - 8 回目の後に、残っている全員と1人ずつ差し向かいで話す（2026-12-28。回数は増やさない）。
 * 仮の決め：差し向かいで聞けるのは1人に1つ・組む相手は1人・聞いた話の札は第12回の後に聞いた人だけが確かめられる。
 * 仮の決め：16 回勝負・4 回ごとに相談・必ず出すチップの上がり方・約束の相手は 1 周に 1 人・尽きた人はそこで順位が決まる。
 *
 * NPC は自分の view（公開の情報・自分の札・自分が入っている約束・聞いた話）だけで考える。
 */
import DATA from '../data/pk.json';
import type { CharId } from '../data/characters';
import { deskPay } from '../core/desk';
import type { Rng } from '../core/rng';
import { t } from '../i18n/i18n';
import { catOf, handValue, type PkCard } from './pk_cards';
import { pkAi } from './pk_ai';
import { mateIn, pairRounds, type Pair } from './pairs';
import { preRank } from './pk_read';
import type { MatchEngine } from './types';

export const PK_CONF = DATA;
export const PK_HANDS = DATA.provisional.hands;
export const PK_ROUND = DATA.approved.promiseHands;
export const PK_ROUNDS = PK_HANDS / PK_ROUND;

export type PkKind = 'fold' | 'bluff';
/** 賭けた・合わせた時の様子（周りに見える）。NPC の癖で、本心が出る人も、わざと作る人もいる */
export type PkTell = 'calm' | 'uneasy' | 'confident';
/** reply の gone は、断られたのではなく、どちらかがほかの人と約束して流れた話 */
export interface PkOffer { id: number; round: number; from: CharId; to: CharId; give: PkKind | null; want: PkKind | null; reply: 'pending' | 'yes' | 'no' | 'gone' }
export interface PkPromise { id: number; round: number; by: CharId; to: CharId; kind: PkKind; status: 'open' | 'kept' | 'broken' | 'none'; hand?: number; heard: CharId[] }
export type PkAction = 'small' | 'big' | 'fold' | 'check' | 'call' | 'raise';
export interface PkLog { hand: number; street: number; who: CharId; act: PkAction; amount: number; allin?: boolean; tell?: PkTell }
export interface PkResult {
  hand: number; board: PkCard[];
  /** 最後まで残って見せ合った札（1 人だけ残った時は見せない） */
  shown: Partial<Record<CharId, PkCard[]>>;
  gains: Partial<Record<CharId, number>>;
  /** この勝負でのチップの増減 */
  delta: Partial<Record<CharId, number>>;
  winners: CharId[]; bust: CharId[];
}
/** 公開の戦績（誰でも数えられる物だけ） */
export interface PkRecord { hands: number; raised: number; shown: number; weak: number }

/** 賭けられた人が、賭けた人に「ブラフでしょう？」と声をかける（1 回の勝負に 1 人 1 度）。reply は答えた時の様子 */
export interface PkAsk { hand: number; from: CharId; to: CharId; reply?: PkTell }

/** 差し向かいで聞ける事：steal＝誰も付いてこなかった賭け・fold＝降りた手 */
export interface PkTopic { hand: number; kind: 'steal' | 'fold' }
export type PkSay = 'strong' | 'weak' | 'hide';
/** 差し向かいで聞いた話（聞いた人と答えた人だけが知る）。strong は本当の札の良さ。shown の後だけ、聞いた人に見える */
export interface PkFace extends PkTopic { id: number; from: CharId; to: CharId; say?: PkSay; strong: boolean; cards: PkCard[]; board: PkCard[]; shown?: boolean }
export type PkSeenFace = Omit<PkFace, 'strong' | 'cards' | 'board'> & Partial<Pick<PkFace, 'strong' | 'cards' | 'board'>>;
/** 残りの勝負で組む約束（相手が賭けたら降りる、を互いに。残りの2周とも） */
export interface PkPact { id: number; from: CharId; to: CharId; reply: 'pending' | 'yes' | 'no' }

export type PkMove =
  | { t: 'question'; hand: number }
  | { t: 'say'; id: number; say: PkSay }
  | { t: 'pact' }
  | { t: 'pactAnswer'; id: number; yes: boolean }
  | { t: 'exchange'; n: number }
  | { t: 'offer'; to: CharId; give: PkKind | null; want: PkKind | null }
  | { t: 'answer'; id: number; yes: boolean }
  | { t: 'tell'; to: CharId; id: number }
  | { t: 'act'; a: 'fold' | 'check' }
  | { t: 'act'; a: 'call'; tell?: PkTell }
  | { t: 'act'; a: 'raise'; to: number; tell?: PkTell }
  | { t: 'ask'; to: CharId }
  | { t: 'reply'; tell: PkTell }
  | { t: 'ready' };

export interface PkState {
  players: CharId[]; priority: CharId[];
  phase: 'exchange' | 'face' | 'talk' | 'bet' | 'show' | 'done';
  /** 画面の時計の区切り（手番ごとに変わる） */
  stage: string; serial: number;
  hand: number; rng: { s: number };
  bank: Partial<Record<CharId, number>>;
  exchanged: Partial<Record<CharId, number>>;
  paid: Partial<Record<CharId, true>>;
  chips: Record<string, number>;
  /** チップが尽きた勝負と、その勝負の前のチップ */
  out: Partial<Record<CharId, { hand: number; before: number }>>;
  before: Record<string, number>;
  button: CharId; order: CharId[];
  deck: PkCard[]; hole: Record<string, PkCard[]>; board: PkCard[]; street: number;
  put: Record<string, number>; bet: Record<string, number>;
  folded: Record<string, boolean>; acted: Record<string, boolean>;
  turn: CharId | null; toMatch: number; minRaise: number;
  /** この勝負で賭けた・上乗せした人 */
  raisers: CharId[];
  ready: Record<string, boolean>;
  offers: PkOffer[]; promises: PkPromise[]; nextId: number;
  /** 声をかけた記録（古いセーブには無い） */
  asks?: PkAsk[];
  /** 差し向かい（8 回目の後）：回ごとの組と、いま何回目か。faces は聞いた話、pacts は組む約束。past は終わった勝負の手札（古いセーブには無い） */
  meets?: Pair[][]; meet?: number; faces?: PkFace[]; pacts?: PkPact[]; past?: Record<number, Record<string, PkCard[]>>;
  /** 練習用：配る順を決めた山（後ろから取る）。本番では使わない */
  rig?: PkCard[];
  tells: Partial<Record<CharId, PkTell>>;
  record: Record<string, PkRecord>;
  log: PkLog[]; results: PkResult[];
  /** 画面で主人公と遊ぶ時、NPC の手を 1 つずつ見せる。fast の間は待たせない（次の勝負で戻る。主人公のチップが尽きた後は最後まで） */
  live: boolean; fast: boolean;
}

export interface PkView extends Omit<PkState, 'rig' | 'deck' | 'hole' | 'rng' | 'offers' | 'promises' | 'bank' | 'exchanged' | 'paid' | 'priority' | 'faces' | 'pacts' | 'past'> {
  me: CharId | null;
  hole: PkCard[];
  bank: number;
  offers: PkOffer[]; promises: PkPromise[]; faces: PkSeenFace[]; pacts: PkPact[];
  /** 差し向かいで、いま向き合っている人 */
  mate: CharId | null;
  partner: CharId | null;
  /** いま約束を持ちかけられる人（話し中・約束済みの人は外れる。誰が誰と話しているかは見えるが、中身は見えない） */
  askable: CharId[];
  blinds: number[];
  round: number;
  pot: number;
}

/** 返事を待っている声かけ */
export const openAsk = (s: Pick<PkState, 'asks'>): PkAsk | undefined => { const a = s.asks?.at(-1); return a && a.reply === undefined ? a : undefined; };
const roundOf = (hand: number) => Math.floor(hand / PK_ROUND);
export const pkBlinds = (hand: number): number[] => DATA.provisional.blinds[Math.min(DATA.provisional.blinds.length - 1, roundOf(hand))];
export const pkAlive = (s: Pick<PkState, 'players' | 'out'>) => s.players.filter((p) => !s.out[p]);
const inHand = (s: PkState) => s.order.filter((p) => !s.folded[p]);
const potOf = (s: Pick<PkState, 'put'>) => Object.values(s.put).reduce((a, b) => a + b, 0);
/** その周に約束を交わした相手 */
export function partnerOf(s: Pick<PkState, 'promises' | 'hand'>, p: CharId): CharId | null {
  const x = s.promises.find((q) => q.round === roundOf(s.hand) && (q.by === p || q.to === p));
  return x ? (x.by === p ? x.to : x.by) : null;
}
/** 賭け・上乗せで届かせられる一番少ない額と多い額（その段の合計）。できない時は null */
export function raiseRange(s: Pick<PkState, 'chips' | 'bet' | 'toMatch' | 'minRaise'>, p: CharId): { min: number; max: number } | null {
  const max = s.bet[p] + s.chips[p];
  if (max <= s.toMatch) return null;
  return { min: Math.min(max, s.toMatch + s.minRaise), max };
}

function next(rng: { s: number }): number {
  let x = (rng.s = (rng.s + 0x6d2b79f5) >>> 0);
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const tick = (s: PkState) => { s.stage = String(++s.serial); };

function pay(s: PkState, p: CharId, n: number): number {
  const x = Math.min(n, s.chips[p]);
  s.chips[p] -= x; s.put[p] += x; s.bet[p] += x;
  return x;
}

/** 差し向かいを置く所：この回の後 */
export const PK_FACE_AT = DATA.approved.faceAfter;
/** その人に聞ける事（公開の記録だけから）：最後まで見せずに終わった、新しい順に2つまで */
export function pkTopics(s: Pick<PkState, 'log' | 'results'>, p: CharId, max = 2): PkTopic[] {
  const out: PkTopic[] = [];
  for (const r of [...s.results].reverse()) {
    if (r.shown[p]) continue;
    const mine = s.log.filter((l) => l.hand === r.hand && l.who === p && l.act !== 'small' && l.act !== 'big');
    const paid = mine.some((l) => l.act === 'raise' || l.act === 'call');
    if (mine.some((l) => l.act === 'raise') && r.winners.length === 1 && r.winners[0] === p) out.push({ hand: r.hand, kind: 'steal' });
    else if (paid && mine.some((l) => l.act === 'fold')) out.push({ hand: r.hand, kind: 'fold' });
  }
  // 賭けで全員を降ろした回を先に。1つも無い人には、最後に降りた手の事を聞く
  if (!out.length) { const l = [...s.log].reverse().find((x) => x.who === p && x.act === 'fold'); if (l) out.push({ hand: l.hand, kind: 'fold' }); }
  return [...out.filter((x) => x.kind === 'steal'), ...out.filter((x) => x.kind === 'fold')].slice(0, max);
}
/** その時の札の良さ（降りた手は、降りた時に見えていた場の札まで） */
function truthOf(s: PkState, p: CharId, q: PkTopic): Pick<PkFace, 'strong' | 'cards' | 'board'> {
  const cards = s.past?.[q.hand]?.[p] ?? [], all = s.results.find((x) => x.hand === q.hand)?.board ?? [];
  const last = [...s.log].reverse().find((l) => l.hand === q.hand && l.who === p)?.street ?? 0;
  const board = q.kind === 'fold' ? all.slice(0, [0, 3, 4, 5][last]) : all;
  return { cards, board, strong: cards.length === 2 && (board.length ? !weakHand(cards, board) : preRank(cards) < DATA.provisional.strongPre) };
}
function startFace(s: PkState): void {
  s.phase = 'face'; s.meets = pairRounds(pkAlive(s)); s.meet = 0; s.faces = []; s.pacts = []; s.ready = {}; s.turn = null; s.fast &&= !!s.out.hero;
  tick(s);
}
const pairNow = (s: PkState): Pair[] => (s.phase === 'face' ? s.meets?.[s.meet ?? 0] ?? [] : []);
const sitting = (s: PkState): CharId[] => pairNow(s).flat();
const pactOf = (s: Pick<PkState, 'pacts'>, p: CharId) => s.pacts?.find((x) => x.reply === 'yes' && (x.from === p || x.to === p));

function startTalk(s: PkState): void {
  s.phase = 'talk'; s.ready = {}; s.turn = null; s.fast &&= !!s.out.hero; s.board = []; s.hole = {}; s.tells = {}; s.raisers = []; s.folded = {}; s.put = {}; s.bet = {};
  for (const p of s.players) { s.put[p] = 0; s.bet[p] = 0; }
  const round = roundOf(s.hand);
  // 差し向かいで組んだ2人：残りの周とも、互いに「相手が賭けたら降りる」。どちらかが破ったら、そこで終わり
  for (const x of s.pacts ?? []) {
    if (x.reply !== 'yes' || s.out[x.from] || s.out[x.to] || s.promises.some((q) => q.round >= PK_FACE_AT / PK_ROUND && q.status === 'broken' && [x.from, x.to].includes(q.by) && [x.from, x.to].includes(q.to))) continue;
    s.promises.push({ id: s.nextId++, round, by: x.from, to: x.to, kind: 'fold', status: 'open', heard: [] }, { id: s.nextId++, round, by: x.to, to: x.from, kind: 'fold', status: 'open', heard: [] });
  }
  // 最後の相談の前に、差し向かいで聞いた手の札を、聞いた人だけが確かめられる
  if (round === PK_ROUNDS - 1) for (const f of s.faces ?? []) if (f.say) f.shown = true;
  tick(s);
}

function startHand(s: PkState): void {
  const alive = pkAlive(s);
  s.phase = 'bet'; s.ready = {}; s.fast &&= !!s.out.hero; s.street = 0; s.board = []; s.tells = {}; s.raisers = []; s.before = { ...s.chips };
  // 親を、残っている次の人へ（席は時計回り）
  let i = s.players.indexOf(s.button);
  do i = (i + 1) % s.players.length; while (s.out[s.players[i]]);
  s.button = s.players[i];
  const seats = [...s.players.slice(i + 1), ...s.players.slice(0, i + 1)].filter((p) => !s.out[p]);
  // 2 人だけの時は、親が小さい方を出して先に動く
  s.order = alive.length === 2 ? [s.button, seats[0]] : seats;
  s.deck = s.rig ? [...s.rig] : Array.from({ length: 52 }, (_, c) => c);
  if (!s.rig) for (let k = 51; k > 0; k--) { const j = Math.floor(next(s.rng) * (k + 1)); [s.deck[k], s.deck[j]] = [s.deck[j], s.deck[k]]; }
  s.hole = {}; s.folded = {}; s.acted = {}; s.put = {}; s.bet = {};
  for (const p of s.players) { s.put[p] = 0; s.bet[p] = 0; }
  for (const p of s.order) { s.hole[p] = [s.deck.pop()!, s.deck.pop()!]; s.record[p].hands++; }
  const [small, big] = pkBlinds(s.hand);
  s.log.push({ hand: s.hand, street: 0, who: s.order[0], act: 'small', amount: pay(s, s.order[0], small), allin: s.chips[s.order[0]] === 0 });
  s.log.push({ hand: s.hand, street: 0, who: s.order[1], act: 'big', amount: pay(s, s.order[1], big), allin: s.chips[s.order[1]] === 0 });
  s.toMatch = big; s.minRaise = big;
  advance(s, s.order[1]);
}

/** from の次に動く人を決める。誰も動く必要が無ければ、次の札を開くか、勝負を終える */
function advance(s: PkState, from: CharId): void {
  for (;;) {
    const live = inHand(s);
    if (live.length === 1) { endHand(s); return; }
    const can = live.filter((p) => s.chips[p] > 0);
    const at = s.order.indexOf(from);
    const ring = [...s.order.slice(at + 1), ...s.order.slice(0, at + 1)];
    const nextUp = ring.find((p) => can.includes(p) && (s.bet[p] < s.toMatch || (!s.acted[p] && can.length > 1)));
    if (nextUp) { s.turn = nextUp; tick(s); return; }
    if (s.street === 3) { endHand(s); return; }
    s.street++;
    for (let k = s.street === 1 ? 3 : 1; k > 0; k--) s.board.push(s.deck.pop()!);
    s.acted = {}; s.toMatch = 0; s.minRaise = pkBlinds(s.hand)[1];
    for (const p of s.players) s.bet[p] = 0;
    // 札が開いた後は、親の次の人から（2 人の時は親でない人から）
    from = s.button;
  }
}

/** 弱い札で賭けていたか：手札が場の 5 枚の役を良くしていない */
const weakHand = (hole: PkCard[], board: PkCard[]) => catOf(handValue([...hole, ...board])) === catOf(handValue(board));

function endHand(s: PkState): void {
  const live = inHand(s), shown: PkResult['shown'] = {}, gains: PkResult['gains'] = {};
  const value: Record<string, number> = {};
  if (live.length > 1) for (const p of live) {
    shown[p] = [...s.hole[p]]; value[p] = handValue([...s.hole[p], ...s.board]);
    if (s.raisers.includes(p)) { s.record[p].shown++; if (weakHand(s.hole[p], s.board)) s.record[p].weak++; }
  }
  for (const p of s.raisers) s.record[p].raised++;
  // 出したチップの額ごとに山を分ける（途中で全部出した人は、自分が出した分までしか取れない）
  let prev = 0;
  const pots: { n: number; who: CharId[] }[] = [];
  for (const level of [...new Set(s.order.map((p) => s.put[p]))].filter((x) => x > 0).sort((a, b) => a - b)) {
    const n = s.order.reduce((a, p) => a + Math.max(0, Math.min(s.put[p], level) - prev), 0);
    let who = live.filter((p) => s.put[p] >= level);
    // 降りた人だけが出した分は、残った人のうち一番多く出した人たちで争う
    if (!who.length) { const most = Math.max(...live.map((p) => s.put[p])); who = live.filter((p) => s.put[p] === most); }
    // 争う人が同じ山は 1 つにまとめる
    const same = pots.at(-1);
    if (same && same.who.length === who.length) same.n += n; else pots.push({ n, who });
    prev = level;
  }
  const at = s.players.indexOf(s.button), seats = [...s.players.slice(at + 1), ...s.players.slice(0, at + 1)];
  for (const { n, who } of pots) {
    const best = live.length > 1 ? Math.max(...who.map((p) => value[p])) : 0;
    const win = seats.filter((p) => who.includes(p) && (live.length === 1 || value[p] === best));
    // 割り切れない分は、親の次の人から 1 枚ずつ
    win.forEach((p, k) => { gains[p] = (gains[p] ?? 0) + Math.floor(n / win.length) + (k < n % win.length ? 1 : 0); });
  }
  for (const p of s.order) s.chips[p] += gains[p] ?? 0;
  const bust = s.order.filter((p) => s.chips[p] === 0);
  for (const p of bust) s.out[p] = { hand: s.hand, before: s.before[p] };
  const delta = Object.fromEntries(s.order.map((p) => [p, s.chips[p] - s.before[p]]));
  if (s.hand < PK_FACE_AT) (s.past ??= {})[s.hand] = Object.fromEntries(s.order.map((p) => [p, [...s.hole[p]]]));
  s.results.push({ hand: s.hand, board: [...s.board], shown, gains, delta, winners: s.order.filter((p) => (delta[p] ?? 0) > 0), bust });
  // 「次はブラフで賭ける」は、その周の 1 回目で賭けたかどうかで決まる
  if (s.hand % PK_ROUND === 0) for (const q of s.promises) if (q.kind === 'bluff' && q.status === 'open' && q.round === roundOf(s.hand)) {
    const had = s.log.some((l) => l.hand === s.hand && l.who === q.by && l.act !== 'small' && l.act !== 'big');
    q.status = s.raisers.includes(q.by) ? 'kept' : had ? 'broken' : 'none'; q.hand = s.hand;
  }
  s.turn = null; s.phase = 'show'; s.ready = {}; tick(s);
}

function afterShow(s: PkState): void {
  const last = s.hand === PK_HANDS - 1 || pkAlive(s).length < 2;
  const endRound = (s.hand + 1) % PK_ROUND === 0;
  if (last || endRound) for (const q of s.promises) if (q.status === 'open') q.status = s.log.some((l) => l.who === q.by && l.act === 'fold' && l.hand === q.hand) ? 'kept' : 'none';
  if (last) { s.phase = 'done'; s.turn = null; tick(s); return; }
  s.hand++;
  if (endRound && s.hand === PK_FACE_AT) startFace(s); else if (endRound) startTalk(s); else startHand(s);
}

const canAsk = (s: PkState, p: CharId, to: CharId) => p !== to && !s.out[to] && !s.ready[to] && !partnerOf(s, p) && !partnerOf(s, to) && !s.offers.some((o) => o.round === roundOf(s.hand) && o.reply === 'pending' && ((o.from === p) || (o.from === to && o.to === p)));

function validate(s: PkState, p: CharId, m: PkMove): boolean {
  if (!m || !s.players.includes(p)) return false;
  if (s.phase === 'exchange') return m.t === 'exchange' && s.exchanged[p] === undefined && Number.isInteger(m.n) && m.n >= 0 && m.n <= (s.bank[p] ?? 0);
  if (s.out[p]) return false;
  if (s.phase === 'talk') {
    if (m.t === 'answer') return s.offers.some((o) => o.id === m.id && o.to === p && o.reply === 'pending') && (!m.yes || !partnerOf(s, p));
    if (s.ready[p]) return false;
    if (m.t === 'ready') return true;
    if (m.t === 'offer') return canAsk(s, p, m.to) && (m.give !== null || m.want !== null) && [m.give, m.want].every((k) => k === null || k === 'fold' || k === 'bluff') && !s.offers.some((o) => o.round === roundOf(s.hand) && o.from === p && o.to === m.to && o.give === m.give && o.want === m.want);
    if (m.t === 'tell') { const q = s.promises.find((x) => x.id === m.id); return !!q && q.to === p && q.status === 'broken' && m.to !== p && m.to !== q.by && s.players.includes(m.to) && !s.out[m.to] && !q.heard.includes(m.to); }
    return false;
  }
  if (s.phase === 'face') {
    const q = mateIn(pairNow(s), p);
    if (!q) return false;
    if (m.t === 'say') return !!s.faces?.some((f) => f.id === m.id && f.to === p && !f.say) && ['strong', 'weak', 'hide'].includes(m.say);
    if (m.t === 'pactAnswer') return !!s.pacts?.some((x) => x.id === m.id && x.to === p && x.reply === 'pending') && (!m.yes || (!pactOf(s, p) && !pactOf(s, q)));
    if (s.ready[p]) return false;
    if (m.t === 'ready') return true;
    // 聞けるのは1人に1つ。返事を待つ間は、次の話をしない
    if (s.faces?.some((f) => !f.say && f.from === p) || s.pacts?.some((x) => x.reply === 'pending' && [x.from, x.to].includes(p))) return false;
    if (m.t === 'question') return !s.faces?.some((f) => f.from === p && f.to === q) && pkTopics(s, q).some((x) => x.hand === m.hand);
    // 相手がもう誰かと組んでいるかは見えない（持ちかけて、断られる）
    // 残り2人では、組む意味が無い
    return m.t === 'pact' && pkAlive(s).length > 2 && !pactOf(s, p) && !s.pacts?.some((x) => [x.from, x.to].includes(p) && [x.from, x.to].includes(q));
  }
  if (s.phase === 'show') return m.t === 'ready' && !s.ready[p];
  if (s.phase !== 'bet') return false;
  const ask = openAsk(s);
  if (ask) return m.t === 'reply' && ask.to === p && ['calm', 'uneasy', 'confident'].includes(m.tell);
  if (s.turn !== p) return false;
  // 声をかけられるのは、賭けられて返す番の時だけ。相手は、この勝負で賭けて残っている人
  if (m.t === 'ask') return m.to !== p && s.toMatch > s.bet[p] && s.raisers.includes(m.to) && !s.folded[m.to] && !(s.asks ?? []).some((a) => a.hand === s.hand && a.from === p);
  if (m.t !== 'act') return false;
  const need = s.toMatch - s.bet[p];
  if (m.a === 'fold') return need > 0;
  if (m.a === 'check') return need === 0;
  if (m.a === 'call') return need > 0;
  const r = m.a === 'raise' ? raiseRange(s, p) : null;
  // ほかに応じられる人がいない時は、上乗せしても意味が無い
  return !!r && m.a === 'raise' && Number.isInteger(m.to) && m.to >= r.min && m.to <= r.max && inHand(s).some((q) => q !== p && s.chips[q] > 0);
}

function act(s: PkState, p: CharId, m: Extract<PkMove, { t: 'act' }>): void {
  // 「あなたが賭けたら降りる」：相手がこの勝負で賭けた後の行動で、守ったか破ったかが決まる
  for (const q of s.promises) if (q.kind === 'fold' && q.by === p && q.round === roundOf(s.hand) && q.status === 'open' && s.raisers.includes(q.to)) {
    q.hand = s.hand;
    if (m.a !== 'fold') q.status = 'broken';
  }
  const tell = m.a === 'call' || m.a === 'raise' ? m.tell : undefined;
  if (tell) s.tells[p] = tell;
  let amount = 0;
  if (m.a === 'fold') s.folded[p] = true;
  else if (m.a === 'call') amount = pay(s, p, s.toMatch - s.bet[p]);
  else if (m.a === 'raise') {
    amount = pay(s, p, m.to - s.bet[p]);
    s.minRaise = Math.max(s.minRaise, m.to - s.toMatch); s.toMatch = m.to; s.acted = {};
    if (!s.raisers.includes(p)) s.raisers.push(p);
  }
  s.acted[p] = true;
  s.log.push({ hand: s.hand, street: s.street, who: p, act: m.a, amount: m.a === 'raise' ? m.to : amount, allin: amount > 0 && s.chips[p] === 0 || undefined, tell });
  advance(s, p);
}

export const PK: MatchEngine<PkState, PkMove, PkView> = {
  id: 'pk', kind: 'main', minPlayers: 2, maxPlayers: 4,
  get name() { return t('eng.pk.name'); },
  get summary() { return t('eng.pk.summary'); },
  get rules() { return Array.from({ length: 10 }, (_, i) => t(`pk.rules.${i}`)); },
  init(players, rng: Rng, opts = {}) {
    const seats = rng.shuffle([...players]);
    return {
      players: seats, priority: [...((opts.priority as CharId[] | undefined) ?? players)], phase: 'exchange', stage: '0', serial: 0, hand: 0, rng: { s: rng.int(0, 0xffffffff) },
      bank: { ...((opts.bank as PkState['bank'] | undefined) ?? {}) }, exchanged: {}, paid: {},
      chips: Object.fromEntries(seats.map((p) => [p, DATA.approved.chips])), out: {}, before: {}, button: seats[seats.length - 1], order: [], deck: [], hole: {}, board: [], street: 0,
      put: Object.fromEntries(seats.map((p) => [p, 0])), bet: Object.fromEntries(seats.map((p) => [p, 0])), folded: {}, acted: {}, turn: null, toMatch: 0, minRaise: 0, raisers: [],
      ready: {}, offers: [], promises: [], nextId: 1, tells: {}, record: Object.fromEntries(seats.map((p) => [p, { hands: 0, raised: 0, shown: 0, weak: 0 }])), log: [], results: [], live: false, fast: false,
    };
  },
  settle(game, s) {
    for (const p of s.players) {
      const n = s.exchanged[p];
      if (!n || s.paid[p]) continue;
      if (!deskPay(game, p, n * DATA.approved.medalToChip, 'pk:chips')) throw new Error('pk: メダルの支払いができませんでした');
      s.paid[p] = true;
    }
  },
  live(s) { s.live = true; },
  held(s, p) {
    if (!s.live || s.fast || p === 'hero') return false;
    return s.phase === 'bet' || s.phase === 'talk' || (s.phase === 'face' && !s.out.hero) || (s.phase === 'show' && !!s.out.hero);
  },
  /** 相談の締切：残りの NPC は待たせずに終える（手番の時間切れでは、ほかの人の手は今までどおり 1 つずつ見せる） */
  unhold(s) { if (s.phase === 'talk' || s.phase === 'face') s.fast = true; },
  pending(s) {
    if (s.phase === 'exchange') return s.players.filter((p) => s.exchanged[p] === undefined);
    if (s.phase === 'bet') { const a = openAsk(s); return a ? [a.to] : s.turn ? [s.turn] : []; }
    if (s.phase === 'talk') return pkAlive(s).filter((p) => !s.ready[p] || s.offers.some((o) => o.to === p && o.reply === 'pending'));
    // 返事を待っている人は、返事が来るまで動かない
    if (s.phase === 'face') return sitting(s).filter((p) => (!s.ready[p] && !s.faces!.some((f) => f.from === p && !f.say) && !s.pacts!.some((x) => x.from === p && x.reply === 'pending')) || s.faces!.some((f) => f.to === p && !f.say) || s.pacts!.some((x) => x.to === p && x.reply === 'pending'));
    if (s.phase === 'show') return pkAlive(s).filter((p) => !s.ready[p]);
    return [];
  },
  stage(s) {
    const P = DATA.provisional, n = s.hand + 1;
    if (s.phase === 'exchange') return { label: t('pk.stage.exchange') };
    if (s.phase === 'face') return { label: t('pk.stage.face', { n: (s.meet ?? 0) + 1, max: s.meets?.length ?? 1 }), time: P.faceSec * 1000, deadline: true };
    if (s.phase === 'talk') return { label: t('pk.stage.talk', { n: roundOf(s.hand) + 1 }), time: P.talkSec * 1000, deadline: true };
    if (s.phase === 'bet') return { label: t('pk.stage.bet', { n, max: PK_HANDS }), time: P.turnSec * 1000 };
    if (s.phase === 'show') return { label: t('pk.stage.show', { n, max: PK_HANDS }), time: P.showSec * 1000, deadline: true };
    return { label: t('pk.stage.done') };
  },
  validate,
  defaultMove(s, p) {
    if (s.phase === 'exchange') return { t: 'exchange', n: 0 };
    if (s.phase === 'talk') { const o = s.offers.find((x) => x.to === p && x.reply === 'pending'); return o ? { t: 'answer', id: o.id, yes: false } : { t: 'ready' }; }
    if (s.phase === 'face') {
      const f = s.faces?.find((x) => x.to === p && !x.say), x = s.pacts?.find((y) => y.to === p && y.reply === 'pending');
      return f ? { t: 'say', id: f.id, say: 'hide' } : x ? { t: 'pactAnswer', id: x.id, yes: false } : { t: 'ready' };
    }
    if (s.phase === 'show') return { t: 'ready' };
    if (openAsk(s)) return { t: 'reply', tell: 'calm' };
    return { t: 'act', a: s.toMatch > s.bet[p] ? 'fold' : 'check' };
  },
  submit(s, p, m) {
    if (!validate(s, p, m)) throw new Error(`pk: 出せない手 ${p} ${JSON.stringify(m)}`);
    const round = roundOf(s.hand);
    if (m.t === 'exchange') {
      s.exchanged[p] = m.n; s.chips[p] += m.n * DATA.approved.medalToChip;
      if (s.players.every((q) => s.exchanged[q] !== undefined)) startTalk(s);
    } else if (m.t === 'offer') s.offers.push({ id: s.nextId++, round, from: p, to: m.to, give: m.give, want: m.want, reply: 'pending' });
    else if (m.t === 'answer') {
      const o = s.offers.find((x) => x.id === m.id)!;
      o.reply = m.yes ? 'yes' : 'no';
      if (m.yes) {
        if (o.give) s.promises.push({ id: s.nextId++, round, by: o.from, to: o.to, kind: o.give, status: 'open', heard: [] });
        if (o.want) s.promises.push({ id: s.nextId++, round, by: o.to, to: o.from, kind: o.want, status: 'open', heard: [] });
        // 1 周に約束できる相手は 1 人：2 人が入っているほかの話は流れる
        for (const x of s.offers) if (x.reply === 'pending' && [x.from, x.to].some((q) => q === o.from || q === o.to)) x.reply = 'gone';
      }
    } else if (m.t === 'tell') s.promises.find((q) => q.id === m.id)!.heard.push(m.to);
    else if (m.t === 'question') { const to = mateIn(pairNow(s), p)!, q = pkTopics(s, to).find((x) => x.hand === m.hand)!; s.faces!.push({ id: s.nextId++, from: p, to, ...q, ...truthOf(s, to, q) }); }
    else if (m.t === 'say') s.faces!.find((f) => f.id === m.id)!.say = m.say;
    else if (m.t === 'pact') s.pacts!.push({ id: s.nextId++, from: p, to: mateIn(pairNow(s), p)!, reply: 'pending' });
    else if (m.t === 'pactAnswer') s.pacts!.find((x) => x.id === m.id)!.reply = m.yes ? 'yes' : 'no';
    else if (m.t === 'act') act(s, p, m);
    else if (m.t === 'ask') { (s.asks ??= []).push({ hand: s.hand, from: p, to: m.to }); tick(s); }
    else if (m.t === 'reply') { openAsk(s)!.reply = m.tell; s.tells[p] = m.tell; tick(s); }
    else s.ready[p] = true;
    if (s.phase === 'talk' && m.t !== 'exchange' && !PK.pending(s).length) startHand(s);
    else if (s.phase === 'face' && !PK.pending(s).length) {
      if (s.meet! + 1 < s.meets!.length) { s.meet!++; s.ready = {}; s.fast &&= !!s.out.hero; tick(s); } else startTalk(s);
    }
    else if (s.phase === 'show' && m.t === 'ready' && !PK.pending(s).length) afterShow(s);
  },
  view(s, p) {
    const me = p === 'spectator' ? null : p;
    const { rig: _g, deck: _d, rng: _r, hole, offers, promises, faces, pacts, past: _h, bank, exchanged: _e, paid: _p, priority: _q, ...open } = s;
    return structuredClone({
      ...open, me, hole: me ? hole[me] ?? [] : [], bank: me ? bank[me] ?? 0 : 0,
      offers: offers.filter((o) => o.from === me || o.to === me),
      promises: promises.filter((q) => me && (q.by === me || q.to === me || q.heard.includes(me))),
      // 差し向かいの話は、話した2人だけが知る。本当の札は、確かめた後に、聞いた人だけ
      faces: (faces ?? []).filter((f) => f.from === me || f.to === me).map(({ strong, cards, board, ...f }) => (f.to === me || f.shown ? { ...f, strong, cards, board } : f)),
      pacts: (pacts ?? []).filter((x) => x.from === me || x.to === me), mate: me ? mateIn(pairNow(s), me) : null,
      partner: me ? partnerOf(s, me) : null, askable: me && s.phase === 'talk' ? s.players.filter((q) => canAsk(s, me, q)) : [], blinds: pkBlinds(s.hand), round: roundOf(s.hand), pot: potOf(s),
    });
  },
  ai: pkAi,
  done: (s) => s.phase === 'done',
  scores: (s) => ({ ...s.chips }) as Partial<Record<CharId, number>>,
  ranking(s) {
    const prio = (p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 99 : i; };
    return [...s.players].sort((a, b) => {
      const x = s.out[a], y = s.out[b];
      if (!x !== !y) return x ? 1 : -1;
      if (x && y) return y.hand - x.hand || y.before - x.before || prio(a) - prio(b);
      return s.chips[b] - s.chips[a] || prio(a) - prio(b);
    }).map((p) => [p]);
  },
};
