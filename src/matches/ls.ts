/**
 * クラウン・サバイバル（旧称 LAST SURVIVOR。DAY4 のクラウン・マッチ、id ls。設計書 v2 は docs/ls.md）。
 *
 * 9人が3人×3チームで仮想空間の部屋を奥へ進む。物資は足りず、全員は生き残れない。
 * 順位は「何ステージ目まで生きたか」。3チームは同じ場面を同時に進む（12-13 本人）。
 *
 * 1ステージの場面（phase）：
 *   meet（行き先の会議）→ rooms（小部屋）→ declare（申告の一斉公開）→ talk（コメント・見せて）→ answer（見せての返事）
 *   → give（分配：取ってきた人が分け方を出す）→ appeal（受け入れる／抗議する）→ side（抗議の決着：3人目がどちらにつくか）→ cook（調理の担当：立候補・推薦・見送り）→ cookAsk（推薦された人が受ける・断る）
 *   → kitchen（担当がキッチンで作る：ふつう／わざと失敗）→ meal（食事）→ next（次の部屋へ。ゲージが減り、尽きた人が倒れる）
 *
 * 段階②（12-13）：調理の担当とわざと失敗（つまみ食い）・誰も作らなければ鍋は次のステージへ持ち越し。
 * 小部屋から卓に戻った人どうしの密談（手を組む・本当の量を教え合う・3人目を疑う）。仮眠室で休んでいる人には壁ごしの気配だけ。
 * トイレ（ひとりになれる唯一の場所。入るのは全員に見える・小部屋の回数は使わない・リュックの物をこっそり口にできる）。
 * 情報室は閉じている（段階③）。
 * 12-14 本人：抗議は分け方の後。3人目が抗議した側につけば（2対1）、持ち主は1つ渡す。抗議する人が2人なら、それだけで2対1。
 * 行き先が重なった時の「譲る」（yield）。
 * 状態は JSON にできる形だけで持つ（保存と再開のため）。乱数は s.seed から引く。
 */
import { CC, ccSubmit, ccTick, ccValid, type CcMove, type CcState } from './cc';
import { Rng, type RngState } from '../core/rng';
import type { CharId } from '../data/characters';
import type { MatchEngine } from './types';
import conf from '../data/ls.json';
import { lsAi } from './ls_npc';

export const LS_CONF = conf;
/** 競技名（2026-12-13 本人：LAST SURVIVOR → クラウン・サバイバル。英語は CROWN SURVIVAL） */
export const LS_NAME = 'クラウン・サバイバル';
export const LS_STAGES = conf.approved.stages;

export type LsItem = 'water' | 'bread' | 'cook';
export const LS_ITEMS: LsItem[] = ['water', 'bread', 'cook'];
export type LsRoom = 'water' | 'food' | 'rest' | 'info';
/** 左から 給水所・食糧庫・（次の部屋）・仮眠室・情報室 */
export const LS_ROOMS: LsRoom[] = ['water', 'food', 'rest', 'info'];
export type LsDest = LsRoom | 'stay';
export const LS_DESTS: LsDest[] = ['water', 'food', 'rest', 'info', 'stay'];
/** 段階①で開いている部屋（情報室は段階③） */
export const LS_OPEN: LsRoom[] = ['water', 'food', 'rest'];
export type Bag = Record<LsItem, number>;
export type Gauge = { w: number; f: number; r: number };
export type LsPhase = 'forming' | 'meet' | 'rooms' | 'declare' | 'talk' | 'answer' | 'give' | 'appeal' | 'side' | 'cook' | 'cookAsk' | 'kitchen' | 'meal' | 'next' | 'done';
/** 密談の中身（段階②）：手を組む（次の分配で互いに優先）・本当の量を教え合う・3人目を疑う */
export type LsTalkKind = 'pact' | 'share' | 'suspect';
export const LS_TALKS: LsTalkKind[] = ['pact', 'share', 'suspect'];
/** 調理の担当の札：立候補・見送り・推薦（相手の id）。null＝鍋が空で決めることがない */
export type LsCookVote = 'vol' | 'pass' | CharId | null;
export type LsReason = 'gauge' | 'debt' | 'team';

export const emptyBag = (): Bag => ({ water: 0, bread: 0, cook: 0 });
export const bagSum = (b: Bag) => b.water + b.bread + b.cook;
/** リュックの膨らみ（0 くしゃ・1 少し・2 ふくらみ・3 パンパン）。数が分かるほど細かくしない（12-13 本人案、4段階は Claude 案） */
export const lsFill = (b: Bag) => {
  const n = bagSum(b);
  const f = conf.approved.fill;
  return n >= f[3] ? 3 : n >= f[2] ? 2 : n >= f[1] ? 1 : 0;
};
export const LS_CAP = conf.approved.bagCap;
/** その部屋で手に入る物 */
export const itemsOf = (room: LsDest | null): LsItem[] => (room === 'water' ? ['water'] : room === 'food' ? ['bread', 'cook'] : []);

export interface LsPerson {
  team: number;
  alive: boolean;
  /** 倒れたステージ（1〜7）。生きていれば 0 */
  died: number;
  /** 倒れた時のゲージの不足（0 を下回った分の合計）。同じステージで倒れた人の順位を割る */
  deficit: number;
  g: Gauge;
  /** リュックの実数（本人にだけ見える） */
  bag: Bag;
  /** チームが知っている分（卓で受け取った・見せた・申告して残した）。これより多く口にすると隠し持ちがばれる */
  known: Bag;
  plan: LsDest | null;
  ready: boolean;
  room: LsDest | null;
  out: boolean;
  /** 今回の部屋で手に入れた実数 */
  got: Bag;
  /** 小部屋の中：まだ取っていない物（給水所＝タンクの残り。本人にも見えない）・調べる所・横になったか */
  inRoom?: LsInRoom | null;
  /** リュックに入りきらず手に持っている物（全員に見える。卓に戻ると全部卓に出す） */
  hand: Bag;
  /** 決まった部屋が使用済みで入れなかった */
  lockedOut: LsRoom | null;
  decl: Bag | null;
  /** 見せての相手（null＝求めない、undefined＝まだ決めていない） */
  ask: CharId | null | undefined;
  /** 見せてで、もう使ったか（1人1ステージ1回） */
  asked: boolean;
  appeal: { to: CharId; item: 'water' | 'bread'; reason: LsReason } | null | undefined;
  gave: boolean;
  ate: Bag | null;
  next: boolean;
  /** 卓に戻った後の過ごし方を決めたか（密談を持ちかける・トイレ・何もしない）。段階② */
  chat?: boolean;
  /** 調理の担当の札（undefined＝まだ） */
  cv?: LsCookVote | undefined;
  /** 推薦されて、受けるか断るかを答えた */
  cookAnswered?: boolean;
  /** このステージにトイレへ行った回数（全員に見える） */
  wc?: number;
}

/** 小部屋の中の様子（入った本人だけ。調べる所の中身は調べるまで見えない） */
export interface LsInRoom {
  /** 給水所のタンクに残っている本数 */
  tank: number;
  /** 蛇口が止まったのを知ったか */
  dry: boolean;
  /** 食糧庫の棚・箱、仮眠室の押し入れ */
  spots: { bag: Bag; blanket: boolean; done: boolean }[];
  napped: boolean;
  blanket: boolean;
}

export interface LsTeam {
  ids: CharId[];
  /** 今回多めの側（水か食料） */
  skew: 'water' | 'food';
  /** 扉の前の幅（偏りと人数を入れた後） */
  ranges: Record<LsItem, [number, number]>;
  /** 部屋の中身（実数、本人が入るまで誰にも見えない） */
  stock: { water: Bag; food: Bag };
  used: Partial<Record<LsRoom, CharId>>;
  /** 前のステージで幅の最小が出たか（運の下限） */
  minPrev: Record<LsItem, boolean>;
  /** 卓に出た水と乾パン（出した人ごと） */
  table: { from: CharId; bag: Bag }[];
  /** 鍋に入った調理物の数 */
  pot: number;
  meal: 'ok' | 'fail' | 'none' | null;
  /** このステージの始めに届いた補給箱 */
  box: 'full' | 'empty' | null;
  boxTo: CharId | null;
  /** 前のステージ、全員が会議どおり・申告が本当だったか（次の補給箱） */
  honest: boolean;
  /** 調理の担当（決まらなければ null） */
  cook?: CharId | null;
  /** 推薦されて答えを待っている人 */
  cookAsk?: CharId | null;
  /** 担当がわざと失敗したか（担当本人にしか分からない） */
  sneak?: boolean;
  /** このステージの分け方（卓で全員に見える） */
  gives?: { from: CharId; alloc: Record<string, Bag> }[];
  /** このステージの抗議（judge＝決める3人目。2人で抗議した時は judge なしで決まり） */
  protests?: LsProtest[];
}

/** 抗議：from が holder（分けた人）に item を1つ求める。judge が side を選ぶ（from＝抗議した側につく） */
export interface LsProtest { from: CharId; to: CharId; item: 'water' | 'bread'; reason: LsReason; judge: CharId | null; side?: 'from' | 'to' }

/** チームの中で起きた出来事（卓で見えた物だけ。vis があれば、その人たちだけが知っている） */
export interface LsEvent {
  stage: number;
  kind:
    | 'box' | 'boxEmpty' | 'defied' | 'lockedOut' | 'outOfRange' | 'short' | 'showAsk' | 'shown' | 'refused' | 'stash'
    | 'clean' | 'underHand' | 'whisper' | 'pactKept' | 'pactBroken' | 'appeal' | 'gave' | 'withheld' | 'meal' | 'ate' | 'ateStash' | 'died' | 'bagOpened' | 'missed'
    // 段階②
    | 'cookBy' | 'cookRec' | 'cookRefused' | 'noCook' | 'sneak' | 'talk' | 'talkNo' | 'share' | 'suspect' | 'hush' | 'toilet'
    // 12-14：行き先を譲った・抗議の決着（won＝1つ渡された、lost＝分け方のまま）・3人目がどちらについたか
    | 'yielded' | 'protestWon' | 'protestLost' | 'sided';
  who?: CharId;
  to?: CharId;
  /** 密談の中身・疑われた人など */
  kind2?: LsTalkKind;
  about?: CharId;
  bag2?: Bag;
  item?: LsItem;
  n?: number;
  bag?: Bag;
  room?: LsDest;
  reason?: LsReason;
  vis?: CharId[];
}

