/**
 * クラウン・ハイスト（DAY2 クラウン・マッチ候補の試作。仮の名前。docs/heist_proto.md）
 *
 * 11 人：警備 3 人 対 侵入 8 人（所属は公開）。8 区域の模型の上で、駒を同時に動かす。10 手。
 * 侵入側は金庫 3 か所（各 3 個、固有 ID 付き）から盗品を運び出し、10 手の後に 5 個以上搬出なら侵入側の勝ち。
 * チームの勝敗と全員の個人順位は別。捕まっても大会から脱落しない。
 *
 * 各手：全員が秘密に行動を決める（入力の前に会話・会議ができる）→ 全員の確定後に解決。自動の時間切れは無い。
 * 解決順：① 移動を同時に反映 ② 捜索・捕獲 ③ 開錠作業 ④ 盗品の取得 ⑤ 搬出口にある運搬中の盗品を搬出 ⑥ 結果。
 *
 * 公開：全員の現在地、運搬の有無、金庫の開錠の進み、搬出数、拘束・護送・復帰の保護。解決後の各人の行動（結果）。
 * 秘密：次の行動、捕獲の対象、他人同士の相談（view に入れない。NPC も主人公も同じ）。
 *
 * 試作値・補った仮定は data/heist_proto.json と docs/heist_proto.md。正式確定値ではない。
 * 同じ手の中の取り合い（取得・余分な開錠・同じ相手の捕獲）は、アセンブルパズルの優先順位（opts.priority）で一意に決める（試作の仮定）。
 * 得点はこの競技の中だけ（所持メダルとは別）。
 */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/heist_proto.json';
import { t } from '../i18n/i18n';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';
import { betrayChance } from './cg';
import { pickReactions, wordWeight } from './talkcore';
import type { GameState } from '../core/types';
import { transfer } from '../core/state';
import { catchLie, mannerDelta, noteManner, noteTj, pickManner, settleTalkJudge, type Manner, type TjHolder } from '../core/talkjudge';

export type Zone = 'XW' | 'XE' | 'W' | 'E' | 'C' | 'VW' | 'VC' | 'VE';
export type Vault = 'VW' | 'VC' | 'VE';
export type Side = 'guard' | 'intruder';

export const HS_CONF = CONF;
/** メダルの前払い（競技設計の原則 5）。数値は data/heist_proto.json の deal */
export const HS_DEAL = CONF.deal;
/** 会話の札の調整値（設計メモ 2026-12-01） */
export const HS_TALK = CONF.talk;
export const ZONES = CONF.zones as Zone[];
export const EXITS = CONF.exits as Zone[];
export const VAULTS = CONF.vaults as Vault[];
export const HS_TURNS = CONF.turns;
export const LOOT_TOTAL = CONF.lootPerVault * VAULTS.length;
export const ADJ: Record<Zone, Zone[]> = Object.fromEntries(ZONES.map((z) => [z, [] as Zone[]])) as Record<Zone, Zone[]>;
for (const [a, b] of CONF.edges as [Zone, Zone][]) { ADJ[a].push(b); ADJ[b].push(a); }
export const isExit = (z: Zone) => EXITS.includes(z);
export const isVault = (z: Zone): z is Vault => VAULTS.includes(z as Vault);
/** 人数ごとの陣営の人数と始めの位置（data/heist_proto.json の sizes） */
export interface HsSize { guards: number; guardStart: string[]; intruderStart: Record<string, number> }
export const HS_SIZES = CONF.sizes as Record<string, HsSize>;
export const HS_PLAYERS = (CONF.players as number[]).filter((n) => !!HS_SIZES[n]);
export const sizeOf = (n: number): HsSize | null => HS_SIZES[String(n)] ?? null;
/** 人数ごとの勝ちの搬出数と点（sizes に書いた分だけ共通の値を上書き） */
export function rulesFor(n: number): { win: number; pts: typeof CONF.points } {
  const z = sizeOf(n) as (HsSize & { intruderWin?: number; points?: Partial<typeof CONF.points> }) | null;
  return { win: z?.intruderWin ?? CONF.intruderWin, pts: { ...CONF.points, ...(z?.points ?? {}) } };
}

/** 区域間の最短の手数（全区域の表） */
const DIST: Record<string, number> = {};
for (const a of ZONES) {
  const d: Record<string, number> = { [a]: 0 };
  const q: Zone[] = [a];
  while (q.length) { const x = q.shift()!; for (const y of ADJ[x]) if (d[y] === undefined) { d[y] = d[x] + 1; q.push(y); } }
  for (const b of ZONES) DIST[`${a}|${b}`] = d[b];
}
export const dist = (a: Zone, b: Zone) => DIST[`${a}|${b}`];
export const exitDist = (z: Zone) => Math.min(...EXITS.map((x) => dist(z, x)));

export type HsAct =
  | { k: 'move'; to: Zone }
  | { k: 'work' }
  | { k: 'take' }
  | { k: 'wait' }
  | { k: 'search'; target: CharId };

/**
 * 会話コマンド（短い提案）。侵入：open together carry other decoy、警備：hold target mine swap。
 * 全競技共通の会話の札（設計メモ 2026-12-01）で足した物：
 * - 聞く：askPlan（次はどこへ？ 侵入だけ）・askSeen（［誰］が運んでいるのを見た？）
 * - 伝える：tellPlan（私は次［どこ］へ行く。侵入だけ）・tellSeen（［誰］は運んでいた／いなかった）
 * - 第三者：decoyAbout（［誰］に囮をやらせよう。乗った人がその人に囮を頼みに行く）
 * - 相手の陣営へ（侵入 → 警備だけ）：inform（密告：［誰］は次［どこ］へ行く。本当／嘘）・spare（私は見逃して。見返りは密告の情報だけ）
 */
export type OfferKind = 'open' | 'together' | 'carry' | 'other' | 'decoy' | 'hold' | 'target' | 'mine' | 'swap'
  | 'askPlan' | 'askSeen' | 'tellPlan' | 'tellSeen' | 'decoyAbout' | 'inform' | 'spare';
export const INTRUDER_KINDS: OfferKind[] = ['open', 'together', 'carry', 'other', 'decoy'];
export const GUARD_KINDS: OfferKind[] = ['hold', 'target', 'mine', 'swap'];
/** 聞く・伝える（約束ではない。守る・破るは無い） */
export const INFO_KINDS: OfferKind[] = ['askPlan', 'askSeen', 'tellPlan', 'tellSeen', 'inform'];
/** 第三者（about）についての札 */
export const ABOUT_KINDS: OfferKind[] = ['askSeen', 'tellSeen', 'decoyAbout', 'inform'];
/** 相手の陣営への札（侵入 → 警備） */
export const CROSS_KINDS: OfferKind[] = ['inform', 'spare'];
/** 対案（場所か狙う人を 1 か所だけ変える）を出せる札 */
export const ALT_KINDS: OfferKind[] = ['open', 'together', 'other', 'decoy', 'hold', 'target', 'mine'];
/** その陣営の人が、同じ陣営（cross=false）／相手の陣営（cross=true）の人に出せる札 */
export function kindsFor(side: Side, cross: boolean): OfferKind[] {
  if (cross) return side === 'intruder' ? CROSS_KINDS : [];
  return side === 'intruder' ? [...INTRUDER_KINDS, 'decoyAbout', 'askPlan', 'askSeen', 'tellPlan', 'tellSeen'] : [...GUARD_KINDS, 'askSeen', 'tellSeen'];
}
/** 見たこと：運んでいた／運んでいなかった／分からない */
export type Seen = 'carry' | 'empty' | 'unknown';
/** 返事：承諾、条件（成功したら 1 点分けてくれるなら）、拒否、対案（alt）。yesOwe は「今回は引き受ける。次は私が運ぶ」。
 * 聞く札の yes は「答えた」、伝える札の yes は「信じた」、no は「言わない」「疑った」 */
export type HsReply = 'pending' | 'yes' | 'cond' | 'no' | 'expired' | 'alt';

export interface HsOfferReq {
  kind: OfferKind; to: CharId; zone?: Zone; target?: CharId;
  /** 言い出した人が「成功したら 1 点分ける」を添える */ share?: boolean;
  /** 言い出した人が前払いするメダル（0〜HS_DEAL.maxPay）。承諾でその場で渡す（MatchEngine.settle） */ pay?: number;
  /** 第三者の札：誰についての話か */ about?: CharId;
  /** tellSeen：運んでいた／いなかった */ seen?: 'carry' | 'empty';
  /** 会議室で、その場の全員の前で言った（証人）。成り立った約束を破ると、証人からの信頼も下がる */ room?: CharId[];
  /** 2 人で第三者に囮を頼む時の、言い出した人（decoyAbout に乗った人が出す囮の話に付く） */ backer?: CharId;
  /** 頼む・組む の札の口調（無ければ対等。core/talkjudge.ts） */ manner?: Manner;
}

export interface HsOffer extends HsOfferReq {
  /** tellPlan・tellSeen：伝えた中身が嘘（主人公の画面には出さない。NPC は catchLie を通してだけ見る） */
  lie?: boolean;
  id: number;
  turn: number;
  from: CharId;
  /** 相手に届いたか（会場の時間では、言い出した NPC が主人公の所まで歩いて着いた時） */
  delivered: boolean;
  reply: HsReply;
  /** 返事の言い方（台詞の種類）。again＝さっきも私が囮だった、cant＝守れない、owe＝次は私が運ぶ */
  reason?: string;
  /** 条件（成功したら 1 点分けて）への、言い出した人の答え */
  condReply?: 'pending' | 'yes' | 'no';
  /** 結果の後：相手（と言い出した人）が約束どおりに動いたか。null は確かめられない */
  kept?: boolean | null;
  /** できた分配の約束 */
  shareId?: number;
  /** メダルの前払いを済ませた（セーブに残るので二重に払わない） */
  paid?: boolean;
  /** 承諾されたが、払う人の所持が足りず成立しなかった */
  void?: 'funds';
  /** NPC が有料の話を受けた時に一度だけ決めた本心（守るか）。view には受けた本人にしか出さない */
  keep?: boolean;
  /** 聞く札の答え（askPlan は区域、askSeen は見たこと） */
  answer?: Zone | Seen;
  /** 対案：場所か狙う人を 1 か所だけ変えた案。言い出した人が乗るか（altReply）を答える */
  alt?: { zone?: Zone; target?: CharId };
  altReply?: 'pending' | 'yes' | 'no';
  /** 対案を押し返した（元の案のままもう一度頼んだ）。押し返された話には対案を出さない */
  push?: boolean;
  /** 密告が外れた（結果で、その人はその区域にいなかった）。警備はその人の話を信じにくくなる */
  wrong?: boolean;
}

/** 分配の約束：giver の次の成果（搬出・回収）の 2 点のうち 1 点を taker へ（同陣営、1 成果に 1 人） */
export interface HsShare { id: number; giver: CharId; taker: CharId; turn: number; offer: number; state: 'open' | 'used' }

export interface HsAch {
  id: number;
  turn: number;
  kind: 'deliver' | 'recover';
  who: CharId;
  loot: string;
  share?: number;
  /** 分配：pending＝本人が守るか独占するかを決める前、kept・broken、auto＝真同盟で自動履行 */
  decision?: 'pending' | 'kept' | 'broken' | 'auto';
}

export interface HsLoot { id: string; home: Vault; at: 'vault' | 'carried' | 'out'; by?: CharId; recoveredBy?: CharId; deliveredBy?: CharId; lastRecovery?: number }

export interface HsTurnLog {
  turn: number;
  acts: Record<string, HsAct>;
  from: Record<string, Zone>;
  to: Record<string, Zone>;
  /** 拘束・護送で動けなかった人 */
  held: CharId[];
  captures: { guard: CharId; who: CharId; zone: Zone; loot?: string }[];
  /** 捜索したが捕まえられなかった（指定した相手がいなかった、保護中、他の警備が先に捕まえた） */
  misses: { guard: CharId; target: CharId; why: 'absent' | 'protected' | 'taken' | 'alert' }[];
  work: { who: CharId; vault: Vault; counted: boolean }[];
  opened: Vault[];
  took: { who: CharId; loot: string }[];
  /** 取ろうとしたが取れなかった（金庫が閉じている・空・先に取られた・捕まった） */
  noTake: CharId[];
  delivered: { who: CharId; loot: string }[];
}

export interface HsEvent { kind: 'kept' | 'broken' | 'shareKept' | 'shareBroken' | 'refused' | 'lied'; a: CharId; b: CharId; turn: number; /** メダルを受け取った約束 */ paid?: number; /** 会議室の証人（破った時、証人からの信頼も半分の重さで下がる） */ wit?: CharId[] }

export interface HsState extends TjHolder {
  players: CharId[];
  side: Record<string, Side>;
  turn: number;
  phase: 'act' | 'result' | 'done';
  pos: Record<string, Zone>;
  /** 復帰先の搬出口（侵入者ごとに最初の搬出口） */
  origin: Record<string, Zone>;
  carry: Record<string, string | null>;
  /** 残りの拘束（侵入）・護送（警備）の手数。1 の間は、その手は行動できない */
  detained: Record<string, number>;
  escort: Record<string, number>;
  /** 復帰後、最初の移動だけ捕まらない */
  protect: Record<string, boolean>;
  vault: Record<Vault, { work: number; open: boolean }>;
  loot: HsLoot[];
  act: Record<string, HsAct | null>;
  ready: Record<string, boolean>;
  /** NPC：この手の方針（話を持ちかけた）を出したか */
  planned: Record<string, boolean>;
  live?: boolean;
  waiting?: Record<string, boolean>;
  /** 結果の段階：主人公が「次の手へ」を押したか */
  seen: Record<string, boolean>;
  offers: HsOffer[];
  shares: HsShare[];
  ach: HsAch[];
  nextId: number;
  unlockPts: Record<string, number>;
  log: HsTurnLog[];
  events: HsEvent[];
  /** 囮を引き受けた手（人ごと）。続けて頼まれた時の断る理由 */
  decoyTurns: Record<string, number[]>;
  /** 「次は私が運ぶ」：from が to に、次は運ぶ側を譲ると言われた（言い出した人が借りを負う） */
  owe: { from: CharId; to: CharId; turn: number }[];
  /** 同点・取り合いの優先順位（アセンブルパズルの最終順位）。無い時は参加順 */
  priority: CharId[];
  /** 真同盟の組（友好度・真同盟の仕組みが入るまでは空。init の opts.trueAllies） */
  trueAllies: [CharId, CharId][];
  /** 捕まった回数・動けなかった手数（記録） */
  caught: Record<string, number>;
  idle: Record<string, number>;
  /** 捕獲の判定の乱数の元（同じ区域で続けて捜索した時の 50%）。古いセーブは 0 */
  seed?: number;
  /** 警備が同じ区域で続けて捜索した手数（区域が変わる・捜索しない手で 0 に戻る） */
  streak?: Record<string, { zone: Zone; n: number }>;
}

