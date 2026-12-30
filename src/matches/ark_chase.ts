/**
 * PANDEMIC ARK 新（追いかけっこ版、2026-12-12 本人の作り直し案 → 設計書「PANDEMIC ARK 追いかけっこ版 設計書」）。
 * 会議・投票・物資集めは無い。探索 3 分 × 3 ラウンド（間 10 秒）を 2 ゲーム（2026-12-22 本人。ゲームごとに役職を引き直し、全員復活。点は 2 ゲームの合計）。
 * 7 つの部屋に仕掛けが 1 つずつ（2026-12-23 本人）、近くの人に「〇〇、怪しいかも」と知らせる、黒の「狙う」合図も本体に持つ。
 * 黒＝感染者（その場で感染させる）・協力者（部屋をロック）。白＝医師（他人にワクチン）・市民。
 * 白は時間いっぱい生き延びれば勝ち。黒は白を全員感染させたら即勝ち、時間切れで 1 人でも白が残れば白の勝ち（2026-12-24、数は blackWinAt）。
 * 今の本番の ARK（ark_deduction.ts）とは別の状態（protocol 3）。12-13 から DAY2 の本編（新しい試合の既定）。会議ありの v2 は開発メニューの「PANDEMIC ARK 旧」と古いセーブだけ。
 * 地図・視界・隠れ場所・秘密通路は今の ARK（ark_deduction_layout.ts）をそのまま使う。
 */
import type { CharId, NpcId } from "../data/characters";
import { NPC_BY_ID } from "../data/characters";
import { Rng, type RngState } from "../core/rng";
import { deskPay } from "../core/desk";
import type { MatchEngine } from "./types";
import type { Difficulty } from "../data/config";
import { ARK_LEVEL } from "../data/difficulty";
import {
  ARK2_AREAS,
  ARK2_HIDES,
  ARK2_PASSAGES,
  ARK2_ROOM_BOUNDARIES,
  ARK2_CORRIDOR_ROUTES,
  ARK2_SIZE,
  ark2PassagePath,
  ark2Area,
  ark2AreaDef,
  ark2Floor,
  ark2InPolygon,
  ark2Sight,
  ark2ArtStep,
  type Ark2Area,
  type Ark2Point,
} from "./ark_deduction_layout";
import type { Ark2StampKind } from "./ark_deduction";

export const ARKC_RULES = {
  /** 1 ラウンドの長さ（長さを変える時はここだけ） */
  explore: 180000,
  break: 10000,
  rounds: 3,
  /** 1 試合のゲーム数（2026-12-22 本人「3分×3ラウンドを2ゲーム」） */
  games: 2,
  /**
   * 感染者のクールダウン（各ラウンドの最初は firstCd）。設計書の推奨は 30 秒・20 秒・届く距離 1.8 だったが、
   * 自動対戦で黒の勝ちが 98% になったので、試作は 40 秒・30 秒・1.5（隣のマスと斜め）にした（2026-12-12、tests/ark_chase.test.ts）
   */
  killCd: 40000,
  firstCd: 30000,
  reach: 1.5,
  sight: 9,
  /** 歩く速さ（全員同じ。主人公だけ速いと追いかけっこにならない） */
  speed: 3.6,
  lockHold: 3000,
  lockMax: 45000,
  lockCd: 40000,
  lockFirst: 15000,
  /** 感染者の近くでは協力者のロックの待ち時間が 3 倍の速さで回る（誰が感染者かの手がかり。これだけでは正体は伝わらない） */
  lockNearRate: 3,
  nearKiller: 9,
  /**
   * 協力者の「支援」（2026-12-24 本人「誤爆あり。感染のクールタイムを下げると、協力者と分かる」。数と、白に使うとばれる事は仮の決め）：
   * そばの 1 人に使う。相手が感染者なら感染の待ち時間が縮み、互いの正体が分かる。白なら、自分が協力者だとその人に知られる
   */
  supportReach: 1.8,
  supportCut: 20000,
  supportCd: 60000,
  doorReach: 2.4,
  unlockHold: 3000,
  unlockWait: 15000,
  shieldTime: 30000,
  shieldCd: 35000,
  shieldReach: 3,
  hideMax: 15000,
  hideCd: 20000,
  inspect: 2000,
  stun: 1000,
  pounceAfter: 3000,
  rustle: 3,
  passageCd: 15000,
  bellHold: 2000,
  bellShow: 5000,
  reportRange: 4,
  cheerMul: 1.2,
  cheerTime: 4000,
  cheerCd: 30000,
  cheerBlock: 10000,
  cheerMax: 2,
  scream: 25,
  footsteps: 12,
  /**
   * 時間切れで白の生存がこの人数以下なら黒の勝ち（設計書の推奨は 2 人、試作は 1 人）。
   * 12-24 に 0 人（1 人でも生き残れば白の勝ち）へ：封鎖された部屋に白が閉じ込められて助かっていた不具合と、NPC が立ち止まる件を直したら、1 人のままでは黒の勝ちが 7 割前後になった
   */
  blackWinAt: 0,
  /** 封鎖する部屋の数（ラウンド 2・3 の始めに 1 部屋ずつ） */
  seals: 2,
  /** 携帯ライトで広がる見える範囲（マス。9 → 11。2026-12-15） */
  lightBonus: 2,
  /** 携帯ライトの値段（メダル） */
  lightCost: 1,
  // ---- 部屋の仕掛け（2026-12-23 本人の表。秒数は自動対戦で合わせた値）
  /** 1 人で使う仕掛けの操作 */
  gadgetHold: 2500,
  gadgetReach: 1.8,
  /** 医務室の消毒装置：2 人で 3 秒 → この部屋で感染が起きない */
  cleanHold: 3000,
  cleanWait: 15000,
  clean: 20000,
  cleanReach: 2.6,
  radar: 5000,
  /** 試作抗体ワクチン：作った瞬間から */
  immune: 20000,
  mist: 15000,
  mistSight: 3,
  gather: 15000,
  /** にせの悲鳴は操作の 10 秒後に、選んだ部屋から */
  screamDelay: 10000,
  dark: 15000,
  /** 停電中の白の見える範囲（携帯ライトがあれば +2） */
  darkSight: 5,
  // ---- 近くの人に知らせる・狙う
  tellRange: 4,
  tellCd: 10000,
  aim: 20000,
  aimCd: 6000,
} as const;
/** 会場の時計の総量（全ゲームのラウンド＋間＋入場のゆとり） */
export const ARKC_TOTAL = ARKC_RULES.games * ARKC_RULES.rounds * (ARKC_RULES.explore + ARKC_RULES.break) + 90000;

/** 部屋の仕掛け（emp＝電磁波は bellRound／bellUntil に状態を持つ。前の名前は「鐘」） */
export type ArkcGadget = "radar" | "lab" | "crystal" | "disinfect" | "mist" | "cast" | "emp" | "blackout";
export type ArkcGadgetDef = { kind: ArkcGadget; room: Ark2Area; pos: Ark2Point; name: string; use: "all" | "white" | "black" };
/** pos は操作する所（装置の手前のマス）。隠れ場所・家具・出入口と重ならない所に置く */
export const ARKC_GADGETS: ArkcGadgetDef[] = [
  { kind: "radar", room: "storage", pos: { x: 62, y: 63 }, name: "レーダー", use: "all" },
  { kind: "lab", room: "lab", pos: { x: 70, y: 95 }, name: "調合台", use: "all" },
  { kind: "crystal", room: "library", pos: { x: 70, y: 31 }, name: "占いの水晶", use: "all" },
  { kind: "disinfect", room: "medical", pos: { x: 12, y: 54 }, name: "消毒装置", use: "all" },
  { kind: "mist", room: "garden", pos: { x: 31, y: 111 }, name: "散水", use: "all" },
  { kind: "cast", room: "lounge", pos: { x: 17, y: 27 }, name: "放送", use: "all" },
  { kind: "emp", room: "power", pos: { x: 58, y: 113 }, name: "電磁波", use: "white" },
  { kind: "blackout", room: "power", pos: { x: 73, y: 112 }, name: "配電盤", use: "black" },
];
export const arkcGadget = (kind: ArkcGadget) => ARKC_GADGETS.find((g) => g.kind === kind)!;

export type ArkcRole = "killer" | "accomplice" | "knight" | "citizen";
export const ARKC_ROLES: ArkcRole[] = ["killer", "accomplice", "knight", "citizen"];
export const ARKC_ROLE: Record<ArkcRole, { name: string; en: string; color: string; art: string; goal: string; ability: string }> = {
  killer: {
    name: "感染者",
    en: "INFECTED",
    color: "#e05a5a",
    art: "infected",
    goal: "時間内に白を全員感染させれば勝ち。",
    ability: "隣の人をその場で感染させる（間隔40秒）。味方の協力者にも当たるので注意。「支援」してくれた人が協力者。秘密通路とロック中の部屋を通れる。",
  },
  accomplice: {
    name: "協力者",
    en: "ACCOMPLICE",
    color: "#c48ae0",
    art: "insider",
    goal: "ロックと支援で、感染者を助ける。",
    ability: "部屋をロック（3秒・間隔40秒）。感染者のそばで「支援」すると、感染の待ち時間を20秒縮め、互いの正体が分かる。伝えるまでは誤って感染させられることも。",
  },
  knight: {
    name: "医師",
    en: "DOCTOR",
    color: "#7fb4f0",
    art: "inspector",
    goal: "仲間を守り、時間いっぱい生き延びる。",
    ability: "ほかの1人にワクチン（30秒・間隔35秒、自分には不可）。ワクチンは感染を1回防ぎ、襲った感染者が守られた人に分かる。",
  },
  citizen: {
    name: "市民",
    en: "CITIZEN",
    color: "#7fc5ba",
    art: "citizen",
    goal: "時間いっぱい生き延びる。",
    ability: "逃げる・隠れる・2人でロックを解除・部屋の仕掛けを使う。動力室の電磁波は白だけが使える。",
  },
};
export const arkcBlack = (role: ArkcRole) => role === "killer" || role === "accomplice";

/** interval＝ゲームの結果発表と、次のゲームの役職決め（会場の時計は止まる） */
export type ArkcPhase = "entry" | "explore" | "break" | "interval" | "done";
export type ArkcDoor = { id: number; room: Ark2Area; center: Ark2Point; inside: Ark2Point; outside: Ark2Point; lamp: { x: number; y: number; vertical: boolean }; edge: { x1: number; y1: number; x2: number; y2: number } };
export type ArkcHide = { pos: Ark2Point; label: string };
export type ArkcEventKind = "lock" | "unlock" | "lockEnd" | "body" | "bell" | "seal" | "sealNext" | "reveal" | "shieldBreak" | "blackout" | "gather";
export type ArkcEvent = { id: number; round: number; at: number; kind: ArkcEventKind; room?: Ark2Area; by?: CharId[]; victim?: CharId; area?: Ark2Area; pos?: Ark2Point };
/** 真相の発表に使う記録（試合中は誰にも見せない） */
export type ArkcLog = { at: number; round: number; kind: "infect" | "save" | "lock" | "unlock" | "bell" | "cheer" | "know" | "gadget" | "tell" | "support"; by: CharId; target?: CharId; area?: Ark2Area; pos?: Ark2Point; gadget?: ArkcGadget; trick?: boolean;
  /** にせの悲鳴：実際に鳴ったか（鳴る前にラウンドが終わると鳴らない） */
  played?: boolean };
export type ArkcBody = { id: CharId; by: CharId; pos: Ark2Point; area: Ark2Area; at: number; round: number; found?: { by: CharId | null; at: number } };
/** 自分だけに届く出来事（音や演出のきっかけ）。主人公の画面が拾う */
export type ArkcCue = { id: number; at: number; to: CharId; kind: "scream" | "rustle" | "pulled" | "saved" | "savedYou" | "infected" | "infectedBy" | "know" | "pounce" | "passage" | "shieldOn" | "cheerOn" | "lockStart" | "unlockStart" | "ready" | "radar" | "immune" | "drug" | "read" | "clean" | "rigged" | "mist" | "castSet" | "used" | "aim" | "supported" | "supportOk" | "supportMiss" | "exposed" | "misfire"; who?: CharId; by?: CharId; pos?: Ark2Point; room?: Ark2Area;
  /** passage：入る所を見た（無ければ出てきた所） */
  enter?: boolean;
  /** supported・supportOk：いま縮んだ待ち時間（0＝待ち時間ではなかったので、次の待ち時間が縮む） */
  cut?: number };

export type ArkcPlayer = {
  role: ArkcRole;
  alive: boolean;
  deathRound?: number;
  deathAt?: number;
  by?: CharId;
  pos: Ark2Point | null;
  goal?: Ark2Point;
  /** 協力者・感染者が知っている黒の仲間（感染者どうしは始めから。協力者とは「支援」で互いに分かる） */
  knows: CharId[];
  /** 黒の NPC：見た事から仲間だと思っている人（相手には伝わっていない） */
  hunch?: CharId[];
  /** 協力者の NPC：ロックの待ち時間が早く回らなかった時にそばにいた人（＝感染者ではない） */
  cleared?: CharId[];
  supportReadyAt?: number;
  /** 感染者：待ち時間でない時に受けた支援（次の待ち時間から引く） */
  nextCut?: number;
  readyAt: number;
  lockReadyAt: number;
  locking?: { door: number; started: number };
  unlocking?: { door: number; started: number };
  shieldReadyAt: number;
  shieldUntil?: number;
  shieldBy?: CharId;
  hiddenUntil?: number;
  hideReadyAt?: number;
  hideSpot?: number;
  hideAt?: number;
  inspecting?: { spot: number; started: number };
  ringing?: { started: number };
  stunUntil?: number;
  transit?: { route: number; from: number; to: number; started: number; until: number };
  passageReadyAt?: number;
  cheerReadyAt: number;
  boostUntil?: number;
  boostBlockUntil?: number;
  boostBy?: CharId;
  /** 白の NPC の疑い（-100 白と確定 〜 100 黒と確定） */
  susp: Partial<Record<CharId, number>>;
  friend?: Partial<Record<CharId, number>>;
  stats: { unlocks: number; saves: number; bell: number; cheers: number; infections: number; lockKills: number; supports?: number; misfires?: number };
  survived: number;
  nextThink: number;
  nextStamp?: number;
  // NPC の考え
  mode?: "wander" | "flee" | "hunt" | "lock" | "unlock" | "bell" | "follow" | "ambush" | "hide" | "blend" | "gadget" | "gather" | "aim" | "lead";
  modeUntil?: number;
  target?: CharId;
  huntSince?: number;
  /** 仲間のそばで立ち止まり始めた時刻（長く止まらないように） */
  restAt?: number;
  fleeFrom?: Ark2Point;
  lastSeen?: Partial<Record<CharId, { d: number; at: number; pos?: Ark2Point }>>;
  /** 感染者の NPC：その人が最後に自分から寄ってきた時刻 */
  came?: Partial<Record<CharId, number>>;
  fled?: Partial<Record<CharId, number>>;
  giveUp?: Partial<Record<CharId, number>>;
  ghostNext?: number;
  // 仕掛け
  using?: { kind: ArkcGadget; started: number; rig?: boolean; target?: CharId; room?: Ark2Area };
  radarUntil?: number;
  immuneUntil?: number;
  /** 水晶で見た結果（白が使うと side だけ、黒が使うと役職まで） */
  reads?: Partial<Record<CharId, { side: "white" | "black"; role?: ArkcRole }>>;
  /** 一緒に消毒した人（NPC の疑いに使う） */
  cleanedWith?: { who: CharId; at: number };
  // 知らせる・狙う
  tellReadyAt?: number;
  aimReadyAt?: number;
  /** NPC：誰の事を誰に伝えたか */
  told?: Partial<Record<CharId, CharId[]>>;
  /** NPC：その人を最後に見た時、すぐそばに 1 人だけいた相手 */
  near?: Partial<Record<CharId, { who: CharId; at: number }>>;
  /** 黒の NPC：自分か仲間が疑われているのを聞いた（目の前で言われた時だけ） */
  heatAt?: number;
  accuser?: CharId;
  gad?: ArkcGadget;
  goalDoor?: number;
};
/** 「〇〇、怪しいかも」。hear は聞こえた人と、信じたかどうか */
export type ArkcSay = { id: number; from: CharId; target: CharId; at: number; hear: { id: CharId; ok: boolean }[]; back?: boolean };
/** 主人公の推理の印（自分だけに見える。W＝白確定・w＝たぶん白・b＝たぶん黒・B＝黒確定） */
export type ArkcMark = "W" | "w" | "b" | "B";
export type ArkcPoints = { victory: number; survival: number; personal: number; points: number };
/** 終わったゲームの記録 */
export type ArkcGameResult = {
  game: number;
  winner: "white" | "black";
  reason: string;
  rounds: number;
  roles: Partial<Record<CharId, { role: ArkcRole; alive: boolean; by?: CharId; deathRound?: number; survived: number }>>;
  points: Partial<Record<CharId, ArkcPoints>>;
  log: ArkcLog[];
  bodies: ArkcBody[];
  marks?: { hit: number; total: number };
};
export interface ArkcState {
  protocol: 3;
  /** 難易度の段（NPC のうまさだけ）。古いセーブには無い＝ふつう */
  level?: Difficulty;
  arkc: true;
  players: CharId[];
  priority: CharId[];
  rng: RngState;
  live: boolean;
  assigned: boolean;
  socialDone?: boolean;
  t: number;
  phaseAt: number;
  round: number;
  phase: ArkcPhase;
  p: Partial<Record<CharId, ArkcPlayer>>;
  /** 今の ARK の絵（arkfieldart）と同じ形にするための空の物資 */
  nodes: never[];
  seq: number;
  locks: { door: number; room: Ark2Area; at: number; until: number }[];
  sealed: Ark2Area[];
  sealPlan: Ark2Area[];
  nextSeal?: Ark2Area;
  bodies: ArkcBody[];
  bellRound: number;
  bellUntil: number;
  bellBy?: CharId;
  bellClaim?: { id: CharId; round: number; at: number };
  events: ArkcEvent[];
  log: ArkcLog[];
  cues: ArkcCue[];
  screams: { at: number; pos: Ark2Point; round: number }[];
  stamps: { id: number; from: CharId; kind: Ark2StampKind; at: number; round: number }[];
  results: { round: number; deaths: CharId[] }[];
  winner?: "white" | "black";
  reason?: string;
  preferences: Partial<Record<CharId, ArkcRole>>;
  balances: Partial<Record<CharId, number>>;
  /** 役職の希望の代金を払う人（希望を出した全員。当落は関係ない、2026-12-15 本人）／払い終えた人 */
  charged: CharId[];
  settled: CharId[];
  /**
   * 携帯ライト（2026-12-15 本人、メダルの使い道）：受付でメダル 1 枚。この試合のあいだ見える範囲が少し広い（sight + lightBonus）。
   * 買ったことは周りに見えない。lightPaid は払い終えた人（払えなかった人はライトを外す）
   */
  lights?: CharId[];
  lightPaid?: CharId[];
  heroName?: string;
  heroGender?: "m" | "f";
  // ---- 2 ゲーム制（無い時は 12-23 より前のセーブ＝1 ゲームで終わる）
  games?: number;
  game?: number;
  past?: ArkcGameResult[];
  /** このゲームで役職の希望の代金を払う人（charged はゲームをまたいだ通し） */
  wished?: CharId[];
  /** 主人公の推理の印（ゲームごとに消える） */
  marks?: Partial<Record<CharId, ArkcMark>>;
  // ---- 仕掛け：最後に使われたラウンド（emp は bellRound）
  used?: Partial<Record<ArkcGadget, number>>;
  cleanUntil?: number;
  cleanFake?: boolean;
  cleanBy?: CharId[];
  mistUntil?: number;
  darkUntil?: number;
  gatherUntil?: number;
  screamPlan?: { at: number; room: Ark2Area; by: CharId }[];
  says?: ArkcSay[];
  aims?: { by: CharId; target: CharId; at: number; until: number; pos: Ark2Point }[];
}
export type ArkcMove =
  | { t: "infect"; target: CharId }
  | { t: "lock"; door: number }
  | { t: "unlock"; door: number }
  | { t: "shield"; target: CharId }
  | { t: "hide" | "inspect"; spot: number }
  | { t: "unhide" }
  | { t: "passage"; route: number; to: number }
  | { t: "bell" }
  | { t: "cheer"; target: CharId }
  | { t: "stamp"; kind: Ark2StampKind }
  | { t: "gadget"; kind: ArkcGadget; rig?: boolean; target?: CharId; room?: Ark2Area }
  | { t: "tell"; target: CharId }
  | { t: "support"; target: CharId }
  | { t: "aim"; target: CharId; off?: boolean }
  | { t: "cancel" }
  | { t: "timeup" }
  | { t: "sim" };