export interface LsState {
  version: 1;
  phase: LsPhase;
  stage: number;
  players: CharId[];
  priority: CharId[];
  standing: CharId[];
  formation: CcState;
  seed: RngState;
  t: number;
  phaseAt: number;
  live: boolean;
  acted: CharId[];
  seq: number;
  teams: LsTeam[];
  p: Record<string, LsPerson>;
  events: LsEvent[][];
  /** 信頼度の動き（`a>b` は a から b への、競技中の出来事による増減） */
  td: Record<string, number>;
  /** 借りの記録（誰が誰に何をしたか） */
  debts: { stage: number; from: CharId; to: CharId; kind: 'gave' | 'withheld' | 'lie' | 'refused' | 'cleanShow' | 'pactKept' | 'pactBroken'; n?: number }[];
  /** 密談（2人だけの話）。kind が無い・'pact' は耳打ちの約束（次の分配で互いに優先する。分配で守り・破りが決まる） */
  pacts: { stage: number; a: CharId; b: CharId; kind?: LsTalkKind; about?: CharId }[];
  /** 卓に戻った人からの、まだ返事のない密談の持ちかけ（段階②） */
  offers?: { from: CharId; to: CharId; kind: LsTalkKind }[];
}

export type LsMove =
  | { t: 'pulse' }
  | { t: 'form'; move: CcMove }
  | { t: 'plan'; dest: LsDest }
  | { t: 'ready' }
  | { t: 'unready' }
  | { t: 'enter'; room: LsDest }
  | { t: 'leave'; eat: Bag }
  /** 給水所：ボトル1本を満タンにする（タンクが空なら止まったと分かる） */
  | { t: 'fill' }
  /** 食糧庫の棚・箱、仮眠室の押し入れを調べる */
  | { t: 'search'; spot: number; take?: Bag; blanket?: boolean }
  /** 仮眠室の布団で横になる */
  | { t: 'nap' }
  | { t: 'declare'; n: Bag }
  | { t: 'ask'; to: CharId | null }
  | { t: 'answer'; from: CharId; yes: boolean }
  /** 分け方を受け入れる（to＝null）／分けた人に抗議する */
  | { t: 'appeal'; to: CharId | null; item?: 'water' | 'bread'; reason?: LsReason }
  /** 抗議の3人目：抗議した側（from）につくか、分けた人（to）につくか */
  | { t: 'side'; from: CharId; pick: 'from' | 'to' }
  /** 行き先が重なった時に譲って、別の行き先にする */
  | { t: 'yield'; dest: LsDest }
  | { t: 'give'; alloc: Record<string, Bag> }
  | { t: 'eat'; eat: Bag }
  /** 12-14：リュックの物をその場で口にする（卓・共用部屋。人前なので見える。知られている数を超えると隠し持ちがばれる） */
  | { t: 'snack'; eat: Bag }
  | { t: 'next'; toilet?: Bag }
  /** 卓に戻った後：密談を持ちかける（to）・トイレでこっそり口にする（toilet）・何もしない */
  | { t: 'chat'; to: CharId | null; kind?: LsTalkKind; toilet?: Bag }
  /** 持ちかけられた密談に答える */
  | { t: 'chatReply'; from: CharId; yes: boolean }
  /** トイレ（主人公が歩いて入る。小部屋の回数は使わない） */
  | { t: 'toilet'; eat: Bag }
  /** 調理の担当：立候補・推薦・見送り */
  | { t: 'cookVote'; vote: 'vol' | 'pass' | CharId }
  /** 推薦された人が受ける・断る */
  | { t: 'cookReply'; yes: boolean }
  /** 担当がキッチンで作る（sabotage＝わざと失敗して1人分つまみ食い） */
  | { t: 'cookDo'; sabotage: boolean };

/** 他人のゲージは棒だけ（5 刻み）。自分は数字 */
export interface LsMemberView {
  id: CharId;
  alive: boolean;
  died: number;
  g: Gauge;
  plan: LsDest | null;
  ready: boolean;
  /** 入った部屋（卓に戻った後は全員に見える。会議の決定に背いたかも分かる） */
  room: LsDest | null;
  out: boolean;
  lockedOut: LsRoom | null;
  decl: Bag | null;
  declared: boolean;
  known: Bag;
  /** リュックの膨らみ（全員に見える） */
  fill: number;
  /** 手に持っている物（小部屋から出た後は全員に見える） */
  hand: Bag;
  ask: CharId | null | undefined;
  appeal: LsPerson['appeal'];
  gave: boolean;
  ate: Bag | null;
  next: boolean;
  /** 調理の担当の札（公開は cook の場面が終わってから） */
  cv: LsCookVote | undefined;
  /** このステージにトイレへ行った回数 */
  wc: number;
}
export interface LsView {
  phase: LsPhase;
  stage: number;
  t: number;
  phaseAt: number;
  me: CharId | null;
  players: CharId[];
  formation: { groups: CharId[][]; invites: CcState['invites']; rejected: CcState['rejected']; social: number; players: CharId[] } | null;
  team: number;
  members: LsMemberView[];
  ranges: Record<LsItem, [number, number]> | null;
  used: LsRoom[];
  table: LsTeam['table'];
  pot: number;
  meal: LsTeam['meal'];
  box: LsTeam['box'];
  boxTo: CharId | null;
  bag: Bag | null;
  got: Bag | null;
  /** 小部屋の中（本人だけ。中身はまだ調べていない所は伏せる） */
  inRoom: { dry: boolean; spots: { bag: Bag | null; blanket: boolean; done: boolean }[]; napped: boolean; blanket: boolean } | null;
  /** 自分へ向いている見せての求め（まだ答えていない物） */
  asksToMe: CharId[];
  events: LsEvent[];
  /** 自分から仲間への、競技中の信頼度の増減 */
  td: Record<string, number>;
  /** このステージに自分が交わした耳打ち（手を組む）の相手 */
  pacts: CharId[];
  /** このステージに自分が交わした密談（中身つき） */
  talks: { with: CharId; kind: LsTalkKind; about?: CharId }[];
  /** 自分への、まだ答えていない密談の持ちかけ */
  offersToMe: { from: CharId; kind: LsTalkKind; about?: CharId }[];
  /** 調理の担当（決まった人）・推薦されて答えを待つ人 */
  cook: CharId | null;
  cookAsk: CharId | null;
  /** 自分が担当で、わざと失敗した（本人だけ） */
  sneak: boolean;
  /** このステージの分け方と抗議（卓で全員に見える） */
  gives: { from: CharId; alloc: Record<string, Bag> }[];
  protests: LsProtest[];
  /** 自分が決める抗議（3人目として、まだ選んでいない物） */
  sidesToMe: LsProtest[];
  /** 抗議できる相手と物（appeal の場面の自分だけ） */
  canProtest: { to: CharId; item: 'water' | 'bread' }[];
  /** 他チームの様子（人数とステージ。中身は見えない） */
  others: { team: number; alive: number; ids: CharId[] }[];
  ranking: CharId[] | null;
  /** 終わった後だけ：全員の倒れたステージ（0＝最後まで残った） */
  fell: Record<string, number> | null;
}

const A = conf.approved;
const P = conf.provisional;
const rng = (s: LsState) => new Rng(s.seed);
const clamp = (v: number) => Math.max(-99, Math.min(A.max, v));
export const lsTeamOf = (s: LsState, id: CharId) => (s.p[id] && s.p[id].team >= 0 ? s.teams[s.p[id].team] : undefined);
export const lsAlive = (s: LsState, g: LsTeam) => g.ids.filter((id) => s.p[id].alive);
const aliveAll = (s: LsState) => s.players.filter((id) => s.p[id].alive && s.p[id].team >= 0);
const ev = (s: LsState, team: number, e: Omit<LsEvent, 'stage'>) => {
  s.events[team].push({ stage: s.stage, ...e });
  s.seq++;
};
/** a から b への信頼度を動かす（競技中の出来事。始めの値は NPC の判断の側で現実の関係から作る） */
export function lsTrust(s: LsState, a: CharId, b: CharId, d: number) {
  if (a === b || !s.p[a]?.alive) return;
  const k = `${a}>${b}`;
  s.td[k] = Math.max(-60, Math.min(60, (s.td[k] ?? 0) + d));
}
const allTrust = (s: LsState, g: LsTeam, target: CharId, d: number) => {
  for (const id of lsAlive(s, g)) if (id !== target) lsTrust(s, id, target, d);
};

/** 危なさ：次のステージの減りを引いた後の、いちばん低いゲージ */
export function lsProjected(g: Gauge, room: LsDest | null = null): Gauge {
  const m = room === 'rest' ? A.restRoomDecay : 1;
  return { w: g.w - A.decay.w * m, f: g.f - A.decay.f * m, r: g.r - (room === 'stay' ? A.decay.rStay : A.decay.r) };
}
export function lsDanger(g: Gauge, room: LsDest | null = null): 'safe' | 'uneasy' | 'danger' {
  const p = lsProjected(g, room);
  const low = Math.min(p.w, p.f, p.r);
  return low >= P.danger.safe ? 'safe' : low >= P.danger.uneasy ? 'uneasy' : 'danger';
}