export interface HsBreak { team: number; unlock: number; deliver: number; recover: number; recoverVoid: number; capture: number; shareOut: number; shareIn: number; total: number }

export interface HsView {
  self: CharId | 'spectator';
  players: CharId[];
  side: Record<string, Side>;
  turn: number;
  turns: number;
  phase: HsState['phase'];
  pos: Record<string, Zone>;
  origin: Record<string, Zone>;
  carry: Record<string, string | null>;
  detained: Record<string, number>;
  escort: Record<string, number>;
  protect: Record<string, boolean>;
  vault: HsState['vault'];
  loot: HsLoot[];
  delivered: number;
  log: HsTurnLog[];
  ach: HsAch[];
  myAct: HsAct | null;
  ready: boolean;
  readyCount: number;
  live: boolean;
  /** 自分が加わっている話（自分あて・自分から。自分に届いた物だけ） */
  offers: HsOffer[];
  /** 自分が加わっている分配の約束 */
  shares: HsShare[];
  /** 自分が守るか独占するかを決める成果 */
  decide: HsAch[];
  /** 自分が「囮」を引き受けた手と、他の人の公開されていない囮の記録は出さない。自分の分だけ */
  myDecoy: number[];
  /** 自分が借りを負う／貸している「次は私が運ぶ」 */
  owe: HsState['owe'];
  breakdown: Record<string, HsBreak>;
  priority: CharId[];
  trueAllies: CharId[];
  planned: boolean;
  caught: Record<string, number>;
  idle: Record<string, number>;
  /** 運んでいるか見えない人のうち、公開の情報（金庫の残りが減った手にその金庫にいた）から運んでいそうな人 */
  suspect: Record<string, boolean>;
  /** 自分（警備）が次も今の区域で捜索すると、続けての捜索になる手数（2 以上で捕獲は確率） */
  myStreak: number;
  /** 侵入側の勝ちに必要な搬出数（人数で変わる） */
  need: number;
  /** 聞いた話（信じた物だけ）：運んでいる／いない（この手と前の手） */
  known?: Record<string, boolean>;
  /** 聞いた話（信じた物だけ）：その人がこの手に行く区域（侵入は仲間の予定、警備は密告） */
  plans?: Record<string, Zone>;
  /** この手に相手の陣営と話した回数（誰と誰が話したかは全員に見える。中身は見えない） */
  contact?: Record<string, number>;
  /** 自分（侵入）を見逃すと言った警備（この手） */
  spared?: CharId[];
}

// ---------------- 基本の処理 ----------------