export const isArkChase = (s: unknown): s is ArkcState => !!s && (s as ArkcState).protocol === 3 && (s as ArkcState).arkc === true;
const rng = (s: ArkcState) => new Rng(s.rng);
export const arkcP = (s: ArkcState, id: CharId) => s.p[id]!;
export const arkcAlive = (s: ArkcState) => s.players.filter((id) => arkcP(s, id).alive);
export const arkcWhites = (s: ArkcState) => s.players.filter((id) => !arkcBlack(arkcP(s, id).role));
export const arkcWhitesAlive = (s: ArkcState) => arkcWhites(s).filter((id) => arkcP(s, id).alive);
const person = (id: CharId) =>
  NPC_BY_ID[id as NpcId]?.personality ?? ({ scheming: 50, loyalty: 50, suspicion: 50, risk: 50, warmth: 50, dominance: 50 } as Partial<Record<string, number>> as never);
const stat = (id: CharId, k: "observation" | "logic" | "strategy") => NPC_BY_ID[id as NpcId]?.stats[k] ?? 6;
/** 難易度の段の数字（NPC のうまさだけ。主人公の代わりの CPU はいつもふつう） */
const lvOf = (s: ArkcState, id: CharId) => ARK_LEVEL[id === "hero" ? "normal" : s.level ?? "normal"];
/** 人の話や様子を読む力（難易度の分を足す） */
const sense = (s: ArkcState, id: CharId, k: "observation" | "logic") => Math.max(1, Math.min(10, stat(id, k) + lvOf(s, id).sense));
const dist = (a: Ark2Point, b: Ark2Point) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------------------------------------------------------- 地図（部屋・入口・隠れ場所・電磁波）
const W = ARK2_SIZE.w, H = ARK2_SIZE.h;
const ROOM_IDS = ARK2_AREAS.map((a) => a.id) as Ark2Area[];
/** マスごとの部屋（ARK2_AREAS の番号。廊下は -1） */
const ROOM_AT = (() => {
  const out = new Int8Array(W * H).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ARK2_AREAS.findIndex((a) => ark2InPolygon({ x, y }, a.polygon));
    out[y * W + x] = i;
  }
  return out;
})();
export const arkcRoomAt = (p: Ark2Point): Ark2Area | null => {
  const x = Math.round(p.x), y = Math.round(p.y);
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const i = ROOM_AT[y * W + x];
  return i >= 0 ? (ROOM_IDS[i] as Ark2Area) : null;
};
/** 部屋の入口（今の ARK の「部屋と廊下の境目のうち通れる所」を、続いている所ごとに 1 つの入口にまとめる） */
export const ARKC_DOORS: ArkcDoor[] = (() => {
  const groups = new Map<string, typeof ARK2_ROOM_BOUNDARIES>();
  for (const e of ARK2_ROOM_BOUNDARIES.filter((e) => e.opening)) {
    const key = `${e.room}|${e.vertical}|${e.vertical ? e.x : e.y}`;
    const g = groups.get(key) ?? [];
    g.push(e);
    groups.set(key, g);
  }
  const out: ArkcDoor[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => (a.vertical ? a.y - b.y : a.x - b.x));
    let run: typeof g = [];
    const flush = () => {
      if (!run.length) return;
      const mid = run[Math.floor(run.length / 2)];
      const vertical = mid.vertical;
      const a = vertical ? { x: mid.x / 64 - 1, y: mid.y / 64 } : { x: mid.x / 64, y: mid.y / 64 - 1 };
      const b = vertical ? { x: mid.x / 64, y: mid.y / 64 } : { x: mid.x / 64, y: mid.y / 64 };
      const room = mid.room as Ark2Area;
      const aIn = arkcRoomAt(a) === room;
      const inside = aIn ? a : b, outside = aIn ? b : a;
      const first = run[0], last = run[run.length - 1];
      out.push({
        id: out.length,
        room,
        center: { x: (inside.x + outside.x) / 2, y: (inside.y + outside.y) / 2 },
        inside,
        outside,
        lamp: vertical ? { x: mid.x, y: (first.y + last.y + 64) / 2, vertical } : { x: (first.x + last.x + 64) / 2, y: mid.y, vertical },
        edge: vertical ? { x1: mid.x, y1: first.y, x2: mid.x, y2: last.y + 64 } : { x1: first.x, y1: mid.y, x2: last.x + 64, y2: mid.y },
      });
      run = [];
    };
    for (const e of g) {
      const prev = run.at(-1);
      if (prev && (e.vertical ? e.y - prev.y : e.x - prev.x) !== 64) flush();
      run.push(e);
    }
    flush();
  }
  return out;
})();
export const arkcDoorsOf = (room: Ark2Area) => ARKC_DOORS.filter((d) => d.room === room);
/** 隠れ場所：今の 5 か所＋保管室のコンテナの陰（設計書 5 章） */
export const ARKC_HIDES: ArkcHide[] = (() => {
  const list: ArkcHide[] = ARK2_HIDES.map((h) => ({ pos: { ...h.pos }, label: h.label }));
  const storage = ARK2_AREAS.find((a) => a.id === "storage")!;
  let best: Ark2Point | null = null;
  for (let y = storage.rect[1]; y <= storage.rect[3]; y++) for (let x = storage.rect[0]; x <= storage.rect[2]; x++) {
    const p = { x, y };
    if (!ark2InPolygon(p, storage.polygon) || !ark2Floor(p)) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !ark2Floor({ x: x + dx, y: y + dy }))) continue;
    if (!best || dist(p, { x: 74, y: 45 }) < dist(best, { x: 74, y: 45 })) best = p;
  }
  if (best) list.push({ pos: best, label: "保管室のコンテナの陰" });
  return list;
})();
/** 電磁波（前の名前は鐘）：動力室（出入口 1 つの袋小路）の操作地点 */
export const ARKC_BELL: Ark2Point = { ...ARK2_AREAS.find((a) => a.id === "power")!.terminal };
/** 封鎖の候補（動力室は除く。廊下は封鎖しない） */
const SEAL_CANDIDATES = ROOM_IDS.filter((r) => r !== "power");
/** 歩いて目指す地点（部屋の中・廊下の曲がり角） */
export const ARKC_NAV: Ark2Point[] = (() => {
  const out: Ark2Point[] = [];
  const near = (p: Ark2Point) => {
    for (let r = 0; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const q = { x: Math.round(p.x) + dx, y: Math.round(p.y) + dy };
      if (ark2Floor(q)) return q;
    }
    return null;
  };
  for (const a of ARK2_AREAS) {
    const c = near({ x: (a.rect[0] + a.rect[2]) / 2, y: (a.rect[1] + a.rect[3]) / 2 });
    if (c && arkcRoomAt(c) === a.id) out.push(c);
    const t = near(a.terminal);
    if (t) out.push(t);
  }
  for (const r of ARK2_CORRIDOR_ROUTES) for (const v of r) {
    const q = near({ x: v[0], y: v[1] });
    if (q && !out.some((o) => dist(o, q) < 4)) out.push(q);
  }
  return out;
})();

// ---------------------------------------------------------------- 通れるか・道探し
export const arkcLocked = (s: ArkcState, room: Ark2Area | null) => !!room && s.locks.some((l) => l.room === room && l.until > s.t);
export const arkcSealed = (s: ArkcState, room: Ark2Area | null) => !!room && s.sealed.includes(room);
/** その仕掛けは、このラウンドにもう使われたか（各ラウンド 1 回、先に使った人だけ） */
export const arkcGadgetUsed = (s: ArkcState, kind: ArkcGadget) => (kind === "emp" ? s.bellRound : s.used?.[kind] ?? 0) === s.round;
export const arkcCleanOn = (s: ArkcState) => (s.cleanUntil ?? 0) > s.t;
export const arkcMistOn = (s: ArkcState) => (s.mistUntil ?? 0) > s.t;
export const arkcDarkOn = (s: ArkcState) => (s.darkUntil ?? 0) > s.t;
/** その人がそのマスに入れるか（ロック中の部屋は黒だけ、封鎖された部屋は誰も入れない） */
export function arkcBlocked(s: ArkcState, id: CharId, p: Ark2Point): boolean {
  const room = arkcRoomAt(p);
  if (!room) return false;
  if (arkcSealed(s, room)) return true;
  return arkcLocked(s, room) && !arkcBlack(arkcP(s, id).role);
}
// 道探しの作業場は使い回す（1回ごとに館まるごとの表を2枚作ると、使い捨てのデータが増えて iPhone のメモリを圧迫する）
const pathParents = new Int32Array(W * H), pathQueue = new Int32Array(W * H);
const PATH_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export function arkcPath(s: ArkcState, id: CharId, a: Ark2Point, b: Ark2Point): Ark2Point[] {
  const st = Math.round(a.y) * W + Math.round(a.x), tg = Math.round(b.y) * W + Math.round(b.x);
  if (!ark2Floor(a) || !ark2Floor(b) || arkcBlocked(s, id, b)) return [];
  const parents = pathParents.fill(-2), q = pathQueue;
  parents[st] = -1;
  q[0] = st;
  let len = 1;
  for (let i = 0; i < len; i++) {
    const n = q[i];
    if (n === tg) {
      const out: Ark2Point[] = [];
      for (let c = tg; c !== st; c = parents[c]) out.push({ x: c % W, y: Math.floor(c / W) });
      return out.reverse();
    }
    const nx = n % W, ny = Math.floor(n / W), here = { x: nx, y: ny };
    for (const [dx, dy] of PATH_DIRS) {
      const mx = nx + dx, my = ny + dy;
      if (mx < 0 || my < 0 || mx >= W || my >= H) continue;
      const m = my * W + mx;
      if (parents[m] !== -2) continue;
      const to = { x: mx, y: my };
      if (!ark2Floor(to) || !ark2ArtStep(here, to) || arkcBlocked(s, id, to)) continue;
      parents[m] = n;
      q[len++] = m;
    }
  }
  return [];
}
/** 封鎖しても館がつながっているか（廊下と残りの部屋へ、どこからでも行ける） */
function connectedWithout(sealed: Ark2Area[]): boolean {
  const ok = (p: Ark2Point) => ark2Floor(p) && !sealed.includes(arkcRoomAt(p) as Ark2Area);
  let start = -1, total = 0;
  for (let i = 0; i < W * H; i++) if (ok({ x: i % W, y: Math.floor(i / W) })) { total++; if (start < 0) start = i; }
  const seen = new Uint8Array(W * H);
  const q = [start];
  seen[start] = 1;
  let n = 0;
  while (q.length) {
    const c = q.pop()!;
    n++;
    const cx = c % W, cy = Math.floor(c / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const mx = cx + dx, my = cy + dy, m = my * W + mx;
      if (mx < 0 || my < 0 || mx >= W || my >= H || seen[m]) continue;
      if (!ok({ x: mx, y: my }) || !ark2ArtStep({ x: cx, y: cy }, { x: mx, y: my })) continue;
      seen[m] = 1;
      q.push(m);
    }
  }
  return n >= total * 0.97;
}

// ---------------------------------------------------------------- 見える・速さ
export function arkcVisible(s: ArkcState, a: CharId, b: CharId): boolean {
  const p = arkcP(s, a), q = arkcP(s, b);
  if (!q.alive || q.transit || (q.hiddenUntil ?? 0) > s.t || !q.pos) return false;
  if (!p.alive) return true; // 幽霊は全部見える
  if (p.transit || !p.pos) return false;
  // 温室の霧：中にいる人からも、外から中も、すぐ近くしか見えない（白も黒も同じ）
  if (arkcMistOn(s) && (arkcRoomAt(p.pos) === "garden" || arkcRoomAt(q.pos) === "garden") && dist(p.pos, q.pos) > ARKC_RULES.mistSight) return false;
  return ark2Sight(p.pos, q.pos, arkcSightOf(s, a));
}
/** その人の見える範囲（携帯ライトを持っていれば少し広い。停電中の白・霧の温室の中は狭い） */
export const arkcSightOf = (s: ArkcState, id: CharId): number => {
  const p = s.p[id];
  if (arkcMistOn(s) && p?.alive && p.pos && arkcRoomAt(p.pos) === "garden") return ARKC_RULES.mistSight;
  const base = arkcDarkOn(s) && p?.alive && !arkcBlack(p.role) ? ARKC_RULES.darkSight : ARKC_RULES.sight;
  return base + (s.lights?.includes(id) ? ARKC_RULES.lightBonus : 0);
};
/** 携帯ライトを持たせる（代金は settle で受付に払う） */
export function arkcGiveLight(s: ArkcState, id: CharId): void {
  if (!s.players.includes(id) || s.lights?.includes(id)) return;
  (s.lights ??= []).push(id);
}
export const arkcSpeed = (s: ArkcState, id: CharId) => ARKC_RULES.speed * ((arkcP(s, id).boostUntil ?? 0) > s.t ? ARKC_RULES.cheerMul : 1);
/** 動けない（ロック・解除・仕掛け・調べている間、隠れ中、通路の中、引きずり出された直後） */
export const arkcBusy = (s: ArkcState, id: CharId) => {
  const p = arkcP(s, id);
  return !p.alive || !!p.transit || (p.hiddenUntil ?? 0) > s.t || !!p.locking || !!p.unlocking || !!p.ringing || !!p.inspecting || !!p.using || (p.stunUntil ?? 0) > s.t;
};
export const arkcPhaseLeft = (s: ArkcState) =>
  Math.max(0, (s.phase === "explore" ? ARKC_RULES.explore : s.phase === "break" ? ARKC_RULES.break : 0) - (s.t - s.phaseAt));

// ---------------------------------------------------------------- 始まり
function blankPlayer(role: ArkcRole, friend?: Partial<Record<CharId, number>>): ArkcPlayer {
  return {
    role,
    alive: true,
    pos: null,
    knows: [],
    readyAt: 0,
    lockReadyAt: 0,
    shieldReadyAt: 0,
    cheerReadyAt: 0,
    susp: {},
    friend,
    stats: { unlocks: 0, saves: 0, bell: 0, cheers: 0, infections: 0, lockKills: 0 },
    survived: 0,
    nextThink: 0,
  };
}
/** 役職の人数（設計書 3 章の表） */
export function arkcSlots(n: number): ArkcRole[] {
  const out: ArkcRole[] = ["killer", "killer", "knight"];
  if (n >= 10) out.push("accomplice");
  while (out.length < n) out.push("citizen");
  return out;
}
/**
 * 役職の希望：メダル 1 枚。感染者・協力者・医師だけ。定員を超えたら希望者の中で抽選（設計書 8 章）。
 * 代金は希望を出した時点で払う。抽選に外れても戻らない（2026-12-15 17:33 本人。前は当たった時だけ払っていた）
 */