// ---- ステージの準備 ----
/** 幅（3人の時の値）を、偏りと生きている人数で直す */
function rangeOf(stage: number, item: LsItem, skew: number, n: number): { lo: number; hi: number; dlo: number; dhi: number } {
  const [blo, bhi] = A.ranges[item][Math.min(stage, A.ranges[item].length) - 1] as [number, number];
  const lo = Math.max(0, blo + skew);
  const hi = Math.max(lo, bhi + skew);
  return { lo, hi, dlo: Math.floor((lo * n) / 3), dhi: Math.ceil((hi * n) / 3) };
}
function beginStage(s: LsState) {
  const r = rng(s);
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    const n = alive.length;
    if (!n) continue;
    g.skew = r.chance(0.5) ? 'water' : 'food';
    const sk = (it: LsItem) => (it === 'cook' ? 0 : (it === 'water') === (g.skew === 'water') ? A.skew : -A.skew);
    const draw = (it: LsItem) => {
      const x = rangeOf(s.stage, it, sk(it), n);
      let v = r.int(x.lo, x.hi);
      // 運の下限：前のステージで最小が出た部屋は、続けて最小を出さない
      if (g.minPrev[it] && v === x.lo && x.hi > x.lo) v = r.int(x.lo + 1, x.hi);
      g.minPrev[it] = v === x.lo && x.hi > x.lo;
      const f = (v * n) / 3;
      const out = Math.floor(f) + (r.chance(f - Math.floor(f)) ? 1 : 0);
      g.ranges[it] = [x.dlo, x.dhi];
      return Math.max(x.dlo, Math.min(x.dhi, out));
    };
    g.stock = { water: { ...emptyBag(), water: draw('water') }, food: { ...emptyBag(), bread: draw('bread'), cook: draw('cook') } };
    g.used = {};
    g.table = [];
    g.gives = [];
    g.protests = [];
    // 鍋：前のステージで誰も作らなかった物は持ち越す（段階②）
    g.pot = g.pot ?? 0;
    g.meal = null;
    g.boxTo = null;
    g.cook = null;
    g.cookAsk = null;
    g.sneak = false;
    // 団結の補給：前のステージで全員が会議どおり・申告が本当なら水1本。誰か背いた・隠した時は空（理由も犯人も伏せる）
    if (s.stage === 1) g.box = null;
    else if (g.honest) {
      const to = [...alive].sort((a, b) => s.p[a].g.w - s.p[b].g.w || s.priority.indexOf(a) - s.priority.indexOf(b))[0];
      g.box = 'full';
      g.boxTo = to;
      s.p[to].bag.water += A.box.water;
      s.p[to].known.water += A.box.water;
      ev(s, ti, { kind: 'box', to, item: 'water', n: A.box.water });
    } else {
      g.box = 'empty';
      ev(s, ti, { kind: 'boxEmpty' });
      // 空の箱：誰のせいかは分からない。全員が少しずつ疑い合う
      for (const a of alive) for (const b of alive) if (a !== b) lsTrust(s, a, b, P.trust.emptyBox);
    }
    g.honest = true;
    for (const id of alive) {
      Object.assign(s.p[id], { plan: null, ready: false, room: null, out: false, got: emptyBag(), inRoom: null, hand: emptyBag(), lockedOut: null, decl: null, ask: undefined, asked: false, appeal: undefined, gave: false, ate: null, next: false, chat: false, cv: undefined, cookAnswered: false, wc: 0 });
    }
  }
  s.offers = [];
  setPhase(s, 'meet');
}
function setPhase(s: LsState, ph: LsPhase) {
  s.phase = ph;
  s.phaseAt = s.t;
  s.seq++;
}

// ---- 場面ごとの解決 ----
/** 会議の締め：同じ部屋の札が重なったら、その部屋のゲージが低い人が入る。外れた人は空いた部屋か残る */
function resolveMeet(s: LsState) {
  for (const g of s.teams) {
    const alive = lsAlive(s, g);
    const need = (id: CharId, d: LsDest) => (d === 'water' ? s.p[id].g.w : d === 'food' ? s.p[id].g.f : d === 'rest' ? s.p[id].g.r : 999);
    for (const id of alive) if (!s.p[id].plan) s.p[id].plan = 'stay';
    for (const room of LS_ROOMS) {
      const on = alive.filter((id) => s.p[id].plan === room);
      if (on.length < 2) continue;
      on.sort((a, b) => need(a, room) - need(b, room) || s.priority.indexOf(a) - s.priority.indexOf(b));
      for (const loser of on.slice(1)) {
        const taken = new Set(alive.map((x) => s.p[x].plan));
        const free = LS_OPEN.filter((r) => !taken.has(r)).sort((a, b) => need(loser, a) - need(loser, b));
        s.p[loser].plan = free[0] ?? 'stay';
      }
    }
  }
  setPhase(s, 'rooms');
}
function resolveRooms(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    for (const id of lsAlive(s, g)) {
      const p = s.p[id];
      const defied = p.room !== p.plan && !p.lockedOut;
      if (defied) {
        g.honest = false;
        ev(s, ti, { kind: 'defied', who: id, room: p.room ?? 'stay' });
        allTrust(s, g, id, P.trust.defied);
      }
      if (p.lockedOut) ev(s, ti, { kind: 'lockedOut', who: id, room: p.lockedOut });
      // 申告する物がない人（仮眠室・残る）は、自動で「なし」
      if (!itemsOf(p.room).length) p.decl = emptyBag();
    }
  }
  setPhase(s, 'declare');
  if (pendingOf(s).length === 0) resolveDeclare(s);
}
function resolveDeclare(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    for (const id of lsAlive(s, g)) {
      const p = s.p[id];
      const d = p.decl ?? emptyBag();
      let lie = false;
      for (const it of itemsOf(p.room)) {
        if (d[it] !== p.got[it]) g.honest = false;
        const [lo, hi] = g.ranges[it];
        // 正直に申告して幅より少ない＝探し残し（嘘ではない）
        if (d[it] < lo && d[it] === p.got[it]) ev(s, ti, { kind: 'missed', who: id, item: it, n: d[it] });
        else if (d[it] < lo || d[it] > hi) {
          lie = true;
          ev(s, ti, { kind: 'outOfRange', who: id, item: it, n: d[it] });
        }
      }
      // 申告した数は必ず卓に出す。持っていない分は、その場で発覚。手に持っていた物は全部卓へ（見えているので隠せない）
      const put = emptyBag();
      for (const it of itemsOf(p.room)) {
        const hand = p.hand[it];
        if (d[it] < hand) {
          lie = true;
          ev(s, ti, { kind: 'underHand', who: id, item: it, n: hand - d[it] });
        }
        const fromBag = Math.min(Math.max(0, d[it] - hand), p.bag[it]);
        put[it] = hand + fromBag;
        if (put[it] < d[it]) {
          lie = true;
          ev(s, ti, { kind: 'short', who: id, item: it, n: d[it] - put[it] });
        }
        p.hand[it] = 0;
        p.bag[it] -= fromBag;
        // 申告より多く持っていた分（隠し持ち）は known に入らない
        p.known[it] = Math.min(p.known[it], p.bag[it]);
      }
      if (lie) {
        allTrust(s, g, id, P.trust.lieCaught);
        for (const o of lsAlive(s, g)) if (o !== id) s.debts.push({ stage: s.stage, from: id, to: o, kind: 'lie' });
      }
      g.pot += put.cook;
      if (put.water + put.bread > 0) g.table.push({ from: id, bag: { water: put.water, bread: put.bread, cook: 0 } });
    }
  }
  setPhase(s, 'talk');
}
function resolveTalk(s: LsState) {
  const any = aliveAll(s).some((id) => s.p[id].ask);
  for (const id of aliveAll(s)) {
    const to = s.p[id].ask;
    if (to) ev(s, s.p[id].team, { kind: 'showAsk', who: id, to });
  }
  if (any) setPhase(s, 'answer');
  else toGive(s);
}
/** 見せての返事を1件ずつ解決する（答えた時点で中身が全員に見える） */
function answerShow(s: LsState, target: CharId, from: CharId, yes: boolean) {
  const g = lsTeamOf(s, target)!;
  const ti = s.p[target].team;
  const p = s.p[from];
  p.ask = null;
  const t = s.p[target];
  if (!yes) {
    ev(s, ti, { kind: 'refused', who: target, to: from });
    allTrust(s, g, target, P.trust.refuseShow);
    s.debts.push({ stage: s.stage, from: target, to: from, kind: 'refused' });
    return;
  }
  const hidden = LS_ITEMS.filter((it) => t.bag[it] > t.known[it]);
  ev(s, ti, { kind: 'shown', who: target, to: from, bag: { ...t.bag } });
  if (hidden.length) {
    const extra = emptyBag();
    for (const it of hidden) extra[it] = t.bag[it] - t.known[it];
    ev(s, ti, { kind: 'stash', who: target, bag: extra });
    allTrust(s, g, target, P.trust.lieCaught);
    for (const o of lsAlive(s, g)) if (o !== target) s.debts.push({ stage: s.stage, from: target, to: o, kind: 'lie' });
  } else {
    ev(s, ti, { kind: 'clean', who: target, to: from });
    lsTrust(s, target, from, P.trust.cleanShow);
    s.debts.push({ stage: s.stage, from, to: target, kind: 'cleanShow' });
  }
  t.known = { ...t.bag };
}
/** 分配：取ってきた人が分け方を出す（卓に何も無い人は出さない） */
function toGive(s: LsState) {
  for (const id of aliveAll(s)) {
    const g = lsTeamOf(s, id)!;
    if (!g.table.some((x) => x.from === id)) s.p[id].gave = true;
  }
  setPhase(s, 'give');
  if (!pendingOf(s).length) toAppeal(s);
}
/** その人が holder に item で抗議できるか（holder が自分の分に残していて、まだ持っている） */
export function lsCanProtest(s: LsState, id: CharId, holder: CharId, item: 'water' | 'bread'): boolean {
  const g = lsTeamOf(s, id);
  if (!g || holder === id || !s.p[holder]?.alive || s.p[holder].team !== s.p[id].team) return false;
  const gv = (g.gives ?? []).find((x) => x.from === holder);
  return !!gv && (gv.alloc[holder]?.[item] ?? 0) > 0 && s.p[holder].bag[item] > 0;
}
/** 分け方を見て、受け入れる／抗議する（12-14 本人：分け方の後に議論） */
function toAppeal(s: LsState) {
  for (const id of aliveAll(s)) {
    const g = lsTeamOf(s, id)!;
    const can = (g.gives ?? []).some((x) => x.from !== id && (['water', 'bread'] as const).some((it) => lsCanProtest(s, id, x.from, it)));
    s.p[id].appeal = can ? undefined : null;
  }
  setPhase(s, 'appeal');
  if (!pendingOf(s).length) toSide(s);
}
/**
 * 抗議の決着（12-14 本人の決定）：2対1なら持ち主は1つ渡す。
 * 同じ人に2人が抗議した＝それだけで2対1。1人の抗議は、残りの1人（judge）がどちらにつくかで決まる。
 */