export const sideOf = (s: { side: Record<string, Side> }, p: CharId) => s.side[p];
const prio = (s: { priority: CharId[] }, p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
const byPrio = (s: { priority: CharId[] }, xs: CharId[]) => [...xs].sort((a, b) => prio(s, a) - prio(s, b));
export const teamOf = (s: { players: CharId[]; side: Record<string, Side> }, side: Side) => s.players.filter((p) => s.side[p] === side);
export const deliveredCount = (s: { loot: HsLoot[] }) => s.loot.filter((l) => l.at === 'out').length;
const isTrueAlly = (s: HsState, a: CharId, b: CharId) => s.trueAllies.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** その手に行動できるか（拘束・護送中は不可） */
export const canAct = (s: { detained: Record<string, number>; escort: Record<string, number> }, p: CharId) => !(s.detained[p] > 0) && !(s.escort[p] > 0);

/** その人がいま選べる行動 */
export function legalActs(s: Pick<HsState, 'side' | 'pos' | 'carry' | 'vault' | 'loot' | 'detained' | 'escort' | 'players'>, p: CharId): HsAct[] {
  if (!canAct(s, p)) return [{ k: 'wait' }];
  const z = s.pos[p];
  const out: HsAct[] = [{ k: 'wait' }];
  for (const n of ADJ[z]) if (s.side[p] === 'intruder' || !isExit(n)) out.push({ k: 'move', to: n });
  if (s.side[p] === 'intruder') {
    if (isVault(z) && !s.vault[z].open) out.push({ k: 'work' });
    // 取得は金庫が開いている時。まだ閉じていても、同じ手に誰かの開錠で開けば取れる（必ず取れるとは限らない）
    if (isVault(z) && !s.carry[p] && s.loot.some((l) => l.home === z && l.at === 'vault')) out.push({ k: 'take' });
  } else {
    for (const q of s.players) if (s.side[q] === 'intruder') out.push({ k: 'search', target: q });
  }
  return out;
}

export function validAct(s: HsState, p: CharId, a: HsAct | undefined | null): boolean {
  if (!a || typeof a !== 'object') return false;
  if (!canAct(s, p)) return a.k === 'wait';
  const z = s.pos[p];
  switch (a.k) {
    case 'wait': return true;
    case 'move': return ZONES.includes(a.to) && ADJ[z].includes(a.to) && (s.side[p] === 'intruder' || !isExit(a.to));
    // 開錠・取得は「今いる金庫で」。取得は金庫が開いていて残りがある時（同じ手に開く見込みの時も選べる：開かなければ取れない）
    case 'work': return s.side[p] === 'intruder' && isVault(z) && !s.vault[z].open;
    case 'take': return s.side[p] === 'intruder' && isVault(z) && !s.carry[p] && s.loot.some((l) => l.home === z && l.at === 'vault');
    // 捜索は、捕まえたい侵入者 1 人を入力時に指定する（今いる区域で）
    case 'search': return s.side[p] === 'guard' && s.side[a.target] === 'intruder' && s.players.includes(a.target);
    default: return false;
  }
}

/** 提案ができるか：同じ陣営の相手、区域・相手がその種類に合う。同じ手に、同じ相手へ同じ種類は 1 回 */
export function canOffer(s: HsState, from: CharId, r: HsOfferReq): boolean {
  if (s.phase !== 'act' || !r || !s.players.includes(r.to) || r.to === from) return false;
  const cross = s.side[from] !== s.side[r.to];
  if (!kindsFor(s.side[from], cross).includes(r.kind)) return false;
  if (s.offers.some((o) => o.turn === s.turn && o.from === from && o.to === r.to && o.kind === r.kind && o.about === r.about)) return false;
  if (ABOUT_KINDS.includes(r.kind)) {
    if (!r.about || !s.players.includes(r.about) || r.about === r.to || r.about === from || s.side[r.about] !== 'intruder') return false;
  } else if (r.about) return false;
  if (r.kind === 'tellSeen') { if (r.seen !== 'carry' && r.seen !== 'empty') return false; } else if (r.seen) return false;
  if (r.backer && (r.kind !== 'decoy' || r.backer === r.to || r.backer === from)) return false;
  const zones = offerZones(s, from, r.to, r.kind, r.about);
  if (zones) { if (!r.zone || !zones.includes(r.zone)) return false; } else if (r.zone) return false;
  if (r.kind === 'target') { if (!r.target || s.side[r.target] !== 'intruder') return false; } else if (r.target) return false;
  // 分配を添えられるのは、言い出した人が成果を上げうる時（侵入：運ぶ・開ける、警備：捕まえる）。囮・担当の見返りとして
  if (r.share && !['decoy', 'together', 'other', 'hold', 'target', 'open'].includes(r.kind)) return false;
  if (r.pay !== undefined && (!Number.isInteger(r.pay) || r.pay < 0 || r.pay > HS_DEAL.maxPay)) return false;
  return true;
}

/** その種類の提案で選べる区域（区域を使わない種類は null）。相手がこの手で行ける所だけ */
export function offerZones(s: Pick<HsState, 'pos' | 'side'>, from: CharId, to: CharId, kind: OfferKind, about?: CharId): Zone[] | null {
  const reach = (p: CharId) => [s.pos[p], ...ADJ[s.pos[p]]].filter((z) => s.side[p] === 'intruder' || !isExit(z));
  switch (kind) {
    case 'open': return reach(to).filter(isVault);
    case 'together': return reach(to).filter((z) => reach(from).includes(z) && !isExit(z));
    case 'other': return reach(to).filter((z) => z !== s.pos[to] && !isExit(z));
    case 'decoy': return reach(to).filter((z) => !isExit(z));
    case 'hold': return reach(to);
    case 'mine': return reach(from);
    case 'carry': return isVault(s.pos[from]) ? [s.pos[from]] : ADJ[s.pos[from]].filter(isVault);
    case 'tellPlan': return reach(from);
    case 'inform': case 'decoyAbout': return about && s.pos[about] ? reach(about).filter((z) => !isExit(z)) : [];
    default: return null;
  }
}

function newOffer(s: HsState, from: CharId, r: HsOfferReq, delivered: boolean): HsOffer {
  const o: HsOffer = { id: s.nextId++, turn: s.turn, from, kind: r.kind, to: r.to, zone: r.zone, target: r.target, share: r.share || undefined, pay: r.pay || undefined, delivered, reply: 'pending' };
  if (r.about) o.about = r.about;
  if (r.seen) o.seen = r.seen;
  if (r.room?.length) o.room = r.room.filter((x) => x !== from && x !== r.to);
  if (r.backer) o.backer = r.backer;
  if (r.manner && r.manner !== 'equal' && !INFO_KINDS.includes(r.kind)) o.manner = r.manner;
  // 嘘か：次の行き先は、その時に決めている手と比べる。運んでいた／いなかったは、同じ区域で見ていた時だけ本当が分かる
  if (r.kind === 'tellPlan' && r.zone) { const a = s.act[from]; if (a) { const z = a.k === 'move' ? a.to : s.pos[from]; if (z !== r.zone) o.lie = true; } }
  if (r.kind === 'tellSeen' && r.about && s.pos[from] === s.pos[r.about] && (s.carry[r.about] ? 'carry' : 'empty') !== r.seen) o.lie = true;
  s.offers.push(o);
  return o;
}

function makeShare(s: HsState, giver: CharId, taker: CharId, offer: number): number {
  const id = s.nextId++;
  s.shares.push({ id, giver, taker, turn: s.turn, offer, state: 'open' });
  return id;
}

function reset(s: HsState): void {
  s.act = Object.fromEntries(s.players.map((p) => [p, null]));
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
  s.planned = {};
  s.seen = {};
  if (s.waiting) s.waiting = {};
}

/** 成果を記録し、分配の約束があれば使う */
function achieve(s: HsState, kind: HsAch['kind'], who: CharId, loot: string): HsAch {
  const a: HsAch = { id: s.nextId++, turn: s.turn, kind, who, loot };
  const sh = s.shares.find((x) => x.giver === who && x.state === 'open' && s.side[x.taker] === s.side[who]);
  if (sh) {
    sh.state = 'used';
    a.share = sh.id;
    a.decision = isTrueAlly(s, who, sh.taker) ? 'auto' : 'pending';
    if (a.decision === 'auto') s.events.push({ kind: 'shareKept', a: who, b: sh.taker, turn: s.turn });
  }
  s.ach.push(a);
  return a;
}

/** 全員の確定後の解決（①移動 ②捜索・捕獲 ③開錠 ④取得 ⑤搬出） */
function resolve(s: HsState): void {
  const L: HsTurnLog = { turn: s.turn, acts: {}, from: { ...s.pos }, to: {}, held: [], captures: [], misses: [], work: [], opened: [], took: [], noTake: [], delivered: [] };
  const acts: Record<string, HsAct> = {};
  for (const p of s.players) {
    const a = s.act[p];
    acts[p] = a && validAct(s, p, a) ? a : { k: 'wait' };
    if (!canAct(s, p)) { L.held.push(p); s.idle[p] = (s.idle[p] ?? 0) + 1; }
  }
  L.acts = acts;
  const wasHeld = new Set(L.held);
  const moved = new Set<CharId>();
  // ① 移動
  for (const p of s.players) {
    const a = acts[p];
    if (a.k === 'move') { s.pos[p] = a.to; moved.add(p); }
  }
  // ② 捜索・捕獲（移動の後も指定した相手が同じ区域にいる時だけ。取り合いは優先順位）
  const caughtNow = new Set<CharId>();
  const streak = (s.streak ??= {});
  for (const g of teamOf(s, 'guard')) {
    const st = streak[g];
    if (acts[g].k === 'search' && !wasHeld.has(g)) streak[g] = { zone: s.pos[g], n: st && st.zone === s.pos[g] ? st.n + 1 : 1 };
    else delete streak[g];
  }
  for (const g of byPrio(s, teamOf(s, 'guard'))) {
    const a = acts[g];
    if (a.k !== 'search') continue;
    const tg = a.target;
    if (s.pos[tg] !== s.pos[g] || isExit(s.pos[g])) { L.misses.push({ guard: g, target: tg, why: 'absent' }); continue; }
    if (s.protect[tg] && moved.has(tg)) { L.misses.push({ guard: g, target: tg, why: 'protected' }); continue; }
    if (caughtNow.has(tg) || wasHeld.has(tg)) { L.misses.push({ guard: g, target: tg, why: 'taken' }); continue; }
    // 同じ区域で続けて捜索すると、相手も警戒する：2 手目からは捕獲が確率（既定 50%）
    if ((s.streak?.[g]?.n ?? 1) >= 2 && Rng.from(`${s.seed ?? 0}:hs:${s.turn}:${g}`).next() >= CONF.repeatSearchCapture) { L.misses.push({ guard: g, target: tg, why: 'alert' }); continue; }
    caughtNow.add(tg);
    const lootId = s.carry[tg];
    const zone = s.pos[g];
    L.captures.push({ guard: g, who: tg, zone, loot: lootId ?? undefined });
    if (lootId) {
      const l = s.loot.find((x) => x.id === lootId)!;
      l.at = 'vault';
      l.by = undefined;
      l.recoveredBy = g;
      const ac = achieve(s, 'recover', g, lootId);
      l.lastRecovery = ac.id;
      s.carry[tg] = null;
    }
    s.caught[tg] = (s.caught[tg] ?? 0) + 1;
    s.escort[g] = CONF.escortTurns + 1;
    s.detained[tg] = CONF.detainTurns + 1;
  }
  // 復帰の保護は、最初の移動で使い終える
  for (const p of moved) if (s.protect[p]) s.protect[p] = false;
  // ③ 開錠（捕まっていない人。必要な回数を超えた分は数えない）
  for (const p of byPrio(s, s.players)) {
    if (acts[p].k !== 'work' || caughtNow.has(p)) continue;
    const v = s.pos[p] as Vault;
    const st = s.vault[v];
    const counted = !st.open && st.work < CONF.unlockWork;
    if (counted) {
      st.work++;
      s.unlockPts[p] = (s.unlockPts[p] ?? 0) + rulesFor(s.players.length).pts.unlock;
      if (st.work >= CONF.unlockWork) { st.open = true; L.opened.push(v); }
    }
    L.work.push({ who: p, vault: v, counted });
  }
  // ④ 取得（この手に開いた金庫からも取れる。一人 1 個。取り合いは優先順位）
  for (const p of byPrio(s, s.players)) {
    if (acts[p].k !== 'take') continue;
    const v = s.pos[p] as Vault;
    const l = !caughtNow.has(p) && s.vault[v]?.open && !s.carry[p] ? s.loot.find((x) => x.home === v && x.at === 'vault') : undefined;
    if (!l) { L.noTake.push(p); continue; }
    l.at = 'carried';
    l.by = p;
    s.carry[p] = l.id;
    L.took.push({ who: p, loot: l.id });
  }
  // ⑤ 搬出（搬出口にいる運搬中の人）
  for (const p of byPrio(s, s.players)) {
    const id = s.carry[p];
    if (!id || !isExit(s.pos[p])) continue;
    const l = s.loot.find((x) => x.id === id)!;
    l.at = 'out';
    l.by = undefined;
    l.deliveredBy = p;
    s.carry[p] = null;
    achieve(s, 'deliver', p, id);
    L.delivered.push({ who: p, loot: id });
  }
  // 捕まった人は、拘束の手の間は復帰先の搬出口で待つ（盤面では「拘束中」）
  for (const c of L.captures) s.pos[c.who] = s.origin[c.who];
  // 拘束・護送の手数を進める。拘束が明けた侵入者は、次の最初の移動だけ捕まらない
  for (const p of s.players) {
    if (s.detained[p] > 0) { s.detained[p]--; if (s.detained[p] === 0) s.protect[p] = true; }
    if (s.escort[p] > 0) s.escort[p]--;
  }
  for (const p of s.players) L.to[p] = s.pos[p];
  s.log.push(L);
  // 約束の確かめ（観測できる結果から）
  checkOffers(s, L);
  s.phase = 'result';
  s.seen = {};
}

/** 承諾された約束が守られたか（公開された結果から）。関係の出来事に残す */
function checkOffers(s: HsState, L: HsTurnLog): void {
  for (const o of s.offers) {
    if (o.turn !== s.turn || o.void || !(o.reply === 'yes' || (o.reply === 'cond' && o.condReply === 'yes'))) continue;
    const r = o.to;
    const a = L.acts[r];
    const held = L.held.includes(r) || L.captures.some((c) => c.who === r);
    let kept: boolean | null = null;
    switch (o.kind) {
      case 'open': kept = held ? null : (a.k === 'work' && L.from[r] === o.zone) || (L.to[r] === o.zone); break;
      case 'together': case 'other': case 'decoy': case 'hold': kept = held ? null : L.to[r] === o.zone || (L.captures.some((c) => c.who === r && c.zone === o.zone)); break;
      case 'target': kept = a.k === 'search' && a.target === o.target ? true : L.held.includes(r) ? null : false; break;
      case 'carry': kept = !L.took.some((x) => x.who === r && L.from[r] === o.zone); break;
      case 'mine': kept = L.to[o.from] === o.zone; break;
      case 'swap': kept = held ? null : L.to[r] === L.from[o.from] && L.to[o.from] === L.from[r]; break;
      case 'spare': kept = L.held.includes(r) ? null : !(a.k === 'search' && a.target === o.from); break;
      default: continue;
    }
    o.kept = kept;
    const paid = o.kind === 'mine' ? undefined : o.pay || undefined;
    if (kept === true) s.events.push({ kind: 'kept', a: o.kind === 'mine' ? o.from : r, b: o.kind === 'mine' ? r : o.from, turn: s.turn, paid });
    if (kept === false) s.events.push({ kind: 'broken', a: o.kind === 'mine' ? o.from : r, b: o.kind === 'mine' ? r : o.from, turn: s.turn, paid, wit: o.room?.length ? [...o.room] : undefined });
    if (o.kind === 'decoy' && kept !== false) (s.decoyTurns[r] ??= []).push(s.turn);
  }
  // 密告の答え合わせ：信じた警備には、その人が言った区域にいなかったことが分かる（その後は信じにくい）
  for (const o of s.offers) {
    if (o.turn !== s.turn || o.kind !== 'inform' || !o.about || o.reply !== 'yes') continue;
    if (L.held.includes(o.about) || L.to[o.about] === o.zone) continue;
    o.wrong = true;
    s.events.push({ kind: 'lied', a: o.from, b: o.to, turn: s.turn });
  }
  // 行き先の答え合わせ：言った所にいなかった（捕まった・動けなかった時は数えない）。聞いた人は、その人の話を割り引く
  for (const o of s.offers) {
    if (o.turn !== s.turn || o.reply !== 'yes') continue;
    const who = o.kind === 'tellPlan' ? o.from : o.kind === 'askPlan' ? o.to : null;
    const z = o.kind === 'tellPlan' ? o.zone : (o.answer as Zone | undefined);
    if (!who || !z || L.held.includes(who) || L.captures.some((c) => c.who === who)) continue;
    if (L.to[who] !== z) o.wrong = true;
  }
  // 返事待ちのまま締めた話
  for (const o of s.offers) if (o.turn === s.turn && (o.reply === 'pending' || o.reply === 'alt')) { if (o.reply === 'alt') o.altReply = 'no'; o.reply = o.reply === 'alt' ? 'no' : 'expired'; }
}

/** 個人点の内訳（終わる前は仮。回収点は終了時に未搬出の盗品だけ） */
export function breakdown(s: Pick<HsState, 'players' | 'side' | 'loot' | 'ach' | 'shares' | 'unlockPts'> & { log?: HsTurnLog[] }): Record<string, HsBreak> {
  const out: Record<string, HsBreak> = {};
  const del = deliveredCount(s);
  const PTS = rulesFor(s.players.length).pts;
  for (const p of s.players) {
    out[p] = { team: s.side[p] === 'intruder' ? del * PTS.intruderTeamPerDelivered : (LOOT_TOTAL - del) * PTS.guardTeamPerUndelivered, unlock: s.unlockPts[p] ?? 0, deliver: 0, recover: 0, recoverVoid: 0, capture: 0, shareOut: 0, shareIn: 0, total: 0 };
  }
  for (const a of s.ach) {
    const l = s.loot.find((x) => x.id === a.loot)!;
    const valid = a.kind === 'deliver' || (l.at !== 'out' && l.lastRecovery === a.id);
    const pts = a.kind === 'deliver' ? PTS.deliver : PTS.recover;
    if (!valid) { out[a.who].recoverVoid += 1; continue; }
    const sh = a.share ? s.shares.find((x) => x.id === a.share) : undefined;
    const give = sh && (a.decision === 'kept' || a.decision === 'auto') ? PTS.share : 0;
    if (a.kind === 'deliver') out[a.who].deliver += pts; else out[a.who].recover += pts;
    if (give && sh) { out[a.who].shareOut += give; out[sh.taker].shareIn += give; }
  }
  for (const L of s.log ?? []) for (const c of L.captures) out[c.guard].capture += PTS.capture;
  for (const p of s.players) { const b = out[p]; b.total = b.team + b.unlock + b.deliver + b.recover + b.capture - b.shareOut + b.shareIn; }
  return out;
}

// ---------------- NPC の判断（ゲーム内の判断 AI。公開の盤面と、自分が知る会話だけ） ----------------

const W_CARRY = 3;
/** 警備の CPU の調整値（試算で決める。tests/hs_sim.ts） */
export const HS_AI = { massShare: 0, ambush: 0.25, fear: 0.75, vaultPost: 1, plan: 2, planCorr: 0.5, planCarry: 8 };

/** q が運んでいると見るか：見えていればそのまま、見えなければ聞いた話（信じた物）、無ければ公開の情報からの推し量り */
function carriesOf(v: HsView, q: CharId): boolean {
  if (v.carry[q]) return true;
  if (v.known && q in v.known) return v.known[q];
  return !!v.suspect?.[q];
}

/** 侵入者 me が、行動 a の後にいる区域 z で捕まる見込み（その区域に今いる、動ける警備だけが捜索できる） */
function danger(v: HsView, me: CharId, z: Zone, a: HsAct): number {
  if (isExit(z)) return 0;
  if (a.k === 'move' && v.protect[me]) return 0;
  // 見逃すと言った警備は数えない（約束を守るかは分からないが、言われた人はそれを当てにする）
  const guards = v.players.filter((g) => v.side[g] === 'guard' && v.pos[g] === z && canAct(v, g) && !v.spared?.includes(g));
  if (!guards.length) return 0;
  const myW = v.carry[me] || a.k === 'take' ? W_CARRY : a.k === 'work' ? 1.4 : 1;
  let others = 0.4;
  for (const q of v.players) {
    if (q === me || v.side[q] !== 'intruder' || !canAct(v, q)) continue;
    if (v.pos[q] === z) others += (v.carry[q] ? W_CARRY : 1) * 0.55;
    else if (ADJ[v.pos[q]].includes(z) && !v.protect[q]) others += (v.carry[q] ? W_CARRY * 0.3 : 0.5);
  }
  let safe = 1;
  for (let i = 0; i < guards.length; i++) safe *= 1 - 0.75 * Math.min(1, myW / (myW + others));
  return 1 - safe;
}

/** 金庫の価値（侵入者 me から見て） */
function vaultValue(v: HsView, me: CharId, vz: Vault): number {
  const left = v.loot.filter((l) => l.home === vz && l.at === 'vault').length;
  if (!left) return 0;
  const st = v.vault[vz];
  let val = st.open ? 1.6 + left * 0.25 : 1.2 + (st.work ? 0.4 : 0);
  // 混み具合：その金庫か隣にいる、運んでいない仲間が多いほど下げる
  // 仲間から聞いた行き先（信じた物）があれば、その人はそこへ行くものとして数える
  const goes = (q: CharId) => (v.plans?.[q] ? v.plans[q] === vz : dist(v.pos[q], vz) <= 1);
  const crowd = v.players.filter((q) => q !== me && v.side[q] === 'intruder' && !v.carry[q] && canAct(v, q) && goes(q)).length;
  if (crowd >= left + (st.open ? 0 : 2)) val *= 0.55;
  // 警備がいる・隣にいる金庫は下げる
  const g = v.players.filter((q) => v.side[q] === 'guard' && canAct(v, q) && dist(v.pos[q], vz) <= 1).length;
  return val * (1 - g * 0.18);
}

/** 約束の重み（忠誠・道徳と相手への信頼）。真同盟は必ず守るので大きくする。
 * メダルを受け取った約束は、受けた時に決めた本心（keep）に従う：守ると決めたら重く、裏切ると決めたら守る気持ちは無い */
function honor(v: HsView, ctx: AiCtx, other: CharId, o?: HsOffer): number {
  if (v.trueAllies.includes(other)) return 50;
  if (o && o.pay && o.to === v.self && !o.void) return o.keep === false ? 0 : 3 + o.pay;
  const P = ctx.personality;
  const tr = ctx.relation(other).trust;
  return Math.max(0, ((P.loyalty + P.morality) / 200) * (0.6 + tr / 100) * 1.8 - 0.3);
}

/** 自分が承諾した（または言い出して相手が承諾した）この手の約束 */
function myCommitments(v: HsView): HsOffer[] {
  const me = v.self as CharId;
  return v.offers.filter((o) => o.turn === v.turn && (o.reply === 'yes' || (o.reply === 'cond' && o.condReply === 'yes')) && (o.to === me || (o.from === me && ['carry', 'mine', 'swap'].includes(o.kind))));
}

/** 行動 a が、約束 o を守る行動か */
function honors(v: HsView, me: CharId, o: HsOffer, a: HsAct): boolean {
  const end = a.k === 'move' ? a.to : v.pos[me];
  switch (o.kind) {
    case 'open': return (a.k === 'work' && v.pos[me] === o.zone) || end === o.zone;
    case 'together': case 'other': case 'decoy': case 'hold': return end === o.zone;
    case 'target': return a.k === 'search' && a.target === o.target;
    case 'carry': return o.to === me ? a.k !== 'take' : true;
    case 'mine': return o.from === me ? end === o.zone : true;
    case 'swap': { const other = o.from === me ? o.to : o.from; return end === v.pos[other]; }
    case 'spare': return o.to === me ? !(a.k === 'search' && a.target === o.from) : true;
  }
  return true;
}

/** 行動ごとの値（本心）。ノイズなし */
function utilities(v: HsView, ctx: AiCtx): { a: HsAct; u: number }[] {
  const me = v.self as CharId;
  const acts = legalActs(v as unknown as HsState, me);
  if (!canAct(v, me)) return [{ a: { k: 'wait' }, u: 0 }];
  const P = ctx.personality;
  const left = v.turns - v.turn; // この手を含む残り
  // 残りの手が少ないほど、危険を承知で動く
  // 観察に長けた人ほど、警備のいる区域の危なさを正しく読む（読み違えて怖がりすぎない）
  const fear = HS_AI.fear * (1.35 - (P.risk / 100) * 0.7) * (0.45 + 0.55 * left / v.turns) * (1.15 - skill(ctx.stats.observation) * 0.3);
  const greed = 0.85 + P.greed / 300;
  const out: { a: HsAct; u: number }[] = [];
  if (v.side[me] === 'intruder') {
    const here = v.pos[me];
    for (const a of acts) {
      const end = a.k === 'move' ? a.to : here;
      const d = danger(v, me, end, a);
      let u = 0;
      if (v.carry[me]) {
        const before = exitDist(here);
        const after = exitDist(end);
        if (isExit(end)) u = 3.2 * greed;
        else u = (before - after) * 0.9 - (after >= left ? 1.5 : 0);
        u -= d * 3.6 * fear;
        if (a.k === 'wait') u -= 0.3;
      } else if (a.k === 'take') {
        const vz = here as Vault;
        const can = v.vault[vz].open;
        const rivals = v.players.filter((q) => q !== me && v.side[q] === 'intruder' && v.pos[q] === here && !v.carry[q] && canAct(v, q)).length;
        const left2 = v.loot.filter((l) => l.home === vz && l.at === 'vault').length;
        const reach = exitDist(here) < left ? 1 : 0.15;
        u = (can ? 2.4 : 0.2) * greed * Math.min(1, (left2 + 0.5) / (rivals + 1)) * reach - d * 2.4 * fear;
      } else if (a.k === 'work') {
        const st = v.vault[here as Vault];
        const others = v.players.filter((q) => q !== me && v.side[q] === 'intruder' && v.pos[q] === here && canAct(v, q) && !v.carry[q]).length;
        const need = 2 - st.work;
        u = (need > 0 ? 1.5 : 0) * (others >= need ? 0.65 : 1) * (left > exitDist(here) + 1 ? 1 : 0.3) - d * 1.0 * fear;
      } else {
        // 移動・待機：一番よい金庫へ近づく
        let best = 0;
        for (const vz of VAULTS) best = Math.max(best, vaultValue(v, me, vz) / (dist(end, vz) + 1) * (dist(end, vz) + exitDist(vz) + 1 <= left ? 1 : 0.2));
        u = best - d * 1.0 * fear - (a.k === 'wait' ? 0.25 : 0);
      }
      out.push({ a, u });
    }
  } else {
    const here = v.pos[me];
    const intr = v.players.filter((q) => v.side[q] === 'intruder' && canAct(v, q));
    // 運んでいるかは同じ区域の人しか見えない。見えない人は、聞いた話（信じた物）か、公開の情報から「運んでいそう」を推し量る
    const carries = (q: CharId) => carriesOf(v, q);
    /** 侵入者 q が、この手の後に区域 z にいる見込み。密告（信じた物）があれば、その区域を重く見る */
    const presence = (q: CharId, z: Zone): number => {
      const tip = v.plans?.[q];
      if (tip) return tip === z ? 0.75 : presence0(q, z) * 0.4;
      return presence0(q, z);
    };
    const presence0 = (q: CharId, z: Zone): number => {
      const at = v.pos[q];
      if (v.protect[q] && at !== z) return 0;
      if (carries(q)) {
        if (at === z) return exitDist(z) === 0 ? 0 : 0.2;
        if (!ADJ[at].includes(z)) return 0;
        const best = ADJ[at].filter((n) => exitDist(n) < exitDist(at));
        return best.includes(z) ? 0.6 / best.length : 0.1;
      }
      if (at === z) {
        if (isVault(z) && !v.vault[z].open) return 0.45;
        if (isVault(z) && v.vault[z].open && v.loot.some((l) => l.home === z && l.at === 'vault')) return 0.5;
        return 0.2;
      }
      if (ADJ[at].includes(z)) return isVault(z) && vaultValue(v, q, z) > 0 ? 0.3 : 0.08;
      return 0;
    };
    const valOf = (q: CharId) => (v.carry[q] ? 4 : v.known?.[q] ? 3.2 : carries(q) ? 2.6 : 1.1);
    // 同じ区域で続けて捜索すると、捕まえられるのは確率になる
    const repeatK = (v.myStreak ?? 0) >= 1 ? CONF.repeatSearchCapture : 1;
    const mates = v.players.filter((g) => g !== me && v.side[g] === 'guard' && canAct(v, g));
    // 同じ区域にいる仲間の警備とは、捕まえたい相手が重ならないように分ける（相手の選択は見えないので、決まった順で譲り合う。
    // 戦略に長けた人ほどこの分担をする。話し合いで狙う相手を決めた時は、その約束の方が強い）
    const here2 = mates.filter((g) => v.pos[g] === here);
    const rankHere = [me, ...here2].sort().indexOf(me);
    const split = skill(ctx.stats.strategy) * 0.7 + 0.25;
    const searchVals = intr.map((q) => ({ q, val: presence(q, here) * valOf(q) })).sort((a, b) => b.val - a.val);
    // 守りの位置：盗品が残る金庫と、その近くに侵入者がいるほど価値がある（戦略に長けた人ほど重く見る）
    const left = HS_TURNS - v.turn;
    const post = (z: Zone): number => {
      if (!isVault(z)) {
        // 運んでいそうな人の帰り道
        const back = intr.filter((q) => carries(q) && dist(v.pos[q], z) <= 1 && exitDist(z) < exitDist(v.pos[q])).length * 0.35;
        // 先回り：開いた（開きかけの）金庫に集まっている人は、次に盗品を持ってこの道を通る。仲間が金庫に残っていれば、自分は帰り道で待つ
        const soon = intr.filter((q) => !carries(q) && isVault(v.pos[q]) && dist(v.pos[q], z) === 1 && exitDist(z) < exitDist(v.pos[q])
          && (v.vault[v.pos[q] as Vault].open || v.vault[v.pos[q] as Vault].work > 0) && v.loot.some((l) => l.home === v.pos[q] && l.at === 'vault')).length;
        const taken = mates.filter((g) => v.pos[g] === z).length;
        return back + soon * HS_AI.ambush / (1 + taken * 2);
      }
      const rem = v.loot.filter((l) => l.home === z && l.at === 'vault').length;
      if (!rem) return 0;
      const near = intr.filter((q) => !carries(q) && dist(v.pos[q], z) <= 1).length;
      const others = mates.filter((g) => v.pos[g] === z).length;
      // 侵入者が多く集まる金庫には、警備が 2 人で張ってもよい（二手に分かれた侵入に、片方へ 2 人で備える）
      return HS_AI.vaultPost * (rem / 3) * (0.25 + near * 0.12) * (left > 2 ? 1 : 0.4) * (0.6 + skill(ctx.stats.strategy) * 0.6) / (1 + others * 1.5 / (1 + Math.max(0, near - 2) * HS_AI.massShare));
    };
    // 警備の持ち場の読み：侵入者がどの金庫へ集まっているか（公開の位置）から、警備全員で同じ割り振りを考える。
    // 集まりの大きい金庫から順に「金庫に 1 人」、大勢なら「その帰り道（通路）にも 1 人」。左右に分かれた侵入にも二手で備える
    const mySlot = HS_AI.plan > 0 ? guardSlot(v, me) : null;
    for (const a of acts) {
      let u = a.k === 'move' ? post(a.to) : post(here);
      if (mySlot) {
        const end = a.k === 'move' ? a.to : here;
        const k = HS_AI.plan * (0.5 + skill(ctx.stats.strategy) * 0.5);
        if (end === mySlot) u += k; else if (dist(end, mySlot) < dist(here, mySlot)) u += k * 0.6;
      }
      // 密告（信じた物）：その人が行くと言われた区域で待ち構える
      const endG = a.k === 'move' ? a.to : here;
      for (const q of intr) if (v.plans?.[q] === endG && !isExit(endG)) u += HS_TALK.tipPull * valOf(q) * (a.k === 'search' && a.target !== q ? 0.3 : 1);
      if (a.k === 'search') {
        u += presence(a.target, here) * valOf(a.target) * repeatK;
        const idx = searchVals.findIndex((x) => x.q === a.target);
        if (here2.length && idx >= 0 && idx < rankHere) u *= 1 - split;
      } else if (a.k === 'move') {
        const z = a.to;
        let w = 0;
        for (const q of intr) {
          // その侵入者に、自分より近い仲間がいれば任せる
          const mine = dist(here, v.pos[q]) <= Math.min(99, ...mates.map((g) => dist(v.pos[g], v.pos[q])));
          const k = mine ? 1 : 0.35;
          if (carries(q) && dist(v.pos[q], z) <= 2 && exitDist(z) < exitDist(v.pos[q])) w += 1.6 * k;
          else if (!carries(q) && isVault(z) && dist(v.pos[q], z) <= 2 && vaultValue(v, q, z) > 0) w += 0.45 * k;
        }
        // 仲間がいる区域、仲間も行けそうな区域（同時に動くので見えない）は避ける
        const crowd = (mates.filter((g) => v.pos[g] === z).length + mates.filter((g) => ADJ[v.pos[g]].includes(z) && dist(v.pos[g], z) < dist(here, z) + 1).length * 0.45 * split) / (1 + Math.max(0, intr.filter((q) => dist(v.pos[q], z) <= 1).length - 2) * HS_AI.massShare);
        u += w * 0.45 - crowd * 1.2;
      } else u += 0.05;
      out.push({ a, u });
    }
  }
  // 口にした行き先（自分から伝えた・聞かれて本心で答えた）：言った通りに動きたい気持ち（道徳・忠誠の高い人ほど。
  // 迷い直して別の所へ行くと、聞いた仲間の読みが外れる。嘘で答えた時は、この気持ちは無い）
  const word = wordWeight(HS_TALK.word, ctx.personality);
  for (const o of v.offers) {
    if (o.turn !== v.turn) continue;
    const z = o.kind === 'tellPlan' && o.from === me ? o.zone : o.kind === 'askPlan' && o.to === me && o.reply === 'yes' && o.keep ? (o.answer as Zone) : undefined;
    if (!z) continue;
    for (const x of out) if ((x.a.k === 'move' ? x.a.to : v.pos[me]) === z) x.u += word;
  }
  // 約束（自分が承諾した提案）を守りたい気持ち
  for (const o of myCommitments(v)) {
    const other = o.to === me ? o.from : o.to;
    const h = honor(v, ctx, other, o);
    for (const x of out) if (honors(v, me, o, x.a)) x.u += h;
  }
  return out;
}

/** 警備の持ち場の割り振り（公開の情報と自分に見えた運搬だけから、警備全員がほぼ同じ答えを出す）。
 * 侵入者が集まる金庫ほど多くの警備を回す（左右に分かれれば二手に、一か所に集まれば全員で）。開きかけ・開いた金庫は、
 * 割り当ての半分をその帰り道（西金庫→西通路、東金庫→東通路、中央金庫→中央）へ回し、運んでいそうな人の次の区域にも回す */
export function guardSlot(v: HsView, me: CharId): Zone | null {
  const guards = v.players.filter((g) => v.side[g] === 'guard' && canAct(v, g)).sort();
  if (!guards.includes(me)) return null;
  const intr = v.players.filter((q) => v.side[q] === 'intruder' && canAct(v, q));
  const carries = (q: CharId) => carriesOf(v, q);
  const corridor: Record<Vault, Zone> = { VW: 'W', VE: 'E', VC: 'C' } as Record<Vault, Zone>;
  const pres: { z: Zone; p: number }[] = [];
  for (const z of VAULTS) {
    const p = v.loot.some((l) => l.home === z && l.at === 'vault') ? intr.filter((q) => !carries(q) && dist(v.pos[q], z) <= 2).length : 0;
    const k = v.vault[z].open || v.vault[z].work > 0 ? HS_AI.planCorr : 0;
    if (p) { pres.push({ z, p: p * (1 - k) }); if (k) pres.push({ z: corridor[z], p: p * k }); }
  }
  for (const q of intr) if (carries(q)) {
    // 密告（信じた物）で行き先を聞いていれば、そこへ回る
    const tip = v.plans?.[q];
    const nx = tip && !isExit(tip) ? tip : ADJ[v.pos[q]].find((n) => exitDist(n) < exitDist(v.pos[q]) && !isExit(n));
    if (nx) pres.push({ z: nx, p: HS_AI.planCarry });
  }
  const tot = pres.reduce((x, y) => x + y.p, 0);
  const slots: Zone[] = [];
  if (!tot) slots.push('VW', 'VE', 'VC', 'C');
  else {
    const want = pres.filter((w) => w.p > 0).map((w) => ({ z: w.z, n: (w.p / tot) * guards.length }));
    for (const w of want) for (let i = 0; i < Math.floor(w.n); i++) slots.push(w.z);
    want.sort((x, y) => (y.n % 1) - (x.n % 1) || (x.z < y.z ? -1 : 1));
    for (const w of want) if (slots.length < guards.length) slots.push(w.z);
    while (slots.length < guards.length) slots.push('C');
  }
  // 近い順に割り振る（決まった順で、同時に考えても重ならない）
  const free = [...guards];
  const got: Record<string, Zone> = {};
  for (const z of slots.slice(0, guards.length)) {
    free.sort((x, y) => dist(v.pos[x], z) - dist(v.pos[y], z) || (x < y ? -1 : 1));
    got[free.shift() as string] = z;
  }
  return got[me] ?? null;
}

function chooseAct(v: HsView, ctx: AiCtx, noisy = true): HsAct {
  const us = utilities(v, ctx);
  let best = us[0];
  let bv = -Infinity;
  for (const x of us) {
    const val = x.u + (noisy ? ctx.rng.gauss(0, ctx.noise * 0.5 + 0.08) : 0);
    if (val > bv) { bv = val; best = x; }
  }
  return best.a;
}

/** 約束を守ると、自分の一番よい行動からどれだけ損か */
function costOf(v: HsView, ctx: AiCtx, o: HsOffer): number {
  const me = v.self as CharId;
  const us = utilities({ ...v, offers: [] }, ctx);
  const best = Math.max(...us.map((x) => x.u));
  const ok = us.filter((x) => honors(v, me, o, x.a));
  if (!ok.length) return 99;
  return best - Math.max(...ok.map((x) => x.u));
}

/** 届いた提案への返事 */
export interface HsReplyOut { r: HsReply; reason?: string; keep?: boolean; answer?: Zone | Seen; alt?: HsOffer['alt']; caught?: boolean }
function replyTo(v: HsView, ctx: AiCtx, o: HsOffer): HsReplyOut {
  const me = v.self as CharId;
  const P = ctx.personality;
  const rel = ctx.relation(o.from);
  if (INFO_KINDS.includes(o.kind) || o.kind === 'spare' || o.kind === 'decoyAbout') return replyTalk(v, ctx, o);
  if (!canAct(v, me)) return { r: 'no', reason: 'cant' };
  const cost = costOf(v, ctx, o);
  // 守れない約束は、真同盟でも先に正直に断る
  if (cost >= 99) return { r: 'no', reason: 'cant' };
  const ally = v.trueAllies.includes(o.from);
  if (o.kind === 'decoy') {
    const mine = v.myDecoy.filter((x) => x >= v.turn - 2).length;
    const owed = v.owe.some((x) => x.from === o.from && x.to === me);
    if ((mine >= 1 || owed) && !ally) return { r: 'no', reason: 'again' };
  }
  // メダルの前払い：1 枚の重さは欲の強い人ほど大きい（競技点に直して）
  const paid = (o.pay ?? 0) * HS_DEAL.pieceWorth * (0.7 + P.greed / 100 * 0.6);
  let w = ((rel.trust - 50) / 50) * 0.5 + (rel.like / 100) * 0.5 + (P.loyalty / 100) * 0.4 + (P.followership / 100) * 0.4 - rel.hostility / 60 + (ally ? 0.8 : 0) + (o.share ? 0.45 : 0) + paid;
  if (o.kind === 'decoy') w -= 0.35;
  // 2 人に頼まれた囮は断りにくい。会議室で皆の前で頼まれた話は、守られやすいので受けやすい
  if (o.backer) w += HS_TALK.backer;
  if (o.room?.length) w += HS_TALK.room;
  // この手に相手の陣営（警備）と話していた人の頼みは、少し疑う
  if (!ally && (v.contact?.[o.from] ?? 0) > 0) w -= HS_TALK.contactCut;
  // 押し返された（元の案のまま、もう一度頼まれた）：相手を立てる人は乗りやすく、我の強い人はむっとする
  if (o.push) w += (P.followership - P.dominance) / 250 + rel.like / 300;
  // 口調（設計メモ 2.3）
  w += mannerDelta(ctx, o.manner, o.from);
  const score = w - cost * 0.6 + ctx.rng.gauss(0, 0.2);
  if (score > 0.25) {
    // 有料の話は、受けた時に一度だけ守るか決める（裏切る率はクラウン・ゲートの門の依頼と同じ決まり。真同盟は 0）
    const keep = o.pay ? ctx.rng.next() >= betrayChance(ctx, o.from) : undefined;
    return { r: 'yes', reason: o.kind === 'decoy' && P.ambition > 55 && !o.pay ? 'owe' : undefined, keep };
  }
  if (o.push) return { r: 'no', reason: 'push' };
  // 対案：場所か狙う人を 1 か所だけ変えた案を出す（強い人ほど多くの候補を比べ、深く読む。設計メモ 5.4）
  const alt = altFor(v, ctx, o, score);
  if (alt) return { r: 'alt', alt };
  // 見返りがあれば引き受ける（欲のある人ほど）
  if (!o.share && !o.pay && score > -0.35 && P.greed >= 40) return { r: 'cond', reason: 'share' };
  return { r: 'no', reason: o.kind === 'decoy' ? 'decoy' : 'cost' };
}

/** 対案の候補（元の案の場所か狙う人を 1 か所だけ変えた物） */
export function altCandidates(s: Pick<HsState, 'pos' | 'side' | 'players' | 'carry'>, o: Pick<HsOffer, 'kind' | 'from' | 'to' | 'zone' | 'target'>): NonNullable<HsOffer['alt']>[] {
  if (!ALT_KINDS.includes(o.kind)) return [];
  if (o.kind === 'target') return s.players.filter((q) => s.side[q] === 'intruder' && q !== o.target).map((q) => ({ target: q }));
  const zs = offerZones(s, o.from, o.to, o.kind) ?? [];
  return zs.filter((z) => z !== o.zone).map((z) => ({ zone: z }));
}

/**
 * NPC の対案。候補を調べる数と読みの深さは、戦略の能力で変わる（設計メモ 5.4）。
 * - 浅い（戦略が低い）：自分の損だけで比べる。
 * - 中くらい：言い出した人が乗るか（その人の危なさ）も見る。
 * - 深い（戦略が高い）：陣営の得（侵入なら金庫の値打ち、警備なら侵入者の集まり）まで読む。
 * 出しやすさは交渉と主導性。元の案より十分よい時だけ出す。
 */
function altFor(v: HsView, ctx: AiCtx, o: HsOffer, score: number): HsOffer['alt'] | null {
  if (o.push || !ALT_KINDS.includes(o.kind) || o.pay) return null;
  const P = ctx.personality;
  const base = HS_TALK.alt * (0.5 + P.initiative / 200 + skill(ctx.stats.negotiation) * 0.5) * (o.room?.length ? 1 : 0.5);
  if (ctx.rng.next() > base) return null;
  const cands = ctx.rng.shuffle(altCandidates(v as unknown as HsState, o));
  if (!cands.length) return null;
  const sk = skill(ctx.stats.strategy);
  const n = 1 + Math.round(sk * 3);
  const depth = sk < 0.4 ? 0 : sk < 0.7 ? 1 : 2;
  const value = (x: HsOffer['alt'] | undefined) => altValue(v, ctx, o, x, depth);
  const now = value(undefined);
  let best: HsOffer['alt'] | null = null;
  let bv = -Infinity;
  for (const c of cands.slice(0, n)) { const x = value(c) + ctx.rng.gauss(0, 0.3 * (1 - sk)); if (x > bv) { bv = x; best = c; } }
  // 対案で受けられるようになる時だけ（元の案の気持ち score に、良くなった分を足して受けられる所まで来るか）
  return best && bv > now + 0.25 && score + (bv - now) > 0 ? best : null;
}

/** 対案（x、無ければ元の案）の値打ちを、読みの深さ depth で見る（altFor の中身。確かめ用に外へ出す） */
function altValue(v: HsView, ctx: AiCtx, o: HsOffer, x: HsOffer['alt'] | undefined, depth: number): number {
  const me = v.self as CharId;
  const q: HsOffer = { ...o, ...(x ?? {}) };
  let val = -costOf(v, ctx, q) * 0.6;
  const z = q.zone;
  if (depth >= 1 && z && v.side[o.from] === 'intruder' && (o.kind === 'together' || o.kind === 'open')) val -= danger(v, o.from, z, { k: 'move', to: z }) * 2;
  if (depth >= 2 && z) {
    if (v.side[me] === 'intruder') val += (isVault(z) ? vaultValue(v, me, z) * 0.8 : 0) - v.players.filter((g) => v.side[g] === 'guard' && v.pos[g] === z).length * 0.6;
    else val += v.players.filter((q2) => v.side[q2] === 'intruder' && dist(v.pos[q2], z) <= 1).length * 0.3;
  }
  if (depth >= 2 && q.target) val += carriesOf(v, q.target) ? 0.6 : 0;
  return val;
}

/** 自分の出した話に対案が来た：乗るか。乗らない時、まだ押し返していなければ押し返すこともある */
function altAnswer(v: HsView, ctx: AiCtx, o: HsOffer): { yes: boolean; push?: boolean } {
  const P = ctx.personality;
  const rel = ctx.relation(o.to);
  // 対案の場所での自分の危なさ（一緒に行く話）
  const z = o.alt?.zone;
  const risk = z && v.side[o.from] === 'intruder' && o.kind === 'together' ? danger(v, o.from, z, { k: 'move', to: z }) : 0;
  const p = 0.45 + (rel.trust - 50) / 200 + P.followership / 400 - P.dominance / 500 - risk * 0.6;
  if (ctx.rng.next() < p) return { yes: true };
  return { yes: false, push: !o.push && ctx.rng.next() < P.dominance / 300 };
}

/** その人が自分に言った行き先（伝えた・聞かれて答えた）が、前の手までに外れたことがあるか */
const missed = (v: HsView, q: CharId) => v.offers.some((x) => x.wrong && x.turn < v.turn && ((x.kind === 'tellPlan' && x.from === q) || (x.kind === 'askPlan' && x.to === q)));

/** 聞く・伝える・第三者・相手の陣営の札への返事 */
function replyTalk(v: HsView, ctx: AiCtx, o: HsOffer): HsReplyOut {
  const me = v.self as CharId;
  const P = ctx.personality;
  const rel = ctx.relation(o.from);
  const ally = v.trueAllies.includes(o.from);
  const warm = ally || (rel.trust >= 35 && rel.hostility < 30);
  const lieP = ally ? 0 : Math.min(0.6, Math.max(0, rel.hostility / 160 + (50 - rel.trust) / 250 + (100 - P.morality) / 500));
  const contact = !ally && (v.contact?.[o.from] ?? 0) > 0 ? HS_TALK.contactCut : 0;
  switch (o.kind) {
    case 'askSeen': {
      if (!warm && ctx.rng.next() < 0.5) return { r: 'no', reason: 'secret' };
      const q = o.about as CharId;
      let ans: Seen = v.carry[q] ? 'carry' : v.pos[me] === v.pos[q] ? 'empty' : v.known && q in v.known ? (v.known[q] ? 'carry' : 'empty') : 'unknown';
      if (ans !== 'unknown' && ctx.rng.next() < lieP) ans = ans === 'carry' ? 'empty' : 'carry';
      return { r: 'yes', answer: ans };
    }
    case 'askPlan': {
      if (!warm && ctx.rng.next() < 0.5) return { r: 'no', reason: 'secret' };
      // まだ手を決めていない時は、今の考え（乱れなし）を答える
      const a = v.myAct ?? (canAct(v, me) ? chooseAct({ ...v, offers: v.offers.filter((x) => x.id !== o.id) }, ctx, false) : null);
      let z: Zone = a && a.k === 'move' ? a.to : v.pos[me];
      let sincere = true;
      if (ctx.rng.next() < lieP) { const alt = [v.pos[me], ...ADJ[v.pos[me]]].filter((x) => x !== z); if (alt.length) { z = alt[Math.floor(ctx.rng.next() * alt.length)]; sincere = false; } }
      return { r: 'yes', answer: z, keep: sincere };
    }
    case 'tellSeen': {
      const q = o.about as CharId;
      // 自分の目で見ていれば、それと合うかで決める（嘘なら必ず見抜く）
      if (v.pos[me] === v.pos[q]) { const ok = v.carry[q] === null ? o.seen === 'empty' : o.seen === 'carry'; return ok ? { r: 'yes' } : { r: 'no', reason: 'doubt', caught: !!o.lie }; }
      // 嘘：疑い深さ・前に見抜かれた回数・関係から見抜くことがある（上限 50%、core/talkjudge.ts）
      if (catchLie(ctx, o.from, o.lie)) return { r: 'no', reason: 'doubt', caught: true };
      // 同じ陣営の仲間の話は、まず信じる（嘘をつく得が小さい）。前に外れた話をした人・この手に警備と話していた人は疑う
      const p = HS_TALK.mateBelief + (rel.trust - 50) / 120 + (ally ? 0.4 : 0) - contact - skill(ctx.stats.observation) * 0.1 - (missed(v, o.from) ? HS_TALK.missCut : 0);
      return ctx.rng.next() < p ? { r: 'yes' } : { r: 'no', reason: 'doubt' };
    }
    case 'tellPlan': {
      if (catchLie(ctx, o.from, o.lie)) return { r: 'no', reason: 'doubt', caught: true };
      const p = HS_TALK.mateBelief + 0.05 + (rel.trust - 50) / 120 + (ally ? 0.4 : 0) - contact - (missed(v, o.from) ? HS_TALK.missCut : 0);
      return ctx.rng.next() < p ? { r: 'yes' } : { r: 'no', reason: 'doubt' };
    }
    case 'inform': {
      // 警備が侵入者の密告を信じるか。前に外れた密告をした人の話は信じにくい。観察に長けた人ほど疑う
      const wrong = v.offers.some((x) => x.kind === 'inform' && x.from === o.from && x.wrong);
      // 前の密告が当たっていた人の話は、強く信じる（本物の密告者だと分かる）
      const right = v.offers.some((x) => x.kind === 'inform' && x.from === o.from && x.to === me && x.reply === 'yes' && x.turn < v.turn && !x.wrong);
      let p = (right ? HS_TALK.informProven : HS_TALK.informBase) + (rel.trust - 50) / 150 - skill(ctx.stats.observation) * 0.15;
      if (wrong) p *= HS_TALK.wrongCut;
      return ctx.rng.next() < p ? { r: 'yes' } : { r: 'no', reason: 'doubt' };
    }
    case 'spare': {
      // 見返りは密告の情報だけ（メダルは使わない）。信じた密告が無ければ断る
      const tipped = v.offers.some((x) => x.kind === 'inform' && x.from === o.from && x.to === me && x.reply === 'yes' && !x.wrong);
      if (!tipped) return { r: 'no', reason: 'spareNo' };
      let p = 0.35 + P.morality / 300 + P.loyalty / 500 - P.ambition / 400;
      if (v.carry[o.from]) p *= 0.3;
      return ctx.rng.next() < p ? { r: 'yes' } : { r: 'no', reason: 'spareNo' };
    }
    case 'decoyAbout': {
      const q = o.about as CharId;
      const relQ = ctx.relation(q);
      const can = canAct(v, me) && !!o.zone && offerZones(v as unknown as HsState, me, q, 'decoy')?.includes(o.zone);
      if (!can) return { r: 'no', reason: 'cant' };
      const w = (rel.trust - 50) / 100 + rel.like / 200 - relQ.like / 150 - (v.trueAllies.includes(q) ? 1 : 0) + P.dominance / 300 - P.morality / 400 + ctx.rng.gauss(0, 0.25);
      return w > 0 ? { r: 'yes' } : { r: 'no', reason: 'steerNo' };
    }
  }
  return { r: 'no', reason: 'cost' };
}

/**
 * NPC が出す、聞く・伝える・第三者・相手の陣営の札（多くて 1 件）。
 * 警備：運んでいる人を見たら、その帰り道に近い仲間へ伝える／運んでいそうな人と同じ区域にいる仲間に聞く。
 * 侵入：仲間と行き先を伝え合う／運んでいて警備が待つ区域へ、2 人で第三者に囮を頼む／密告と見逃し。
 * 密告は、陣営への忠誠の低い人が仲間を売る（本当）か、運んでいる人が仲間の行き先を偽って警備を引きつける（嘘）。
 */
function talkProposals(v: HsView, ctx: AiCtx, a: HsAct): HsOfferReq[] {
  const me = v.self as CharId;
  const P = ctx.personality;
  if (!canAct(v, me)) return [];
  const T = HS_TALK;
  const rng = ctx.rng;
  const mates = v.players.filter((q) => q !== me && v.side[q] === v.side[me] && canAct(v, q));
  const warm = (q: CharId) => { const r = ctx.relation(q); return v.trueAllies.includes(q) || (r.trust >= 35 && r.hostility < 30); };
  const intr = v.players.filter((q) => v.side[q] === 'intruder' && canAct(v, q));
  if (v.side[me] === 'guard') {
    for (const q of intr) {
      if (!v.carry[q] || q === me) continue;
      const g = mates.filter((x) => v.pos[x] !== v.pos[q] && dist(v.pos[x], v.pos[q]) <= 2).sort((x, y) => dist(v.pos[x], v.pos[q]) - dist(v.pos[y], v.pos[q]))[0];
      if (g && rng.next() < T.npcSeen) return [{ kind: 'tellSeen', to: g, about: q, seen: 'carry' }];
    }
    for (const q of intr) {
      if (v.carry[q] || !v.suspect?.[q]) continue;
      const g = mates.find((x) => v.pos[x] === v.pos[q]);
      if (g && rng.next() < T.npcAskSeen) return [{ kind: 'askSeen', to: g, about: q }];
    }
    return [];
  }
  const here = v.pos[me];
  const end = a.k === 'move' ? a.to : here;
  const guards = v.players.filter((g) => v.side[g] === 'guard' && canAct(v, g));
  // 密告：忠誠と道徳の低い人が、好きでない仲間を売る（本当）
  const disloyal = (P.loyalty + P.morality) / 2 < 45;
  if (disloyal && guards.length && rng.next() < T.npcInform * (1.5 - P.loyalty / 100)) {
    const victims = mates.filter((q) => !v.trueAllies.includes(q) && ctx.relation(q).like < 15 && v.pos[q] && !isExit(v.pos[q]));
    const q = victims[Math.floor(rng.next() * victims.length)];
    if (q) {
      const z = v.plans?.[q] && !isExit(v.plans[q]) ? v.plans[q] : v.carry[q] ? ADJ[v.pos[q]].find((n) => exitDist(n) < exitDist(v.pos[q]) && !isExit(n)) ?? v.pos[q] : v.pos[q];
      const g = [...guards].sort((x, y) => dist(v.pos[x], z) - dist(v.pos[y], z))[0];
      const out: HsOfferReq[] = [{ kind: 'inform', to: g, about: q, zone: z }];
      if (rng.next() < T.npcSpare) out.push({ kind: 'spare', to: g });
      return out;
    }
  }
  // 囮の密告：運んでいる人が、次に通る区域の近くの警備へ「仲間の行き先」を偽って伝え、引きつける（陣営への忠誠のある人）
  if (v.carry[me] && P.loyalty >= 50 && guards.length && rng.next() < T.npcInform) {
    const g = guards.filter((x) => dist(v.pos[x], end) <= 1).sort((x, y) => dist(v.pos[x], end) - dist(v.pos[y], end))[0];
    const q = mates.filter((x) => !isExit(v.pos[x]))[Math.floor(rng.next() * mates.length)];
    if (g && q) {
      const zs = [v.pos[q], ...ADJ[v.pos[q]]].filter((z) => !isExit(z) && z !== end && dist(z, end) >= 1).sort((x, y) => dist(y, end) - dist(x, end));
      if (zs.length) return [{ kind: 'inform', to: g, about: q, zone: zs[0] }];
    }
  }
  // 2 人で第三者に囮を頼む：運んでいて、次に通る区域に警備がいる
  if (v.carry[me] && rng.next() < T.npcDecoyAbout) {
    const next = ADJ[here].filter((n) => exitDist(n) < exitDist(here) && !isExit(n));
    const hot = next.find((n) => guards.some((g) => v.pos[g] === n));
    if (hot) {
      const f = mates.find((x) => warm(x) && !v.carry[x]);
      const q = mates.filter((x) => x !== f && !v.carry[x] && (v.pos[x] === hot || ADJ[v.pos[x]].includes(hot)) && !v.trueAllies.includes(x)).sort((x, y) => ctx.relation(x).like - ctx.relation(y).like)[0];
      if (f && q) return [{ kind: 'decoyAbout', to: f, about: q, zone: hot }];
    }
  }
  // 行き先を伝え合う（仲の良い近くの仲間と）
  if (rng.next() < T.npcPlan) {
    const f = mates.filter((x) => warm(x) && dist(v.pos[x], here) <= 2)[0];
    if (f) return rng.next() < 0.5 ? [{ kind: 'tellPlan', to: f, zone: end }] : [{ kind: 'askPlan', to: f }];
  }
  return [];
}

/** 言い出した提案に条件（1 点分けて）が付いた時の答え */
function condAnswer(v: HsView, ctx: AiCtx, o: HsOffer): boolean {
  const P = ctx.personality;
  const tr = ctx.relation(o.to).trust;
  const p = 0.35 + (100 - P.greed) / 250 + P.morality / 400 + (tr - 50) / 200 + (o.kind === 'decoy' && v.carry[v.self as CharId] ? 0.25 : 0);
  return ctx.rng.next() < p;
}

/** 成果の分配：守るか独占するか（真同盟なら自動で守る。ここに来るのは通常の約束だけ） */
function shareKeep(v: HsView, ctx: AiCtx, a: HsAch): boolean {
  const sh = v.shares.find((x) => x.id === a.share);
  if (!sh) return true;
  const P = ctx.personality;
  const r = ctx.relation(sh.taker);
  const p = 0.45 + P.morality / 250 + P.loyalty / 400 - P.greed / 300 + (r.trust - 50) / 200 + r.like / 400 - r.hostility / 150;
  return ctx.rng.next() < p;
}

/** この手に持ちかける話（多くて 1 件）。相手は公開の盤面から選ぶ。主人公だけを選ぶ・避ける決まりは無い */
function proposals(v: HsView, ctx: AiCtx, a: HsAct): HsOfferReq[] {
  const out = [...proposals0(v, ctx, a), ...talkProposals(v, ctx, a)];
  // 損な役（囮・担当・狙い）を頼む時は、メダルを前払いすることがある（持っている人だけ。欲の強い人ほど出し渋る）
  const P = ctx.personality;
  for (const r of out) {
    if (!['decoy', 'hold', 'other', 'target'].includes(r.kind) || r.share || ctx.pieces < 1) continue;
    if (HS_DEAL.maxPay > 0 && ctx.rng.next() < HS_DEAL.npcPay * (0.5 + P.ambition / 100) * (1.2 - P.greed / 100)) r.pay = Math.min(ctx.pieces, P.greed < 45 && ctx.pieces >= 4 ? 2 : 1);
  }
  // 頼む・組む の札には、話し手の性格で口調を付ける
  return out.map((r) => (INFO_KINDS.includes(r.kind) ? r : { ...r, manner: pickManner(ctx) }));
}

function proposals0(v: HsView, ctx: AiCtx, a: HsAct): HsOfferReq[] {
  const me = v.self as CharId;
  const P = ctx.personality;
  if (!canAct(v, me)) return [];
  if (ctx.rng.next() > 0.22 + P.initiative / 220) return [];
  const mates = v.players.filter((q) => q !== me && v.side[q] === v.side[me] && canAct(v, q));
  if (!mates.length) return [];
  const pickMate = (xs: CharId[]) => {
    let best: CharId | null = null;
    let bv = -Infinity;
    for (const q of xs) { const r = ctx.relation(q); const val = r.trust / 50 + r.like / 60 - r.hostility / 40 + ctx.rng.gauss(0, 0.6); if (val > bv) { bv = val; best = q; } }
    return best;
  };
  const here = v.pos[me];
  const shareOffer = () => ctx.rng.next() < 0.15 + P.morality / 400 - P.greed / 500;
  if (v.side[me] === 'intruder') {
    if (v.carry[me]) {
      // 運んでいる：次に通る区域に警備がいれば、近くの仲間に囮を頼む
      const next = ADJ[here].filter((n) => exitDist(n) < exitDist(here));
      const hot = next.find((n) => !isExit(n) && v.players.some((g) => v.side[g] === 'guard' && v.pos[g] === n && canAct(v, g)));
      if (hot) {
        const q = pickMate(mates.filter((x) => !v.carry[x] && (v.pos[x] === hot || ADJ[v.pos[x]].includes(hot))));
        if (q) return [{ kind: 'decoy', to: q, zone: hot, share: shareOffer() || undefined }];
      }
      return [];
    }
    if (a.k === 'work' || (a.k === 'move' && isVault(a.to) && !v.vault[a.to].open)) {
      const vz = (a.k === 'work' ? here : (a as { to: Zone }).to) as Vault;
      const q = pickMate(mates.filter((x) => !v.carry[x] && dist(v.pos[x], vz) <= 1 && v.pos[x] !== vz));
      if (q) return [{ kind: 'open', to: q, zone: vz }];
    }
    if (a.k === 'take') {
      const q = pickMate(mates.filter((x) => v.pos[x] === here && !v.carry[x]));
      if (q) return [{ kind: 'carry', to: q, zone: here }];
    }
    if (a.k === 'move') {
      const q = pickMate(mates.filter((x) => !v.carry[x] && (ADJ[v.pos[x]].includes(a.to) || v.pos[x] === a.to) && !isExit(a.to)));
      if (q && ctx.rng.next() < 0.5) return [{ kind: 'together', to: q, zone: a.to }];
      // 同じ金庫に人が集まりすぎ：反対側へ回ってもらう
      const crowd = mates.filter((x) => !v.carry[x] && v.pos[x] === here);
      if (crowd.length >= 2) {
        const q2 = pickMate(crowd);
        const z = q2 ? ADJ[v.pos[q2]].filter((n) => !isExit(n) && n !== a.to) : [];
        if (q2 && z.length) return [{ kind: 'other', to: q2, zone: z[Math.floor(ctx.rng.next() * z.length)] }];
      }
    }
    return [];
  }
  // 警備：運搬中の侵入者を、その人が入りそうな区域にいる仲間に狙ってもらう
  const carriers = v.players.filter((q) => v.side[q] === 'intruder' && v.carry[q] && canAct(v, q));
  for (const c of carriers) {
    const next = ADJ[v.pos[c]].filter((n) => exitDist(n) < exitDist(v.pos[c]) && !isExit(n));
    for (const n of next) {
      const g = mates.find((x) => v.pos[x] === n);
      if (g) return [{ kind: 'target', to: g, target: c, share: shareOffer() || undefined }];
    }
  }
  if (a.k === 'move' && !isExit(a.to)) {
    const q = pickMate(mates);
    if (q && ctx.rng.next() < 0.5) return [{ kind: 'mine', to: q, zone: a.to }];
    // 空いた通路を守ってもらう
    const pass = (['W', 'E', 'C'] as Zone[]).filter((z) => !v.players.some((g) => v.side[g] === 'guard' && v.pos[g] === z));
    const q2 = pickMate(mates.filter((x) => pass.some((z) => ADJ[v.pos[x]].includes(z))));
    if (q2) { const z = pass.find((x) => ADJ[v.pos[q2]].includes(x))!; return [{ kind: 'hold', to: q2, zone: z }]; }
  }
  return [];
}

// ---------------- エンジン ----------------

export type HsMove =
  | { t: 'act'; a: HsAct }
  | { t: 'ready' }
  | { t: 'unready' }
  /** NPC：この手の方針（いまの考えの行動と、持ちかける話）。wait は会場の時間で歩き終えるまで待つ印 */
  | { t: 'plan'; a: HsAct; req: HsOfferReq[]; wait?: boolean }
  /** NPC：考え直した最終の行動で確定（会場の時間では準備完了は画面側） */
  | { t: 'final'; a: HsAct }
  | ({ t: 'offer' } & HsOfferReq)
  | { t: 'deliver'; offer: number }
  | { t: 'reply'; offer: number; r: 'yes' | 'cond' | 'no' | 'alt'; reason?: string; /** NPC が有料の話を受けた時の本心（view には本人にしか出ない） */ keep?: boolean; /** 嘘を見抜いた（core/talkjudge.ts） */ caught?: boolean;
    /** 聞く札の答え */ answer?: Zone | Seen; /** 対案 */ alt?: HsOffer['alt'] }
  | { t: 'cond'; offer: number; yes: boolean }
  /** 対案への答え：乗る／乗らない（push は元の案のまま押し返す。1 つの話に 1 回） */
  | { t: 'alt'; offer: number; yes: boolean; push?: boolean }
  | { t: 'share'; ach: number; keep: boolean }
  | { t: 'next' };

function pendingShares(s: HsState, p: CharId): HsAch[] {
  return s.ach.filter((a) => a.who === p && a.decision === 'pending');
}

/** 運んでいるかが p に見えるか：自分、同じ区域の人、競技が終わった後は全員 */
const seesCarry = (s: HsState, viewer: CharId | null, q: CharId) => s.phase === 'done' || q === viewer || (!!viewer && s.pos[viewer] === s.pos[q]);

/** 公開の情報だけで「運んでいそう」な人（金庫の残りが減った手にその金庫にいて、まだ搬出も捕獲もされていない） */
function suspects(s: HsState): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const L of s.log) {
    // 公開の情報だけ：その手に残りが減った金庫に、その手の終わりにいた人（誰が取ったかは、その場にいた人にしか見えない）。
    // 一緒に金庫にいただけの人（開錠していた人・立っていた人）も「運んでいそう」に入る：見分けるには、同じ区域で見るか、見た人に聞く
    const fromVault = new Set(L.took.map((x) => s.loot.find((l) => l.id === x.loot)!.home));
    for (const q of s.players) {
      if (s.side[q] !== 'intruder') continue;
      if (L.delivered.some((d) => d.who === q) || L.captures.some((c) => c.who === q) || isExit(L.to[q] ?? s.pos[q])) out[q] = false;
      else if (fromVault.has(L.to[q] as Vault) && !L.held.includes(q)) out[q] = true;
    }
  }
  return out;
}