export function arkcAssign(s: ArkcState, heroPreference?: ArkcRole): void {
  if (s.assigned) return;
  if (heroPreference && heroPreference !== "citizen" && (s.balances.hero ?? 0) >= 1) s.preferences.hero = heroPreference;
  // 希望はゲームごと（仮の決め）。古いセーブで先に charged に入っている人は、第 1 ゲームの分として数える
  s.wished ??= (s.game ?? 1) === 1 ? [...s.charged] : [];
  for (const id of s.players)
    if (s.preferences[id] && (s.balances[id] ?? 0) >= 1 && !s.wished.includes(id)) {
      s.wished.push(id);
      s.charged.push(id);
      s.balances[id] = (s.balances[id] ?? 0) - 1;
    }
  const slots = arkcSlots(s.players.length);
  const assigned = new Set<CharId>();
  for (const role of ["killer", "accomplice", "knight"] as ArkcRole[]) {
    const capacity = slots.filter((x) => x === role).length;
    const winners = rng(s).shuffle(s.players.filter((id) => s.preferences[id] === role && s.wished!.includes(id))).slice(0, capacity);
    for (const id of winners) {
      arkcP(s, id).role = role;
      assigned.add(id);
      slots.splice(slots.indexOf(role), 1);
    }
  }
  const rest = rng(s).shuffle(slots);
  for (const id of rng(s).shuffle(s.players.filter((id) => !assigned.has(id)))) arkcP(s, id).role = rest.pop()!;
  const killers = s.players.filter((id) => arkcP(s, id).role === "killer");
  for (const k of killers) arkcP(s, k).knows = killers.filter((x) => x !== k);
  s.assigned = true;
}
export function arkcDistributeStarts(s: ArkcState): void {
  const r = rng(s);
  const ids = r.shuffle(arkcAlive(s));
  // このラウンドの始めに封鎖される部屋（nextSeal）も除く。封鎖は arkcBegin で掛かるので、ここで除かないと中に閉じ込められる（2026-12-24 本人の実機）
  const areas = r.shuffle(ARK2_AREAS.filter((a) => !s.sealed.includes(a.id) && a.id !== s.nextSeal && a.id !== "power"));
  const used: Ark2Point[] = [];
  for (const [i, id] of ids.entries()) {
    const area = areas[i % areas.length], cand: Ark2Point[] = [];
    for (let y = area.rect[1]; y <= area.rect[3]; y++) for (let x = area.rect[0]; x <= area.rect[2]; x++) {
      const p = { x, y };
      if (!ark2InPolygon(p, area.polygon) || !ark2Floor(p)) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !ark2Floor({ x: x + dx, y: y + dy }))) continue;
      if (used.some((q) => dist(q, p) < 4)) continue;
      cand.push(p);
    }
    const p = r.pick(cand.length ? cand : [area.terminal]);
    arkcP(s, id).pos = { ...p };
    used.push(p);
  }
}
export function arkcBegin(s: ArkcState): void {
  if (!s.assigned) arkcAssign(s);
  if (s.phase !== "entry") return;
  if (s.nextSeal) {
    s.sealed.push(s.nextSeal);
    pushEvent(s, { kind: "seal", room: s.nextSeal });
    s.nextSeal = undefined;
  }
  s.phase = "explore";
  s.phaseAt = s.t;
  s.locks = [];
  for (const id of s.players) {
    const p = arkcP(s, id);
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.hideReadyAt = 0;
    p.transit = undefined;
    p.passageReadyAt = 0;
    p.locking = p.unlocking = p.ringing = p.inspecting = p.using = undefined;
    p.radarUntil = p.immuneUntil = 0;
    p.stunUntil = 0;
    p.readyAt = s.t + ARKC_RULES.firstCd;
    p.lockReadyAt = s.t + ARKC_RULES.lockFirst;
    p.shieldReadyAt = s.t;
    p.supportReadyAt = s.t;
    p.nextCut = 0;
    p.shieldUntil = 0;
    p.boostUntil = 0;
    p.boostBlockUntil = 0;
    p.goal = undefined;
    p.mode = undefined;
    p.target = undefined;
    p.lastSeen = {};
    p.came = {};
    p.fled = {};
    p.giveUp = {};
    p.near = {};
    p.gad = undefined;
    p.cleanedWith = undefined;
    p.tellReadyAt = s.t;
    p.aimReadyAt = s.t;
    p.nextThink = s.t + rng(s).int(200, 1600);
  }
  s.cleanUntil = s.mistUntil = s.darkUntil = s.gatherUntil = 0;
  s.screamPlan = [];
  s.aims = [];
}
/** 封鎖する部屋を先に決める（ランダム。館がつながったままになる組み合わせだけ） */
function planSeals(s: ArkcState, r: Rng): void {
  s.sealPlan = [];
  for (let tries = 0; tries < 30; tries++) {
    const plan = r.shuffle([...SEAL_CANDIDATES]).slice(0, ARKC_RULES.seals);
    if (connectedWithout(plan)) { s.sealPlan = plan; break; }
  }
}
/** NPC の役職の希望（メダルを持つ人の 45%。積極的な人は黒、臆病な人は希望しない） */
function planWishes(s: ArkcState, r: Rng): void {
  for (const id of s.players) {
    if (id === "hero" || (s.balances[id] ?? 0) < 1 || !r.chance(0.45)) continue;
    const pr = person(id);
    if ((pr.risk ?? 50) < 35) continue;
    s.preferences[id] = r.weighted(["killer", "accomplice", "knight"] as ArkcRole[], (role) =>
      role === "killer" ? (pr.risk ?? 50) + (pr.scheming ?? 50) - 60 : role === "accomplice" ? (pr.scheming ?? 50) - 20 : (pr.loyalty ?? 50) + (pr.warmth ?? 50) - 60);
  }
}
export const arkcGames = (s: ArkcState) => s.games ?? 1;
export const arkcGameNo = (s: ArkcState) => s.game ?? 1;
/**
 * 次のゲームへ（2026-12-23 本人「2回とも完全ランダム」）：役職を引き直し、全員復活、封鎖・仕掛け・疑い・推理の印は最初から。
 * 携帯ライトと点の合計は持ち越す。主人公の希望（メダル 1 枚）はここで受け取る
 */
export function arkcNextGame(s: ArkcState, heroPreference?: ArkcRole): void {
  if (s.phase !== "interval") return;
  s.game = arkcGameNo(s) + 1;
  for (const id of s.players) s.p[id] = blankPlayer("citizen", s.p[id]?.friend);
  s.round = 1;
  s.phase = "entry";
  s.phaseAt = s.t;
  s.assigned = false;
  s.winner = undefined;
  s.reason = undefined;
  s.preferences = {};
  s.wished = [];
  s.marks = {};
  s.locks = [];
  s.sealed = [];
  s.nextSeal = undefined;
  s.bodies = [];
  s.bellRound = 0;
  s.bellUntil = 0;
  s.bellBy = undefined;
  s.bellClaim = undefined;
  s.used = {};
  s.events = [];
  s.log = [];
  s.cues = [];
  s.screams = [];
  s.stamps = [];
  s.says = [];
  s.results = [];
  const r = rng(s);
  planSeals(s, r);
  planWishes(s, r);
  arkcAssign(s, heroPreference);
}

// ---------------------------------------------------------------- 出来事
function pushEvent(s: ArkcState, e: Omit<ArkcEvent, "id" | "round" | "at">): void {
  s.events.push({ id: ++s.seq, round: s.round, at: s.t, ...e });
  if (s.events.length > 120) s.events.splice(0, s.events.length - 120);
}
function cue(s: ArkcState, to: CharId, kind: ArkcCue["kind"], extra: Partial<ArkcCue> = {}): void {
  s.cues.push({ id: ++s.seq, at: s.t, to, kind, ...extra });
  if (s.cues.length > 80) s.cues.splice(0, s.cues.length - 80);
}
function suspect(s: ArkcState, who: CharId, of: CharId, v: number, absolute = false): void {
  const p = arkcP(s, who);
  if (arkcBlack(p.role) || who === of) return;
  const cur = p.susp[of] ?? 0;
  if (cur <= -100 && !absolute) return; // 白と確定した人は疑わない
  if (cur >= 100 && !absolute) return;
  p.susp[of] = absolute ? v : Math.max(-100, Math.min(100, cur + v));
}
/** その人を見ている白（自分以外） */
const watchers = (s: ArkcState, who: CharId, except: CharId[] = []) =>
  arkcAlive(s).filter((id) => id !== who && !except.includes(id) && !arkcBlack(arkcP(s, id).role) && arkcVisible(s, id, who));
function finish(s: ArkcState, winner: "white" | "black", reason: string): void {
  if (s.phase === "done" || s.phase === "interval") return;
  s.winner = winner;
  s.reason = reason;
  for (const id of s.players) if (arkcP(s, id).alive) arkcP(s, id).survived = s.round;
  for (const b of s.bodies) if (!b.found) b.found = { by: null, at: s.t };
  const marks = Object.entries(s.marks ?? {}) as [CharId, ArkcMark][];
  (s.past ??= []).push({
    game: arkcGameNo(s),
    winner,
    reason,
    rounds: s.round,
    roles: Object.fromEntries(s.players.map((id) => { const p = arkcP(s, id); return [id, { role: p.role, alive: p.alive, by: p.by, deathRound: p.deathRound, survived: p.survived }]; })),
    points: Object.fromEntries(s.players.map((id) => [id, gamePoints(s, id)])),
    log: s.log,
    bodies: s.bodies,
    ...(marks.length ? { marks: { total: marks.length, hit: marks.filter(([id, m]) => arkcBlack(arkcP(s, id).role) === (m === "b" || m === "B")).length } } : {}),
  });
  s.phase = arkcGameNo(s) < arkcGames(s) ? "interval" : "done";
  s.phaseAt = s.t;
}

// ---------------------------------------------------------------- 操作できるか
const near = (p: ArkcPlayer, q: Ark2Point, r: number) => !!p.pos && dist(p.pos, q) <= r && ark2Sight(p.pos, q, r + 0.5);
export function arkcValid(s: ArkcState, id: CharId, m: ArkcMove): boolean {
  if (m.t === "timeup" || m.t === "sim") return true;
  const p = s.p[id];
  if (!p) return false;
  if (m.t === "cheer") {
    const q = s.p[m.target];
    return s.phase === "explore" && !p.alive && !!q?.alive && arkcBlack(q.role) === arkcBlack(p.role) && p.cheerReadyAt <= s.t && (q.boostBlockUntil ?? 0) <= s.t &&
      arkcAlive(s).filter((x) => (arkcP(s, x).boostUntil ?? 0) > s.t).length < ARKC_RULES.cheerMax;
  }
  if (s.phase !== "explore" || !p.alive || p.transit) return false;
  const hidden = (p.hiddenUntil ?? 0) > s.t;
  if (m.t === "cancel") return !!(p.locking || p.unlocking || p.ringing || p.using);
  if (m.t === "stamp") return (p.nextStamp ?? 0) <= s.t;
  if (m.t === "unhide") return hidden;
  if ((p.stunUntil ?? 0) > s.t) return false;
  // 知らせる：操作中でも口は動く。聞こえる人が 1 人もいなければ出せない
  // 倒れていてもまだ見つかっていない人の名前は出せる（出せないと、まだ伏せている感染が押す前に分かってしまう）
  if (m.t === "tell") return !hidden && m.target !== id && !!s.p[m.target] && !s.bodies.some((b) => b.id === m.target && b.found) && (p.tellReadyAt ?? 0) <= s.t && arkcHearers(s, id).some((x) => x !== m.target);
  // 狙う：正体の分かっている黒の仲間が生きている時だけ
  if (m.t === "aim") {
    const q = s.p[m.target];
    if (m.off) return (s.aims ?? []).some((a) => a.by === id && a.target === m.target && a.until > s.t);
    return arkcBlack(p.role) && m.target !== id && !!q?.alive && !p.knows.includes(m.target) && (p.aimReadyAt ?? 0) <= s.t && p.knows.some((x) => arkcP(s, x).alive);
  }
  if (m.t === "infect") {
    const q = s.p[m.target];
    // 正体を知らない協力者は感染させてしまう（誤爆、2026-12-24 本人）。支援を受けて仲間と分かった後は当たらない
    if (p.role !== "killer" || p.readyAt > s.t || !q?.alive || q.role === "killer" || p.knows.includes(m.target) || !q.pos || !p.pos || q.transit || (q.hiddenUntil ?? 0) > s.t) return false;
    if (p.locking || p.unlocking || p.ringing || p.inspecting || p.using) return false;
    // 消毒が効いている医務室では感染が起きない（細工されていれば起きる）
    if (arkcCleanOn(s) && !s.cleanFake && arkcRoomAt(q.pos) === "medical") return false;
    if (hidden && s.t - (p.hideAt ?? 0) < ARKC_RULES.pounceAfter) return false;
    return dist(p.pos, q.pos) <= ARKC_RULES.reach && ark2Sight(p.pos, q.pos, ARKC_RULES.reach + 0.5);
  }
  if (hidden || p.locking || p.unlocking || p.ringing || p.inspecting || p.using) return false;
  if (m.t === "gadget") {
    const g = ARKC_GADGETS.find((x) => x.kind === m.kind);
    if (!g || g.kind === "emp" || arkcGadgetUsed(s, g.kind) || arkcSealed(s, g.room)) return false;
    const black = arkcBlack(p.role);
    if (g.use === "black" && !black) return false;
    if (m.rig && (!black || g.kind !== "disinfect")) return false;
    if (g.kind === "crystal" && (!m.target || m.target === id || !s.p[m.target])) return false;
    if (g.kind === "cast" && black && !m.room) return false;
    return near(p, g.pos, g.kind === "disinfect" ? ARKC_RULES.cleanReach : ARKC_RULES.gadgetReach);
  }
  if (m.t === "lock") {
    const d = ARKC_DOORS[m.door];
    return !!d && p.role === "accomplice" && p.lockReadyAt <= s.t && !s.locks.some((l) => l.until > s.t) && d.room !== "power" &&
      !arkcSealed(s, d.room) && near(p, d.center, ARKC_RULES.doorReach);
  }
  if (m.t === "unlock") {
    const d = ARKC_DOORS[m.door];
    // 黒も手伝うふりができる（2026-12-23 仮の決め「ロック解除を手伝って油断させる」）
    return !!d && arkcLocked(s, d.room) && near(p, d.center, ARKC_RULES.doorReach);
  }
  if (m.t === "support") {
    const q = s.p[m.target];
    return p.role === "accomplice" && m.target !== id && (p.supportReadyAt ?? 0) <= s.t && !!q?.alive && !!q.pos && !q.transit && (q.hiddenUntil ?? 0) <= s.t &&
      !!p.pos && dist(p.pos, q.pos) <= ARKC_RULES.supportReach && ark2Sight(p.pos, q.pos, ARKC_RULES.supportReach + 0.5);
  }
  if (m.t === "shield") {
    const q = s.p[m.target];
    return p.role === "knight" && m.target !== id && p.shieldReadyAt <= s.t && !!q?.alive && !!q.pos && !q.transit && (q.hiddenUntil ?? 0) <= s.t &&
      !!p.pos && dist(p.pos, q.pos) <= ARKC_RULES.shieldReach && ark2Sight(p.pos, q.pos, ARKC_RULES.shieldReach + 0.5);
  }
  if (m.t === "hide") {
    const h = ARKC_HIDES[m.spot];
    return !!h && (p.hideReadyAt ?? 0) <= s.t && !arkcSealed(s, arkcRoomAt(h.pos)) && near(p, h.pos, 1.5) &&
      !s.players.some((x) => arkcP(s, x).hideSpot === m.spot && (arkcP(s, x).hiddenUntil ?? 0) > s.t);
  }
  if (m.t === "inspect") {
    const h = ARKC_HIDES[m.spot];
    return !!h && near(p, h.pos, 1.6);
  }
  if (m.t === "passage") {
    const r = ARK2_PASSAGES[m.route];
    if (!r || !arkcBlack(p.role) || (p.passageReadyAt ?? 0) > s.t) return false;
    const from = r.exits.findIndex((e) => near(p, e, 1.5));
    return from >= 0 && from !== m.to && !!r.exits[m.to] && !arkcSealed(s, arkcRoomAt(r.exits[m.to]));
  }
  if (m.t === "bell") return !arkcBlack(p.role) && s.bellRound !== s.round && near(p, ARKC_BELL, 1.8);
  return false;
}

