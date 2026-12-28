import type { CharId } from '../data/characters';
import type { Difficulty } from '../data/config';
import type { RngState } from './rng';

export type Dir = 'down' | 'up' | 'left' | 'right';

export type Phase =
  | 'prologue'
  | 'morning'
  | 'gather'
  | 'rules'
  | 'strategy'
  | 'main'
  | 'reward'
  | 'house'
  | 'gatherPrison'
  | 'prison'
  /** 生活棟側の 18:00〜19:00（奈落マッチの間も自由時間。リビングのモニターで速報を見られる） */
  | 'watch'
  | 'elimination'
  | 'night'
  | 'curfew'
  | 'final'
  | 'ending';

export type House = 'living' | 'prison';

/** A→B の関係（方向付き、内部値は非公開） */
export interface Relation {
  like: number; // -100..100
  trust: number; // 0..100
  wary: number; // 0..100
  debt: number; // 恩義 0..100
  hostility: number; // 0..100
  threat: number; // 0..100
}

export interface Known {
  conf: number; // 0..1 確度
  from: CharId | 'self' | 'public';
  day: number;
}

export interface Pos {
  room: string;
  x: number;
  y: number;
  dir: Dir;
}

export type NpcGoalKind = 'wander' | 'goto' | 'talk' | 'explore' | 'rest' | 'shop' | 'approachHero' | 'follow' | 'idle';

export interface NpcGoal {
  kind: NpcGoalKind;
  room?: string;
  target?: CharId;
  spot?: { x: number; y: number };
  until: number; // simTime
  note?: string;
  /** 向かっている席、座っている席の id（world/seats.ts）。'-' は「席を使わない」と決めた印 */
  seat?: string;
  /** 席へ歩き直した回数 */
  tries?: number;
  /** 目当ての部屋に着いたあと、入口から部屋の中の目当ての地点（spot）まで歩き終えた印 */
  inside?: boolean;
  /** 目当ての部屋に入った時刻（simTime）。人にふさがれて席や地点へ着けない時、待つのをやめる目安 */
  since?: number;
}

export interface Actor {
  /** 移動の入力に近い 4 方向（向き。主人公のみ、毎フレーム設定。保存しても読み込み直後に上書きされる） */
  intent?: Dir;
  /** 押している移動の入力（スティックかキーボード、斜めを含む。主人公のみ、毎フレーム設定。保存しても読み込み直後に上書きされる） */
  intentV?: { x: number; y: number };
  id: CharId;
  alive: boolean;
  eliminatedDay?: number;
  pieces: number;
  silver: number;
  house: House | null;
  pos: Pos;
  /** 経路（同じ部屋内のタイル列） */
  path: { x: number; y: number }[];
  /** 部屋をまたぐ経路（部屋IDの列） */
  route: string[];
  moving: boolean;
  /** 前のマスを人にふさがれ始めた時刻（行き詰まりの解消用。歩けたら消す） */
  blockedAt?: number;
  /** 移動中の1歩（次のタイルと進捗 0..1） */
  step?: { x: number; y: number; p: number };
  rel: Partial<Record<CharId, Relation>>;
  knows: Record<string, Known>;
  items: Record<string, number>;
  goal?: NpcGoal;
  nextThink: number;
  talkCd: Partial<Record<CharId, number>>;
  /** 調べた地点（探索の重複防止） */
  searched: string[];
  /** 表示用の吹き出し */
  /** 頭の上の吹き出し。from があれば、その時刻（simTime）から出す（会話の返事を少し遅らせる時） */
  bubble?: { text: string; until: number; from?: number; /** 閉まった個室の中からの声（扉の上に出す。world/toilet.ts） */ door?: boolean };
  busyUntil?: number;
  /** NPC どうしの出来事（話し込み・困りごと・沈んでいる人。app/lifeScenes.ts）でその部屋に留められている時刻まで。
   *  この間はほかの出来事（トイレの「出られない」など）に呼ばない（world/presence.ts の engaged） */
  sceneUntil?: number;
  /** 主人公が近づいてきたので立ち止まって待つ時刻まで（NPC のみ） */
  waitUntil?: number;
  /** 次に立ち止まって待てる時刻（待ち続けないための間隔） */
  waitCd?: number;
  /** 雑談で話しかけに来て、主人公が立ち止まるのを待ち始めた時刻（core/approachChat.ts） */
  chatWait?: number;
  /** 座っている席（建物改修の家具。world/furniture.ts の席。座っている間は pos がその席の立つ位置のマス） */
  seat?: { room: string; id: string };
}