export function viewOf(s: HsState, p: CharId | 'spectator'): HsView {
  const me = p === 'spectator' ? null : p;
  const vis = (q: CharId) => seesCarry(s, me, q);
  const sus = suspects(s);
  const mineOffer = (o: HsOffer) => !!me && (o.from === me || (o.to === me && o.delivered));
  return {
    self: p,
    players: [...s.players],
    side: { ...s.side },
    turn: s.turn,
    turns: HS_TURNS,
    phase: s.phase,
    pos: { ...s.pos },
    origin: { ...s.origin },
    carry: Object.fromEntries(s.players.map((q) => [q, vis(q) ? s.carry[q] : null])),
    detained: { ...s.detained },
    escort: { ...s.escort },
    protect: { ...s.protect },
    vault: JSON.parse(JSON.stringify(s.vault)),
    loot: s.loot.map((l) => (l.at === 'carried' && l.by && !vis(l.by) ? { ...l, by: undefined } : { ...l })),
    delivered: deliveredCount(s),
    // 取った人は、その時同じ区域にいた人にだけ見える（金庫の残りが減ったことは全員に見える）
    log: s.phase === 'done' || !me ? (s.phase === 'done' ? s.log : s.log.map((L) => ({ ...L, took: [] }))) : s.log.map((L) => ({ ...L, took: L.took.filter((x) => x.who === me || L.to[me] === L.to[x.who]) })),
    ach: s.ach.map((a) => ({ ...a })),
    myAct: me ? s.act[me] : null,
    ready: me ? !!s.ready[me] : true,
    readyCount: s.players.filter((x) => s.ready[x]).length,
    live: !!s.live,
    offers: s.offers.filter(mineOffer).map((o) => { const c = { ...o }; if (o.to !== me) delete c.keep; if (me === 'hero' && o.from !== 'hero') delete c.lie; return c; }),
    shares: me ? s.shares.filter((x) => x.giver === me || x.taker === me).map((x) => ({ ...x })) : [],
    decide: me ? pendingShares(s, me) : [],
    myDecoy: me ? [...(s.decoyTurns[me] ?? [])] : [],
    owe: me ? s.owe.filter((x) => x.from === me || x.to === me) : [],
    breakdown: breakdown(s),
    priority: [...s.priority],
    trueAllies: me ? s.trueAllies.filter(([a, b]) => a === me || b === me).map(([a, b]) => (a === me ? b : a)) : [],
    planned: me ? !!s.planned[me] : true,
    caught: { ...s.caught },
    idle: { ...s.idle },
    suspect: Object.fromEntries(s.players.map((q) => [q, !vis(q) && !!sus[q]])),
    myStreak: me && s.side[me] === 'guard' ? (s.streak?.[me]?.zone === s.pos[me] ? s.streak[me].n : 0) : 0,
    need: rulesFor(s.players.length).win,
    ...talkView(s, me),
  };
}