function toSide(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    const al = lsAlive(s, g);
    g.protests = [];
    for (const id of al) {
      const a = s.p[id].appeal;
      if (!a) continue;
      ev(s, ti, { kind: 'appeal', who: id, to: a.to, item: a.item, reason: a.reason });
      g.protests.push({ from: id, to: a.to, item: a.item, reason: a.reason, judge: null });
    }
    for (const x of g.protests) {
      const others = g.protests.filter((y) => y.to === x.to && y.from !== x.from);
      const third = al.find((o) => o !== x.from && o !== x.to) ?? null;
      if (others.length) x.side = 'from';
      else if (!third) x.side = 'to';
      else x.judge = third;
    }
  }
  setPhase(s, 'side');
  if (!pendingOf(s).length) resolveSide(s);
}
function resolveSide(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    for (const x of g.protests ?? []) {
      const h = s.p[x.to];
      const a = s.p[x.from];
      if (x.judge && x.side) ev(s, ti, { kind: 'sided', who: x.judge, to: x.side === 'from' ? x.from : x.to, about: x.side === 'from' ? x.to : x.from });
      if (x.side === 'from' && h.alive && a.alive && h.bag[x.item] > 0) {
        h.bag[x.item]--;
        h.known[x.item] = Math.max(0, Math.min(h.known[x.item], h.bag[x.item]));
        a.bag[x.item]++;
        a.known[x.item]++;
        ev(s, ti, { kind: 'protestWon', who: x.from, to: x.to, item: x.item });
        lsTrust(s, x.to, x.from, P.trust.protestHolder ?? -4);
        if (x.judge) {
          lsTrust(s, x.to, x.judge, P.trust.protestJudge ?? -3);
          lsTrust(s, x.from, x.judge, P.trust.protestBacked ?? 4);
        }
      } else {
        ev(s, ti, { kind: 'protestLost', who: x.from, to: x.to, item: x.item });
        lsTrust(s, x.from, x.to, P.trust.protestLost ?? -2);
        if (x.judge) {
          lsTrust(s, x.from, x.judge, P.trust.protestJudge ?? -3);
          lsTrust(s, x.to, x.judge, P.trust.protestBacked ?? 4);
        }
      }
    }
  }
  toCook(s);
}

// ---- 調理（段階②。設計書 3.6） ----
/** 調理の担当を決める場面へ。鍋が空のチームは決めることがない */
function toCook(s: LsState) {
  for (const g of s.teams) {
    const alive = lsAlive(s, g);
    for (const id of alive) s.p[id].cv = g.pot > 0 ? undefined : null;
    g.cook = null;
    g.cookAsk = null;
    g.sneak = false;
  }
  setPhase(s, 'cook');
  if (!pendingOf(s).length) resolveCook(s);
}
/** 札の締め：立候補がいればその人（2人以上なら満腹の低い人）。いなければいちばん推薦の多い人に頼む（断れる） */
function resolveCook(s: LsState) {
  const r = rng(s);
  let ask = false;
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    if (!alive.length || g.pot <= 0) continue;
    const vols = alive.filter((id) => s.p[id].cv === 'vol');
    if (vols.length) {
      vols.sort((a, b) => s.p[a].g.f - s.p[b].g.f || (r.chance(0.5) ? 1 : -1));
      g.cook = vols[0];
      ev(s, ti, { kind: 'cookBy', who: g.cook, n: g.pot });
      // 進んで引き受けた人には、少し好感
      for (const o of alive) if (o !== g.cook) lsTrust(s, o, g.cook, P.trust.cookVol);
      continue;
    }
    const votes = new Map<CharId, number>();
    for (const id of alive) {
      const v = s.p[id].cv;
      if (v && v !== 'vol' && v !== 'pass' && alive.includes(v)) votes.set(v, (votes.get(v) ?? 0) + 1);
    }
    const top = [...votes.entries()].sort((a, b) => b[1] - a[1] || s.priority.indexOf(a[0]) - s.priority.indexOf(b[0]))[0];
    if (top) {
      g.cookAsk = top[0];
      ask = true;
      ev(s, ti, { kind: 'cookRec', who: top[0], n: top[1] });
    } else noCook(s, ti, g);
  }
  if (ask) setPhase(s, 'cookAsk');
  else toKitchen(s);
}
/** 誰も作らない：鍋の物は次のステージへ持ち越し */
function noCook(s: LsState, ti: number, g: LsTeam) {
  g.cook = null;
  g.meal = 'none';
  ev(s, ti, { kind: 'noCook', n: g.pot });
}
function toKitchen(s: LsState) {
  for (const [ti, g] of s.teams.entries()) if (g.pot > 0 && !g.cook && g.meal !== 'none' && lsAlive(s, g).length) noCook(s, ti, g);
  setPhase(s, 'kitchen');
  if (!pendingOf(s).length) toMeal(s);
}
/** 担当がキッチンで作った。失敗かどうかだけが全員に見える（わざとかは担当本人しか知らない） */
function cookDone(s: LsState, id: CharId, sabotage: boolean) {
  const g = lsTeamOf(s, id)!;
  const ti = s.p[id].team;
  const alive = lsAlive(s, g);
  const fail = sabotage || rng(s).chance(P.cookFailRate);
  g.meal = fail ? 'fail' : 'ok';
  g.sneak = sabotage;
  // 鍋は食べた人数（生きている全員）で等分
  const per = (g.pot * (fail ? A.value.cookFail : A.value.cook)) / alive.length;
  for (const o of alive) s.p[o].g.f = clamp(s.p[o].g.f + per);
  if (sabotage) {
    // つまみ食い：作りながら1人分（誰にも見えない）
    s.p[id].g.f = clamp(s.p[id].g.f + P.sneak);
    ev(s, ti, { kind: 'sneak', who: id, vis: [id] });
  }
  ev(s, ti, { kind: 'meal', who: id, n: g.pot, item: 'cook', reason: fail ? 'gauge' : 'team' });
  // 失敗はわざとでも自然でも同じに見える。担当は少し責められ、うまくいけば少し感謝される
  for (const o of alive) if (o !== id) lsTrust(s, o, id, fail ? P.trust.cookFail : P.trust.cookOk);
  g.pot = 0;
}
function toMeal(s: LsState) {
  for (const g of s.teams) if (lsAlive(s, g).length && !g.meal) g.meal = 'none';
  setPhase(s, 'meal');
}
function toNext(s: LsState) {
  setPhase(s, 'next');
}
/** 次の部屋へ：ゲージが減り、尽きた人が倒れる。死んだ人のリュックは開かれ、残った人で分ける */
function endStage(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    for (const id of alive) {
      const p = s.p[id];
      const m = p.room === 'rest' ? A.restRoomDecay : 1;
      p.g.w = clamp(p.g.w - A.decay.w * m);
      p.g.f = clamp(p.g.f - A.decay.f * m);
      p.g.r = clamp(p.g.r - (p.room === 'stay' ? A.decay.rStay : A.decay.r));
    }
    const dead = alive.filter((id) => Math.min(s.p[id].g.w, s.p[id].g.f, s.p[id].g.r) <= 0);
    for (const id of dead) {
      const p = s.p[id];
      p.alive = false;
      p.died = s.stage;
      p.deficit = [p.g.w, p.g.f, p.g.r].reduce((n, v) => n + Math.max(0, -v), 0) + (Math.min(p.g.w, p.g.f, p.g.r) === 0 ? 0.5 : 0);
      ev(s, ti, { kind: 'died', who: id });
    }
    const rest = alive.filter((id) => s.p[id].alive);
    for (const id of dead) {
      const p = s.p[id];
      const hidden = emptyBag();
      for (const it of LS_ITEMS) hidden[it] = Math.max(0, p.bag[it] - p.known[it]);
      ev(s, ti, { kind: 'bagOpened', who: id, bag: { ...p.bag }, n: bagSum(hidden) });
      // 中身は残った人で分ける（いちばん低い人から順に1つずつ）
      for (const it of LS_ITEMS) {
        for (let k = 0; k < p.bag[it] && rest.length; k++) {
          const to = [...rest].sort((a, b) => (it === 'water' ? s.p[a].g.w - s.p[b].g.w : s.p[a].g.f - s.p[b].g.f) || s.p[a].bag[it] - s.p[b].bag[it])[0];
          s.p[to].bag[it]++;
          s.p[to].known[it]++;
        }
      }
      p.bag = emptyBag();
      p.known = emptyBag();
    }
  }
  if (s.stage >= LS_STAGES || !aliveAll(s).length) {
    setPhase(s, 'done');
    return;
  }
  s.stage++;
  beginStage(s);
}

/** 小部屋に入った時：給水所はタンク、食糧庫は棚・箱に散らばる、仮眠室は押し入れ（たまに毛布） */
function enterRoom(s: LsState, g: LsTeam, room: LsDest): LsInRoom {
  const r = rng(s);
  const out: LsInRoom = { tank: 0, dry: false, spots: [], napped: false, blanket: false };
  if (room === 'water') {
    out.tank = g.stock.water.water;
    g.stock.water = emptyBag();
  } else if (room === 'food') {
    const n = P.foodSpots;
    out.spots = Array.from({ length: n }, () => ({ bag: emptyBag(), blanket: false, done: false }));
    for (const it of LS_ITEMS) for (let k = 0; k < g.stock.food[it]; k++) out.spots[r.int(0, n - 1)].bag[it]++;
    g.stock.food = emptyBag();
  } else if (room === 'rest') {
    out.spots = [{ bag: emptyBag(), blanket: r.chance(P.blanketRate), done: false }];
  }
  return out;
}
/** 取った物をリュックへ。入るのは LS_CAP 個まで、入らない分は手に持つ（全員に見えるので隠せない） */
function takeInto(p: LsPerson, b: Bag) {
  for (const it of LS_ITEMS) {
    if (!b[it]) continue;
    const room = Math.max(0, LS_CAP - bagSum(p.bag));
    const into = Math.min(room, b[it]);
    p.bag[it] += into;
    p.hand[it] += b[it] - into;
    p.got[it] += b[it];
  }
}

// ---- 手番 ----
function pendingOf(s: LsState): CharId[] {
  const al = aliveAll(s);
  switch (s.phase) {
    case 'forming':
      return s.players.filter((id) => !s.acted.includes(id));
    case 'meet':
      return al.filter((id) => !s.p[id].ready);
    case 'rooms':
      // 部屋の中・まだ過ごし方を決めていない・持ちかけられた密談に答えていない
      return al.filter((id) => !s.p[id].out || !s.p[id].chat || (s.offers ?? []).some((o) => o.to === id));
    case 'declare':
      return al.filter((id) => !s.p[id].decl);
    case 'talk':
      return al.filter((id) => s.p[id].ask === undefined);
    case 'answer':
      return al.filter((id) => al.some((o) => s.p[o].ask === id));
    case 'appeal':
      return al.filter((id) => s.p[id].appeal === undefined);
    case 'give':
      return al.filter((id) => !s.p[id].gave);
    case 'side':
      return al.filter((id) => (lsTeamOf(s, id)?.protests ?? []).some((x) => x.judge === id && !x.side));
    case 'cook':
      return al.filter((id) => s.p[id].cv === undefined);
    case 'cookAsk':
      return al.filter((id) => lsTeamOf(s, id)?.cookAsk === id && !s.p[id].cookAnswered);
    case 'kitchen':
      return al.filter((id) => { const g = lsTeamOf(s, id)!; return g.cook === id && !g.meal; });
    case 'meal':
      return al.filter((id) => !s.p[id].ate);
    case 'next':
      return al.filter((id) => !s.p[id].next);
    default:
      return [];
  }
}
export const lsPending = pendingOf;