export type DealKind =
  | 'info_sell' // 情報販売
  | 'info_swap' // 情報交換
  | 'alliance' // 同盟
  | 'nonaggression' // 不可侵
  | 'plan' // 作戦提示（競技内の具体的行動）
  | 'poach' // 引抜き
  | 'loan' // 貸借
  | 'gift' // 贈与
  | 'pledge'; // 緩い約束「次は協力しよう」（生活中。支払いも行動の条件もない。破っても約束破りにならない）

export type DealStatus = 'active' | 'fulfilled' | 'broken' | 'refused' | 'expired' | 'cancelled' | 'overdue';

export interface PlanTerm {
  /** 競技ID */
  match: string;
  /** 競技固有の行動コード（例: m01 の "attack:t3"） */
  code: string;
  label: string;
  /** 対象ラウンド（指定なしは試合全体） */
  round?: number;
}

export interface Deal {
  id: string;
  day: number;
  from: CharId;
  to: CharId;
  kind: DealKind;
  /** 合意時に from→to へ移動する数（負なら to→from） */
  payNow: number;
  /** 条件成立後に from→to へ支払う約束 */
  payOnSuccess: number;
  plan?: PlanTerm;
  /** plan を実行する側 */
  performer?: CharId;
  /** 見返りとして相手側が実行する作戦 */
  planBack?: PlanTerm;
  infoId?: string;
  infoBackId?: string;
  target?: CharId; // 引抜き・告発の対象
  /** 期限（この日のこのフェーズ終了まで） */
  untilDay: number;
  status: DealStatus;
  witnesses: CharId[];
  createdAt: number;
  note?: string;
  paidLater?: boolean;
  /** 延滞で信用を下げた（1 回だけ。core/bonds.ts） */
  penalized?: boolean;
  /** 緩い約束を使い始める日（結果発表の後に結んだ約束は、その日の奈落マッチでは使い終えない。core/aftermath.ts） */
  startsDay?: number;
  /** 約束が終わった理由（相手の脱落など。手帳に出す） */
  endReason?: string;
}

export interface Info {
  id: string;
  kind: 'rumor' | 'fact' | 'clue' | 'result' | 'deal' | 'betrayal' | 'profile';
  text: string;
  /** 内部のみ：真偽 */
  truth: boolean;
  about: CharId[];
  day: number;
  source: CharId | 'public' | 'host' | 'world';
  /** 情報の価値（売買の基準） */
  value: number;
  tags: string[];
  data?: Record<string, unknown>;
}

/** 情報を誰が誰に話したか（core/ripple.ts）。i＝情報、f＝話した人、to＝聞いた人、d＝日。paid＝メダルで売った、only＝「あなたにだけ」と約束した、secret＝内緒の話として打ち明けた */
export interface RippleTell { i: string; f: CharId; to: CharId; d: number; paid?: true; only?: true; secret?: true }
/** 主人公に戻ってくる場面（core/ripple.ts）。k の種類ごとに 1 人 1 回 */
export interface RippleDue { k: 'resale' | 'blab' | 'leak' | 'owner' | 'switch'; npc: CharId; d: number; info?: string; other?: CharId; only?: true; drift?: true }
export interface RippleState { tells: RippleTell[]; due: RippleDue[]; done: string[] }

export interface Fact {
  t: number;
  day: number;
  phase: Phase;
  type: string;
  actors: CharId[];
  text: string;
  data?: Record<string, unknown>;
}

export interface DayRecord {
  day: number;
  main: string;
  mainRanking: CharId[];
  mainScores: Partial<Record<CharId, number>>;
  prisonGame: string | null;
  prisonRanking: CharId[];
  prisonScores: Partial<Record<CharId, number>>;
  eliminated: CharId[];
  rewards: Partial<Record<CharId, number>>;
  /** 救いの鍵の結果（v11） */
  rescue?: import('./rescue').RescueState;
  /** その日の救いの鍵・逆転の鍵の使用 */
  rescueDay?: import('./rescue').RescueDay;
}