/** 聞いた話（信じた物）と、相手の陣営と話した回数（公開）・自分を見逃すと言った警備 */
function talkView(s: HsState, me: CharId | null): Pick<HsView, 'known' | 'plans' | 'contact' | 'spared'> {
  const contact: Record<string, number> = {};
  for (const o of s.offers) if (o.turn === s.turn && o.delivered && s.side[o.from] !== s.side[o.to]) contact[o.from] = (contact[o.from] ?? 0) + 1;
  if (!me) return { contact };
  const known: Record<string, boolean> = {};
  const plans: Record<string, Zone> = {};
  const spared: CharId[] = [];
  // 前の手と今の手の話だけ（運んでいるかは手ごとに変わる）。新しい話が古い話を上書きする
  for (const o of s.offers) {
    if (o.turn < s.turn - 1) continue;
    const q = o.about;
    if (o.kind === 'tellSeen' && o.to === me && o.reply === 'yes' && q) known[q] = o.seen === 'carry';
    if (o.kind === 'askSeen' && o.from === me && o.reply === 'yes' && q && (o.answer === 'carry' || o.answer === 'empty')) known[q] = o.answer === 'carry';
    if (o.turn !== s.turn) continue;
    if (o.kind === 'tellPlan' && o.to === me && o.reply === 'yes' && o.zone) plans[o.from] = o.zone;
    if (o.kind === 'askPlan' && o.from === me && o.reply === 'yes' && o.answer) plans[o.to] = o.answer as Zone;
    if (o.kind === 'inform' && o.to === me && o.reply === 'yes' && q && o.zone) plans[q] = o.zone;
    if (o.kind === 'spare' && o.from === me && o.reply === 'yes') spared.push(o.to);
  }
  // 運んでいた人が搬出・捕獲された後の話は古い
  const L = s.log[s.log.length - 1];
  if (L) for (const q of Object.keys(known)) if (L.delivered.some((d) => d.who === q) || L.captures.some((c) => c.who === q)) delete known[q];
  return { known, plans, contact, spared };
}