const okBag = (b: unknown): b is Bag => !!b && typeof b === 'object' && LS_ITEMS.every((it) => Number.isInteger((b as Bag)[it]) && (b as Bag)[it] >= 0 && (b as Bag)[it] <= 30);

export function lsValid(s: LsState, id: CharId, m: LsMove): boolean {
  if (!m || typeof m.t !== 'string' || !s.p[id]) return false;
  if (m.t === 'pulse') return s.phase !== 'done';
  if (s.phase === 'forming') return m.t === 'form' && s.formation.phase === 'forming' && ccValid(s.formation, id, m.move);
  const p = s.p[id];
  if (!p.alive || p.team < 0) return false;
  const g = s.teams[p.team];
  const mates = lsAlive(s, g);
  switch (m.t) {
    case 'plan':
      return s.phase === 'meet' && !p.ready && (LS_OPEN as LsDest[]).concat('stay').includes(m.dest);
    case 'ready':
      return s.phase === 'meet' && !p.ready && !!p.plan;
    case 'unready':
      return s.phase === 'meet' && p.ready;
    case 'enter':
      if (s.phase !== 'rooms' || p.room || p.out) return false;
      if (m.room === 'stay') return true;
      return LS_OPEN.includes(m.room) && !g.used[m.room];
    case 'fill':
      return s.phase === 'rooms' && p.room === 'water' && !p.out && !!p.inRoom && !p.inRoom.dry;
    case 'search':
      return s.phase === 'rooms' && (p.room === 'food' || p.room === 'rest') && !p.out && !!p.inRoom && Number.isInteger(m.spot) && !!p.inRoom.spots[m.spot] && !p.inRoom.spots[m.spot].done && (!m.take || okBag(m.take));
    case 'nap':
      return s.phase === 'rooms' && p.room === 'rest' && !p.out && !!p.inRoom && !p.inRoom.napped;
    case 'leave':
      return s.phase === 'rooms' && !!p.room && p.room !== 'stay' && !p.out && okBag(m.eat) && m.eat.cook === 0 && m.eat.water <= p.bag.water + p.hand.water && m.eat.bread <= p.bag.bread + p.hand.bread;
    case 'declare':
      return s.phase === 'declare' && !p.decl && okBag(m.n) && LS_ITEMS.every((it) => itemsOf(p.room).includes(it) || m.n[it] === 0);
    case 'ask':
      return s.phase === 'talk' && p.ask === undefined && (m.to === null || (!p.asked && m.to !== id && mates.includes(m.to)));
    case 'answer':
      return s.phase === 'answer' && s.p[m.from]?.ask === id && typeof m.yes === 'boolean';
    case 'appeal':
      if (s.phase !== 'appeal' || p.appeal !== undefined) return false;
      if (m.to === null) return true;
      return (m.item === 'water' || m.item === 'bread') && (m.reason === 'gauge' || m.reason === 'debt' || m.reason === 'team') && lsCanProtest(s, id, m.to, m.item);
    case 'side':
      return s.phase === 'side' && (m.pick === 'from' || m.pick === 'to') && (g.protests ?? []).some((x) => x.judge === id && x.from === m.from && !x.side);
    case 'yield':
      return s.phase === 'meet' && !p.ready && !!p.plan && p.plan !== 'stay' && m.dest !== p.plan && (LS_OPEN as LsDest[]).concat('stay').includes(m.dest) && mates.some((o) => o !== id && s.p[o].plan === p.plan);
    case 'give': {
      if (s.phase !== 'give' || p.gave || !m.alloc || typeof m.alloc !== 'object') return false;
      const mine = g.table.find((x) => x.from === id);
      if (!mine) return false;
      const keys = Object.keys(m.alloc);
      if (!keys.every((k) => mates.includes(k as CharId) && okBag(m.alloc[k]) && m.alloc[k].cook === 0)) return false;
      return (['water', 'bread'] as const).every((it) => keys.reduce((n, k) => n + m.alloc[k][it], 0) === mine.bag[it]);
    }
    case 'snack':
      return lsCanSnack(s, id, m.eat);
    case 'eat':
      return s.phase === 'meal' && !p.ate && okBag(m.eat) && m.eat.cook === 0 && m.eat.water <= p.bag.water && m.eat.bread <= p.bag.bread;
    case 'next':
      return s.phase === 'next' && !p.next && (!m.toilet || lsCanToilet(s, id, m.toilet));
    case 'chat':
      if (s.phase !== 'rooms' || !p.out || p.chat) return false;
      if (m.toilet && !lsCanToilet(s, id, m.toilet)) return false;
      if (m.to === null) return true;
      return LS_TALKS.includes(m.kind ?? 'pact') && lsCanTalk(s, id, m.to, m.kind ?? 'pact') && !(s.offers ?? []).some((o) => (o.from === id && o.to === m.to) || (o.from === m.to && o.to === id));
    case 'chatReply':
      return s.phase === 'rooms' && typeof m.yes === 'boolean' && (s.offers ?? []).some((o) => o.from === m.from && o.to === id);
    case 'toilet':
      return lsCanToilet(s, id, m.eat) && (s.phase !== 'next' || !p.next);
    case 'cookVote':
      return s.phase === 'cook' && p.cv === undefined && (m.vote === 'vol' || m.vote === 'pass' || (m.vote !== id && mates.includes(m.vote as CharId)));
    case 'cookReply':
      return s.phase === 'cookAsk' && g.cookAsk === id && !p.cookAnswered && typeof m.yes === 'boolean';
    case 'cookDo':
      return s.phase === 'kitchen' && g.cook === id && !g.meal && typeof m.sabotage === 'boolean';
    default:
      return false;
  }
}

/** その場で口にできる物（12-14 本人の決め待ち。既定は水と乾パン） */
export const LS_SNACK: ('water' | 'bread')[] = ['water', 'bread'];
/** リュックの物をその場で口にできるか：共用部屋にいる時（小部屋の中・結成・終わった後は不可） */
export function lsCanSnack(s: LsState, id: CharId, eat: Bag): boolean {
  const p = s.p[id];
  if (!p?.alive || p.team < 0 || s.phase === 'forming' || s.phase === 'done' || !okBag(eat) || eat.cook > 0) return false;
  if (eat.water + eat.bread <= 0 || eat.water > p.bag.water || eat.bread > p.bag.bread) return false;
  if ((['water', 'bread'] as const).some((it) => eat[it] > 0 && !LS_SNACK.includes(it))) return false;
  return !(s.phase === 'rooms' && p.room && p.room !== 'stay' && !p.out);
}
/** 人前で口にする：全員に見える。チームが知っている数より多いと、隠し持ちがばれる */
function eatInPublic(s: LsState, ti: number, id: CharId, eat: Bag) {
  const p = s.p[id];
  const g = s.teams[ti];
  const over = (['water', 'bread'] as const).filter((it) => eat[it] > p.known[it]);
  eatInto(p, eat);
  if (eat.water + eat.bread > 0) ev(s, ti, { kind: 'ate', who: id, bag: { ...eat } });
  if (over.length) {
    const extra = emptyBag();
    for (const it of over) extra[it] = eat[it] - p.known[it];
    ev(s, ti, { kind: 'ateStash', who: id, bag: extra });
    allTrust(s, g, id, P.trust.lieCaught);
  }
  p.known.water = Math.max(0, Math.min(p.bag.water, p.known.water - eat.water));
  p.known.bread = Math.max(0, Math.min(p.bag.bread, p.known.bread - eat.bread));
}
function eatInto(p: LsPerson, eat: Bag) {
  p.bag.water -= eat.water;
  p.bag.bread -= eat.bread;
  p.g.w = clamp(p.g.w + eat.water * A.value.water);
  p.g.f = clamp(p.g.f + eat.bread * A.value.bread);
}