// ---------------------------------------------------------------- 操作
export function arkcAct(s: ArkcState, id: CharId, m: ArkcMove): void {
  const p = arkcP(s, id);
  if (m.t === "timeup" || m.t === "sim") {
    if (!s.live) arkcSimulate(s);
    return;
  }
  if (m.t === "stamp") {
    s.stamps.push({ id: ++s.seq, from: id, kind: m.kind, at: s.t, round: s.round });
    if (s.stamps.length > 60) s.stamps.splice(0, s.stamps.length - 60);
    p.nextStamp = s.t + 6000;
    return;
  }
  if (m.t === "cancel") {
    p.locking = p.unlocking = p.ringing = p.using = undefined;
    return;
  }
  if (m.t === "gadget") {
    p.using = { kind: m.kind, started: s.t, rig: m.rig || undefined, target: m.target, room: m.room };
    return;
  }
  if (m.t === "tell") return tell(s, id, m.target);
  if (m.t === "aim") {
    if (m.off) {
      s.aims = (s.aims ?? []).filter((a) => a.by !== id);
      return;
    }
    p.aimReadyAt = s.t + ARKC_RULES.aimCd;
    s.aims = (s.aims ?? []).filter((a) => a.by !== id && a.until > s.t);
    s.aims.push({ by: id, target: m.target, at: s.t, until: s.t + ARKC_RULES.aim, pos: { ...(arkcP(s, m.target).pos ?? p.pos!) } });
    for (const x of p.knows) if (arkcP(s, x).alive) cue(s, x, "aim", { who: m.target, by: id });
    return;
  }
  if (m.t === "unhide") {
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.hideReadyAt = s.t + ARKC_RULES.hideCd;
    return;
  }
  if (m.t === "cheer") {
    const q = arkcP(s, m.target);
    q.boostUntil = s.t + ARKC_RULES.cheerTime;
    q.boostBlockUntil = s.t + ARKC_RULES.cheerTime + ARKC_RULES.cheerBlock;
    q.boostBy = id;
    p.cheerReadyAt = s.t + ARKC_RULES.cheerCd;
    s.log.push({ at: s.t, round: s.round, kind: "cheer", by: id, target: m.target });
    cue(s, m.target, "cheerOn", { who: id });
    return;
  }
  if (m.t === "infect") return infect(s, id, m.target);
  if (m.t === "support") return support(s, id, m.target);
  if (m.t === "lock") {
    p.locking = { door: m.door, started: s.t };
    for (const w of watchers(s, id)) cue(s, w, "lockStart", { who: id, pos: ARKC_DOORS[m.door].center });
    noticeAlly(s, id);
    cue(s, id, "lockStart", { pos: ARKC_DOORS[m.door].center });
    return;
  }
  if (m.t === "unlock") {
    p.unlocking = { door: m.door, started: s.t };
    cue(s, id, "unlockStart", { pos: ARKC_DOORS[m.door].center });
    return;
  }
  if (m.t === "shield") {
    const q = arkcP(s, m.target);
    q.shieldUntil = s.t + ARKC_RULES.shieldTime;
    q.shieldBy = id;
    p.shieldReadyAt = s.t + ARKC_RULES.shieldCd;
    cue(s, m.target, "shieldOn", { who: id });
    cue(s, id, "shieldOn", { who: m.target });
    return;
  }
  if (m.t === "hide") {
    p.hiddenUntil = s.t + ARKC_RULES.hideMax;
    p.hideSpot = m.spot;
    p.hideAt = s.t;
    p.goal = undefined;
    return;
  }
  if (m.t === "inspect") {
    p.inspecting = { spot: m.spot, started: s.t };
    return;
  }
  if (m.t === "passage") {
    const r = ARK2_PASSAGES[m.route];
    const from = r.exits.findIndex((e) => near(p, e, 1.5));
    const path = ark2PassagePath(m.route, from, m.to);
    for (const w of watchers(s, id)) { suspect(s, w, id, 100, true); cue(s, w, "passage", { who: id, enter: true }); }
    noticeAlly(s, id);
    p.transit = { route: m.route, from, to: m.to, started: s.t, until: s.t + path.length * 180 };
    p.passageReadyAt = s.t + ARKC_RULES.passageCd + path.length * 180;
    p.goal = undefined;
    return;
  }
  if (m.t === "bell") {
    p.ringing = { started: s.t };
    return;
  }
}
/** 黒の NPC が、黒にしかできない事（感染・ロック・秘密通路・ロック中の部屋にいる）を見て、仲間だと気づく。相手には伝わらない */
function noticeAlly(s: ArkcState, who: CharId): void {
  for (const x of arkcAlive(s)) {
    const p = arkcP(s, x);
    if (x === who || !arkcBlack(p.role) || p.knows.includes(who) || p.hunch?.includes(who) || !arkcVisible(s, x, who)) continue;
    (p.hunch ??= []).push(who);
  }
}
/** その黒から見て、仲間だと分かっている・思っている人 */
const allyOf = (s: ArkcState, id: CharId, o: CharId) => arkcP(s, id).knows.includes(o) || !!arkcP(s, id).hunch?.includes(o);
/** 協力者の支援：感染者に届けば待ち時間が縮んで互いに分かる。白に使うと、その人にだけ正体がばれる */
function support(s: ArkcState, id: CharId, target: CharId): void {
  const p = arkcP(s, id), q = arkcP(s, target);
  p.supportReadyAt = s.t + ARKC_RULES.supportCd;
  s.log.push({ at: s.t, round: s.round, kind: "support", by: id, target });
  if (q.role !== "killer") {
    p.cleared = [...new Set([...(p.cleared ?? []), target])];
    p.hunch = p.hunch?.filter((x) => x !== target);
    suspect(s, target, id, 100, true);
    p.heatAt = s.t;
    p.accuser = target;
    cue(s, target, "exposed", { who: id });
    cue(s, id, "supportMiss", { who: target });
    return;
  }
  const cut = Math.min(ARKC_RULES.supportCut, Math.max(0, q.readyAt - s.t));
  if (cut > 0) q.readyAt -= cut;
  else q.nextCut = ARKC_RULES.supportCut;
  p.stats.supports = (p.stats.supports ?? 0) + 1;
  arkcMeet(s, id, target);
  cue(s, target, "supported", { who: id, cut });
  cue(s, id, "supportOk", { who: target, cut });
}
function infect(s: ArkcState, id: CharId, target: CharId): void {
  const p = arkcP(s, id), q = arkcP(s, target);
  noticeAlly(s, id);
  if ((p.hiddenUntil ?? 0) > s.t) {
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.hideReadyAt = s.t + ARKC_RULES.hideCd;
    cue(s, target, "pounce", { who: id });
  }
  const seen = watchers(s, id, [target]);
  const immune = (q.immuneUntil ?? 0) > s.t;
  if (immune || (q.shieldUntil ?? 0) > s.t) {
    // ワクチンが感染を防いだ：守られた人には襲った人が分かる。感染者のクールダウンは半分だけ使う。
    // 試作抗体（immuneUntil）は時間まで何度でも防ぎ、医師のワクチンは 1 回で切れる
    if (!immune) q.shieldUntil = 0;
    p.readyAt = s.t + ARKC_RULES.killCd / 2;
    if (arkcBlack(q.role) && !q.knows.includes(id)) q.hunch = [...new Set([...(q.hunch ?? []), id])];
    suspect(s, target, id, 100, true);
    for (const w of seen) suspect(s, w, id, 100, true);
    const doctor = immune ? undefined : q.shieldBy;
    if (doctor) arkcP(s, doctor).stats.saves++;
    s.log.push({ at: s.t, round: s.round, kind: "save", by: doctor ?? target, target, pos: q.pos ? { ...q.pos } : undefined, area: q.pos ? ark2Area(q.pos) : undefined });
    cue(s, target, "saved", { who: id, pos: q.pos ?? undefined });
    cue(s, id, "savedYou", { who: target, pos: q.pos ?? undefined });
    if (doctor && doctor !== target) cue(s, doctor, "saved", { who: target });
    p.heatAt = s.t;
    p.accuser = target;
    return;
  }
  q.alive = false;
  q.deathRound = s.round;
  q.deathAt = s.t;
  q.by = id;
  q.hiddenUntil = 0;
  q.locking = q.unlocking = q.ringing = q.inspecting = q.using = undefined;
  s.aims = (s.aims ?? []).filter((a) => a.target !== target && a.by !== target);
  const pos = q.pos ? { ...q.pos } : { ...p.pos! };
  s.bodies.push({ id: target, by: id, pos, area: ark2Area(pos), at: s.t, round: s.round });
  p.readyAt = s.t + ARKC_RULES.killCd - (p.nextCut ?? 0);
  p.nextCut = 0;
  const misfire = arkcBlack(q.role);
  if (misfire) {
    p.stats.misfires = (p.stats.misfires ?? 0) + 1;
    if (!p.knows.includes(target)) p.knows.push(target);
  }
  else p.stats.infections++;
  // 協力者のロックの 20 秒以内に、その部屋の入口の近くで起きた感染は協力者の手柄
  for (const l of misfire ? [] : s.locks.filter((l) => s.t - l.at <= 20000 && l.until > s.t - 20000)) {
    const d = ARKC_DOORS[l.door];
    if (arkcDoorsOf(d.room).some((x) => dist(x.center, pos) <= 14)) {
      const acc = s.log.find((e) => e.kind === "lock" && e.at === l.at)?.by;
      if (acc) arkcP(s, acc).stats.lockKills++;
    }
  }
  s.log.push({ at: s.t, round: s.round, kind: "infect", by: id, target, pos, area: ark2Area(pos) });
  s.screams.push({ at: s.t, pos, round: s.round });
  if (s.screams.length > 20) s.screams.splice(0, s.screams.length - 20);
  for (const w of seen) suspect(s, w, id, 100, true);
  cue(s, target, "infectedBy", { who: id, pos });
  cue(s, id, misfire ? "misfire" : "infected", { who: target, pos });
  for (const other of s.players) if (other !== id && other !== target && arkcP(s, other).pos && dist(arkcP(s, other).pos!, pos) <= ARKC_RULES.scream) cue(s, other, "scream", { pos });
  if (!arkcWhitesAlive(s).length) finish(s, "black", "白が全員感染");
}

// ---------------------------------------------------------------- 時間を進める
export function arkcTick(s: ArkcState, dt: number): void {
  const end = s.t + Math.max(0, dt);
  while (s.t < end && s.phase !== "done" && s.phase !== "interval") {
    const step = Math.min(200, end - s.t);
    s.t += step;
    if (s.phase === "explore") exploreStep(s, step);
    if (s.phase === "explore" && arkcPhaseLeft(s) <= 0) endRound(s);
    else if (s.phase === "break" && arkcPhaseLeft(s) <= 0) {
      s.round++;
      s.phase = "entry";
      s.phaseAt = s.t;
      if (!s.live) { arkcDistributeStarts(s); arkcBegin(s); }
    }
  }
  if (s.phase !== "done" && s.phase !== "entry" && s.phase !== "interval") s.t = Math.max(s.t, end);
}
function endRound(s: ArkcState): void {
  for (const id of s.players) {
    const p = arkcP(s, id);
    if (p.alive) p.survived = s.round;
    p.locking = p.unlocking = p.ringing = p.inspecting = p.using = undefined;
    p.transit = undefined;
    p.hiddenUntil = 0;
    p.goal = undefined;
  }
  const deaths = s.bodies.filter((b) => b.round === s.round).map((b) => b.id);
  for (const b of s.bodies.filter((b) => !b.found)) b.found = { by: null, at: s.t };
  s.results.push({ round: s.round, deaths });
  s.locks = [];
  if (s.round >= ARKC_RULES.rounds) {
    const left = arkcWhitesAlive(s).length;
    if (left <= ARKC_RULES.blackWinAt) finish(s, "black", `時間切れで白の生存${left}人`);
    else finish(s, "white", `白が${left}人生き延びた`);
    return;
  }
  s.nextSeal = s.sealPlan[s.round - 1];
  if (s.nextSeal) pushEvent(s, { kind: "sealNext", room: s.nextSeal });
  s.phase = "break";
  s.phaseAt = s.t;
}
function exploreStep(s: ArkcState, step: number): void {
  // ロックの終わり
  for (const l of s.locks) if (l.until <= s.t && l.until > s.t - step) pushEvent(s, { kind: "lockEnd", room: l.room });
  s.locks = s.locks.filter((l) => l.until > s.t);
  evict(s);
  // ロック中の部屋に残っているのは黒だけ
  if (s.locks.length) for (const id of arkcAlive(s)) { const q = arkcP(s, id); if (q.pos && !q.transit && arkcLocked(s, arkcRoomAt(q.pos))) noticeAlly(s, id); }
  for (const id of s.players) {
    const p = arkcP(s, id);
    if (!p.alive) continue;
    // 通路の出口
    if (p.transit && p.transit.until <= s.t) {
      const exit = ARK2_PASSAGES[p.transit.route].exits[p.transit.to];
      p.pos = { ...exit };
      p.transit = undefined;
      noticeAlly(s, id);
      for (const w of watchers(s, id)) { suspect(s, w, id, 100, true); cue(s, w, "passage", { who: id }); }
    }
    // 隠れ終わり
    if ((p.hiddenUntil ?? 0) > 0 && (p.hiddenUntil ?? 0) <= s.t) {
      p.hiddenUntil = 0;
      p.hideSpot = undefined;
      p.hideReadyAt = s.t + ARKC_RULES.hideCd;
    }
    // 協力者：感染者の近くではロックの待ち時間が早く回る（手がかり。前はこれだけで互いに分かったが、12-24 から「支援」で分かる）
    if (p.role === "accomplice" && p.pos && p.lockReadyAt > s.t) {
      if (arkcKillerNear(s, id)) p.lockReadyAt -= step * (ARKC_RULES.lockNearRate - 1);
    }
    if (p.role === "killer" && p.readyAt > s.t && p.readyAt <= s.t + step) cue(s, id, "ready");
    // ロック
    if (p.locking) {
      const d = ARKC_DOORS[p.locking.door];
      if (!p.pos || dist(p.pos, d.center) > ARKC_RULES.doorReach + 0.6 || s.locks.some((l) => l.until > s.t)) p.locking = undefined;
      else {
        for (const w of watchers(s, id)) suspect(s, w, id, 2.5 * (step / 200));
        if (s.t - p.locking.started >= ARKC_RULES.lockHold) {
          s.locks.push({ door: d.id, room: d.room, at: s.t, until: s.t + ARKC_RULES.lockMax });
          p.lockReadyAt = s.t + ARKC_RULES.lockCd;
          p.locking = undefined;
          for (const w of watchers(s, id)) suspect(s, w, id, 60);
          s.log.push({ at: s.t, round: s.round, kind: "lock", by: id, area: d.room, pos: { ...d.center } });
          pushEvent(s, { kind: "lock", room: d.room });
          evict(s);
        }
      }
    }
    // 電磁波（前の名前は鐘）
    if (p.ringing) {
      if (!p.pos || dist(p.pos, ARKC_BELL) > 2.4 || s.bellRound === s.round) p.ringing = undefined;
      else if (s.t - p.ringing.started >= ARKC_RULES.bellHold) {
        p.ringing = undefined;
        s.bellRound = s.round;
        s.bellUntil = s.t + ARKC_RULES.bellShow;
        s.bellBy = id;
        p.stats.bell++;
        for (const x of s.players) suspect(s, x, id, -100, true); // 電磁波は白だけが使えるので、使った人は白
        s.log.push({ at: s.t, round: s.round, kind: "bell", by: id, pos: { ...ARKC_BELL } });
        pushEvent(s, { kind: "bell", by: [id], pos: { ...ARKC_BELL } });
      }
    }
    // 調べる
    if (p.inspecting && s.t - p.inspecting.started >= ARKC_RULES.inspect) {
      const spot = p.inspecting.spot;
      p.inspecting = undefined;
      const found = s.players.find((x) => x !== id && arkcP(s, x).hideSpot === spot && (arkcP(s, x).hiddenUntil ?? 0) > s.t);
      if (found) {
        const q = arkcP(s, found);
        q.hiddenUntil = 0;
        q.hideSpot = undefined;
        q.hideReadyAt = s.t + ARKC_RULES.hideCd;
        q.stunUntil = s.t + ARKC_RULES.stun;
        cue(s, found, "pulled", { who: id });
        cue(s, id, "pulled", { who: found });
      }
    }
  }
  // 解除：2 人が同じ入口の前で 3 秒
  for (const l of s.locks) {
    const doors = arkcDoorsOf(l.room).map((d) => d.id);
    for (const door of doors) {
      const crew = arkcAlive(s).filter((x) => arkcP(s, x).unlocking?.door === door);
      for (const x of crew) {
        const p = arkcP(s, x);
        if (!p.pos || dist(p.pos, ARKC_DOORS[door].center) > ARKC_RULES.doorReach + 0.6) p.unlocking = undefined;
      }
      const ok = crew.filter((x) => arkcP(s, x).unlocking);
      if (ok.length >= 2) {
        const since = Math.max(...ok.slice(0, 2).map((x) => arkcP(s, x).unlocking!.started));
        if (s.t - since >= ARKC_RULES.unlockHold) {
          l.until = s.t - 1;
          const pair = ok.slice(0, 2);
          for (const x of pair) { arkcP(s, x).unlocking = undefined; arkcP(s, x).stats.unlocks++; }
          // 黒も手伝えるので「白と確定」ではなく「かなり信用する」
          suspect(s, pair[0], pair[1], -60);
          suspect(s, pair[1], pair[0], -60);
          for (const x of ok.slice(2)) arkcP(s, x).unlocking = undefined;
          s.log.push({ at: s.t, round: s.round, kind: "unlock", by: pair[0], target: pair[1], area: l.room });
          pushEvent(s, { kind: "unlock", room: l.room, by: pair });
        }
      } else for (const x of ok) if (x !== "hero" && s.t - arkcP(s, x).unlocking!.started > ARKC_RULES.unlockWait) arkcP(s, x).unlocking = undefined;
    }
  }
  s.locks = s.locks.filter((l) => l.until > s.t);
  for (const id of s.players) {
    const p = arkcP(s, id);
    if (p.unlocking && !arkcLocked(s, ARKC_DOORS[p.unlocking.door].room)) p.unlocking = undefined;
  }
  // 死体の発見：黒以外が近く（見える 4 マス以内）に来ると自動で報告
  for (const b of s.bodies.filter((b) => !b.found)) {
    const finder = arkcAlive(s).find((id) => {
      const p = arkcP(s, id);
      return !arkcBlack(p.role) && !!p.pos && !p.transit && (p.hiddenUntil ?? 0) <= s.t && dist(p.pos, b.pos) <= ARKC_RULES.reportRange && ark2Sight(p.pos, b.pos, ARKC_RULES.reportRange + 0.5);
    });
    if (!finder) continue;
    b.found = { by: finder, at: s.t };
    for (const x of s.players) suspect(s, x, finder, -100, true);
    // 死体の近くにいたのに報告しなかった人を、見つけた人が疑う
    for (const other of arkcAlive(s)) if (other !== finder && arkcVisible(s, finder, other) && dist(arkcP(s, other).pos!, b.pos) <= 6) suspect(s, finder, other, 25);
    pushEvent(s, { kind: "body", by: [finder], victim: b.id, area: b.area, pos: b.pos });
    // 発表を聞いた白は、倒れる少し前にそばにいた人を思い出す（自分が見ていた時だけ）
    for (const w of arkcAlive(s)) {
      const n = arkcP(s, w).near?.[b.id];
      if (n && n.who !== w && b.at - n.at < 25000 && n.at <= b.at + 1000) suspect(s, w, n.who, 30 + sense(s, w, "logic") * 3);
      // 消毒した直後の医務室で倒れた：一緒に操作した相手の細工を疑う
      const c = arkcP(s, w).cleanedWith;
      if (c && b.area === "medical" && b.at >= c.at && b.at - c.at < ARKC_RULES.clean) suspect(s, w, c.who, 70);
    }
  }
  // 隠れ場所の前を通ると「ガサッ」
  for (const id of arkcAlive(s)) {
    const p = arkcP(s, id);
    if (!p.pos || (p.hiddenUntil ?? 0) > s.t || p.transit) continue;
    for (const [spot, h] of ARKC_HIDES.entries()) {
      if (dist(p.pos, h.pos) > ARKC_RULES.rustle) continue;
      if (!s.players.some((x) => x !== id && arkcP(s, x).hideSpot === spot && (arkcP(s, x).hiddenUntil ?? 0) > s.t)) continue;
      const last = [...s.cues].reverse().find((c) => c.to === id && c.kind === "rustle");
      if (!last || s.t - last.at > 4000) cue(s, id, "rustle", { pos: h.pos });
    }
  }
  // 電磁波で光っている間に感染者が見えた白は、その人を黒と確定する
  if (s.bellUntil > s.t) for (const k of s.players.filter((x) => arkcP(s, x).role === "killer" && arkcP(s, x).alive))
    for (const w of watchers(s, k)) suspect(s, w, k, 100, true);
  gadgetStep(s);
  // NPC
  for (const id of s.players) {
    if (id === "hero" && s.live) continue;
    const p = arkcP(s, id);
    if (p.nextThink > s.t) continue;
    p.nextThink = s.t + Math.floor((450 + Math.floor(rng(s).next() * 450)) * lvOf(s, id).think);
    if (p.alive) think(s, id);
    else ghostThink(s, id);
  }
}
/** 消毒が細工だと知っているか（細工した本人と、その人の正体を知っている黒の仲間だけ） */
export const arkcKnowsRig = (s: ArkcState, id: CharId): boolean =>
  !!s.cleanFake && arkcBlack(arkcP(s, id).role) && s.log.some((e) => e.gadget === "disinfect" && e.trick && e.at === (s.cleanUntil ?? 0) - ARKC_RULES.clean && (e.by === id || arkcP(s, id).knows.includes(e.by)));