/**
 * 承諾された話のメダルを、その場で前払いする（何度呼んでも同じ。払い終えた印 paid はセーブに残る）。
 * 払う人の所持が足りなければ成立させない（借金にしない）。
 */
export function settleHs(game: GameState, s: HsState): void {
  settleTalkJudge(game, s);
  for (const o of s.offers) {
    if (!o.pay || o.paid || o.void) continue;
    if (!(o.reply === 'yes' || (o.reply === 'cond' && o.condReply === 'yes'))) continue;
    if (!game.actors[o.from] || !game.actors[o.to] || !transfer(game, o.from, o.to, o.pay, `hs:offer:${o.id}`)) { o.void = 'funds'; continue; }
    o.paid = true;
  }
}

export const HS: MatchEngine<HsState, HsMove, HsView> = {
  id: 'hs',
  settle: settleHs,
  get name() { return t('eng.hs.name'); },
  kind: 'main',
  minPlayers: Math.min(...HS_PLAYERS),
  maxPlayers: Math.max(...HS_PLAYERS),
  get summary() { return t('eng.hs.summary'); },
  // ルールの文は DAY1 の 12 人の値（ほかの人数の時の数は、説明の画面 ui/hsvoiced.ts が人数から作る）
  get rules() {
    const n = 12;
    const z = sizeOf(n)!;
    const R = rulesFor(n);
    const P = R.pts;
    return t('eng.hs.rules', { n, guards: z.guards, intruders: n - z.guards, turns: HS_TURNS, win: R.win, total: LOOT_TOTAL, pi: P.intruderTeamPerDelivered, pg: P.guardTeamPerUndelivered, pu: P.unlock, pd: P.deliver, pc: P.capture, pr: P.recover, maxPay: HS_DEAL.maxPay }).split('\n');
  },
  init(players, rng: Rng, opts) {
    const size = sizeOf(players.length);
    if (!size) throw new Error(`hs: ${HS_PLAYERS.join('・')} 人で遊ぶ競技です（${players.length} 人では始めない）`);
    const heroSide = opts?.heroSide === 'guard' || opts?.heroSide === 'intruder' ? (opts.heroSide as Side) : null;
    // 陣営：主人公の陣営を指定した時（開発者メニュー）だけ、主人公をその陣営に入れる。ほかは乱数（顔や順番の補正なし）
    const pool = rng.shuffle(players.filter((p) => !(heroSide && p === 'hero')));
    const guards: CharId[] = heroSide === 'guard' ? ['hero', ...pool.slice(0, size.guards - 1)] : pool.slice(0, size.guards);
    const side: Record<string, Side> = Object.fromEntries(players.map((p) => [p, guards.includes(p) ? 'guard' : 'intruder']));
    const pos: Record<string, Zone> = {};
    const origin: Record<string, Zone> = {};
    rng.shuffle(guards).forEach((g, i) => { pos[g] = size.guardStart[i] as Zone; });
    const intr = rng.shuffle(players.filter((p) => side[p] === 'intruder'));
    let i = 0;
    for (const [z, n] of Object.entries(size.intruderStart)) for (let k = 0; k < n; k++, i++) { pos[intr[i]] = z as Zone; origin[intr[i]] = z as Zone; }
    const pri = Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((x) => players.includes(x)) : [];
    // 優先順位に載っていない人は、載っている人の後ろに乱数の順で（試作の仮定）
    const rest = rng.shuffle(players.filter((x) => !pri.includes(x)));
    const ta = Array.isArray(opts?.trueAllies) ? (opts!.trueAllies as [CharId, CharId][]).filter(([a, b]) => players.includes(a) && players.includes(b)) : [];
    const s: HsState = {
      players: [...players],
      side,
      turn: 0,
      phase: 'act',
      pos,
      origin,
      carry: Object.fromEntries(players.map((p) => [p, null])),
      detained: Object.fromEntries(players.map((p) => [p, 0])),
      escort: Object.fromEntries(players.map((p) => [p, 0])),
      protect: Object.fromEntries(players.map((p) => [p, false])),
      vault: Object.fromEntries(VAULTS.map((v) => [v, { work: 0, open: false }])) as HsState['vault'],
      loot: VAULTS.flatMap((v) => Array.from({ length: CONF.lootPerVault }, (_, k) => ({ id: `${v}${k + 1}`, home: v, at: 'vault' as const }))),
      act: {},
      ready: {},
      planned: {},
      seen: {},
      offers: [],
      shares: [],
      ach: [],
      nextId: 1,
      unlockPts: Object.fromEntries(players.map((p) => [p, 0])),
      log: [],
      events: [],
      decoyTurns: {},
      owe: [],
      priority: [...pri, ...rest],
      trueAllies: ta,
      caught: {},
      idle: {},
      seed: rng.int(1, 2 ** 30),
      streak: {},
    };
    reset(s);
    return s;
  },
  live(s) {
    s.live = true;
    s.waiting ??= {};
  },
  waiting(s) {
    return s.phase !== 'act' ? [] : s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]);
  },
  open(s, p) {
    return !!s.live && s.phase === 'act' && s.players.includes(p);
  },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'result') {
      const out = s.players.filter((p) => pendingShares(s, p).length > 0);
      if (s.players.includes('hero') && !s.seen.hero && !out.includes('hero')) out.push('hero');
      return out;
    }
    // 届いた話に答える人 → 条件に答える人 → 方針をまだ出していない人 → 確定する人
    const inbox = s.players.filter((p) => s.offers.some((o) => o.turn === s.turn && o.to === p && o.delivered && o.reply === 'pending'));
    const cond = s.players.filter((p) => s.offers.some((o) => o.turn === s.turn && o.from === p && ((o.reply === 'cond' && o.condReply === 'pending') || (o.reply === 'alt' && o.altReply === 'pending'))));
    const fresh = s.players.filter((p) => p !== 'hero' && !s.planned[p] && !s.ready[p]);
    // 主人公が遊ぶ時（会場の時間でない練習卓も）、NPC は主人公の確定の後に確定する（主人公の確認の前に手番を消費しない。
    // 主人公の入力は見ない：view に入らない）
    const heroWait = s.players.includes('hero') && !s.ready.hero;
    const rest = s.players.filter((p) => !s.ready[p] && !s.waiting?.[p] && (p === 'hero' || !heroWait));
    const out: CharId[] = [];
    for (const p of [...inbox, ...cond, ...fresh, ...rest]) if (!out.includes(p)) out.push(p);
    return out;
  },
  stage(s) {
    if (s.phase === 'done') return { label: t('match.done') };
    if (s.phase === 'result') return { label: t('hs.stResult', { n: s.turn + 1, max: HS_TURNS }) };
    return { label: t('hs.stAct', { n: s.turn + 1, max: HS_TURNS }), hall: true };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (s.phase === 'result') {
      if (m.t === 'share') { const a = s.ach.find((x) => x.id === m.ach); return !!a && a.who === p && a.decision === 'pending'; }
      if (m.t === 'next') return p === 'hero' && !s.seen.hero && pendingShares(s, p).length === 0;
      return false;
    }
    if (m.t === 'unready') return !!s.live && !!s.ready[p];
    const late = !!s.ready[p];
    switch (m.t) {
      case 'act': return !late && validAct(s, p, m.a);
      case 'ready': return !s.ready[p];
      case 'plan': return !s.planned[p] && !late && validAct(s, p, m.a) && Array.isArray(m.req);
      case 'final': return !late && !s.waiting?.[p] && p !== 'hero' && validAct(s, p, m.a);
      case 'offer': return !late && canAct(s, p) && canOffer(s, p, m as HsOfferReq);
      case 'deliver': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.from === p && o.turn === s.turn && !o.delivered && o.reply === 'pending'; }
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer);
        if (!o || o.turn !== s.turn || o.to !== p || !o.delivered || o.reply !== 'pending' || !['yes', 'cond', 'no', 'alt'].includes(m.r)) return false;
        if (m.r === 'cond' && (o.share || o.pay || !ALT_KINDS.concat(['carry', 'swap']).includes(o.kind))) return false;
        if (m.r === 'alt') return !o.push && !o.pay && !!m.alt && altCandidates(s, o).some((c) => c.zone === m.alt!.zone && c.target === m.alt!.target);
        if (m.answer !== undefined) {
          if (m.r !== 'yes') return false;
          if (o.kind === 'askSeen') return ['carry', 'empty', 'unknown'].includes(m.answer);
          if (o.kind === 'askPlan') return ZONES.includes(m.answer as Zone);
          return false;
        }
        return true;
      }
      case 'cond': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.turn === s.turn && o.from === p && o.reply === 'cond' && o.condReply === 'pending'; }
      case 'alt': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.turn === s.turn && o.from === p && o.reply === 'alt' && o.altReply === 'pending' && !(m.push && (o.push || m.yes)); }
      default: return false;
    }
  },
  defaultMove(s, p) {
    if (s.phase === 'result') { const a = pendingShares(s, p)[0]; return a ? { t: 'share', ach: a.id, keep: true } : { t: 'next' }; }
    const inb = s.offers.find((o) => o.turn === s.turn && o.to === p && o.delivered && o.reply === 'pending');
    if (inb) return { t: 'reply', offer: inb.id, r: 'no', reason: 'busy' };
    const c = s.offers.find((o) => o.turn === s.turn && o.from === p && o.reply === 'cond' && o.condReply === 'pending');
    if (c) return { t: 'cond', offer: c.id, yes: false };
    const al = s.offers.find((o) => o.turn === s.turn && o.from === p && o.reply === 'alt' && o.altReply === 'pending');
    if (al) return { t: 'alt', offer: al.id, yes: false };
    if (p !== 'hero' && !s.planned[p]) return { t: 'plan', a: s.act[p] ?? { k: 'wait' }, req: [] };
    if (p !== 'hero') return { t: 'final', a: s.act[p] && validAct(s, p, s.act[p]) ? s.act[p]! : { k: 'wait' } };
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`hs: illegal move ${p} ${JSON.stringify(m).slice(0, 120)}`);
    if (s.phase === 'result') {
      if (m.t === 'share') {
        const a = s.ach.find((x) => x.id === m.ach)!;
        const sh = s.shares.find((x) => x.id === a.share)!;
        a.decision = m.keep ? 'kept' : 'broken';
        s.events.push({ kind: m.keep ? 'shareKept' : 'shareBroken', a: p, b: sh.taker, turn: s.turn });
      } else s.seen[p] = true;
      if (this.pending(s).length) return;
      if (s.turn >= HS_TURNS - 1) { s.phase = 'done'; return; }
      s.turn++;
      s.phase = 'act';
      reset(s);
      return;
    }
    switch (m.t) {
      case 'unready': s.ready[p] = false; return;
      case 'act': s.act[p] = m.a; return;
      case 'plan':
        s.planned[p] = true;
        s.act[p] = m.a;
        for (const r of m.req) if (r && canOffer(s, p, r)) newOffer(s, p, r, !s.live || r.to !== 'hero');
        if (m.wait && s.live) (s.waiting ??= {})[p] = true;
        return;
      case 'final':
        s.act[p] = m.a;
        s.planned[p] = true;
        if (s.live && p !== 'hero') { (s.waiting ??= {})[p] = true; return; }
        s.ready[p] = true;
        break;
      case 'offer': {
        newOffer(s, p, m, true);
        return;
      }
      case 'deliver': { s.offers.find((x) => x.id === m.offer)!.delivered = true; return; }
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.reply = m.r;
        o.reason = m.reason;
        if (m.r === 'yes' && (o.pay || o.kind === 'askPlan') && p !== 'hero' && typeof m.keep === 'boolean') o.keep = m.keep;
        if (m.r === 'cond') o.condReply = 'pending';
        if (m.r === 'yes' && o.share) o.shareId = makeShare(s, o.from, o.to, o.id);
        if (m.r === 'yes' && m.reason === 'owe') s.owe.push({ from: o.from, to: o.to, turn: s.turn });
        if (m.r === 'no' && m.reason === 'again') s.events.push({ kind: 'refused', a: p, b: o.from, turn: s.turn });
        if (m.caught && o.lie && m.r === 'no') noteTj(s, { kind: 'caught', a: o.from, b: p });
        if (!INFO_KINDS.includes(o.kind) && m.r !== 'alt') noteManner(s, o.manner, o.from, p, m.r === 'yes');
        if (m.answer !== undefined) o.answer = m.answer;
        if (m.r === 'alt') { o.alt = { ...m.alt }; o.altReply = 'pending'; }
        // 2 人で第三者に囮を頼む：乗った NPC は、その人に囮を頼みに行く（主人公が乗った時は、自分で頼みに行く）
        if (m.r === 'yes' && o.kind === 'decoyAbout' && p !== 'hero' && o.about && o.zone) {
          const req: HsOfferReq = { kind: 'decoy', to: o.about, zone: o.zone, backer: o.from };
          if (canOffer(s, p, req)) newOffer(s, p, req, !s.live || o.about !== 'hero');
        }
        return;
      }
      case 'alt': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        if (m.yes) {
          o.altReply = 'yes';
          if (o.alt?.zone) o.zone = o.alt.zone;
          if (o.alt?.target) o.target = o.alt.target;
          o.reply = 'yes';
          if (o.share) o.shareId = makeShare(s, o.from, o.to, o.id);
        } else if (m.push) {
          // 元の案のまま、もう一度頼む（相手はもう対案を出さず、受けるか断るか）
          o.push = true;
          o.reply = 'pending';
          delete o.alt;
          delete o.altReply;
        } else { o.altReply = 'no'; o.reply = 'no'; o.reason = 'altDropped'; }
        return;
      }
      case 'cond': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.condReply = m.yes ? 'yes' : 'no';
        if (m.yes) o.shareId = makeShare(s, o.from, o.to, o.id);
        return;
      }
      case 'ready': {
        if (!s.act[p] || !validAct(s, p, s.act[p])) s.act[p] = { k: 'wait' };
        s.ready[p] = true;
        s.planned[p] = true;
        if (s.waiting) delete s.waiting[p];
        // 主人公が確定した：主人公あての、まだ届けていない・答えていない話は締める
        if (p === 'hero') for (const o of s.offers) if (o.turn === s.turn && o.reply === 'pending' && (o.to === 'hero' || o.from === 'hero')) o.reply = 'expired';
        if (p === 'hero') for (const o of s.offers) if (o.turn === s.turn && o.from === 'hero' && o.reply === 'cond' && o.condReply === 'pending') o.condReply = 'no';
        if (p === 'hero') for (const o of s.offers) if (o.turn === s.turn && o.from === 'hero' && o.reply === 'alt' && o.altReply === 'pending') { o.altReply = 'no'; o.reply = 'no'; o.reason = 'altDropped'; }
        break;
      }
      default: return;
    }
    if (s.players.every((x) => s.ready[x])) resolve(s);
  },
  view(s, p) { return viewOf(s, p); },
  ai(v, ctx) {
    const me = v.self as CharId;
    if (v.phase === 'result') {
      const a = v.decide[0];
      if (a) return { t: 'share', ach: a.id, keep: shareKeep(v, ctx, a) };
      return { t: 'next' };
    }
    const inb = v.offers.find((o) => o.turn === v.turn && o.to === me && o.reply === 'pending' && o.delivered);
    if (inb) {
      const r = replyTo(v, ctx, inb);
      const mv: HsMove = { t: 'reply', offer: inb.id, r: r.r as 'yes' | 'cond' | 'no' | 'alt', reason: r.reason, keep: r.keep, ...(r.caught ? { caught: true } : {}) };
      if (r.answer !== undefined) mv.answer = r.answer;
      if (r.alt) mv.alt = r.alt;
      return mv;
    }
    const c = v.offers.find((o) => o.turn === v.turn && o.from === me && o.reply === 'cond' && o.condReply === 'pending');
    if (c) return { t: 'cond', offer: c.id, yes: condAnswer(v, ctx, c) };
    const al = v.offers.find((o) => o.turn === v.turn && o.from === me && o.reply === 'alt' && o.altReply === 'pending');
    if (al) { const x = altAnswer(v, ctx, al); return { t: 'alt', offer: al.id, yes: x.yes, push: x.push || undefined }; }
    const a = chooseAct(v, ctx);
    if (!v.planned) return { t: 'plan', a, req: proposals(v, ctx, a), wait: v.live && me !== 'hero' };
    if (me === 'hero') return { t: 'ready' };
    return { t: 'final', a };
  },
  intent(v, ctx) {
    const a = chooseAct(v, ctx, false);
    return { code: JSON.stringify(a), label: a.k };
  },
  done(s) { return s.phase === 'done'; },
  scores(s) {
    const b = breakdown(s);
    return Object.fromEntries(s.players.map((p) => [p, b[p].total]));
  },
  ranking(s) {
    const b = breakdown(s);
    // 同点はアセンブルパズルの優先順位（init の opts.priority。無い人は後ろ）で分ける。本戦の結果処理の優先順位と同じ並び
    return sortGroups(s.players, (p) => b[p].total, (p) => -prio(s, p));
  },
};