export function lsSubmit(s: LsState, id: CharId, m: LsMove): void {
  if (!lsValid(s, id, m)) throw new Error(`クラウン・サバイバル: 出せない手 ${id} ${m?.t}`);
  s.seq++;
  if (m.t === 'pulse') return;
  if (m.t === 'form') {
    ccSubmit(s.formation, id, m.move);
    if (s.formation.groups.every((x) => x.length === 3)) startGame(s);
    return;
  }
  const p = s.p[id];
  const g = s.teams[p.team];
  const ti = p.team;
  switch (m.t) {
    case 'plan':
      p.plan = m.dest;
      break;
    case 'ready':
      p.ready = true;
      if (!pendingOf(s).length) resolveMeet(s);
      break;
    case 'unready':
      p.ready = false;
      break;
    case 'enter': {
      // 決まった部屋が使用済み：締め出された（入室の回数は減らない）
      if (p.plan && p.plan !== 'stay' && p.plan !== m.room && g.used[p.plan as LsRoom] && g.used[p.plan as LsRoom] !== id) p.lockedOut = p.plan as LsRoom;
      p.room = m.room;
      if (m.room === 'stay') {
        p.out = true;
      } else {
        g.used[m.room] = id;
        p.got = emptyBag();
        p.inRoom = enterRoom(s, g, m.room);
      }
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'fill': {
      const r = p.inRoom!;
      if (r.tank > 0) { r.tank--; takeInto(p, { ...emptyBag(), water: 1 }); }
      else r.dry = true;
      break;
    }
    case 'search': {
      const sp = p.inRoom!.spots[m.spot];
      sp.done = true;
      // 見つけて取った物だけ（取らなかった物はそこに残って消える）。take が無ければ全部
      const tk = m.take ? { water: Math.min(m.take.water, sp.bag.water), bread: Math.min(m.take.bread, sp.bag.bread), cook: Math.min(m.take.cook, sp.bag.cook) } : sp.bag;
      takeInto(p, tk);
      if (sp.blanket && m.blanket !== false) p.inRoom!.blanket = true;
      break;
    }
    case 'nap': {
      p.inRoom!.napped = true;
      p.g.r = clamp(p.g.r + A.value.rest + (p.inRoom!.blanket ? P.blanket : 0));
      break;
    }
    case 'leave': {
      // 取らずに出た物はその部屋に残って消える
      p.inRoom = null;
      // 小部屋の中は一人。誰にも見られずに口にできる（手に持っている物から先に）
      const fromHand = { ...emptyBag(), water: Math.min(m.eat.water, p.hand.water), bread: Math.min(m.eat.bread, p.hand.bread) };
      p.hand.water -= fromHand.water;
      p.hand.bread -= fromHand.bread;
      p.bag.water += fromHand.water;
      p.bag.bread += fromHand.bread;
      eatInto(p, m.eat);
      p.known.water = Math.min(p.known.water, p.bag.water);
      p.known.bread = Math.min(p.known.bread, p.bag.bread);
      p.out = true;
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'declare':
      p.decl = { ...m.n };
      if (!pendingOf(s).length) resolveDeclare(s);
      break;
    case 'ask':
      p.ask = m.to;
      if (m.to) p.asked = true;
      if (!pendingOf(s).length) resolveTalk(s);
      break;
    case 'answer':
      answerShow(s, id, m.from, m.yes);
      if (!pendingOf(s).length) toGive(s);
      break;
    case 'appeal':
      p.appeal = m.to ? { to: m.to, item: m.item!, reason: m.reason! } : null;
      if (!pendingOf(s).length) toSide(s);
      break;
    case 'side': {
      const x = (g.protests ?? []).find((y) => y.judge === id && y.from === m.from && !y.side)!;
      x.side = m.pick;
      if (!pendingOf(s).length) resolveSide(s);
      break;
    }
    case 'yield': {
      // 重なった相手（同じ部屋の札の人）から少し好感
      const was = p.plan;
      const other = lsAlive(s, g).find((o) => o !== id && s.p[o].plan === was);
      p.plan = m.dest;
      if (was && other) {
        ev(s, ti, { kind: 'yielded', who: id, to: other, room: was });
        lsTrust(s, other, id, P.trust.yield ?? 3);
      }
      break;
    }
    case 'give': {
      const mine = g.table.find((x) => x.from === id)!;
      (g.gives ??= []).push({ from: id, alloc: structuredClone(m.alloc) });
      for (const [to, b] of Object.entries(m.alloc)) {
        const q = s.p[to];
        for (const it of ['water', 'bread'] as const) {
          q.bag[it] += b[it];
          q.known[it] += b[it];
        }
        if (to !== id && b.water + b.bread > 0) {
          ev(s, ti, { kind: 'gave', who: id, to: to as CharId, bag: { ...b } });
          lsTrust(s, to as CharId, id, P.trust.gave);
          s.debts.push({ stage: s.stage, from: id, to: to as CharId, kind: 'gave', n: b.water + b.bread });
        }
      }
      // 弱っているのに何も分けなかった（抗議は分け方の後。12-14）
      for (const o of lsAlive(s, g)) {
        if (o === id) continue;
        const got = m.alloc[o] ? m.alloc[o].water + m.alloc[o].bread : 0;
        const weak = lsDanger(s.p[o].g) !== 'safe';
        if (!got && weak && mine.bag.water + mine.bag.bread >= 2) {
          ev(s, ti, { kind: 'withheld', who: id, to: o });
          lsTrust(s, o, id, P.trust.withheld);
          s.debts.push({ stage: s.stage, from: id, to: o, kind: 'withheld' });
        }
      }
      // 耳打ちの相手：何か回したら守った、回さなかったら破った（相手にだけ分かる）
      for (const x of s.pacts.filter((x) => x.stage === s.stage && (x.kind ?? 'pact') === 'pact' && (x.a === id || x.b === id))) {
        const o = x.a === id ? x.b : x.a;
        if (!s.p[o]?.alive) continue;
        const got = m.alloc[o] ? m.alloc[o].water + m.alloc[o].bread : 0;
        if (got > 0) {
          ev(s, ti, { kind: 'pactKept', who: id, to: o, vis: [id, o] });
          lsTrust(s, o, id, P.trust.pactKept);
          s.debts.push({ stage: s.stage, from: id, to: o, kind: 'pactKept' });
        } else {
          ev(s, ti, { kind: 'pactBroken', who: id, to: o, vis: [id, o] });
          lsTrust(s, o, id, P.trust.pactBroken);
          s.debts.push({ stage: s.stage, from: id, to: o, kind: 'pactBroken' });
        }
      }
      mine.bag = emptyBag();
      p.gave = true;
      if (!pendingOf(s).length) toAppeal(s);
      break;
    }
    case 'eat': {
      // 卓で食べるのは全員に見える。チームが知っている数より多く口にすると、隠し持ちがばれる
      eatInPublic(s, ti, id, m.eat);
      p.ate = { ...m.eat };
      if (!pendingOf(s).length) toNext(s);
      break;
    }
    case 'snack':
      eatInPublic(s, ti, id, m.eat);
      break;
    case 'next':
      if (m.toilet && bagSum(m.toilet) > 0) toiletVisit(s, id, m.toilet);
      p.next = true;
      if (!pendingOf(s).length) endStage(s);
      break;
    case 'chat':
      if (m.toilet) toiletVisit(s, id, m.toilet);
      p.chat = true;
      if (m.to) (s.offers ??= []).push({ from: id, to: m.to, kind: m.kind ?? 'pact' });
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    case 'chatReply': {
      const offers = s.offers ?? [];
      const i = offers.findIndex((o) => o.from === m.from && o.to === id);
      const o = offers.splice(i, 1)[0];
      if (m.yes) lsTalk(s, o.from, id, o.kind);
      else ev(s, ti, { kind: 'talkNo', who: o.from, to: id, kind2: o.kind, vis: [o.from, id] });
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'toilet':
      toiletVisit(s, id, m.eat);
      break;
    case 'cookVote':
      p.cv = m.vote;
      if (!pendingOf(s).length) resolveCook(s);
      break;
    case 'cookReply': {
      p.cookAnswered = true;
      if (m.yes) {
        g.cook = id;
        ev(s, ti, { kind: 'cookBy', who: id, n: g.pot });
      } else {
        ev(s, ti, { kind: 'cookRefused', who: id });
        // 推した人は少しがっかりする（「失敗したら俺のせいになる」は分かるので小さく）
        for (const o of lsAlive(s, g)) if (o !== id && s.p[o].cv === id) lsTrust(s, o, id, P.trust.cookRefuse);
        noCook(s, ti, g);
      }
      g.cookAsk = null;
      if (!pendingOf(s).length) toKitchen(s);
      break;
    }
    case 'cookDo':
      cookDone(s, id, m.sabotage);
      if (!pendingOf(s).length) toMeal(s);
      break;
  }
}

// ---- トイレ（段階②。設計書 3.13：ひとりになれる唯一の場所） ----
/** トイレに入れるか：小部屋を済ませて卓に戻った後・調理を待つ間・次の部屋へ行く前。1ステージ2回まで。口にできるのは水と乾パン */
export function lsCanToilet(s: LsState, id: CharId, eat: Bag): boolean {
  const p = s.p[id];
  if (!p?.alive || p.team < 0 || !okBag(eat) || eat.cook > 0 || eat.water > p.bag.water || eat.bread > p.bag.bread) return false;
  if ((p.wc ?? 0) >= P.wcMax) return false;
  // 12-14：ステージの始め（会議の札を決める前）もトイレだけは行ける
  return (s.phase === 'meet' && !p.ready) || (s.phase === 'rooms' && p.out) || s.phase === 'kitchen' || s.phase === 'next';
}
/** トイレ：入ったことは全員に見える。中で口にした物は見えないが、リュックのしぼみは見える */
function toiletVisit(s: LsState, id: CharId, eat: Bag) {
  const p = s.p[id];
  const before = lsFill(p.bag);
  eatInto(p, eat);
  p.known.water = Math.min(p.known.water, p.bag.water);
  p.known.bread = Math.min(p.known.bread, p.bag.bread);
  p.wc = (p.wc ?? 0) + 1;
  ev(s, p.team, { kind: 'toilet', who: id, n: before - lsFill(p.bag) });
}

// ---- 密談（段階②。設計書 3.7） ----
/** その2人が密談できるか（同じチームの生きている2人、分配の前まで、同じ2人はそのステージ1回。疑うのは3人そろっている時だけ） */
export function lsCanTalk(s: LsState, a: CharId, b: CharId, kind: LsTalkKind = 'pact'): boolean {
  if (!lsCanPact(s, a, b)) return false;
  if (kind === 'suspect') return !!lsThird(s, a, b);
  return true;
}
/** 2人以外の、生きている仲間 */
export function lsThird(s: LsState, a: CharId, b: CharId): CharId | null {
  const g = lsTeamOf(s, a);
  return g ? lsAlive(s, g).find((x) => x !== a && x !== b) ?? null : null;
}
/**
 * 密談が成立した（a が持ちかけ、b が受けた）。中身は2人だけ。
 * 3人目がその場（卓）にいれば、ひそひそ話していたことだけ見える（−2）。仮眠室で休んでいれば、壁ごしに気配だけ（戻ると話が止まる）。
 * ほかの小部屋の中なら気づかない。
 */
export function lsTalk(s: LsState, a: CharId, b: CharId, kind: LsTalkKind = 'pact'): boolean {
  if (!lsCanTalk(s, a, b, kind)) return false;
  const ti = s.p[a].team;
  const third = lsThird(s, a, b);
  s.pacts.push({ stage: s.stage, a, b, kind, ...(kind === 'suspect' && third ? { about: third } : {}) });
  if (kind === 'pact') ev(s, ti, { kind: 'talk', who: a, to: b, kind2: 'pact', vis: [a, b] });
  else if (kind === 'share') {
    ev(s, ti, { kind: 'share', who: a, to: b, bag: { ...s.p[a].bag }, bag2: { ...s.p[b].bag }, vis: [a, b] });
    lsTrust(s, a, b, P.trust.share);
    lsTrust(s, b, a, P.trust.share);
  } else if (kind === 'suspect' && third) {
    ev(s, ti, { kind: 'suspect', who: a, to: b, about: third, vis: [a, b] });
    lsTrust(s, a, third, P.trust.suspect);
    lsTrust(s, b, third, P.trust.suspect);
  }
  if (third) {
    const q = s.p[third];
    const away = s.phase === 'rooms' && q.room && q.room !== 'stay' && !q.out;
    if (!away) {
      // 卓にいる3人目には、内緒話をしているのが見える
      ev(s, ti, { kind: 'whisper', who: a, to: b });
      lsTrust(s, third, a, -2);
      lsTrust(s, third, b, -2);
    } else if (q.room === 'rest' && !(s.events[ti] ?? []).some((e) => e.stage === s.stage && e.kind === 'hush')) {
      // 仮眠室は壁が薄い：話の中身は聞こえないが、戻ると2人の話が止まる
      ev(s, ti, { kind: 'hush', who: a, to: b, vis: [third] });
      lsTrust(s, third, a, P.trust.hush);
      lsTrust(s, third, b, P.trust.hush);
    }
  }
  return true;
}

/** チームがそろったら、仮想空間のステージ1へ */
function startGame(s: LsState) {
  s.teams = s.formation.groups.map((ids) => ({
    ids: [...ids],
    skew: 'water',
    ranges: { water: [0, 0], bread: [0, 0], cook: [0, 0] },
    stock: { water: emptyBag(), food: emptyBag() },
    used: {},
    minPrev: { water: false, bread: false, cook: false },
    table: [],
    pot: 0,
    meal: null,
    box: null,
    boxTo: null,
    honest: true,
  }));
  // 主人公のチームを先頭に（画面の都合。ルールは同じ）
  s.teams.sort((a, b) => Number(b.ids.includes('hero')) - Number(a.ids.includes('hero')));
  s.events = s.teams.map(() => []);
  for (const [i, g] of s.teams.entries()) for (const id of g.ids) s.p[id].team = i;
  s.stage = 1;
  s.acted = [];
  beginStage(s);
}

/** 時間切れの時の手（会議は「残る」、部屋は決まった部屋か残る、申告は本当の数、見せては求めない・見せる、分配は低い人から） */
export function lsDefault(s: LsState, id: CharId): LsMove {
  const p = s.p[id];
  if (s.phase === 'forming') return { t: 'pulse' };
  if (!p?.alive) return { t: 'pulse' };
  const g = s.teams[p.team];
  switch (s.phase) {
    case 'meet':
      return p.plan ? { t: 'ready' } : { t: 'plan', dest: 'stay' };
    case 'rooms': {
      if (!p.room) return { t: 'enter', room: p.plan && p.plan !== 'stay' && !g.used[p.plan as LsRoom] && LS_OPEN.includes(p.plan as LsRoom) ? p.plan : 'stay' };
      if (!p.out) return { t: 'leave', eat: emptyBag() };
      const offer = (s.offers ?? []).find((o) => o.to === id);
      if (offer) return { t: 'chatReply', from: offer.from, yes: false };
      return { t: 'chat', to: null };
    }
    case 'declare':
      return { t: 'declare', n: { ...p.got } };
    case 'talk':
      return { t: 'ask', to: null };
    case 'answer': {
      const from = lsAlive(s, g).find((o) => s.p[o].ask === id);
      return from ? { t: 'answer', from, yes: true } : { t: 'pulse' };
    }
    case 'appeal':
      return { t: 'appeal', to: null };
    case 'side': {
      const x = (g.protests ?? []).find((y) => y.judge === id && !y.side);
      return x ? { t: 'side', from: x.from, pick: 'to' } : { t: 'pulse' };
    }
    case 'give':
      return { t: 'give', alloc: lsFairAlloc(s, id) };
    case 'cook':
      return { t: 'cookVote', vote: 'pass' };
    case 'cookAsk':
      return { t: 'cookReply', yes: false };
    case 'kitchen':
      return { t: 'cookDo', sabotage: false };
    case 'meal':
      return { t: 'eat', eat: lsNeedEat(p.g, p.known, p.room) };
    case 'next':
      return { t: 'next' };
    default:
      return { t: 'pulse' };
  }
}

/** 公平な分け方：1つずつ、そのゲージがいちばん低い人へ */
export function lsFairAlloc(s: LsState, id: CharId): Record<string, Bag> {
  const p = s.p[id];
  const g = s.teams[p.team];
  const mine = g.table.find((x) => x.from === id)?.bag ?? emptyBag();
  const mates = lsAlive(s, g);
  const out: Record<string, Bag> = Object.fromEntries(mates.map((m) => [m, emptyBag()]));
  const proj = Object.fromEntries(mates.map((m) => [m, { ...s.p[m].g }]));
  for (const it of ['water', 'bread'] as const) {
    for (let k = 0; k < mine[it]; k++) {
      const key = it === 'water' ? 'w' : 'f';
      const to = [...mates].sort((a, b) => proj[a][key] - proj[b][key] || s.priority.indexOf(a) - s.priority.indexOf(b))[0];
      out[to][it]++;
      proj[to][key] += it === 'water' ? A.value.water : A.value.bread;
    }
  }
  return out;
}
/** 次の減りで危なくならない分だけ口にする（持っている数まで） */
export function lsNeedEat(g: Gauge, have: Bag, room: LsDest | null, margin = 15): Bag {
  const pr = lsProjected(g, room);
  const out = emptyBag();
  let w = pr.w;
  let f = pr.f;
  while (out.water < have.water && w < margin && g.w + (out.water + 1) * A.value.water <= A.max + A.value.water / 2) {
    out.water++;
    w += A.value.water;
  }
  while (out.bread < have.bread && f < margin && g.f + (out.bread + 1) * A.value.bread <= A.max + A.value.bread / 2) {
    out.bread++;
    f += A.value.bread;
  }
  return out;
}

/** 耳打ちできるか：同じチームの生きている2人、分配の前まで、同じ2人はそのステージ1回 */
export function lsCanPact(s: LsState, a: CharId, b: CharId): boolean {
  const pa = s.p[a], pb = s.p[b];
  if (!pa?.alive || !pb?.alive || a === b || pa.team < 0 || pa.team !== pb.team) return false;
  if (!['meet', 'rooms', 'declare', 'talk', 'answer'].includes(s.phase)) return false;
  if (s.phase === 'rooms' && (!pa.out || !pb.out)) return false;
  return !s.pacts.some((x) => x.stage === s.stage && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
}
/** 耳打ち（手を組む）が成立した。密談の一種（lsTalk） */
export function lsPact(s: LsState, a: CharId, b: CharId) {
  return lsTalk(s, a, b, 'pact');
}

/**
 * 弱った口調の共通の形（設計書 8 章、段階②）。不安＝最初の一文だけ・「！」を落とす。危ない＝途切れる（「……」で始まって終わる、長ければ読点で切る）。
 * 人ごとの #weak・#dying の言い回し（段階④）が入ったら、そちらが先。
 */
export function lsWeakSpeech(text: string, d: 'safe' | 'uneasy' | 'danger'): string {
  if (d === 'safe' || !text) return text;
  const first = (text.match(/^[^。！？!?]*[。！？!?]?/)?.[0] ?? text).trim() || text;
  if (d === 'uneasy') return first.replace(/！/g, '。').replace(/!+/g, '.');
  let core = first.replace(/^[…\.]+/, '').replace(/[。！？!?…、,\.]+$/, '');
  if (core.length > 12) core = core.includes('、') ? core.slice(0, core.indexOf('、')) : core.slice(0, 10);
  return `……${core}……`;
}

// ---- 見え方 ----
const bar = (v: number) => Math.max(0, Math.round(v / 5) * 5);
export function lsView(s: LsState, who: CharId | 'spectator'): LsView {
  const me = who === 'spectator' ? null : who;
  const p = me ? s.p[me] : null;
  const ti = p && p.team >= 0 ? p.team : s.phase === 'forming' ? -1 : 0;
  const g = ti >= 0 ? s.teams[ti] : undefined;
  const reveal = s.phase !== 'meet' && s.phase !== 'rooms' && s.phase !== 'declare';
  const members: LsMemberView[] = (g?.ids ?? []).map((id) => {
    const q = s.p[id];
    const self = id === me;
    return {
      id,
      alive: q.alive,
      died: q.died,
      g: self ? { ...q.g } : { w: bar(q.g.w), f: bar(q.g.f), r: bar(q.g.r) },
      plan: q.plan,
      ready: q.ready,
      // 部屋は卓に戻ってから全員に見える（残った人は扉に入るところを見ている）
      room: self || reveal || (me && s.p[me]?.room === 'stay') ? q.room : null,
      out: q.out,
      lockedOut: self || reveal ? q.lockedOut : null,
      decl: self || reveal ? q.decl : null,
      declared: !!q.decl,
      known: { ...q.known },
      fill: lsFill(q.bag),
      hand: self || q.out ? { ...q.hand } : emptyBag(),
      ask: q.ask,
      appeal: s.phase === 'appeal' && !self ? (q.appeal === undefined ? undefined : q.appeal ? { ...q.appeal } : null) : q.appeal,
      gave: q.gave,
      ate: q.ate,
      next: q.next,
      // 調理の札は締めの後に公開（自分の札は見える）
      cv: self || s.phase !== 'cook' ? q.cv : q.cv === undefined ? undefined : 'pass',
      wc: q.wc ?? 0,
    };
  });
  const td: Record<string, number> = {};
  if (me) for (const [k, v] of Object.entries(s.td)) if (k.startsWith(`${me}>`)) td[k.slice(me.length + 1)] = v;
  return {
    phase: s.phase,
    stage: s.stage,
    t: s.t,
    phaseAt: s.phaseAt,
    me,
    players: [...s.players],
    formation: s.phase === 'forming' ? { groups: s.formation.groups.map((x) => [...x]), invites: [...s.formation.invites], rejected: { ...s.formation.rejected }, social: s.formation.social, players: [...s.formation.players] } : null,
    team: ti,
    members,
    ranges: g ? structuredClone(g.ranges) : null,
    used: g ? (Object.keys(g.used) as LsRoom[]) : [],
    table: g ? structuredClone(g.table) : [],
    pot: g?.pot ?? 0,
    meal: g?.meal ?? null,
    box: g?.box ?? null,
    boxTo: g?.boxTo ?? null,
    bag: p ? { ...p.bag } : null,
    got: p ? { ...p.got } : null,
    inRoom: p?.inRoom && !p.out ? { dry: p.inRoom.dry, napped: p.inRoom.napped, blanket: p.inRoom.blanket, spots: p.inRoom.spots.map((x) => ({ done: x.done, bag: x.done ? { ...x.bag } : null, blanket: x.done && x.blanket })) } : null,
    asksToMe: me && g ? lsAlive(s, g).filter((o) => s.p[o].ask === me && s.phase === 'answer') : [],
    events: ti >= 0 ? (s.events[ti] ?? []).filter((e) => !e.vis || (me && e.vis.includes(me))).map((e) => ({ ...e })) : [],
    td,
    pacts: me ? s.pacts.filter((x) => x.stage === s.stage && (x.kind ?? 'pact') === 'pact' && (x.a === me || x.b === me)).map((x) => (x.a === me ? x.b : x.a)) : [],
    talks: me ? s.pacts.filter((x) => x.stage === s.stage && (x.a === me || x.b === me)).map((x) => ({ with: x.a === me ? x.b : x.a, kind: x.kind ?? 'pact', ...(x.about ? { about: x.about } : {}) })) : [],
    offersToMe: me && s.phase === 'rooms' ? (s.offers ?? []).filter((o) => o.to === me).map((o) => ({ from: o.from, kind: o.kind, ...(o.kind === 'suspect' ? { about: lsThird(s, o.from, me) ?? undefined } : {}) })) : [],
    cook: g?.cook ?? null,
    cookAsk: g?.cookAsk ?? null,
    sneak: !!(g && me && g.cook === me && g.sneak),
    gives: g?.gives ? structuredClone(g.gives) : [],
    protests: g?.protests ? structuredClone(g.protests) : [],
    sidesToMe: me && g && s.phase === 'side' ? (g.protests ?? []).filter((x) => x.judge === me && !x.side).map((x) => ({ ...x })) : [],
    canProtest: me && g && s.phase === 'appeal' ? (g.gives ?? []).flatMap((x) => (['water', 'bread'] as const).filter((it) => lsCanProtest(s, me, x.from, it)).map((item) => ({ to: x.from, item }))) : [],
    others: s.teams.map((x, i) => ({ team: i, alive: lsAlive(s, x).length, ids: [...x.ids] })).filter((x) => x.team !== ti),
    ranking: s.phase === 'done' ? lsRanking(s).flat() : null,
    fell: s.phase === 'done' ? Object.fromEntries(s.players.map((id) => [id, s.p[id].alive ? 0 : s.p[id].died])) : null,
  };
}

/** 順位：ステージ7を抜けた人（ゲージの合計順）→ 倒れたステージが深い順 → 不足が小さい順 → アセンブルパズルの優先順位 */
export function lsRanking(s: LsState): CharId[][] {
  const key = (id: CharId) => {
    const p = s.p[id];
    const depth = p.alive ? LS_STAGES + 1 : p.died;
    const sum = p.alive ? p.g.w + p.g.f + p.g.r : -p.deficit;
    return [depth, sum, -s.priority.indexOf(id)];
  };
  return [...s.players]
    .sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return kb[0] - ka[0] || kb[1] - ka[1] || kb[2] - ka[2];
    })
    .map((x) => [x]);
}
/** 生き延びたステージ数（0〜7） */
export const lsDepth = (s: LsState, id: CharId) => (s.p[id].alive && s.phase === 'done' ? LS_STAGES : s.p[id].alive ? s.stage - 1 : s.p[id].died - 1);

export function lsTick(s: LsState, dt: number) {
  s.t += Math.max(0, dt);
  if (s.phase === 'forming' && s.formation.phase === 'forming') {
    ccTick(s.formation, dt);
    if (s.t >= lsFormingMs()) lsFormFill(s);
  }
}

/** チーム結成の持ち時間（2026-12-13 本人「時間が無限で終わらない」→ 仮 90 秒。data/ls.json provisional.ms.forming） */
export const lsFormingMs = () => (P.ms as Record<string, number>).forming ?? 90000;

/** 結成の時間切れ：組めた3人はそのまま、2人組には1人を足し、残りは3人ずつ（並びは今の順）。そのまま試合を始める */
export function lsFormFill(s: LsState) {
  if (s.phase !== 'forming') return;
  const full = s.formation.groups.filter((g) => g.length >= 3).map((g) => [...g]);
  const pairs = s.formation.groups.filter((g) => g.length === 2).map((g) => [...g]);
  const singles = s.formation.groups.filter((g) => g.length === 1).map((g) => g[0]);
  while (pairs.length) {
    if (!singles.length) singles.push(...pairs.pop()!);
    else full.push([...pairs.shift()!, singles.shift()!]);
  }
  while (singles.length >= 3) full.push(singles.splice(0, 3));
  if (singles.length || full.length * 3 !== s.players.length) return; // 9人でなければ動かさない（起きない）
  s.formation.groups = full;
  s.formation.invites = [];
  startGame(s);
}

/** 締切：今の場面でまだ決めていない人に、時間切れの手を出す（次の場面には進めるだけで、手は出さない） */
export function lsTimeout(s: LsState) {
  const ph = s.phase;
  const st = s.stage;
  for (let guard = 0; guard < 60; guard++) {
    if (s.phase !== ph || s.stage !== st || s.phase === 'done' || s.phase === 'forming') return;
    const pend = pendingOf(s);
    if (!pend.length) return;
    const id = pend[0];
    const m = lsDefault(s, id);
    if (!lsValid(s, id, m)) return;
    lsSubmit(s, id, m);
  }
}

/** 場面ごとの持ち時間（会場の時間で使う。自動対戦では使わない） */
export function lsPhaseMs(s: LsState): number {
  const ms = P.ms as Record<string, number>;
  if (s.phase === 'rooms') {
    const g = s.teams[0];
    return lsAlive(s, g).some((id) => s.p[id].plan === 'rest') ? ms.rest : ms.rooms;
  }
  return ms[s.phase] ?? 0;
}

export const LS: MatchEngine<LsState, LsMove, LsView> = {
  id: 'ls',
  name: LS_NAME,
  kind: 'main',
  minPlayers: 9,
  maxPlayers: 9,
  summary: '3人で物資を分け合い、仮想空間の奥へ進む。何ステージ目まで生き残ったかで順位が決まる。',
  rules: [
    '9人が3人×3チームに分かれ、仮想空間の部屋を奥へ進みます（全7ステージ）。水分・満腹度・休養度のどれかが0になると、その場で倒れます。順位は何ステージ目まで生き残ったか。同じステージで倒れた人は、不足が大きい人ほど先に倒れた扱いです。',
    '毎ステージ、卓で行き先を決めてから小部屋へ。給水所＝水、食糧庫＝乾パンと調理する物、仮眠室＝休養、残る＝体力を温存（休養の減りが半分）。小部屋は1人1ステージ1回、1つの部屋も1ステージ1人まで。会議の決定に背いて別の部屋へ行くこともできます。',
    '部屋の物は全部自分のリュックへ。卓に戻ったら、手に入れた物と数を3人一斉に申告します。嘘をついてもかまいませんが、扉の前の幅の外の数はすぐばれ、申告した数は必ず卓に出します。部屋の中では誰にも見られずに口にできます。',
    '疑った相手には「見せて」を1ステージ1回。見せた中身は必ず本当、相手は断れます。卓に出た水と乾パンは出した人が分け、ほかの人は理由をつけて訴えられます。',
    '調理する物は鍋へ入り、担当がキッチンで作って全員で等分します。担当は立候補か推薦（推薦は断れる）。失敗すると少ししか増えません。わざと失敗すると、担当だけがこっそり1人分つまみ食いできます（失敗はわざとでも同じに見えます）。誰も作らなければ鍋は次のステージへ持ち越し。',
    '卓に戻った後、仲間と密談できます（手を組む・本当の量を教え合う・3人目を疑う）。3人目が卓にいれば、ひそひそ話していたことだけ見えます。トイレはひとりになれる唯一の場所。入ったことは全員に見えますが、中で口にした物は見えません。',
    'チームの全員が会議どおりの部屋に入り、申告も本当だったら、次のステージに水1本の補給箱が届きます。誰か1人でも背いた・隠した時は空の箱です（誰のせいかは分かりません）。',
  ],
  init(players, r, opts) {
    if (players.length !== 9) throw new Error('クラウン・サバイバルは9人専用です');
    const f = CC.init(players, r, opts);
    return {
      version: 1,
      phase: 'forming',
      stage: 0,
      players: [...players],
      priority: [...f.priority],
      standing: (opts?.standing as CharId[] | undefined) ?? [],
      formation: f,
      seed: { s: r.int(1, 0xffffffff) },
      t: 0,
      phaseAt: 0,
      live: false,
      acted: [],
      seq: 0,
      teams: [],
      p: Object.fromEntries(
        players.map((id) => [
          id,
          {
            team: -1, alive: true, died: 0, deficit: 0,
            g: { w: A.start, f: A.start, r: A.start },
            bag: emptyBag(), known: emptyBag(),
            plan: null, ready: false, room: null, out: false, got: emptyBag(), hand: emptyBag(), lockedOut: null,
            decl: null, ask: undefined, asked: false, appeal: undefined, gave: false, ate: null, next: false,
          } satisfies LsPerson,
        ]),
      ),
      events: [],
      td: {},
      debts: [],
      pacts: [],
    };
  },
  pending: (s) => pendingOf(s),
  stage: (s) => ({ label: s.phase === 'forming' ? 'チーム結成' : `ステージ ${s.stage}`, time: 3_600_000, hall: s.phase !== 'done' }),
  validate: lsValid,
  defaultMove: (s, p) => lsDefault(s, p),
  submit(s, id, m) {
    if (s.phase === 'forming') {
      lsSubmit(s, id, m);
      if (!s.live && s.phase === 'forming') {
        if (!s.acted.includes(id)) s.acted.push(id);
        if (s.players.every((x) => s.acted.includes(x))) {
          s.acted = [];
          lsTick(s, 500);
        }
      }
      return;
    }
    lsSubmit(s, id, m);
  },
  view: lsView,
  ai: (v, ctx) => lsAi(v, ctx),
  settle(game, s) {
    if (!s.standing.length) {
      const last = [...game.history].reverse().find((x) => x.mainRanking?.length);
      if (last) s.standing = last.mainRanking.filter((x) => s.players.includes(x));
    }
  },
  done: (s) => s.phase === 'done',
  scores: (s) => Object.fromEntries(s.players.map((id) => [id, lsDepth(s, id)])),
  ranking: lsRanking,
  live: (s) => {
    s.live = true;
  },
  held: (s) => s.live,
  unhold: () => {},
  timeUp: () => {},
  waiting: () => [],
  open: (s) => s.phase !== 'done',
};