/** 協力者のそば（見える 9 マス）に感染者がいるか＝ロックの待ち時間が早く回っているか */
export const arkcKillerNear = (s: ArkcState, id: CharId): boolean => {
  const me = arkcP(s, id).pos;
  return !!me && s.players.some((x) => { const q = arkcP(s, x); return q.role === "killer" && !!q.pos && !q.transit && ark2Sight(me, q.pos, ARKC_RULES.nearKiller); });
};
/**
 * 協力者と感染者が、互いの正体を知る。感染者どうしは始めから知り合いなので、1 人に届けばもう 1 人の感染者とも互いに分かる
 *（仮の決め。1 人だけに伝わる形だと、もう 1 人の感染者が後から誤爆する）
 */
export function arkcMeet(s: ArkcState, accomplice: CharId, killer: CharId): void {
  const p = arkcP(s, accomplice);
  if (p.role !== "accomplice" || arkcP(s, killer).role !== "killer") return;
  for (const x of [killer, ...arkcP(s, killer).knows.filter((k) => arkcP(s, k).role === "killer")]) {
    if (p.knows.includes(x)) continue;
    p.knows.push(x);
    if (!arkcP(s, x).knows.includes(accomplice)) arkcP(s, x).knows.push(accomplice);
    s.log.push({ at: s.t, round: s.round, kind: "know", by: accomplice, target: x });
    cue(s, accomplice, "know", { who: x });
    cue(s, x, "know", { who: accomplice, by: x === killer ? undefined : killer });
  }
}
/**
 * 入れない部屋の中にいる人を、いちばん近い入口の前へ出す：封鎖された部屋は全員、ロック中の部屋は白だけ（黒は残れる）。
 * ロックの瞬間だけでなく毎回見る（扉をまたいで歩いている途中だった人・封鎖の中に置かれていた古いセーブも出す）
 */
function evict(s: ArkcState): void {
  if (!s.sealed.length && !s.locks.length) return;
  for (const id of arkcAlive(s)) {
    const p = arkcP(s, id);
    if (!p.pos || p.transit || !arkcBlocked(s, id, p.pos)) continue;
    const room = arkcRoomAt(p.pos)!;
    const d = arkcDoorsOf(room).sort((a, b) => dist(a.inside, p.pos!) - dist(b.inside, p.pos!)).find((x) => !arkcBlocked(s, id, x.outside));
    if (!d) continue;
    p.pos = freeNear(s, id, d.outside) ?? { ...d.outside };
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.inspecting = p.using = undefined;
    p.goal = undefined;
  }
}
function freeNear(s: ArkcState, who: CharId, p: Ark2Point): Ark2Point | null {
  for (let r = 0; r < 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const q = { x: p.x + dx, y: p.y + dy };
    if (!ark2Floor(q) || arkcBlocked(s, who, q)) continue;
    if (arkcAlive(s).some((id) => arkcP(s, id).pos && arkcP(s, id).pos!.x === q.x && arkcP(s, id).pos!.y === q.y)) continue;
    return q;
  }
  return null;
}

// ---------------------------------------------------------------- 部屋の仕掛け・近くの人に知らせる（2026-12-23 本人の表と見本）
const PASSIVE_HOLD = (kind: ArkcGadget) => (kind === "disinfect" ? ARKC_RULES.cleanHold : ARKC_RULES.gadgetHold);
function gadgetStep(s: ArkcState): void {
  for (const id of s.players) {
    const p = arkcP(s, id), u = p.using;
    if (!u) continue;
    const g = arkcGadget(u.kind);
    const reach = u.kind === "disinfect" ? ARKC_RULES.cleanReach : ARKC_RULES.gadgetReach;
    if (!p.alive || !p.pos || dist(p.pos, g.pos) > reach + 0.6) { p.using = undefined; continue; }
    if (arkcGadgetUsed(s, u.kind)) { p.using = undefined; cue(s, id, "used"); continue; }
    if (u.kind === "disinfect") {
      if (id !== "hero" && s.t - u.started > ARKC_RULES.cleanWait) p.using = undefined;
      continue;
    }
    if (s.t - u.started >= PASSIVE_HOLD(u.kind)) { p.using = undefined; gadgetDone(s, id, u); }
  }
  // 消毒装置：2 人がそろって 3 秒
  const crew = arkcAlive(s).filter((x) => arkcP(s, x).using?.kind === "disinfect");
  if (crew.length >= 2) {
    const pair = crew.sort((a, b) => arkcP(s, a).using!.started - arkcP(s, b).using!.started).slice(0, 2);
    if (s.t - arkcP(s, pair[1]).using!.started >= ARKC_RULES.cleanHold) {
      const rig = pair.filter((x) => arkcP(s, x).using!.rig);
      (s.used ??= {}).disinfect = s.round;
      s.cleanUntil = s.t + ARKC_RULES.clean;
      s.cleanFake = rig.length > 0;
      s.cleanBy = pair;
      for (const x of crew) arkcP(s, x).using = undefined;
      for (const [i, x] of pair.entries()) {
        const mate = pair[1 - i];
        arkcP(s, x).cleanedWith = { who: mate, at: s.t };
        suspect(s, x, mate, -40);
        // 相手が細工した時、正体の分かっている黒の仲間どうしなら伝わる（白には「消毒した」と見える）
        if (rig.includes(x)) cue(s, x, "rigged", { who: x });
        else cue(s, x, rig.includes(mate) && arkcBlack(arkcP(s, x).role) && arkcP(s, x).knows.includes(mate) ? "rigged" : "clean", { who: mate });
        s.log.push({ at: s.t, round: s.round, kind: "gadget", gadget: "disinfect", by: x, target: mate, trick: rig.includes(x) || undefined });
      }
      // 細工した事は、正体の分かっている黒の仲間にだけ伝わる
      if (rig.length) for (const x of s.players) if (!pair.includes(x) && arkcBlack(arkcP(s, x).role) && rig.some((r) => arkcP(s, x).knows.includes(r))) cue(s, x, "rigged", { who: rig[0] });
    }
  }
  // にせの悲鳴：本物と同じ記録・同じ合図（見分ける手がかりは出さない）
  for (const plan of (s.screamPlan ?? []).filter((x) => x.at <= s.t)) {
    const area = ARK2_AREAS.find((a) => a.id === plan.room)!;
    const pos = nearFloor({ x: (area.rect[0] + area.rect[2]) / 2, y: (area.rect[1] + area.rect[3]) / 2 }) ?? area.terminal;
    s.screams.push({ at: s.t, pos: { ...pos }, round: s.round });
    const lg = [...s.log].reverse().find((e) => e.gadget === "cast" && e.trick && e.by === plan.by);
    if (lg) lg.played = true;
    for (const x of s.players) if (arkcP(s, x).pos && dist(arkcP(s, x).pos!, pos) <= ARKC_RULES.scream) cue(s, x, "scream", { pos: { ...pos } });
  }
  s.screamPlan = (s.screamPlan ?? []).filter((x) => x.at > s.t);
  // 狙う合図の位置：黒の仲間のだれかに見えている間だけ新しくなる
  s.aims = (s.aims ?? []).filter((a) => a.until > s.t && arkcP(s, a.target).alive);
  for (const a of s.aims) {
    const q = arkcP(s, a.target);
    if (q.pos && [a.by, ...arkcP(s, a.by).knows].some((x) => arkcP(s, x).alive && arkcVisible(s, x, a.target))) a.pos = { ...q.pos };
  }
}
function gadgetDone(s: ArkcState, id: CharId, u: NonNullable<ArkcPlayer["using"]>): void {
  const p = arkcP(s, id), black = arkcBlack(p.role), g = arkcGadget(u.kind);
  (s.used ??= {})[u.kind] = s.round;
  s.log.push({ at: s.t, round: s.round, kind: "gadget", gadget: u.kind, by: id, target: u.target, area: u.room, trick: (black && (u.kind === "cast" || u.kind === "lab")) || undefined, ...(black && u.kind === "cast" ? { played: false } : {}) });
  switch (u.kind) {
    case "radar":
      p.radarUntil = s.t + ARKC_RULES.radar;
      cue(s, id, "radar");
      if (id !== "hero" || !s.live) afterRadar(s, id);
      return;
    case "lab":
      if (black) {
        if (p.role === "killer") p.readyAt = Math.min(p.readyAt, s.t);
        else p.lockReadyAt = Math.min(p.lockReadyAt, s.t);
        cue(s, id, "drug");
      } else {
        p.immuneUntil = s.t + ARKC_RULES.immune;
        cue(s, id, "immune");
      }
      return;
    case "crystal": {
      const q = s.p[u.target!];
      if (!q) return;
      // 水晶は抗体を映す：協力者は感染していないので、白が見ると白と出る（仮の決め）
      const side = q.role === "killer" ? "black" : "white";
      (p.reads ??= {})[u.target!] = black ? { side: arkcBlack(q.role) ? "black" : "white", role: q.role } : { side };
      if (black && arkcBlack(q.role) && !p.knows.includes(u.target!)) p.hunch = [...new Set([...(p.hunch ?? []), u.target!])];
      suspect(s, id, u.target!, side === "black" ? 100 : -60, side === "black");
      cue(s, id, "read", { who: u.target });
      return;
    }
    case "mist":
      s.mistUntil = s.t + ARKC_RULES.mist;
      for (const x of s.players) if (arkcP(s, x).pos && arkcRoomAt(arkcP(s, x).pos!) === "garden") cue(s, x, "mist");
      return;
    case "cast":
      if (black) {
        (s.screamPlan ??= []).push({ at: s.t + ARKC_RULES.screamDelay, room: u.room!, by: id });
        cue(s, id, "castSet", { room: u.room });
      } else {
        s.gatherUntil = s.t + ARKC_RULES.gather;
        pushEvent(s, { kind: "gather", room: g.room });
      }
      return;
    case "blackout":
      s.darkUntil = s.t + ARKC_RULES.dark;
      pushEvent(s, { kind: "blackout" });
      return;
  }
}
/** 声が届く人（4 マス以内で、お互いが見える所） */
export function arkcHearers(s: ArkcState, id: CharId): CharId[] {
  const p = arkcP(s, id);
  if (!p.pos) return [];
  return arkcAlive(s).filter((x) => {
    const q = arkcP(s, x);
    return x !== id && !!q.pos && !q.transit && (q.hiddenUntil ?? 0) <= s.t && dist(q.pos, p.pos!) <= ARKC_RULES.tellRange && ark2Sight(p.pos!, q.pos, ARKC_RULES.tellRange + 0.5);
  });
}
/**
 * 話を信じるか：話し手への信用（仲・自分が見てきた事）と聞き手の疑い深さ、相手を前からどう見ていたかだけで決める。
 * 話し手や名指しされた人の本当の役職は見ない。
 */
function believes(s: ArkcState, id: CharId, from: CharId, target: CharId): boolean {
  const p = arkcP(s, id), pr = person(id);
  const spk = p.susp[from] ?? 0, cur = p.susp[target] ?? 0;
  if (spk >= 60) return false;
  let v = 52 + ((p.friend?.[from] ?? 50) - 50) * 0.5 - spk * 0.35 - ((pr.suspicion ?? 50) - 50) * 0.4 + cur * 0.3 - ((p.friend?.[target] ?? 50) - 50) * 0.35;
  // 別の人からも同じ名前を聞いていれば信じやすい
  const also = new Set((s.says ?? []).filter((x) => !x.back && x.target === target && x.from !== from && x.hear.some((h) => h.id === id)).map((x) => x.from)).size;
  v += also * 14;
  if (cur <= -90) v -= 40;
  return v + rng(s).int(-14, 14) >= 50;
}
function tell(s: ArkcState, id: CharId, target: CharId): void {
  const p = arkcP(s, id);
  p.tellReadyAt = s.t + ARKC_RULES.tellCd;
  const hear: ArkcSay["hear"] = [];
  const all = arkcHearers(s, id);
  for (const x of all) {
    if (x === target) continue;
    const q = arkcP(s, x);
    if (x === "hero" && s.live) { hear.push({ id: x, ok: false }); continue; } // 主人公は自分で決める
    const ok = believes(s, x, id, target);
    hear.push({ id: x, ok });
    if (ok) suspect(s, x, target, Math.max(0, Math.round(66 + (sense(s, x, "observation") - 6) * 2 - Math.max(0, q.susp[target] ?? 0))));
    else suspect(s, x, id, (q.susp[target] ?? 0) <= -50 ? 14 : 5);
    // 黒の NPC は、自分か仲間の名前を耳にした時だけ「疑われている」と気づく
    if (arkcBlack(q.role) && q.knows.includes(target)) { q.heatAt = s.t; q.accuser = id; }
  }
  (p.told ??= {})[target] = [...new Set([...(p.told[target] ?? []), ...all])];
  s.says = [...(s.says ?? []).slice(-30), { id: ++s.seq, from: id, target, at: s.t, hear }];
  s.log.push({ at: s.t, round: s.round, kind: "tell", by: id, target });
  // 名指しされた本人が聞こえていれば、言い返す
  if (all.includes(target) && !(target === "hero" && s.live)) {
    const q = arkcP(s, target);
    q.heatAt = s.t;
    q.accuser = id;
    suspect(s, target, id, 22);
    s.says.push({ id: ++s.seq, from: target, target: id, at: s.t + 1400, hear: [], back: true });
  }
}