/** 結果の後の一言（誰が、どの場面の台詞を言うか）。その人の view だけから作る */
export interface HsReaction { who: CharId; key: string; zone?: Zone; about?: CharId }

/**
 * 結果の後の一言を選ぶ（全競技共通の会話の「結果の手応え」）。
 * 自分がその手に関わった話（約束・伝えた行き先・密告・見逃し）の結果を、重い順に 1 人 1 言で返す。
 * 守った・破った・外れた・うまくいった、の台詞がここで決まる。cold は、約束を破った本人が悪びれない人か。
 */
export function hsReactions(v: HsView, turn: number, opts: { max?: number; cold?: (q: CharId) => boolean } = {}): HsReaction[] {
  const me = v.self as CharId;
  const L = v.log.find((x) => x.turn === turn);
  if (!L || v.self === 'spectator') return [];
  const out: (HsReaction & { w: number })[] = [];
  const add = (w: number, r: HsReaction) => { if (r.who !== me) out.push({ ...r, w }); };
  const caught = (p: CharId) => L.captures.some((c) => c.who === p);
  for (const o of v.offers) {
    if (o.turn !== turn) continue;
    const on = o.reply === 'yes' || (o.reply === 'cond' && o.condReply === 'yes');
    const other = o.from === me ? o.to : o.from;
    if (o.kind === 'inform' && o.from === me && on) {
      add(9, { who: o.to, key: o.wrong ? 'r_tip_wrong' : o.about && caught(o.about) ? 'r_tip_right' : 'r_tip_miss', about: o.about, zone: o.zone });
      continue;
    }
    if (o.kind === 'spare' && o.from === me && on) { add(8, { who: o.to, key: o.kept === false ? 'r_spare_broke' : 'r_spare_kept' }); continue; }
    if ((o.kind === 'tellPlan' && o.from === me && on && o.wrong) || (o.kind === 'askPlan' && o.to === me && o.wrong)) { add(7, { who: other, key: 'r_plan_wrong', zone: o.kind === 'tellPlan' ? o.zone : (o.answer as Zone) }); continue; }
    if (o.kind === 'askPlan' && o.from === me && o.wrong) { add(5, { who: o.to, key: opts.cold?.(o.to) ? 'r_mybreak_cold' : 'r_changed', zone: L.to[o.to] }); continue; }
    if (!on || o.kept === undefined || o.kept === null) continue;
    // 約束を負うのは、ふつうは頼まれた側（mine は言い出した側）
    const doer = o.kind === 'mine' ? o.from : o.to;
    if (doer === me) add(o.kept ? 4 : 10, { who: other, key: o.kept ? 'r_you_kept' : 'r_you_broke', zone: o.zone });
    else if (!o.kept) add(9, { who: doer, key: opts.cold?.(doer) ? 'r_mybreak_cold' : 'r_mybreak_sorry', zone: L.to[doer] });
    else if (o.kind === 'decoy') add(8, { who: doer, key: caught(doer) ? 'r_decoy_caught' : caught(me) ? 'r_decoy_vain' : 'r_decoy_ok', zone: o.zone });
    else if (o.kind === 'target') add(6, { who: doer, key: o.target && caught(o.target) ? 'r_target_ok' : 'r_target_miss', about: o.target });
    else add(5, { who: doer, key: 'r_kept', zone: o.zone });
  }
  return pickReactions(out, me, { max: opts.max });
}

/** 主人公の自動操作の手（開発版の自動確認用）：NPC と同じ考え方で行動を選ぶ */
export function heroHint(v: HsView, ctx: AiCtx): HsAct { return chooseAct(v, ctx, false); }
/** 外から使う：行動の値の一覧（開発ログ用。通常の画面には出さない） */
export const hsUtilities = utilities;
/** 内部の確認用 */
export const _hs = { resolve, danger, replyTo, proposals, costOf, skill, altFor, altValue, talkProposals };