export interface MatchSlot {
  id: string;
  day: number;
  kind: 'main' | 'prison' | 'hidden' | 'sub' | 'final' | 'tiebreak' | 'free';
  players: CharId[];
  state: unknown;
  /** 競技内の残り時間（交渉など） */
  stageLeft: number;
  practice?: boolean;
  /** 主人公が途中でやめた（卓の遊び・練習卓だけ。ui/matchui.ts の「やめる」。2026-12-06 本人の実機） */
  quit?: boolean;
}

export interface GameState {
  version: number;
  seed: number;
  /** 今回の参加者（主人公以外の 11 人。ゲームを始めた時に候補から抽選。古いセーブには無い） */
  cast?: import('../data/characters').NpcId[];
  rng: RngState;
  difficulty: Difficulty;
  hero: { gender: 'm' | 'f'; name: string };
  day: number;
  phase: Phase;
  phaseLeft: number;
  simTime: number;
  actors: Record<CharId, Actor>;
  deals: Deal[];
  infos: Record<string, Info>;
  facts: Fact[];
  flags: Record<string, number | boolean | string>;
  /** 既読イベント */
  seen: string[];
  /** 取得済み報酬（二重取り防止） */
  claimed: string[];
  /** 競技の窓口（受付）でこの試合に使ったメダル（記録だけ。1 試合の上限は 2026-12-15 に廃止。core/desk.ts） */
  deskSpent?: { key: string; by: Partial<Record<CharId, number>> };
  history: DayRecord[];
  match: MatchSlot | null;
  /** 生活棟のモニターの奈落マッチ速報（18:00〜19:00。core/broadcast.ts）。19:00 の発表で消える。古いセーブには無い */
  broadcast?: import('./broadcast').Broadcast;
  /** 競技会場への集合移動（集合案内から会場に着くまで。core/gather.ts） */
  gather?: import('./gather').GatherState;
  /** 逆転の鍵（1 大会に 1 本、主人公だけ。core/reversal.ts） */
  reversal?: import('./reversal').ReversalKey;
  /** 救いの鍵（全員分の記録。古いセーブには無く、core/rescue.ts medals() が作り直す） */
  medals?: import('./rescue').Medal[];
  /** 当日のメイン結果（棟分けまで） */
  today: { /** その日最後に出した順位で、同点の決定戦をした人の組（core/runner.ts resolveTies） */ broke?: CharId[][]; mainRanking?: CharId[]; mainScores?: Partial<Record<CharId, number>>; prisonRanking?: CharId[]; prisonScores?: Partial<Record<CharId, number>>; teams?: Record<string, CharId[]>; rescue?: import('./rescue').RescueState; rescueDay?: import('./rescue').RescueDay; rescuePromises?: import('./rescue').RescuePromise[]; /** 途中の決定戦（core/runner.ts の resolveTies。順位が決まったら消す） */ ties?: Record<string, MatchSlot> };
  counter: number;
  /** 台詞の使用履歴（直近を避ける） */
  lineHist: Record<string, string[]>;
  /** 関係変動の適用済みイベントID（二重適用防止） */
  relEvents: string[];
  ending?: string;
  /** 掲示板 */
  board: { day: number; text: string }[];
  /** トイレの個室の利用（world/toilet.ts。鍵は 部屋:個室）と、NPC のトイレの用事の段階。古いセーブには無い */
  toilets?: Record<string, import('../world/toilet').CubicleUse>;
  toiletVisits?: Partial<Record<CharId, import('../world/toilet').ToiletVisit>>;
  /** 個室の部屋が空くのを手前の前室で待っている人（world/toilet.ts の tickLines。2026-12-19）。古いセーブには無い */
  washLines?: Partial<Record<CharId, import('../world/toilet').WashLine>>;
  /** 生活パートのイベント（冷蔵庫・差し入れ・夜の訪問・ハプニング。core/life.ts）。古いセーブには無い */
  life?: import('./life').LifeState;
  /** プレイヤー向けの通知ログ */
  log: { t: number; day: number; text: string; kind?: string }[];
  /** 席の予約（world/seats.ts。鍵は seatKey(部屋, 席)、値は取っている人）。古いセーブには無い */
  seatsTaken?: Record<string, CharId>;
  /** 受付室の待機枠と受付中の人（world/reception.ts） */
  reception?: import('../world/reception').ReceptionState;
  /** ゲームホールの鉄格子の門の状態（world/hallgate.ts）。t は動き始めた時刻（simTime） */
  hallGate?: { mode: 'open' | 'closed' | 'opening' | 'closing'; t: number };
  /** 書斎の隠し本棚の状態（world/studyshelf.ts）。want は主人公が金具を押して書斎にいる間 */
  studyShelf?: { mode: 'open' | 'closed' | 'opening' | 'closing'; t: number; want: boolean };
  /** 大会の競技の割り当て（core/lineup.ts。大会の始めに決める）。古いセーブには無い（日程表のまま） */
  lineup?: import('./lineup').Lineup;
  /** 競技の作戦時間（ルール説明の後、開始前の相談。core/strategy.ts）。古いセーブには無い */
  strategy?: import('./strategy').StrategyState;
  /** 自分の成績の記録（core/selfrecord.ts。表示だけに使う）。古いセーブには無い */
  selfRecord?: { nego: import('./selfrecord').NegoRecord };
  /** 奈落棟の房の割り当て（world/cells.ts。人物 → cellKey(部屋, 房)）。古いセーブには無い */
  cells?: Partial<Record<CharId, string>>;
  /** 個室の割り当て（world/rooms.ts。人物 → 寝起きする部屋）。古いセーブには無い */
  rooms?: Partial<Record<CharId, string>>;
  /** DAY1 試作：アセンブルパズル（core/day1proto.ts）。古いセーブ・試作の外には無い */
  assembly?: { slot: MatchSlot; done: boolean };
  /** 大会中の同点時の優先順位（アセンブルパズルの最終順位、上位から）。古いセーブ・試作の外には無い */
  tiePriority?: CharId[];
  /** 生活中の同盟・計略の依頼・通知（core/bonds.ts）。古いセーブには無い（空で始める） */
  alliances?: import('./bonds').LifeAlliance[];
  requests?: import('./bonds').LifeRequest[];
  notices?: import('./bonds').Notice[];
  /** 主人公との友好度（NPC ごと、0〜100。core/friendship.ts）。古いセーブには無い（読み込み時に今までの関係から作る） */
  friend?: Partial<Record<import('../data/characters').NpcId, number>>;
  /** 奈落棟の団結と生活棟への対抗心（core/wing.ts。画面には出さない）。古いセーブには無い */
  wing?: import('./wing').WingState;
  /** 主人公と真同盟を結んだ人（core/friendship.ts）。古いセーブには無い */
  trueAllies?: import('../data/characters').NpcId[];
  /** 情報の波紋（誰が誰に話したか・あとで戻ってくる場面。core/ripple.ts）。古いセーブには無い */
  ripple?: RippleState;
  /** 友好度が 100 で止まった後にたまる、画面に出さない分（core/friendship.ts bondDepth） */
  friendOver?: Partial<Record<import('../data/characters').NpcId, number>>;
  /** 個室の会話の話題（core/topics.ts） */
  topics?: import('./topics').TopicState;
  /** 揉め事と良い出来事（core/drama.ts）。古いセーブには無い */
  drama?: import('./drama').DramaState;
  /** 出来事の後、最初に話しかけた時の一言（core/afterline.ts）。古いセーブには無い */
  afterLines?: Partial<Record<import('../data/characters').NpcId, import('./afterline').AfterLine>>;
  /** NPC が開く集会（core/gathering.ts）。古いセーブには無い */
  gathering?: import('./gathering').GatherState;
  /** 恋人（core/lover.ts）。古いセーブには無い */
  lover?: import('./lover').LoverState;
  /** 表の付き合い・二股・一途（core/dating.ts）。古いセーブには無い */
  dating?: import('./dating').DatingState;
  /** 夜の抜け出しの途中（core/sneak.ts。その晩だけ） */
  sneak?: import('./sneak').SneakState;
  /** 主人公への尊敬（NPC ごと、0〜100。core/friendship.ts）。古いセーブには無い（始まりの値で読む） */
  respect?: Partial<Record<import('../data/characters').NpcId, number>>;
}