// ---------------------------------------------------------------- NPC の考え（設計書 9 章：優先順の上から選ぶ）
function stampIf(s: ArkcState, id: CharId, kind: Ark2StampKind, chance = 1): void {
  const p = arkcP(s, id);
  if ((p.nextStamp ?? 0) > s.t || !rng(s).chance(chance)) return;
  arkcAct(s, id, { t: "stamp", kind });
}
const reachable = (s: ArkcState, id: CharId, q: Ark2Point) => ark2Floor(q) && !arkcBlocked(s, id, q);
function wanderGoal(s: ArkcState, id: CharId): Ark2Point | undefined {
  const p = arkcP(s, id);
  const opts = ARKC_NAV.filter((q) => reachable(s, id, q) && (!p.pos || dist(q, p.pos) > 8) && arkcRoomAt(q) !== "power");
  return opts.length ? { ...rng(s).pick(opts) } : undefined;
}
function fleeGoal(s: ArkcState, id: CharId, from: Ark2Point): Ark2Point | undefined {
  const p = arkcP(s, id);
  if (!p.pos) return undefined;
  const here = dist(p.pos, from);
  let best: Ark2Point | undefined, score = -1e9;
  for (const q of ARKC_NAV) {
    if (!reachable(s, id, q)) continue;
    const away = dist(q, from), mine = dist(q, p.pos);
    if (away < here + 4 || mine < 8 || mine > 26) continue;
    // 逃げる向きが追手の方へ向かっていないこと
    const dot = (q.x - p.pos.x) * (p.pos.x - from.x) + (q.y - p.pos.y) * (p.pos.y - from.y);
    let sc = away - mine * 0.35 + (dot > 0 ? 8 : -10) + rng(s).next() * 4;
    if (arkcRoomAt(q) === "power") sc -= 30; // 袋小路は避ける
    // 人がいる所へ（見られていると黒は手を出しにくい）。信用できる白ならなお良い
    for (const o of arkcAlive(s)) {
      if (o === id || !arkcVisible(s, id, o) || dist(arkcP(s, o).pos!, q) >= 8 || dist(arkcP(s, o).pos!, from) < 6) continue;
      const v = p.susp[o] ?? 0;
      sc += v <= -50 ? 7 : v < 25 ? 3 : -6;
    }
    if (sc > score) { score = sc; best = q; }
  }
  return best ? { ...best } : wanderGoal(s, id);
}
function think(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id);
  if (!p.pos || p.transit || (p.stunUntil ?? 0) > s.t || p.locking) return;
  rememberNear(s, id);
  if (p.role === "killer") return thinkKiller(s, id);
  if (p.role === "accomplice") return thinkAccomplice(s, id);
  return thinkWhite(s, id);
}
/** 見えている人が、だれと 2 人きりでいるかを覚える（後で倒れて見つかった時に「最後に一緒にいた人」を疑う） */
function rememberNear(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id);
  if (arkcBlack(p.role) || stat(id, "observation") < 4) return;
  const seen = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o));
  p.near ??= {};
  for (const o of seen) {
    const by = seen.filter((x) => x !== o && dist(arkcP(s, x).pos!, arkcP(s, o).pos!) <= 3.5);
    if (by.length === 1 && dist(arkcP(s, o).pos!, p.pos!) > 3.5) p.near[o] = { who: by[0], at: s.t };
    else delete p.near[o];
  }
}
/** 白の NPC が今いちばん怖い相手 */
function threatOf(s: ArkcState, id: CharId): { pos: Ark2Point; who?: CharId; level: number } | null {
  const p = arkcP(s, id), me = p.pos!;
  const pr = person(id);
  const timid = (100 - (pr.risk ?? 50)) / 100;
  let worst: { pos: Ark2Point; who?: CharId; level: number } | null = null;
  const consider = (pos: Ark2Point, level: number, who?: CharId) => { if (!worst || level > worst.level) worst = { pos, level, who }; };
  const friendsNear = arkcAlive(s).filter((o) => o !== id && (p.susp[o] ?? 0) <= -50 && arkcP(s, o).pos && dist(arkcP(s, o).pos!, me) <= 5).length;
  // 人の輪の中（見えている 2 人以上が 5 マス以内）なら、近づく人を怖がりにくい
  const crowd = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 25 && dist(arkcP(s, o).pos!, me) <= 5).length;
  const wary = alertOf(s, id) * lvOf(s, id).wary;
  p.lastSeen ??= {};
  for (const o of arkcAlive(s)) {
    if (o === id || !arkcVisible(s, id, o)) continue;
    const q = arkcP(s, o), d = dist(q.pos!, me);
    const sus = p.susp[o] ?? 0;
    const last = p.lastSeen[o];
    const approaching = !!last && s.t - last.at < 2500 && last.d - d >= 1;
    p.lastSeen[o] = { d, at: s.t };
    // 赤いランプの部屋から出てきた・ロック中の部屋にいる人は黒
    const room = arkcRoomAt(q.pos!);
    if (room && arkcLocked(s, room) && arkcRoomAt(me) !== room) { suspect(s, id, o, 100, true); consider(q.pos!, 5, o); continue; }
    if (sus <= -50) continue;
    // 友好度：仲の良い人が近づいても逃げにくい（設計書 10 章 案B）
    const fr = (p.friend?.[o] ?? 50) - 50;
    if (sus >= 60 && d <= 10) consider(q.pos!, 3 + sus / 50, o);
    else if (sus >= 25 && d <= 5 && approaching) consider(q.pos!, 2, o);
    else if (approaching && wary && d <= 4 + sense(s, id, "observation") * 0.3 && crowd < 1 && !friendsNear && fr < 40) {
      suspect(s, id, o, 3);
      consider(q.pos!, 1.5 + timid * wary, o);
    } else if (approaching && d <= 4 && !friendsNear && timid > 0.45 && fr < 25) {
      suspect(s, id, o, 4);
      consider(q.pos!, 1 + timid, o);
    }
  }
  for (const sc of s.screams) if (sc.round === s.round && s.t - sc.at < 3500 && dist(sc.pos, me) <= ARKC_RULES.scream) consider(sc.pos, 2.5 + timid);
  if (s.bellUntil > s.t) for (const k of s.players.filter((x) => arkcP(s, x).role === "killer" && arkcP(s, x).alive && arkcP(s, x).pos))
    if (dist(arkcP(s, k).pos!, me) <= 20) consider(arkcP(s, k).pos!, 3.5, k);
  return worst;
}
/** 白の警戒の強さ（0〜1）：このラウンドに悲鳴を聞いた・死体が見つかった・ロックがあった後は、ひとりの時に近づく人を避ける */
function alertOf(s: ArkcState, id: CharId): number {
  const recent = (at: number) => s.t - at < 60000;
  let a = 0;
  if (s.events.some((e) => e.round === s.round && (e.kind === "body" || e.kind === "lock" || e.kind === "blackout") && recent(e.at))) a = 0.7;
  if (s.cues.some((c) => c.to === id && (c.kind === "scream" || c.kind === "saved") && recent(c.at))) a = 1;
  a = Math.max(a, s.round > 1 ? 0.6 : 0.4);
  return a;
}
/** 近くの人に「〇〇、怪しいかも」と知らせる。白は自分が疑っている人だけ、黒は疑われた時や口のうまい人が別の人の名前を出す */
function tellIf(s: ArkcState, id: CharId): boolean {
  const p = arkcP(s, id), pr = person(id);
  if ((p.tellReadyAt ?? 0) > s.t) return false;
  const hear = arkcHearers(s, id);
  if (!hear.length) return false;
  const say = (target: CharId) => {
    if (!arkcValid(s, id, { t: "tell", target })) return false;
    arkcAct(s, id, { t: "tell", target });
    return true;
  };
  if (!arkcBlack(p.role)) {
    const list = (Object.entries(p.susp) as [CharId, number][]).filter(([k, v]) => v >= 60 && arkcP(s, k).alive).sort((a, b) => b[1] - a[1]);
    for (const [k, v] of list) {
      const fresh = hear.filter((x) => x !== k && !(p.told?.[k] ?? []).includes(x) && (p.susp[x] ?? 0) < 60);
      if (!fresh.length) continue;
      // 確かに見た時はすぐ、そうでなければ物おじしない人ほど口に出す
      if (v >= 100 ? rng(s).chance(0.75) : rng(s).chance(0.06 + (pr.dominance ?? 50) / 400)) return say(k);
    }
    return false;
  }
  const lie = (pr.scheming ?? 50) / 100, honest = (pr.honesty ?? 50) / 100;
  const hot = s.t - (p.heatAt ?? -1e9) < 40000;
  if (!rng(s).chance(hot ? 0.12 + lie * 0.45 : lie * 0.03)) return false;
  // 仲の良い主人公が聞いている時は、無実の人の名前を出すのを控える（素直でない人はたまに言う。2026-12-23 本人）
  if (hear.includes("hero") && (p.friend?.hero ?? 50) >= 70 && !rng(s).chance(0.12 * (1 - honest) + 0.02)) return false;
  const pool = s.players.filter((x) => x !== id && arkcP(s, x).alive && !p.knows.includes(x) && !(p.told?.[x] ?? []).some((h) => hear.includes(h)) && !(x === "hero" && (p.friend?.hero ?? 50) >= 70));
  // 疑われたら言い出した人に返す。そうでなければ、その場にいない人の名前を出す（言い返されない）
  const target = hot && p.accuser && pool.includes(p.accuser) ? p.accuser : pool.filter((x) => !hear.includes(x)).sort((a, b) => (p.friend?.[a] ?? 50) - (p.friend?.[b] ?? 50))[rng(s).int(0, 2)];
  return target ? say(target) : false;
}
/** 仕掛けへ行く・使う。使ったら true */
function useGadget(s: ArkcState, id: CharId, kind: ArkcGadget): boolean {
  const p = arkcP(s, id), black = arkcBlack(p.role);
  let m: ArkcMove = { t: "gadget", kind };
  if (kind === "crystal") {
    const known = p.reads ?? {};
    const pool = s.players.filter((x) => x !== id && arkcP(s, x).alive && !known[x] && !p.knows.includes(x) && Math.abs(p.susp[x] ?? 0) < 90);
    if (!pool.length) return false;
    // 白は怪しいと思っている人から、黒は疑い深い厄介な相手から見る
    const target = pool.sort((a, b) => (black ? stat(b, "logic") - stat(a, "logic") : (p.susp[b] ?? 0) - (p.susp[a] ?? 0)))[rng(s).chance(0.7) ? 0 : rng(s).int(0, pool.length - 1)];
    m = { t: "gadget", kind, target };
  } else if (kind === "cast" && black) {
    // 人を走らせたい部屋：自分から離れた、いま入れる部屋
    const rooms = ROOM_IDS.filter((r) => r !== "lounge" && !arkcSealed(s, r));
    m = { t: "gadget", kind, room: rng(s).pick(rooms) };
  } else if (kind === "disinfect" && black) {
    m = { t: "gadget", kind, rig: (person(id).scheming ?? 50) >= 45 || rng(s).chance(0.4) };
  }
  if (!arkcValid(s, id, m)) return false;
  arkcAct(s, id, m);
  return true;
}
/** 仕掛けのうち、いま行く値打ちのある物（近くにある物だけ。遠くの部屋の様子は知らない） */
function gadgetWish(s: ArkcState, id: CharId): ArkcGadget | null {
  const p = arkcP(s, id), me = p.pos!, pr = person(id), black = arkcBlack(p.role);
  const body = s.events.some((e) => e.round === s.round && e.kind === "body");
  const smart = stat(id, "strategy") / 10;
  const ready = p.role === "killer" ? p.readyAt - s.t : p.lockReadyAt - s.t;
  let best: ArkcGadget | null = null, score = 0.45;
  for (const g of ARKC_GADGETS) {
    if (g.kind === "emp" || arkcGadgetUsed(s, g.kind) || arkcSealed(s, g.room) || (g.use === "black" && !black) || !reachable(s, id, g.pos)) continue;
    const d = dist(g.pos, me);
    if (d > (black && g.kind === "blackout" ? 34 : 24)) continue;
    let v = 0;
    if (g.kind === "lab") v = black ? (ready > 9000 ? 0.75 + smart * 0.4 : 0) : 0.45 + (100 - (pr.risk ?? 50)) / 250;
    else if (g.kind === "crystal") v = 0.35 + smart * 0.5;
    else if (g.kind === "radar") v = black ? (ready < 8000 ? 0.7 : 0.3) : 0.3 + smart * 0.3;
    else if (g.kind === "disinfect") {
      const others = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 40 && dist(arkcP(s, o).pos!, g.pos) <= 12);
      const waiting = others.some((o) => arkcP(s, o).using?.kind === "disinfect");
      v = waiting ? 1.1 : others.length ? 0.62 + (black ? smart * 0.3 : 0.15) : 0;
    } else if (g.kind === "mist") v = black ? (ready < 4000 && arkcRoomAt(me) === "garden" ? 0.8 : 0) : 0.2;
    else if (g.kind === "cast") v = black ? 0.35 + smart * 0.35 : body ? 0.5 + (pr.dominance ?? 50) / 300 : 0.15;
    else if (g.kind === "blackout") v = ready < 14000 ? 0.6 + smart * 0.4 : 0.35;
    v -= d * 0.012;
    if (v > score) { score = v; best = g.kind; }
  }
  return best;
}
/** 仕掛けへ向かっている間の動き。続ける時は true */
function gadgetMode(s: ArkcState, id: CharId, chance: number): boolean {
  const p = arkcP(s, id), me = p.pos!;
  if (p.using) return true;
  if (p.mode !== "gadget" || !p.gad) {
    // 消毒装置の前で相方を待っている人が見えたら、手伝いに行きやすい
    const waiting = arkcAlive(s).some((o) => o !== id && arkcP(s, o).using?.kind === "disinfect" && arkcVisible(s, id, o));
    if (!rng(s).chance(waiting ? 0.5 : chance)) return false;
    const kind = gadgetWish(s, id);
    if (!kind) return false;
    p.mode = "gadget";
    p.gad = kind;
    p.modeUntil = s.t + 14000;
  }
  const g = arkcGadget(p.gad);
  if (arkcGadgetUsed(s, g.kind) || (p.modeUntil ?? 0) < s.t || !reachable(s, id, g.pos)) { p.mode = undefined; p.gad = undefined; return false; }
  if (useGadget(s, id, g.kind)) { p.goal = undefined; return true; }
  // 装置の前が人でふさがっている時は、隣のマスへ
  const busy = arkcAlive(s).some((o) => o !== id && arkcP(s, o).pos && dist(arkcP(s, o).pos!, g.pos) < 0.5);
  p.goal = busy ? { ...(besideOf(s, id, g.pos) ?? g.pos) } : { ...g.pos };
  if (dist(me, p.goal) < 0.5) { p.mode = undefined; p.gad = undefined; return false; }
  return true;
}
function besideOf(s: ArkcState, id: CharId, c: Ark2Point): Ark2Point | null {
  const opts = [[1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1]].map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy }))
    .filter((q) => ark2Floor(q) && reachable(s, id, q) && !arkcAlive(s).some((o) => o !== id && arkcP(s, o).pos && dist(arkcP(s, o).pos!, q) < 0.5));
  return opts.sort((a, b) => dist(a, arkcP(s, id).pos!) - dist(b, arkcP(s, id).pos!))[0] ?? null;
}
/** レーダーで点を見た後の動き（点だけで名前は分からない） */
function afterRadar(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id);
  const dots = arkcAlive(s).filter((o) => o !== id && arkcP(s, o).pos).map((o) => arkcP(s, o).pos!);
  if (!dots.length) return;
  const rate = dots.map((q) => ({ q, n: dots.filter((x) => x !== q && dist(x, q) <= 7).length, d: dist(q, p.pos!) }));
  // 白は人の集まりへ、感染者はひとりきりの点へ
  const pick = rate.sort((a, b) => (arkcBlack(p.role) ? a.n - b.n : b.n - a.n) || a.d - b.d)[0];
  p.mode = "wander";
  p.goal = { ...(nearFloor(pick.q) ?? pick.q) };
  p.modeUntil = s.t + 12000;
}
/** ロックを解きに行く（黒は手伝って信用を得る）。動いたら true */
function helpUnlock(s: ArkcState, id: CharId, range: number): boolean {
  const p = arkcP(s, id), me = p.pos!;
  const lock = s.locks.find((l) => l.until > s.t);
  if (!lock) { if (p.mode === "unlock") p.mode = undefined; return false; }
  const d = arkcDoorsOf(lock.room).filter((d) => reachable(s, id, d.outside)).sort((a, b) => dist(a.outside, me) - dist(b.outside, me))[0];
  if (!d || dist(d.outside, me) > range) return false;
  const near = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o) && dist(arkcP(s, o).pos!, d.center) <= 6);
  const working = near.filter((o) => arkcP(s, o).unlocking).length;
  if (p.mode !== "unlock" && working >= 2) return false;
  p.mode = "unlock";
  p.target = lock.room as unknown as CharId;
  if (arkcValid(s, id, { t: "unlock", door: d.id })) { arkcAct(s, id, { t: "unlock", door: d.id }); stampIf(s, id, "help", 0.6); return true; }
  p.goal = { ...d.outside };
  return true;
}
function thinkWhite(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  const hidden = (p.hiddenUntil ?? 0) > s.t;
  const threat = threatOf(s, id);
  if (hidden) {
    // 隠れている間は、怖い相手が見えなくなって 5 秒たったら出る
    if (!threat && s.t - (p.hideAt ?? 0) > 5000 && rng(s).chance(0.35)) arkcAct(s, id, { t: "unhide" });
    return;
  }
  // 逃げながらでも、近くの人には伝える
  tellIf(s, id);
  // 医師のワクチン（危なそうな人・仲の良い人を優先）
  if (p.role === "knight" && p.shieldReadyAt <= s.t) {
    const cands = arkcAlive(s).filter((o) => arkcValid(s, id, { t: "shield", target: o }) && (p.susp[o] ?? 0) < 60 && (arkcP(s, o).shieldUntil ?? 0) <= s.t);
    const pick = cands.sort((a, b) => (p.friend?.[b] ?? 50) - (p.friend?.[a] ?? 50))[0];
    if (pick) { arkcAct(s, id, { t: "shield", target: pick }); return; }
  }
  if (p.unlocking || p.using) {
    // 試作抗体は作り終えれば助かるので、よほど近くなければ手を止めない
    if (threat && threat.level >= (p.using?.kind === "lab" ? 4 : 2) && dist(threat.pos, me) <= 9) arkcAct(s, id, { t: "cancel" });
    else { stampIf(s, id, "help", 0.12); return; }
  }
  if (p.ringing) return;
  // 1. 逃げる
  if (threat && threat.level >= 1.4) {
    if (threat.who && (p.susp[threat.who] ?? 0) >= 60) stampIf(s, id, "warn", 0.5);
    // 温室で追われたら、霧にまぎれる
    if (arkcRoomAt(me) === "garden" && arkcValid(s, id, { t: "gadget", kind: "mist" })) { arkcAct(s, id, { t: "gadget", kind: "mist" }); return; }
    // 慎重な人は近くの隠れ場所へ
    if ((pr.risk ?? 50) < 45 && (p.hideReadyAt ?? 0) <= s.t) {
      const spot = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 1.5 && arkcValid(s, id, { t: "hide", spot: i }) && dist(h.pos, threat.pos) > 4);
      if (spot >= 0) { arkcAct(s, id, { t: "hide", spot }); return; }
      const near = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 5 && dist(h.pos, threat.pos) > dist(me, threat.pos) && arkcValid(s, id, { t: "hide", spot: i }) === false && !s.players.some((x) => arkcP(s, x).hideSpot === i));
      if (near >= 0 && !arkcSealed(s, arkcRoomAt(ARKC_HIDES[near].pos))) { p.mode = "hide"; p.goal = { ...ARKC_HIDES[near].pos }; p.modeUntil = s.t + 3000; return; }
    }
    if (p.mode !== "flee" || !p.goal || (p.modeUntil ?? 0) < s.t || dist(p.fleeFrom ?? threat.pos, threat.pos) > 4 || dist(me, p.goal) < 3) {
      p.mode = "flee";
      p.fleeFrom = { ...threat.pos };
      p.goal = fleeGoal(s, id, threat.pos);
      p.modeUntil = s.t + 3500;
    }
    return;
  }
  if (p.mode === "hide" && p.goal && (p.modeUntil ?? 0) > s.t) {
    const spot = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 1.5 && arkcValid(s, id, { t: "hide", spot: i }));
    if (spot >= 0) arkcAct(s, id, { t: "hide", spot });
    return;
  }
  if (p.mode === "flee" && (p.modeUntil ?? 0) > s.t && p.goal) return;
  // 2. ロックを解く
  if (helpUnlock(s, id, 28)) return;
  // 3. 電磁波（死体が見つかった後、大胆な人が 1 人だけ）
  if (s.bellRound !== s.round && s.events.some((e) => e.round === s.round && e.kind === "body")) {
    const claim = s.bellClaim;
    const claimed = claim && claim.round === s.round && claim.id !== id && arkcP(s, claim.id).alive && s.t - claim.at < 30000;
    if (!claimed && (pr.risk ?? 50) >= 55 && dist(me, ARKC_BELL) <= 40) {
      s.bellClaim = { id, round: s.round, at: claim?.id === id ? claim.at : s.t };
      if (arkcValid(s, id, { t: "bell" })) { arkcAct(s, id, { t: "bell" }); return; }
      p.mode = "bell";
      p.goal = { ...ARKC_BELL };
      return;
    }
  }
  // 4. 近くの仕掛け
  if (gadgetMode(s, id, 0.09)) return;
  // 5. 「ここに集まって」の放送（人の話に乗りやすい人から）
  if ((s.gatherUntil ?? 0) > s.t && dist(me, arkcGadget("cast").pos) <= 45 && reachable(s, id, arkcGadget("cast").pos) && (pr.suspicion ?? 50) < 85) {
    if (p.mode !== "gather" || !p.goal) {
      const c = arkcGadget("cast").pos;
      p.mode = "gather";
      p.goal = { ...(nearFloor({ x: c.x + rng(s).int(-4, 4), y: c.y + rng(s).int(0, 3) }) ?? c) };
    }
    return;
  }
  // 6. 信用できる人と一緒にいる（2 人ともその場で待ち続けないよう、少し休んだら連れ立って歩く）
  if (p.mode === "lead" && p.goal && (p.modeUntil ?? 0) > s.t && dist(me, p.goal) >= 1.5) return;
  const buddy = arkcAlive(s)
    .filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 20 && ((p.susp[o] ?? 0) <= -50 || (p.friend?.[o] ?? 50) >= 60))
    .sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0];
  if (buddy && (pr.loyalty ?? 50) + (100 - (pr.risk ?? 50)) > 90) {
    const q = arkcP(s, buddy).pos!;
    p.mode = "follow";
    if (dist(q, me) > 3) { p.goal = { ...q }; p.restAt = undefined; }
    else strollWith(s, id);
    return;
  }
  // 7. 警戒している時は、人が集まっている所へ（黒は見られていると手を出しにくい）
  if (alertOf(s, id) > 0 && (pr.risk ?? 50) < 80) {
    const others = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 25);
    const hub = others
      .map((o) => ({ o, n: others.filter((x) => dist(arkcP(s, x).pos!, arkcP(s, o).pos!) <= 5).length }))
      .filter((x) => x.n >= 1)
      .sort((a, b) => b.n - a.n || dist(arkcP(s, a.o).pos!, me) - dist(arkcP(s, b.o).pos!, me))[0];
    if (hub) {
      const q = arkcP(s, hub.o).pos!;
      p.mode = "follow";
      if (dist(q, me) > 2.5) { p.goal = { ...q }; p.restAt = undefined; }
      else strollWith(s, id);
      return;
    }
  }
  // 8. 歩き回る（警戒している慎重な人は、人の通る廊下を選ぶ。部屋の奥でひとりになりにくい）
  if (alertOf(s, id) >= 0.6 && (pr.risk ?? 50) < 60 && (!p.goal || p.mode !== "wander" || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5)) {
    const hall = ARKC_NAV.filter((q) => !arkcRoomAt(q) && reachable(s, id, q) && dist(q, me) > 6 && dist(q, me) < 30);
    if (hall.length) {
      p.mode = "wander";
      p.goal = { ...rng(s).pick(hall) };
      p.modeUntil = s.t + rng(s).int(5000, 10000);
      return;
    }
  }
  if (!p.goal || p.mode !== "wander" || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5) {
    p.mode = "wander";
    p.goal = wanderGoal(s, id);
    p.modeUntil = s.t + rng(s).int(7000, 15000);
  }
}
/**
 * 仲間のそばに着いた後：前は互いに「そばにいる」だけで、2 人とも何十秒も立ち止まっていた（2026-12-24 本人「リチャードがロックを解除した後10秒くらい止まっていた」）。
 * 2 秒ほど休んだら 1 人が次の行き先を決めて歩き出し、近くの人は同じ所へ付いて行く。
 */
function strollWith(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!;
  const leader = arkcAlive(s).find((o) => o !== id && arkcP(s, o).mode === "lead" && !!arkcP(s, o).goal && arkcVisible(s, id, o) && dist(arkcP(s, o).pos!, me) <= 5 && (p.susp[o] ?? 0) < 25);
  if (leader) { p.goal = { ...arkcP(s, leader).goal! }; p.restAt = undefined; return; }
  p.restAt ??= s.t;
  if (s.t - p.restAt < 1800) return;
  p.restAt = undefined;
  const opts = ARKC_NAV.filter((q) => reachable(s, id, q) && dist(q, me) > 5 && dist(q, me) < 24 && arkcRoomAt(q) !== "power");
  p.mode = "lead";
  p.goal = opts.length ? { ...rng(s).pick(opts) } : wanderGoal(s, id);
  p.modeUntil = s.t + rng(s).int(5000, 9000);
}
/** 黒の仲間からの「狙う」合図（正体の分かっている仲間の分だけ） */
const aimFor = (s: ArkcState, id: CharId) => (s.aims ?? []).filter((a) => a.by !== id && a.until > s.t && arkcP(s, id).knows.includes(a.by)).at(-1);
/** 「狙う」に応えて動く遠さと、待ち時間があとどれだけなら先に寄るか */
const AIM_FAR = 45, AIM_SOON = 15000;
/** 主人公の「狙う」に、その仲間が応えて動けるか（画面の返事に使う。NPC の考えと同じ条件） */
export function arkcAimReply(s: ArkcState, mate: CharId, target: CharId): "go" | "wait" | "far" {
  const p = arkcP(s, mate), a = (s.aims ?? []).find((x) => x.target === target && x.until > s.t);
  if (!p.pos || !a) return "far";
  if (p.role === "killer") return p.readyAt - s.t > AIM_SOON ? "wait" : dist(a.pos, p.pos) > AIM_FAR ? "far" : "go";
  return p.lockReadyAt - s.t > 2500 || s.locks.some((l) => l.until > s.t) ? "wait" : dist(a.pos, p.pos) > 30 ? "far" : "go";
}
function aimIf(s: ArkcState, id: CharId, target: CharId, chance: number): void {
  if (!rng(s).chance(chance) || (s.aims ?? []).some((a) => a.target === target && a.until > s.t)) return;
  if (arkcValid(s, id, { t: "aim", target })) arkcAct(s, id, { t: "aim", target });
  arkcP(s, id).aimReadyAt = Math.max(arkcP(s, id).aimReadyAt ?? 0, s.t + 15000);
}
/**
 * 協力者がまだ分からない間、協力者かもしれない人にはすぐ手を出さない（むやみに誤爆しない）：自分から寄ってきた人はひと呼吸（1.8 秒）待つ。
 * 見える動きだけで決める。本当の役職は見ない
 */
function maybeHelper(s: ArkcState, id: CharId, o: CharId): boolean {
  const p = arkcP(s, id);
  if (p.hunch?.length || p.knows.some((x) => arkcP(s, x).role === "accomplice")) return false;
  if (s.t - (p.came?.[o] ?? -1e9) < 1800) return true;
  // 白だと分かる事をした人（自分から離れた・死体を見つけた・電磁波を使った）はすぐ狙う。そうでない人は、寄って逃げるかどうかを少し見る
  const white = s.t - (p.fled?.[o] ?? -1e9) < 20000 || s.events.some((e) => (e.kind === "body" || e.kind === "bell") && e.by?.includes(o));
  return !white && s.t - p.readyAt < 7000;
}
function watchComing(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!;
  p.lastSeen ??= {};
  p.came ??= {};
  for (const o of arkcAlive(s)) {
    if (o === id || !arkcVisible(s, id, o)) continue;
    const q = arkcP(s, o).pos!, d = dist(q, me), last = p.lastSeen[o];
    // 自分が追いかけて縮まった分は数えない：相手の歩いた向きが自分の方か
    if (last?.pos && s.t - last.at < 2500 && Math.abs(dist(last.pos, me) - d) >= 0.9) {
      if (dist(last.pos, me) > d) p.came[o] = s.t;
      else (p.fled ??= {})[o] = s.t; // 自分から離れて行く人は白らしい
    }
    p.lastSeen[o] = { d, at: s.t, pos: { ...q } };
  }
}
function thinkKiller(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  watchComing(s, id);
  const hidden = (p.hiddenUntil ?? 0) > s.t;
  const bold = (pr.risk ?? 50) >= 70;
  const ready = p.readyAt <= s.t;
  // 待ち伏せ中：前を白が通ったら飛び出す
  if (hidden) {
    if (ready) {
      const t = arkcAlive(s).find((o) => arkcValid(s, id, { t: "infect", target: o }));
      if (t && !allyOf(s, id, t) && watchers(s, id, [t]).length <= (bold ? 1 : 0)) { arkcAct(s, id, { t: "infect", target: t }); return; }
    }
    if (s.t - (p.hideAt ?? 0) > 13000) arkcAct(s, id, { t: "unhide" });
    return;
  }
  tellIf(s, id);
  if (p.unlocking || p.using) {
    // 手伝うふりの最中でも、相手と 2 人きりになったら手を止めて感染させる
    const alone = ready ? arkcAlive(s).find((o) => o !== id && !allyOf(s, id, o) && dist(arkcP(s, o).pos ?? { x: -99, y: -99 }, me) <= ARKC_RULES.reach && !watchers(s, id, [o]).length) : undefined;
    if (!alone) return;
    arkcAct(s, id, { t: "cancel" });
  }
  if (ready) {
    // 隣に獲物がいて、ほかに見ている白がいなければ感染させる（人目が多ければ待つ）
    const now = arkcAlive(s).filter((o) => !allyOf(s, id, o) && arkcValid(s, id, { t: "infect", target: o }));
    for (const o of now) if (watchers(s, id, [o]).length <= (bold ? 1 : 0) && !maybeHelper(s, id, o)) { arkcAct(s, id, { t: "infect", target: o }); p.mode = undefined; return; }
    // 獲物を選ぶ：見えている白のうち、ひとりきりの人。仲間の「狙う」と、水晶で医師と分かった人を先に
    p.giveUp ??= {};
    const aim = aimFor(s, id);
    const prey = arkcAlive(s)
      .filter((o) => o !== id && !allyOf(s, id, o) && arkcVisible(s, id, o) && (p.giveUp![o] ?? 0) <= s.t && !arkcBlocked(s, o, me))
      .map((o) => ({ o, d: dist(arkcP(s, o).pos!, me), w: watchers(s, o, [id]).filter((w) => w !== o).length, plus: (aim?.target === o ? 5 : 0) + (p.reads?.[o]?.role === "knight" ? 4 : 0) + (s.t - (p.fled?.[o] ?? -1e9) < 6000 ? 3 : 0) }))
      .filter((x) => x.w <= (bold ? 1 : 0) && x.d <= lvOf(s, id).sight)
      .sort((a, b) => a.d - a.plus - (b.d - b.plus))[0];
    if (prey) {
      if (p.target !== prey.o) { p.target = prey.o; p.huntSince = s.t; }
      p.mode = "hunt";
      // まっすぐ走らず、少しずれた所を通る（設計書 9 章）
      const q = arkcP(s, prey.o).pos!;
      p.goal = prey.d > 5 ? { ...(nearFloor({ x: q.x + rng(s).int(-2, 2), y: q.y + rng(s).int(-2, 2) }) ?? q) } : { ...q };
      if (prey.d > 6) aimIf(s, id, prey.o, 0.08);
      if (s.t - (p.huntSince ?? s.t) > lvOf(s, id).hunt) { p.giveUp[prey.o] = s.t + 12000; p.target = undefined; p.mode = undefined; }
      return;
    }
    // 仲間が「狙う」を出した相手の所へ追い込みに行く
    if (aim && dist(aim.pos, me) > 3 && dist(aim.pos, me) <= AIM_FAR && !arkcSealed(s, arkcRoomAt(aim.pos))) {
      p.mode = "aim";
      p.target = aim.target;
      p.goal = { ...(nearFloor(aim.pos) ?? aim.pos) };
      return;
    }
    // 調べる：近くの隠れ場所がガサッとしたら
    const rustled = [...s.cues].reverse().find((c) => c.to === id && c.kind === "rustle" && s.t - c.at < 2500);
    if (rustled?.pos) {
      const spot = ARKC_HIDES.findIndex((h) => dist(h.pos, rustled.pos!) < 0.5);
      if (spot >= 0 && arkcValid(s, id, { t: "inspect", spot }) && !watchers(s, id).length) { arkcAct(s, id, { t: "inspect", spot }); return; }
      if (spot >= 0) { p.goal = { ...ARKC_HIDES[spot].pos }; return; }
    }
    // 待ち伏せ：慎重で策略的な人は、近くの隠れ場所で待つ
    if (p.mode !== "ambush" && (pr.scheming ?? 50) >= 60 && rng(s).chance(0.08)) {
      const spot = ARKC_HIDES.map((h, i) => ({ h, i })).filter(({ h, i }) => dist(h.pos, me) <= 14 && !arkcSealed(s, arkcRoomAt(h.pos)) && !s.players.some((x) => arkcP(s, x).hideSpot === i)).sort((a, b) => dist(a.h.pos, me) - dist(b.h.pos, me))[0];
      if (spot) { p.mode = "ambush"; p.goal = { ...spot.h.pos }; p.target = undefined; p.modeUntil = s.t + 12000; return; }
    }
    if (p.mode === "ambush" && p.goal && (p.modeUntil ?? 0) > s.t) {
      const spot = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 1.5 && arkcValid(s, id, { t: "hide", spot: i }));
      if (spot >= 0 && !watchers(s, id).length) arkcAct(s, id, { t: "hide", spot });
      return;
    }
  } else {
    // 仲間が「狙う」を出した：もうすぐ動けるなら、先に近くへ寄っておく（前は待ち時間中の合図を無視していた）
    const aim = aimFor(s, id);
    if (aim && p.readyAt - s.t <= AIM_SOON && dist(aim.pos, me) <= AIM_FAR && !arkcSealed(s, arkcRoomAt(aim.pos))) {
      p.mode = "aim";
      p.target = aim.target;
      p.goal = dist(aim.pos, me) > 5 ? { ...(nearFloor(aim.pos) ?? aim.pos) } : undefined;
      return;
    }
    // 待ち時間中：ひとりきりの白を見つけたら、動ける仲間に合図する
    const lone = arkcAlive(s).find((o) => o !== id && !allyOf(s, id, o) && arkcVisible(s, id, o) && !watchers(s, o, [id]).length && p.readyAt - s.t > 6000);
    if (lone) aimIf(s, id, lone, 0.1);
    // 手伝って油断させる：人のいるロックの解除と消毒装置
    if ((pr.scheming ?? 50) >= 40 && arkcAlive(s).some((o) => o !== id && arkcVisible(s, id, o) && !!arkcP(s, o).unlocking) && helpUnlock(s, id, 12)) return;
  }
  if (gadgetMode(s, id, ready ? 0.05 : 0.14)) return;
  // 秘密通路：遠くへ行く時に、見られていなければ使う
  if (p.goal && dist(p.goal, me) > 30 && !watchers(s, id).length) {
    for (const [route, r] of ARK2_PASSAGES.entries()) {
      const from = r.exits.findIndex((e) => dist(e, me) <= 1.5);
      if (from < 0) continue;
      const to = r.exits.map((e, i) => ({ i, d: dist(e, p.goal!) })).sort((a, b) => a.d - b.d)[0];
      if (to.i !== from && to.d + 12 < dist(me, p.goal) && arkcValid(s, id, { t: "passage", route, to: to.i })) { arkcAct(s, id, { t: "passage", route, to: to.i }); return; }
    }
  }
  // クールダウン中は群れに混ざる（白のふり）
  if (!ready) {
    const crowd = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o)).sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0];
    if (crowd && rng(s).chance(0.6)) {
      p.mode = "blend";
      const q = arkcP(s, crowd).pos!;
      if (dist(q, me) > 4) p.goal = { ...q };
      return;
    }
  }
  if (!p.goal || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5 || p.mode === "hunt" || p.mode === "aim") {
    p.mode = "wander";
    p.goal = wanderGoal(s, id);
    p.modeUntil = s.t + rng(s).int(6000, 12000);
  }
}
/**
 * 協力者の支援：ロックの待ち時間が早く回るかどうか（主人公にも見える手がかり）と、見た事から感染者を絞り、そばへ行って支援する。
 * 本当の役職は見ない。賭けに出る性格の人は、2 人まで絞れたら試すことがある（外れるとその白にばれる）
 */
function supportMode(s: ArkcState, id: CharId): boolean {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  const vis = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o));
  let cand: CharId[] = [];
  if (p.lockReadyAt > s.t) {
    if (!arkcKillerNear(s, id)) p.cleared = [...new Set([...(p.cleared ?? []), ...vis])];
    else {
      cand = vis.filter((o) => !p.cleared?.includes(o) && !p.knows.includes(o));
      if (!vis.some((o) => p.knows.includes(o)) && cand.length === 1 && !p.hunch?.includes(cand[0])) (p.hunch ??= []).push(cand[0]);
    }
  }
  if ((p.supportReadyAt ?? 0) > s.t) return false;
  const sure = vis.filter((o) => allyOf(s, id, o));
  // まだ名乗っていない感染者を先に。次は近い人
  const to = sure.sort((a, b) => Number(p.knows.includes(a)) - Number(p.knows.includes(b)) || dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0] ??
    (cand.length >= 2 && cand.length <= 3 && (pr.risk ?? 50) >= 60 && rng(s).chance(0.08) ? cand.sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0] : undefined);
  if (!to) {
    // 手がかりが無くても、賭けに出る人は 2 人きりの相手に試すことがある
    const only = vis.length === 1 && !p.cleared?.includes(vis[0]) && (pr.risk ?? 50) >= 60 ? vis[0] : undefined;
    if (only && arkcValid(s, id, { t: "support", target: only }) && rng(s).chance(0.25)) { arkcAct(s, id, { t: "support", target: only }); return true; }
    return false;
  }
  if (arkcValid(s, id, { t: "support", target: to })) { arkcAct(s, id, { t: "support", target: to }); p.goal = undefined; return true; }
  p.mode = "follow";
  p.goal = { ...arkcP(s, to).pos! };
  return true;
}
/**
 * 協力者（2026-12-22 本人「あまりロックしない印象」）：前は、だれかに見られている間はほぼ閉めず、群れに混ざり続けていた。
 * 今はロックできるようになったら群れを離れ、人目の届かない入口を選んで閉めに行く。
 */
function thinkAccomplice(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  if ((p.hiddenUntil ?? 0) > s.t) { if (rng(s).chance(0.3)) arkcAct(s, id, { t: "unhide" }); return; }
  tellIf(s, id);
  if (p.unlocking || p.using) return;
  if (supportMode(s, id)) return;
  const seen = watchers(s, id).length;
  const free = !s.locks.some((l) => l.until > s.t);
  const wait = p.lockReadyAt - s.t;
  if (wait <= 2500 && free) {
    const aim = aimFor(s, id);
    const whites = arkcAlive(s).filter((o) => !arkcBlack(arkcP(s, o).role) && arkcVisible(s, id, o));
    if (p.mode !== "lock" || p.goalDoor === undefined || (p.modeUntil ?? 0) < s.t) {
      // 近い入口から選ぶ。中に白がいる・正体の分かっている感染者の近く・人目の少ない入口ほど良い
      const best = ARKC_DOORS.filter((d) => d.room !== "power" && !arkcSealed(s, d.room) && dist(d.center, me) <= 26 && reachable(s, id, d.outside)).map((d) => {
        const inside = whites.filter((o) => arkcRoomAt(arkcP(s, o).pos!) === d.room).length;
        const near = whites.filter((o) => dist(arkcP(s, o).pos!, d.center) <= 7 && arkcRoomAt(arkcP(s, o).pos!) !== d.room).length;
        const killerNear = [...p.knows, ...(p.hunch ?? [])].some((k) => arkcP(s, k).alive && arkcP(s, k).pos && dist(arkcP(s, k).pos!, d.center) <= 18);
        const aimed = aim && dist(aim.pos, d.center) <= 14;
        return { d, sc: Math.min(2, inside) * 2 + (killerNear ? 4 : 0) + (aimed ? 4 : 0) - near * 2.5 - dist(d.center, me) * 0.16 + rng(s).next() * 3 };
      }).sort((a, b) => b.sc - a.sc)[0];
      if (best) {
        p.mode = "lock";
        p.goalDoor = best.d.id;
        p.modeUntil = s.t + 9000;
      }
    }
    if (p.mode === "lock" && p.goalDoor !== undefined) {
      const d = ARKC_DOORS[p.goalDoor];
      // 見ている人がいる間は手を出さず、少し待つ。度胸のある人・2 回目に来た時は 1 人の目なら閉める
      const nerve = (pr.risk ?? 50) >= 70 ? 1 : 0;
      if (seen <= nerve && arkcValid(s, id, { t: "lock", door: d.id })) { arkcAct(s, id, { t: "lock", door: d.id }); p.mode = undefined; p.goalDoor = undefined; return; }
      if (dist(d.center, me) <= ARKC_RULES.doorReach && seen > nerve) {
        // 入口の前で見られている：別の入口へ
        p.modeUntil = Math.min(p.modeUntil ?? 0, s.t + 1500);
      }
      p.goal = { ...d.outside };
      return;
    }
  }
  const lone = arkcAlive(s).find((o) => o !== id && !allyOf(s, id, o) && arkcVisible(s, id, o) && !watchers(s, o, [id]).length);
  if (lone && p.knows.length) aimIf(s, id, lone, 0.12);
  // 感染者の近くにいる（クールダウンが早く回る）
  const k = [...p.knows, ...(p.hunch ?? [])].map((x) => arkcP(s, x)).filter((q) => q.alive && q.pos)[0];
  if (k && wait > 0) {
    p.mode = "follow";
    if (dist(k.pos!, me) > 6) p.goal = { ...k.pos! };
    return;
  }
  if (wait > 0 && gadgetMode(s, id, 0.12)) return;
  if (wait > 0 && (pr.scheming ?? 50) >= 40 && helpUnlock(s, id, 8) && !s.log.some((e) => e.kind === "lock" && e.by === id && s.t - e.at < 45000)) return;
  const crowd = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o)).sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0];
  if (crowd && wait > 6000 && rng(s).chance(0.5)) { p.mode = "blend"; const q = arkcP(s, crowd).pos!; if (dist(q, me) > 4) p.goal = { ...q }; return; }
  if (!p.goal || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5) {
    p.mode = "wander";
    p.goal = wanderGoal(s, id);
    p.modeUntil = s.t + rng(s).int(6000, 12000);
  }
}
/** NPC の幽霊：追われている白、なければ仲の良い人を応援 */
function ghostThink(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id);
  if (p.cheerReadyAt > s.t || (p.ghostNext ?? 0) > s.t) return;
  p.ghostNext = s.t + 1500;
  const chased = arkcAlive(s).filter((o) => {
    if (!arkcValid(s, id, { t: "cheer", target: o })) return false;
    const q = arkcP(s, o);
    if (arkcBlack(p.role)) return !!q.pos && q.mode === "hunt";
    return !!q.pos && s.players.some((k) => arkcP(s, k).role === "killer" && arkcP(s, k).alive && arkcP(s, k).pos && dist(arkcP(s, k).pos!, q.pos!) <= 6);
  });
  if (!chased.length) return;
  const t = chased.sort((a, b) => (p.friend?.[b] ?? 50) - (p.friend?.[a] ?? 50))[0];
  if (rng(s).chance(0.6)) arkcAct(s, id, { t: "cheer", target: t });
}
function nearFloor(p: Ark2Point): Ark2Point | null {
  for (let r = 0; r < 3; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const q = { x: Math.round(p.x) + dx, y: Math.round(p.y) + dy };
    if (ark2Floor(q)) return q;
  }
  return null;
}

// ---------------------------------------------------------------- 自動対戦（全員 NPC。歩き方は会場と同じ速さ）
type SimPath = { key: string; path: Ark2Point[]; acc: number };
export function arkcSimWalk(s: ArkcState, paths: Map<CharId, SimPath>, dt: number): void {
  const lockKey = s.locks.map((l) => l.room).join(",") + "|" + s.sealed.join(",");
  for (const id of arkcAlive(s)) {
    const p = arkcP(s, id);
    if (!p.pos || !p.goal || arkcBusy(s, id)) continue;
    const key = `${s.round}:${p.goal.x}:${p.goal.y}:${lockKey}`;
    let c = paths.get(id);
    if (!c || c.key !== key) { c = { key, path: arkcPath(s, id, p.pos, p.goal), acc: c?.acc ?? 0 }; paths.set(id, c); }
    c.acc += (arkcSpeed(s, id) * dt) / 1000;
    while (c.acc >= 1 && c.path.length) {
      const next = c.path[0];
      if (arkcBlocked(s, id, next)) { c.path = []; break; }
      c.path.shift();
      p.pos = next;
      c.acc -= 1;
    }
    if (!c.path.length) c.acc = 0;
    if (p.goal && p.pos.x === p.goal.x && p.pos.y === p.goal.y) p.goal = undefined;
  }
}
export function arkcSimulate(s: ArkcState, stopAtGame = false): void {
  if (!s.assigned) arkcAssign(s);
  if (s.phase === "entry") { arkcDistributeStarts(s); arkcBegin(s); }
  const paths = new Map<CharId, SimPath>();
  let guard = 0;
  while (s.phase !== "done" && !(s.phase === "interval" && stopAtGame) && guard++ < 20000) {
    if (s.phase === "interval") arkcNextGame(s);
    if (s.phase === "entry") { arkcDistributeStarts(s); arkcBegin(s); paths.clear(); }
    if (s.phase === "explore") arkcSimWalk(s, paths, 200);
    arkcTick(s, 200);
  }
  if (s.phase !== "done" && !(stopAtGame && s.phase === "interval")) throw new Error("ARK chase simulation failed to terminate");
}
/** 主人公が倒れていて「このゲームの結果まで」を選んだ時：このゲームの残りだけを、自動対戦と同じ歩き方で進める */
export function arkcSkipToEnd(s: ArkcState): void {
  const live = s.live;
  s.live = false;
  try { arkcSimulate(s, true); } finally { s.live = live; }
}

// ---------------------------------------------------------------- 点数（設計書 10 章）
/** 陣営の勝ちの点は、勝ちにくい白を高くする（2026-12-24 本人。前は両方 40 点で、平均が感染者 44・市民 23 と黒に偏っていた） */
export const ARKC_POINTS = { white: 55, black: 25, perRound: 3 } as const;
/** 今のゲームだけの点 */
function gamePoints(s: ArkcState, id: CharId): ArkcPoints {
  const p = arkcP(s, id);
  const black = arkcBlack(p.role);
  const victory = s.winner && (s.winner === "black") === black ? ARKC_POINTS[s.winner] : 0;
  const survival = p.survived * ARKC_POINTS.perRound;
  const cheerWins = s.log.filter((e) => e.kind === "cheer" && e.by === id && e.target && arkcP(s, e.target).survived >= e.round).length;
  const personal = black
    // 誤爆は 1 人につき -4 点（0 点より下にはしない）。協力者はロックと支援を合わせて 12 点まで（仮の決め）
    ? Math.max(0, Math.min(12, p.stats.infections * 4) - (p.stats.misfires ?? 0) * 4) + Math.min(12, p.stats.lockKills * 4 + (p.stats.supports ?? 0) * 2)
    : Math.min(6, p.stats.unlocks * 3) + Math.min(10, p.stats.saves * 5) + Math.min(3, p.stats.bell * 3) + Math.min(6, cheerWins * 2);
  return { victory, survival, personal, points: victory + survival + personal };
}
/** 全ゲームの合計 */
export function arkcPoints(s: ArkcState, id: CharId): ArkcPoints {
  if (!s.past?.length) return gamePoints(s, id);
  const list = s.past.map((g) => g.points[id] ?? { victory: 0, survival: 0, personal: 0, points: 0 });
  if (s.phase !== "done" && s.phase !== "interval") list.push(gamePoints(s, id));
  return list.reduce((a, b) => ({ victory: a.victory + b.victory, survival: a.survival + b.survival, personal: a.personal + b.personal, points: a.points + b.points }));
}
/** 全ゲームの記録（終わったゲームの分。古いセーブは今の記録だけ） */
export const arkcLogs = (s: ArkcState): ArkcLog[] => (s.past?.length ? s.past.flatMap((g) => g.log) : s.log);
export const arkcOrder = (s: ArkcState) =>
  [...s.players].sort((a, b) => arkcPoints(s, b).points - arkcPoints(s, a).points || s.priority.indexOf(a) - s.priority.indexOf(b));

// ---------------------------------------------------------------- 画面へ渡す形
export interface ArkcView {
  protocol: 3;
  phase: ArkcPhase;
  round: number;
  winner?: "white" | "black";
  reason?: string;
  mine: { role: ArkcRole; alive: boolean } | null;
  outcome: { id: CharId; role: ArkcRole; alive: boolean; points: number; victory: number; survival: number; personal: number }[];
  log: ArkcLog[];
  bodies: ArkcBody[];
  /** 終わったゲームの記録（結果発表に使う） */
  past: ArkcGameResult[];
}
export function arkcView(s: ArkcState, who: CharId | "spectator"): ArkcView {
  const done = s.phase === "done";
  const p = who === "spectator" ? undefined : s.p[who];
  return structuredClone({
    protocol: 3 as const,
    phase: s.phase,
    round: s.round,
    winner: s.winner,
    reason: s.reason,
    mine: p && s.assigned ? { role: p.role, alive: p.alive } : null,
    outcome: done ? arkcOrder(s).map((id) => ({ id, role: arkcP(s, id).role, alive: arkcP(s, id).alive, ...arkcPoints(s, id) })) : [],
    log: done ? s.log : [],
    bodies: done ? s.bodies : [],
    past: done || s.phase === "interval" ? s.past ?? [] : [],
  });
}

export const ARKC: MatchEngine<ArkcState, ArkcMove, ArkcView> = {
  id: "ark",
  kind: "main",
  name: "ロックダウン・アーク",
  minPlayers: 4,
  maxPlayers: 12,
  summary: "会議なしの追いかけっこ。感染から逃げ切るか、全員を感染させるか。",
  rules: [
    "会議はありません。3分×3ラウンドの追いかけっこを2ゲーム行い、2ゲームの合計点で順位が決まります。第2ゲームは役職を引き直し、倒れた人も全員復活します。",
    "黒＝感染者2・協力者1、白＝医師1・市民7（11人の時）。役職は非公開。どちらのゲームも完全にランダムです。",
    "感染者は隣の人をその場で感染させる（間隔40秒、各ラウンドの最初は30秒）。感染者どうしは始めから互いを知っていて、方向が画面の縁に出る。秘密通路とロック中の部屋を通れる。",
    "感染者は、協力者が誰かを始めは知らない。知らないまま協力者を感染させてしまうこともある（誤爆。個人点−4）。仲間と分かった後は当たらない。",
    "協力者は部屋の入口のランプで部屋をロック（3秒・最大45秒・間隔40秒）。中の白は入口の前へ出される。",
    "協力者の『支援』＝そばの1人に使う（間隔60秒）。相手が感染者なら感染の待ち時間が20秒縮み、黒の3人が互いに分かる。相手が白なら、自分が協力者だとその人に知られる。感染者が近くにいるとロックの待ち時間が早く回るのが、感染者を探す手がかり。",
    "ロックは2人が同じ入口の前で3秒かけて解除できる。ロック・解除は全員に発表（解除した人の名前は出る、ロックした人は出ない）。黒も手伝うふりができる。",
    "医師はほかの1人にワクチン（30秒、間隔35秒、自分には不可）。ワクチンは感染を1回防ぎ、守られた人には襲った感染者が分かる。",
    "倒れた人は床に残り、黒以外が近づくと自動で発表され、そばに札が立つ。見つけた人は白と確定。",
    "隠れ場所は6か所・最大15秒。隠れると姿が見えなくなる。前を通ると『ガサッ』と揺れ、調べると中の人を引きずり出せる。感染者は隠れて待ち伏せもできる。",
    "部屋の仕掛けは各ラウンド1回ずつ、先に使った人だけ。使った後は『使用済み』とだけ出る。使った人の名前が出るのは電磁波だけ。",
    "保管室のレーダー＝全員の位置が5秒、点で見える（名前は出ない）。温室の散水＝15秒、霧で温室の中が見えにくくなる。",
    "研究室の調合台＝白は試作抗体ワクチン（20秒、感染しない）、黒は待ち時間がすぐ終わる薬。図書館の水晶＝選んだ1人が、白には白か黒か、黒には役職まで見える（協力者は感染していないので、白には白と映る）。",
    "医務室の消毒装置＝2人で3秒、20秒この部屋で感染が起きない。黒は手伝うふりで細工ができ、ランプは同じ緑でも効いていない。",
    "ラウンジの放送＝白は全員を呼び集める。黒は部屋を1つ選び、10秒後にそこからにせの悲鳴を鳴らす。",
    "動力室の電磁波は白だけが使える。感染者の抗体が反応して光り、位置が白全員に5秒見える。使った人の位置も全員に知られる。右の配電盤は黒だけが使え、15秒の停電で白の見える範囲が狭くなる。",
    "近くの人に『〇〇、怪しいかも』と知らせられる（4マス以内・10秒おき）。黒は嘘にも使える。信じるかどうかは聞いた人しだい。",
    "黒は『狙う』で、仲間にだけ見える印を付けて次の相手を合図できる。協力者とは、支援で互いに分かった後から。",
    "ラウンド2・3の始めに部屋が1つずつ封鎖される（ランダム、解除できない）。次のゲームでは全部開く。",
    "黒の勝ち：時間内に白が全員感染。1人でも生き残れば白の勝ち。",
    "倒れた人は幽霊として見守り、同じ陣営の人を応援できる（足が4秒だけ1.2倍、間隔30秒、同時に2人まで）。",
    "点は1ゲームごとに、陣営の勝ち（白55点・黒25点）・生き残ったラウンドごとに3点・役割の個人点（解除・ワクチン・電磁波・応援、感染・ロック・支援）。",
    "受付（メダル）：役職の希望はゲームごとに1枚（希望した時点で払い、外れても戻らない）。携帯ライトは1枚で、この試合のあいだ見える範囲が9→11マス。どちらも周りには知らされない。",
  ],
  init(players, random, opts) {
    const friend = (opts?.friend ?? {}) as Record<string, Record<string, number>>;
    const s: ArkcState = {
      protocol: 3,
      arkc: true,
      players: [...players],
      priority: [...new Set([...(Array.isArray(opts?.priority) ? (opts.priority as CharId[]) : []), ...players])].filter((id) => players.includes(id)),
      rng: { s: random.int(1, 0x7fffffff) },
      live: false,
      assigned: false,
      t: 0,
      phaseAt: 0,
      round: 1,
      phase: "entry",
      p: {},
      nodes: [],
      seq: 0,
      locks: [],
      sealed: [],
      sealPlan: [],
      bodies: [],
      bellRound: 0,
      bellUntil: 0,
      events: [],
      log: [],
      cues: [],
      screams: [],
      stamps: [],
      results: [],
      preferences: {},
      balances: { ...((opts?.balances ?? {}) as Record<string, number>) },
      charged: [],
      settled: [],
      games: ARKC_RULES.games,
      game: 1,
      heroName: typeof opts?.heroName === "string" ? opts.heroName : undefined,
      level: opts?.level === "easy" || opts?.level === "hard" ? opts.level : undefined,
      heroGender: opts?.heroGender === "f" ? "f" : opts?.heroGender === "m" ? "m" : undefined,
    };
    for (const id of players) s.p[id] = blankPlayer("citizen", friend[id] ? { ...friend[id] } : undefined);
    const r = new Rng(s.rng);
    planSeals(s, r);
    planWishes(s, r);
    // NPC の携帯ライト（役職の希望の分を残して払える人の一部。用心深い人・賭けに出る人が買う。欲の強い人は買わない）
    for (const id of players) {
      if (id === "hero") continue;
      const need = ARKC_RULES.lightCost + (s.preferences[id] ? 1 : 0);
      if ((s.balances[id] ?? 0) < need + 1) continue;
      const pr = person(id) as unknown as Partial<Record<string, number>>;
      const p = 0.25 + ((pr.risk ?? 50) - 50) / 250 + ((pr.suspicion ?? 50) - 50) / 300 - ((pr.greed ?? 50) - 50) / 250;
      if (r.chance(Math.max(0.03, Math.min(0.7, p)))) arkcGiveLight(s, id);
    }
    return s;
  },
  settle(game, s) {
    // 役職の希望（希望を出した人全員。外れても払う）と携帯ライトの代金は、受付に払う（core/desk.ts）
    // charged には 2 ゲーム分で同じ人が 2 回入ることがある（払った回数で比べる）
    const times = (list: CharId[], id: CharId) => list.filter((x) => x === id).length;
    for (const id of new Set(s.charged))
      while (times(s.settled, id) < times(s.charged, id)) {
        if (!game.actors[id] || !deskPay(game, id, 1, "arkc:role")) break;
        s.settled.push(id);
      }
    for (const id of [...(s.lights ?? [])])
      if (!(s.lightPaid ?? []).includes(id)) {
        if (game.actors[id] && deskPay(game, id, ARKC_RULES.lightCost, "arkc:light")) (s.lightPaid ??= []).push(id);
        else s.lights = (s.lights ?? []).filter((x) => x !== id);
      }
  },
  live(s) {
    s.live = true;
    if (!s.assigned) arkcAssign(s);
  },
  stage: (s) => ({ label: "ロックダウン・アーク", time: ARKC_TOTAL, hall: s.live }),
  pending: (s) => (s.phase === "done" ? [] : [s.live && s.players.includes("hero") ? "hero" : s.players[0]]),
  waiting: () => [],
  open: (s) => s.phase !== "done",
  validate: arkcValid,
  defaultMove: (s) => ({ t: s.live ? "timeup" : "sim" }),
  submit(s, id, move) {
    if (!arkcValid(s, id, move)) throw new Error("ARK chase: illegal action");
    arkcAct(s, id, move);
  },
  view: (s, who) => arkcView(s, who),
  ai: () => ({ t: "sim" }),
  done: (s) => s.phase === "done",
  scores: (s) => Object.fromEntries(arkcOrder(s).map((id) => [id, arkcPoints(s, id).points])),
  ranking: (s) => arkcOrder(s).map((id) => [id]),
};

/** 開発メニューの表示用：部屋の名前 */
export const arkcRoomName = (room: Ark2Area) => ark2AreaDef(room).name;
