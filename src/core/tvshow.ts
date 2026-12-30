/**
 * リアリティ番組として配信されている場面の決まり（2026-12-10 本人「デザイン作ってOK」→ 組み込み）。
 * - 朝の番組：DAY 2 から毎朝 8:00、館のスクリーン（生活棟は食堂の壁、奈落棟は共同牢のモニター）で強制で見る。
 *   昨夜の名場面（告白部屋の言葉・合コン・付き合い始め・脱落）と、視聴者の人気ランキング（順位と票数）。
 *   ロザリー（とユリウス）はその時間、自分の個室にこもって見ない（12-10 本人）。
 * - 告白部屋：夜 21:00〜23:00 に番組スタッフから呼ばれる。カメラの前で答えた言葉は、翌朝の番組で全員に流れる。
 *   名指しされた人は放送を見て気持ちが動く（信用＝うれしい、警戒＝気まずい、気になる＝照れる・その恋人は妬く）。
 *   NPC も夜ごとに 2 人（終盤は 1 人）が呼ばれ、本音が必ず翌朝の番組で流れる（主人公には情報になる）。
 * - 合コンの夜：番組の演出。生活棟にセリーヌかランスがいる時だけ、1 大会 1 回、夕食の時間にリビングの食卓で。
 *   席替え・「二人きりで話したい人」を全員が同時に選ぶ。両思いはカップル成立（NPC どうしは付き合い始めることもある）。
 * 結果は固定しない：票は人の態度・知名度・昨日の出来事と乱数で決まり、主人公の補正はない。
 */
import { escExpr, escLines, theftVictim } from '../story/escape';
import data from '../data/tvshow.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { adjustRel, aliveIds, rel } from './state';
import { addFriend } from './friendship';
import { canDate, DATING, datingStore, isDating, partnersOf, startDating } from './dating';
import { MARRIED, loverOf } from './lover';
import { NO_NPC_DATING, romanceOf } from './romance';
import { fameOf } from './fame';
import { heroFameLevel } from './heroJob';
import { hashString } from './rng';
import { CLOCK } from './clock';
import { FINAL_DAY } from '../data/config';
import type { GameState } from './types';

export const TV_DATA = data as unknown as TvData;

/** 調整値（仮。遊んだ感じで直す） */
export const TV = {
  /** 朝の番組の時刻（朝食の始まりと同じ 8:00。奈落棟のそろい札 8:30 より前） */
  showAt: CLOCK.show,
  /** これを過ぎたら、その朝の番組は流さない（主人公が見られなかった） */
  showUntil: CLOCK.free,
  /** 告白部屋に呼ばれる時間帯（夜の部屋着の時間） */
  confFrom: CLOCK.nightwear,
  confTo: 23 * 60,
  /** 合コンの夜の開始（夕食の時刻） */
  goukonAt: CLOCK.dinner,
  goukonUntil: CLOCK.bath,
  /** 票の総数（DAY 2）と、1 日ごとの伸び */
  votesBase: 1_200_000,
  votesGrow: 0.18,
  /** 話題（heat）の日ごとの残り方 */
  heatKeep: 0.55,
  /** 告白部屋の名指しの効き目（放送を見た相手の気持ち） */
  trustFriend: 5,
  trustLike: 4,
  waryLike: -6,
  waryTrust: -4,
  loveFriend: 4,
  loveLike: 5,
  jealousHostility: 6,
  /** NPC の告白の効き目（言われた相手の、言った人への好意） */
  npcTrustLike: 3,
  npcWaryLike: -4,
  npcLoveLike: 4,
  /** NPC が「気になる人」を挙げる好意の下限と見込み */
  npcLoveFrom: 40,
  npcLoveChance: 0.35,
  /** 合コン：隣に座った相手・両思いの相手 */
  seatFriend: 4,
  matchFriend: 8,
  matchLike: 6,
  npcMatchLike: 8,
  /** 両思いの NPC どうしが付き合い始める見込み（NPC どうしの付き合いの組数の上限の中で） */
  npcMatchDate: 0.5,
  /** 合コンで、付き合っている相手が別の人を選んだ時 */
  goukonJealousLike: -6,
  goukonJealousHostility: 6,
  /** 告白部屋の翌朝の言い分（本当・嘘・選ばされた）で動く、話しかけてきた人の主人公への気持ち */
  fallout: {
    jealous: { true: { like: -6, trust: -2 }, lie: { like: 2, trust: -2 }, forced: { like: -2 } },
    wary: { true: { like: -3, trust: -3 }, lie: { like: 3, trust: -1 }, forced: { like: 1 } },
    love: { true: { like: 4, trust: 2 }, lie: { like: -5 }, forced: { like: -1 } },
    trust: { true: { like: 3, trust: 3 }, lie: { like: -4, trust: -2 }, forced: { like: 1, trust: 1 } },
  },
  /** 夜の抜け出しで、見つからなかったがカメラに映りかけた度合いがこれ以上なら「怪しい影」として流す */
  shadowPeak: 0.5,
  /** 名場面の数（主人公の告白は全部流し、ほかはこの数まで） */
  clipsMax: 4,
  /** 放送された裏切り：見た人の、裏切った人への信用 */
  betrayTrust: -4,
  /** 夜に異性の部屋を訪ねたのが流れた：その人と付き合っている人の、訪ねた人への好意・敵意 */
  visitJealousLike: -3,
  visitJealousHostility: 3,
} as const;

/** カメラへの態度（2026-12-09 本人で確定） */
export type Attitude = 'enjoy' | 'fame' | 'used' | 'nervous' | 'cold' | 'fan';
export const ATTITUDE: Partial<Record<NpcId, Attitude>> = {
  npc_07_tachibana: 'enjoy', npc_18_lance: 'enjoy', npc_10_kujo: 'enjoy', npc_19_celine: 'enjoy',
  npc_03_kurose: 'fame', npc_06_kiryu: 'fame',
  npc_11_kisaragi: 'used', npc_04_mido: 'used',
  npc_09_asahina: 'nervous', npc_20_marlene: 'nervous', npc_05_shiraishi: 'nervous',
  npc_02_kanzaki: 'cold', npc_15_helena: 'cold', npc_16_yulia: 'cold',
  npc_17_allen: 'fan', npc_24_watt: 'fan',
  // レックス＝カメラなど気にしない（映り慣れていないが物おじしない）、モニカ＝カメラを意識して泣く・騒ぐ（2026-12-17）
  npc_25_rex: 'used', npc_26_monica: 'fame',
  // 2 周目の 4 人（2026-12-23）：双子とセバスチャンは大会・番組で撮られ慣れている、ユリウスは写りたくない
  npc_21_noir: 'used', npc_22_niveal: 'enjoy', npc_02_julius: 'cold', npc_23_sebastian: 'used',
};
export const attitudeOf = (id: CharId): Attitude => (id === 'hero' ? 'fame' : ATTITUDE[id as NpcId] ?? 'used');
/** 態度ごとの、見ている人の付きやすさ（映り方） */
const ATT_POP: Record<Attitude, number> = { enjoy: 1.15, fame: 1.08, used: 1.1, fan: 1.05, nervous: 0.95, cold: 0.93 };

/** 朝の番組を見ない人（その時間は個室にこもる。12-10 本人：ロザリー・ユリウス。12-10 夜 本人：セリーヌも居ない＝朝は寝ている） */
export const SKIPS_SHOW: ReadonlySet<string> = new Set(['npc_11_kisaragi', 'npc_02_julius', 'npc_19_celine']);
/** 合コンの言い出しになる人（どちらかが生活棟にいる時だけ起きる） */
export const GOUKON_KEYS: readonly NpcId[] = ['npc_19_celine', 'npc_18_lance'];

// ---------------- 状態 ----------------

/** miss＝館を去った人で会いたい人、day＝忘れられない日、eve＝決勝の相手へ（どれも残り 4 人以下の夜だけ。2026-12-24） */
export type ConfKind = 'trust' | 'wary' | 'love' | 'win' | 'rival' | 'miss' | 'day' | 'eve';
export interface ConfAnswer { kind: ConfKind; who?: CharId; stance?: 'strong' | 'humble' | 'silent'; /** 忘れられない日 */ day?: number }
/** NPC の告白部屋。love＝気になる人、final＝決勝の前夜に主人公へ、wing＝その夜いた棟（奈落棟は別の部屋で撮る） */
export interface NpcClip { by: NpcId; kind: 'trust' | 'wary' | 'love' | 'final'; who: CharId; wing?: 'living' | 'prison' }
export interface GoukonResult {
  day: number;
  seats: CharId[];
  picks: Partial<Record<CharId, CharId | null>>;
  pairs: [CharId, CharId][];
  /** 付き合い始めた NPC どうし */
  dated: [CharId, CharId][];
  heroPlayed: boolean;
  /** お題カード・王様ゲームの見どころ（翌朝の名場面。2026-12-10） */
  moments?: GoukonMoment[];
}
/** 合コンの見どころ：手をつないだ・見つめ合った・耳打ち・理想に挙げた・ぶっちゃけで名前を出した・断った */
export interface GoukonMoment { kind: 'hands' | 'stare' | 'whisper' | 'ideal' | 'frank' | 'refuse'; a: CharId; b?: CharId }
export interface TvState {
  /** 朝の番組の順位（日ごと。主人公も入る） */
  votes: Record<number, Partial<Record<CharId, number>>>;
  /** 流した朝 */
  shown: number[];
  /** 話題（昨日の出来事で上がる。日ごとに減る） */
  heat: Partial<Record<CharId, number>>;
  heatDay?: number;
  /** 告白部屋：主人公の答え（夜ごと）・呼ばれた夜・断った夜・NPC の本音 */
  conf: Record<number, ConfAnswer[]>;
  confCalled: number[];
  confSkipped: number[];
  confNpc: Record<number, NpcClip[]>;
  /** 告白部屋に呼ばれた夜の棟（奈落棟の告白部屋は別の部屋。12-10） */
  confWing?: Record<number, 'living' | 'prison'>;
  /** 合コンの夜（1 大会 1 回） */
  goukon?: GoukonResult;
  /** 館の固定カメラに映ったこと（夜ごと。翌朝の番組で流れる。2026-12-10） */
  cam?: Record<number, CamClip[]>;
  /** 脱落者インタビューの最後のひと言（日ごと。翌朝の番組の「昨夜、館を去った」で流す。app/elimInterview.ts、2026-12-11） */
  elimWord?: Record<number, { who: CharId; text: string }>;
  /** 朝の番組で出したメダルの枚数（日ごと。前の朝との順位の上がり下がりに使う。2026-12-16） */
  medals?: Record<number, Partial<Record<CharId, number>>>;
}

/**
 * 館の固定カメラ（廊下・リビング・ホール・受付・会議室。個室・シャワー・トイレには無い）に映ったこと。
 * caught＝抜け出しで見つかった（a＝主人公、b＝一緒に来た人）、shadow＝見つからなかったが影が映った、
 * visit＝夜に a が b の部屋を訪ねた（廊下のカメラ）、
 * roam＝消灯後に a（と、別々に b）が廊下を歩いて place（place2）へ行った、roamPair＝a と b が並んで place へ行った（core/nightRoam.ts）
 */
export interface CamClip { kind: 'caught' | 'shadow' | 'visit' | 'roam' | 'roamPair'; a: CharId; b?: CharId; cam?: string; place?: string; place2?: string }

/** カメラに映ったことを、その夜の分として残す（同じ組は 1 回） */
export function recordCam(s: GameState, c: CamClip): void {
  const tv = tvOf(s);
  const day = s.day;
  const list = ((tv.cam ??= {})[day] ??= []);
  if (list.some((x) => x.kind === c.kind && x.a === c.a && x.b === c.b)) return;
  list.push(c);
}

export function tvOf(s: GameState): TvState {
  const st = s as GameState & { tv?: TvState };
  st.tv ??= { votes: {}, shown: [], heat: {}, conf: {}, confCalled: [], confSkipped: [], confNpc: {} };
  return st.tv;
}

const live = (s: GameState, id: CharId): boolean => !!s.actors[id]?.alive;
const genderOf = (s: GameState, id: CharId): 'm' | 'f' => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId].gender);
/** 乱数（日・鍵で決まる。セーブし直しても同じ朝は同じ結果） */
const roll = (s: GameState, key: string): number => (hashString(`${s.seed}:${key}`) % 10_000) / 10_000;

export function addHeat(s: GameState, id: CharId, v: number): void {
  const tv = tvOf(s);
  tv.heat[id] = (tv.heat[id] ?? 0) + v;
}

// ---------------- 人気ランキング ----------------

export interface RankRow { id: CharId; votes: number; rank: number; prev?: number; move: 'up' | 'down' | 'same' | 'new' }

/** 昨日の出来事から話題を足す（朝の番組の前に 1 日 1 回） */
function settleHeat(s: GameState): void {
  const tv = tvOf(s);
  if (tv.heatDay === s.day) return;
  tv.heatDay = s.day;
  for (const k of Object.keys(tv.heat) as CharId[]) tv.heat[k] = (tv.heat[k] ?? 0) * TV.heatKeep;
  const y = s.history.find((h) => h.day === s.day - 1);
  if (y) {
    // クラウン・マッチの上位と最下位（最下位も見せ場）
    const r = y.mainRanking ?? [];
    r.slice(0, 3).forEach((id, i) => addHeat(s, id, 3 - i));
    if (r.length) addHeat(s, r[r.length - 1], 1);
    // 奈落マッチを勝ち残った人
    for (const id of y.prisonRanking ?? []) if (!y.eliminated.includes(id)) addHeat(s, id, 1.2);
  }
  // 昨日の出来事に出た回数（映った時間）。多い人ほど少し上がる
  const seen: Partial<Record<CharId, number>> = {};
  for (const f of s.facts) if (f.day === s.day - 1) for (const a of f.actors) seen[a] = (seen[a] ?? 0) + 1;
  for (const [id, n] of Object.entries(seen) as [CharId, number][]) addHeat(s, id, Math.min(2.5, n * 0.25));
  // 付き合っている人・恋人
  const d = s.dating;
  if (d) for (const p of d.pairs) if (!p.ended) { addHeat(s, p.a, 0.6); addHeat(s, p.b, 0.6); }
  for (const id of aliveIds(s)) if (id !== 'hero' && loverOf(s) === id) { addHeat(s, id, 0.8); addHeat(s, 'hero', 0.8); }
}

/** その朝の票（主人公を含む、残っている全員）。同じ朝は同じ数字 */
export function rankingFor(s: GameState): RankRow[] {
  settleHeat(s);
  const tv = tvOf(s);
  const ids = aliveIds(s);
  const score = (id: CharId): number => {
    const att = ATT_POP[attitudeOf(id)];
    const fame = id === 'hero' ? [0, 0.12, 0.25][heroFameLevel(s)] : ({ famous: 0.25, known: 0.12, none: 0 } as const)[fameOf(id)];
    const heat = tv.heat[id] ?? 0;
    // 前の朝の勢い（上位の人は見られやすい）
    const prev = tv.votes[s.day - 1]?.[id];
    const mom = prev ? 0.15 : 0;
    const noise = 0.82 + roll(s, `tv:${s.day}:${id}`) * 0.36;
    return Math.max(0.2, (att + fame + mom + heat * 0.09) * noise);
  };
  const sc = ids.map((id) => ({ id, v: score(id) ** 2.2 }));
  const sum = sc.reduce((a, b) => a + b.v, 0) || 1;
  const total = Math.round(TV.votesBase * (1 + TV.votesGrow * Math.max(0, s.day - 2)));
  const rows = sc.map(({ id, v }) => ({ id, votes: Math.round((total * v) / sum / 10) * 10 }))
    .sort((a, b) => b.votes - a.votes || (a.id < b.id ? -1 : 1));
  const prevDay = Object.keys(tv.votes).map(Number).filter((d) => d < s.day).sort((a, b) => b - a)[0];
  const prevRank = prevDay ? rankOrder(tv.votes[prevDay]) : null;
  const out: RankRow[] = rows.map((r, i) => {
    const p = prevRank ? prevRank.indexOf(r.id) : -1;
    const prev = p >= 0 ? p + 1 : undefined;
    const move: RankRow['move'] = prev === undefined ? (prevRank ? 'new' : 'same') : prev > i + 1 ? 'up' : prev < i + 1 ? 'down' : 'same';
    return { id: r.id, votes: r.votes, rank: i + 1, prev, move };
  });
  tv.votes[s.day] = Object.fromEntries(out.map((r) => [r.id, r.votes]));
  return out;
}
const rankOrder = (v: Partial<Record<CharId, number>>): CharId[] => (Object.entries(v) as [CharId, number][]).sort((a, b) => b[1] - a[1]).map(([id]) => id);

// ---------------- メダルの順位（2026-12-16 本人「朝の番組に今のメダルの順位も」） ----------------

export interface MedalRow { id: CharId; medals: number; rank: number; move: 'up' | 'down' | 'same' | 'new'; prison: boolean }

/**
 * 今のクラウンメダルの順位（残っている全員。奈落棟の人も入る）。同じ枚数は同じ順位。
 * 前の朝に出した順位と比べて上がり下がり。出した朝の枚数を残す
 */
export function medalRowsFor(s: GameState): MedalRow[] {
  const tv = tvOf(s);
  const ids = aliveIds(s);
  const rows = ids.map((id) => ({ id, medals: Math.max(0, s.actors[id].pieces ?? 0) }))
    .sort((a, b) => b.medals - a.medals || (a.id === 'hero' ? -1 : b.id === 'hero' ? 1 : a.id < b.id ? -1 : 1));
  const rankIn = (list: { id: CharId; medals: number }[], id: CharId): number => {
    const me = list.find((x) => x.id === id);
    return me ? 1 + list.filter((x) => x.medals > me.medals).length : -1;
  };
  const prevDay = Object.keys(tv.medals ?? {}).map(Number).filter((d) => d < s.day).sort((a, b) => b - a)[0];
  const prevList = prevDay ? (Object.entries(tv.medals![prevDay]) as [CharId, number][]).map(([id, medals]) => ({ id, medals })) : null;
  const out = rows.map((r) => {
    const rank = rankIn(rows, r.id);
    const p = prevList ? rankIn(prevList, r.id) : -1;
    const move: MedalRow['move'] = !prevList ? 'same' : p < 0 ? 'new' : p > rank ? 'up' : p < rank ? 'down' : 'same';
    return { id: r.id, medals: r.medals, rank, move, prison: s.actors[r.id].house === 'prison' };
  });
  (tv.medals ??= {})[s.day] = Object.fromEntries(rows.map((r) => [r.id, r.medals]));
  return out;
}

/** 上位・下位として扱う人数。残りが少ない終盤は、全員が「上位 3 人」に入ってしまうので狭める（2026-12-24） */
export const rankEdge = (n: number): number => (n >= 7 ? 3 : n >= 5 ? 2 : 1);

/** 主人公のメダルの帯（スタジオの一言を選ぶ）。1 位・上位・下位・それ以外 */
export function heroMedalBand(rows: MedalRow[]): 'first' | 'top' | 'mid' | 'low' {
  const me = rows.find((x) => x.id === 'hero');
  if (!me) return 'mid';
  const last = Math.max(...rows.map((x) => x.rank));
  if (me.rank === 1) return 'first';
  const k = rankEdge(rows.length);
  if (me.rank <= k) return 'top';
  if (me.rank > last - k && last > 1 && (rows.length > 6 || rows.length <= 4)) return 'low';
  return 'mid';
}

/** 主人公の順位の帯（スタジオの一言を選ぶ） */
export function heroBand(rows: RankRow[]): 'top' | 'mid' | 'low' {
  const r = rows.find((x) => x.id === 'hero')?.rank ?? rows.length;
  const k = rankEdge(rows.length);
  if (r <= k) return 'top';
  if (r > rows.length - k) return 'low';
  return 'mid';
}

// ---------------- 昨夜の名場面 ----------------

export type HighlightKind = 'confTrust' | 'confWary' | 'confRival' | 'confLove' | 'confLoveRival' | 'confStrong' | 'confHumble' | 'confSilent' | 'npcConfTrust' | 'npcConfWary' | 'npcConfLove' | 'confMiss' | 'confDay' | 'confEve' | 'npcConfFinal' | 'confSkip' | 'goukon' | 'goukonNone' | 'goukonHands' | 'dating' | 'elim' | 'quiet'
  | 'mainTop' | 'mainFlop' | 'prisonTop' | 'betray' | 'camCaught' | 'camCaughtDuo' | 'camShadow' | 'camVisit' | 'camVisitNpc' | 'camNightNpc' | 'camRoam' | 'camRoamTwo' | 'camRoamPair' | 'escTheft';
/** game＝その競技の名前の鍵（メインマッチ・奈落マッチ）、cam＝カメラの番号、place＝映った場所（館の部屋の名前の鍵） */
const NPC_CONF_KIND: Record<NpcClip['kind'], HighlightKind> = { trust: 'npcConfTrust', wary: 'npcConfWary', love: 'npcConfLove', final: 'npcConfFinal' };
/** 告白部屋の名場面か（主人公・NPC・来なかった夜） */
export const isConfClip = (hl: Highlight): boolean => hl.kind.startsWith('conf') || hl.kind.startsWith('npcConf');
export interface Highlight { kind: HighlightKind; a?: CharId; b?: CharId; pairs?: [CharId, CharId][]; game?: string; cam?: string; place?: string; /** 歩いて行った先（core/nightRoam.ts の RoamPlace） */ to?: string; to2?: string; /** 映った時刻（分。無ければ消灯の後） */ at?: number; /** 告白部屋を撮った棟 */ wing?: 'living' | 'prison'; /** 忘れられない日 */ day?: number; /** 決勝の相手への言葉 */ stance?: 'strong' | 'humble' | 'silent' }

/** カメラの映像として流す名場面（暗視の画面・頭の上の吹き出しのコメント） */
export const CAM_KINDS: ReadonlySet<HighlightKind> = new Set(['camCaught', 'camCaughtDuo', 'camShadow', 'camVisit', 'camVisitNpc', 'camNightNpc', 'camRoam', 'camRoamTwo', 'camRoamPair']);
/** NPC だけが映った夜の映像（ほかの名場面とは別の枠で流す） */
const NIGHT_NPC: ReadonlySet<HighlightKind> = new Set(['camNightNpc', 'camRoam', 'camRoamTwo', 'camRoamPair']);

/** 二人きりの映像の、映っている二人（主人公を含む） */
function duoOf(hl: Highlight): [CharId, CharId] | null {
  switch (hl.kind) {
    case 'camCaughtDuo': return hl.b ? ['hero', hl.b] : null;
    case 'camVisit': case 'camVisitNpc': return hl.a ? ['hero', hl.a] : null;
    case 'camNightNpc': return hl.a && hl.b ? [hl.a, hl.b] : null;
    default: return null;
  }
}
/**
 * 二人を色恋の目で囃してよいか：異性の二人か、本人たちが付き合っている（主人公の恋人を含む）時だけ。
 * 12-11 本人「男同士で付き合ってるは違和感」→ 同性の二人には「付き合ってる？」「尊い」などを出さず、仲間・作戦会議の目で見る
 */
export function loveFrame(s: GameState, a: CharId, b: CharId): boolean {
  if (genderOf(s, a) !== genderOf(s, b)) return true;
  if (isDating(s, a, b)) return true;
  const lv = loverOf(s);
  return !!lv && ((a === 'hero' && b === lv) || (b === 'hero' && a === lv));
}
/** 色恋の目で見ない二人の映像か（pal の台詞・コメントに替える） */
export function palFrame(s: GameState, hl: Highlight): boolean {
  const d = duoOf(hl);
  return !!d && !loveFrame(s, d[0], d[1]);
}
/** 名場面の台詞とコメント。同性の二人など色恋の目で見ない時は pal に替える */
export function hlTexts(s: GameState, hl: Highlight): { telop: string; lines: TvLine[]; comments: string[] } {
  const H = TV_DATA.highlights[hl.kind];
  const pal = H.pal && palFrame(s, hl) ? H.pal : null;
  const lines = pal?.lines ?? H.lines;
  // 脱落：インタビューで残した最後のひと言を、MC が紹介してから流す（2026-12-11 本人「脱落を物語に」）
  if (hl.kind === 'confEve') return { telop: H.telop.replace('{text}', TV_DATA.confession.eve[hl.stance ?? 'silent']), lines, comments: H.comments };
  const word = hl.kind === 'elim' ? tvOf(s).elimWord?.[s.day - 1] : undefined;
  if (word && word.who === hl.a && TV_DATA.elimWord) return { telop: H.telop, lines: [...lines.slice(0, 1), { ...TV_DATA.elimWord, t: TV_DATA.elimWord.t.replace('{text}', word.text) }, ...lines.slice(1)], comments: pal?.comments ?? H.comments };
  // 床下でメダルを盗まれた人：MC の紹介の後に、本人のひと言（data/escape_lines.json の victim、12-21）
  if (hl.kind === 'escTheft' && hl.a) {
    const own: TvLine[] = escLines(hl.a, 'victim').map((t) => ({ s: '{a}', t, e: escExpr('victim') }));
    return { telop: H.telop, lines: [...lines.slice(0, 1), ...own, ...lines.slice(1)], comments: pal?.comments ?? H.comments };
  }
  return { telop: H.telop, lines, comments: pal?.comments ?? H.comments };
}

/**
 * 昨夜（前の日）の名場面。主人公の告白は全部、ほかは TV.clipsMax まで。
 * 館のカメラに映った NPC は別の枠（主人公も映った朝は 1 つ、映らなかった朝は 2 つまで）。
 * 並び：合コン → 館のカメラ（主人公）→ 館のカメラ（NPC）→ 競技（メインマッチの一番か、やらかし）→ 裏切り → 脱落 → 付き合い始め。告白部屋は頭の 1 つの次
 */
export function highlightsFor(s: GameState): Highlight[] {
  const tv = tvOf(s);
  const y = s.day - 1;
  const out: Highlight[] = [];
  const g = tv.goukon;
  if (g && g.day === y) {
    out.push(g.pairs.length ? { kind: 'goukon', pairs: g.pairs } : { kind: 'goukonNone' });
    // 王様ゲームで手をつないだ組（両思いの組と別の時だけ。見どころとして 1 つ）
    const m = (g.moments ?? []).find((x) => x.kind === 'hands' && x.b && !g.pairs.some(([a, b]) => (a === x.a && b === x.b) || (a === x.b && b === x.a)));
    if (m) out.push({ kind: 'goukonHands', a: m.a, b: m.b });
  }
  for (const c of tv.conf[y] ?? []) {
    if (c.kind === 'win') out.push({ kind: c.stance === 'strong' ? 'confStrong' : c.stance === 'humble' ? 'confHumble' : 'confSilent' });
    else if (c.kind === 'day') out.push({ kind: 'confDay', day: c.day, game: s.history.find((h) => h.day === c.day)?.main });
    else if (!c.who) out.push({ kind: 'confSilent' });
    else if (c.kind === 'miss') out.push({ kind: 'confMiss', a: c.who });
    else if (c.kind === 'eve') out.push({ kind: 'confEve', a: c.who, stance: c.stance ?? 'silent' });
    else if (c.kind === 'trust') out.push({ kind: 'confTrust', a: c.who });
    else if (c.kind === 'rival') out.push({ kind: 'confRival', a: c.who });
    else if (c.kind === 'wary') out.push({ kind: 'confWary', a: c.who });
    else {
      const rival = partnersOf(s, c.who).find((x) => x !== 'hero');
      out.push(rival ? { kind: 'confLoveRival', a: c.who, b: rival } : { kind: 'confLove', a: c.who });
    }
  }
  // 館のカメラ：主人公が映った夜（抜け出しで見つかった・影・夜の訪問）
  const cams = tv.cam?.[y] ?? [];
  const mineCam = cams.find((c) => c.kind === 'caught') ?? cams.find((c) => c.kind === 'visit' && (c.a === 'hero' || c.b === 'hero')) ?? cams.find((c) => c.kind === 'shadow');
  if (mineCam) {
    if (mineCam.kind === 'caught') out.push({ kind: mineCam.b ? 'camCaughtDuo' : 'camCaught', a: 'hero', b: mineCam.b, cam: mineCam.cam, place: 'dining' });
    else if (mineCam.kind === 'shadow') out.push({ kind: 'camShadow', a: 'hero', cam: mineCam.cam, place: 'dining' });
    else out.push({ kind: mineCam.a === 'hero' ? 'camVisit' : 'camVisitNpc', a: mineCam.a === 'hero' ? mineCam.b : mineCam.a, cam: 'H2', place: 'living_hallway' });
  }
  // 奈落棟の脱獄：昨夜、生活棟の個室からメダルが盗まれた（盗まれた人がいちばん多い人を映す。主人公は名指ししない。story/escape.ts）
  const thief = theftVictim(s, y);
  if (thief) out.push({ kind: 'escTheft', a: thief });
  // 競技：メインマッチの一番か、やらかし（日で変わる）。奈落マッチの勝者は脱落が無い日だけ
  const h = s.history.find((x) => x.day === y);
  if (h?.mainRanking.length) {
    const top = h.mainRanking[0], last = h.mainRanking[h.mainRanking.length - 1];
    const flop = roll(s, `hlMain:${y}`) < 0.45 && last && live(s, last);
    out.push(flop ? { kind: 'mainFlop', a: last, game: h.main } : { kind: 'mainTop', a: top, game: h.main });
  }
  // 裏切り（昨日あったもの。主人公がした裏切りも流れる）
  const bet = s.facts.find((f) => f.type === 'betrayal' && f.day === y && f.actors.length >= 2 && live(s, f.actors[1]));
  if (bet) out.push({ kind: 'betray', a: bet.actors[0], b: bet.actors[1] });
  for (const id of (h?.eliminated ?? []).slice(0, 1)) out.push({ kind: 'elim', a: id, game: h?.prisonGame ?? undefined });
  if (h?.prisonGame && h.prisonRanking.length && !(h.eliminated ?? []).length && live(s, h.prisonRanking[0])) out.push({ kind: 'prisonTop', a: h.prisonRanking[0], game: h.prisonGame });
  const dated = (s.dating?.pairs ?? []).filter((p) => p.day === y && p.a !== 'hero' && p.b !== 'hero' && !(g?.day === y && g.dated.some(([a, b]) => (a === p.a && b === p.b) || (a === p.b && b === p.a))));
  for (const p of dated.slice(0, 1)) out.push({ kind: 'dating', a: p.a, b: p.b });
  // 館のカメラ：NPC が夜に別の人の部屋を訪ねた（廊下のカメラ）。昼に訪ねた物は「昨夜」と言わない
  const lateAt = (f: { phase: string; data?: Record<string, unknown> }): boolean => f.phase === 'curfew' || (f.phase === 'night' && Number(f.data?.min ?? 0) >= CLOCK.nightwear);
  const nv = s.facts.find((f) => f.type === 'invite' && f.day === y && lateAt(f) && f.actors.length === 2 && !f.actors.includes('hero') && /訪ねた（入室）/.test(f.text) && f.actors.every((x) => live(s, x)));
  const nights: Highlight[] = [];
  if (nv) nights.push({ kind: 'camNightNpc', a: nv.actors[0], b: nv.actors[1], cam: 'H2', place: 'living_hallway', ...(nv.data?.min !== undefined ? { at: Number(nv.data.min) } : {}) });
  // 館のカメラ：消灯後に歩いていた NPC（その夜に本当に起きていた人だけ。core/nightRoam.ts）。もう館にいない人は映さない
  for (const c of cams) {
    if (c.kind === 'roamPair' && c.b && live(s, c.a) && live(s, c.b)) nights.push({ kind: 'camRoamPair', a: c.a, b: c.b, cam: c.cam, place: 'living_hallway', to: c.place });
    else if (c.kind === 'roam') {
      const two = [{ id: c.a, to: c.place }, ...(c.b ? [{ id: c.b, to: c.place2 }] : [])].filter((p) => live(s, p.id));
      if (two.length > 1) nights.push({ kind: 'camRoamTwo', a: two[0].id, b: two[1].id, cam: c.cam, place: 'living_hallway', to: two[0].to, to2: two[1].to });
      else if (two.length) nights.push({ kind: 'camRoam', a: two[0].id, cam: c.cam, place: 'living_hallway', to: two[0].to });
    }
  }
  if (nights.length > 1) nights.push(...nights.splice(0, roll(s, `hlNight:${y}`) < 0.5 ? 0 : 1)); // 日によって順を替える
  // 告白部屋のコーナー：主人公と NPC の告白は、どちらも全部流す（2026-12-23 本人「他の NPC も告白部屋に行って、番組にちゃんと出るように」。
  // 前は並びの最後に 1 人分だけ足していて、ほかの名場面が多い朝は上限で落ちていた）。ほかは合わせて TV.clipsMax まで
  const wing = tv.confWing?.[y];
  const mine: Highlight[] = out.filter((x) => x.kind.startsWith('conf')).map((x) => ({ ...x, wing }));
  if (tv.confSkipped.includes(y) && !mine.length) mine.push({ kind: 'confSkip', wing });
  const npcs: Highlight[] = npcConfessions(s, y).filter((c) => live(s, c.by) && live(s, c.who)).map((c) => ({ kind: NPC_CONF_KIND[c.kind], a: c.by, b: c.who, wing: c.wing }));
  const rest = out.filter((x) => !x.kind.startsWith('conf'));
  const pick = [...rest.slice(0, 1), ...mine, ...npcs, ...rest.slice(1, TV.clipsMax)];
  // 夜に歩いていた NPC の映像は、主人公のカメラの映像のすぐ後（無ければ頭の 1 つと告白の後）
  const own = pick.findIndex((x) => CAM_KINDS.has(x.kind));
  pick.splice(own >= 0 ? own + 1 : Math.min(pick.length, 1 + mine.length + npcs.length), 0, ...nights.slice(0, own >= 0 ? 1 : 2));
  return pick.length ? pick : [{ kind: 'quiet' }];
}

/**
 * 放送を見た人の気持ちを動かす（朝の番組のあと 1 回）。名指しされた人は見ていなくても、ほかの人から聞く（効き目は同じ）
 */
export function applyAired(s: GameState): void {
  const tv = tvOf(s);
  const y = s.day - 1;
  const key = `tvAired:${y}`;
  if (s.flags[key]) return;
  s.flags[key] = true;
  for (const c of tv.conf[y] ?? []) {
    if (c.kind === 'win') { addHeat(s, 'hero', c.stance === 'silent' ? -0.6 : 1.4); continue; }
    if (c.kind === 'day' || c.kind === 'miss') { addHeat(s, 'hero', 1); continue; }
    if (!c.who) { addHeat(s, 'hero', -0.5); continue; }
    const w = c.who;
    if (!live(s, w)) continue;
    addHeat(s, 'hero', 1.2);
    addHeat(s, w, 0.8);
    if (w === 'hero') continue;
    if (c.kind === 'trust') { addFriend(s, 'hero', w, TV.trustFriend, `tv:trust:${y}`); adjustRel(s, w, 'hero', { like: TV.trustLike, trust: 3 }); }
    else if (c.kind === 'wary') { adjustRel(s, w, 'hero', { like: TV.waryLike, trust: TV.waryTrust, wary: 6 }); }
    else if (c.kind === 'rival') { adjustRel(s, w, 'hero', { like: 2, threat: 5 }); }
    else if (c.kind === 'eve') adjustRel(s, w, 'hero', c.stance === 'strong' ? { threat: 4 } : { like: 3 });
    else if (c.kind === 'love') {
      if (romanceOf(w) > 0 && !MARRIED.has(w)) { addFriend(s, 'hero', w, TV.loveFriend, `tv:love:${y}`); adjustRel(s, w, 'hero', { like: TV.loveLike }); }
      // 付き合っている相手は妬く
      for (const p of partnersOf(s, w)) if (p !== 'hero' && live(s, p)) adjustRel(s, p, 'hero', { hostility: TV.jealousHostility, like: -3 });
    }
  }
  for (const c of npcConfessions(s, y)) {
    if (!live(s, c.by) || !live(s, c.who)) continue;
    addHeat(s, c.by, 0.6);
    if (c.who === 'hero') continue;
    adjustRel(s, c.who, c.by, { like: c.kind === 'trust' ? TV.npcTrustLike : c.kind === 'love' ? TV.npcLoveLike : TV.npcWaryLike });
  }
  // 館のカメラ・裏切り：流れた分だけ（highlightsFor と同じ並びで選ばれた物）
  for (const hl of highlightsFor(s)) {
    if (hl.kind === 'camCaught' || hl.kind === 'camCaughtDuo') { addHeat(s, 'hero', 1); if (hl.b) addHeat(s, hl.b, 0.6); }
    else if (hl.kind === 'camShadow') addHeat(s, 'hero', 0.3);
    else if ((hl.kind === 'camVisit' || hl.kind === 'camVisitNpc') && hl.a && live(s, hl.a)) {
      addHeat(s, 'hero', 0.8);
      addHeat(s, hl.a, 0.6);
      // 夜に異性の部屋を行き来したのが流れた：その人と付き合っている人は妬く
      if (genderOf(s, hl.a) !== genderOf(s, 'hero')) for (const p of partnersOf(s, hl.a)) if (p !== 'hero' && live(s, p)) adjustRel(s, p, 'hero', { like: TV.visitJealousLike, hostility: TV.visitJealousHostility });
    } else if (NIGHT_NPC.has(hl.kind) && hl.a) { addHeat(s, hl.a, 0.6); if (hl.b) addHeat(s, hl.b, 0.4); }
    else if (hl.kind === 'betray' && hl.a && hl.b) {
      addHeat(s, hl.a, 1.2);
      addHeat(s, hl.b, 0.6);
      // 放送で全員が見た：裏切った人への信用が下がる（裏切られた本人は、もう下がっている）
      for (const v of aliveIds(s)) if (v !== hl.a && v !== hl.b && v !== 'hero') adjustRel(s, v, hl.a, { trust: TV.betrayTrust });
    } else if (hl.kind === 'mainTop' && hl.a) addHeat(s, hl.a, 0.8);
    else if (hl.kind === 'mainFlop' && hl.a) addHeat(s, hl.a, 0.5);
  }
}

// ---------------- 告白部屋 ----------------

export type FalloutKind = 'jealous' | 'wary' | 'love' | 'trust';
export type FalloutAns = 'true' | 'lie' | 'forced';
/** 告白部屋の放送のあと、話しかけてくる人（恋人の嫉妬・警戒と言われた人・気になると言われた人）。b は気になると言った相手 */
export interface Fallout { kind: FalloutKind; who: NpcId; b?: NpcId }

/**
 * 昨夜の主人公の告白から、今朝話しかけてくる人を決める（多くて 2 人。嫉妬 → 警戒 → 気になる の順）。
 * 主人公と同じ棟にいて、生きていて、台詞のある人だけ
 */
export function falloutsFor(s: GameState): Fallout[] {
  const tv = tvOf(s);
  const y = s.day - 1;
  const here = (id: CharId): id is NpcId => id !== 'hero' && !!s.actors[id]?.alive && s.actors[id].house === s.actors.hero.house;
  const F = TV_DATA.confession.fallout;
  const out: Fallout[] = [];
  const conf = tv.conf[y] ?? [];
  const love = conf.find((c) => c.kind === 'love')?.who as NpcId | undefined;
  if (love) {
    const partners: CharId[] = [...partnersOf(s, 'hero')];
    const lv = loverOf(s);
    if (lv) partners.push(lv);
    const j = partners.find((p) => p !== love && here(p) && F.jealous[p]);
    if (j) out.push({ kind: 'jealous', who: j as NpcId, b: love });
  }
  const wary = conf.find((c) => c.kind === 'wary')?.who;
  if (wary && here(wary) && F.wary[wary] && !out.some((o) => o.who === wary)) out.push({ kind: 'wary', who: wary });
  if (love && here(love) && F.love[love] && !out.some((o) => o.who === love)) out.push({ kind: 'love', who: love });
  return out.slice(0, 2);
}

/**
 * 放送で「信用している」と名前を出された人は、向こうからは来ず、主人公が話しかけた時に放送のことを切り出す
 * （12-11 本人「番組後の会話にも繋がるように」。放送のあとはもう 2 人まで話しかけてくるので、増やさず話しかけた時に回す）。
 * その日のうち 1 回だけ。同じ棟にいて、生きていて、台詞のある人だけ
 */
export function trustTalkDue(s: GameState, npc: NpcId): boolean {
  const tv = tvOf(s);
  if (!tv.shown.includes(s.day) || s.flags[`confFallout:${s.day}:${npc}`]) return false;
  if (!s.actors[npc]?.alive || s.actors[npc].house !== s.actors.hero.house) return false;
  if (!TV_DATA.confession.fallout.trust[npc]) return false;
  return (tv.conf[s.day - 1] ?? []).some((c) => c.kind === 'trust' && c.who === npc);
}

/** 主人公の言い分（本当・嘘・選ばされた）で気持ちが動く。言い分は、あとの会話のネタに残す */
export function applyFallout(s: GameState, f: Fallout, a: FalloutAns): void {
  adjustRel(s, f.who, 'hero', TV.fallout[f.kind][a]);
  // 嫉妬で「本当」と言われたら、名前の出た相手に妬く
  if (f.kind === 'jealous' && f.b && a === 'true') adjustRel(s, f.who, f.b, { hostility: TV.jealousHostility });
  s.flags[`confFallout:${s.day}:${f.who}`] = `${f.kind}:${a}`;
}

/** 今夜、主人公が呼ばれる時刻（分）。夜ごとに決まる */
export function confCallAt(s: GameState): number {
  return TV.confFrom + 10 + Math.floor(roll(s, `conf:${s.day}`) * (TV.confTo - TV.confFrom - 40));
}

/**
 * 今夜の問い（3 つ）。どれも必ず誰かの名前を言う（12-10 本人「誰かを選ばなくちゃいけない」）。
 * 信用・警戒は毎回、3 つ目は「気になる人」（異性）。異性の候補がいない夜は「いちばん手ごわいライバル」。
 * 名前を挙げられる人が少ない終盤は、選択肢が 1 つだけの問いや、問いの無い夜にならないようにする（2026-12-24）：
 * 2 人＝信用・ライバル・優勝できるか、1 人以下＝去った人か忘れられない日（まだ聞かれていない方）と優勝できるか（決勝前夜は相手への言葉）
 */
export function confQuestions(s: GameState): ConfKind[] {
  const n = confCandidates(s).length;
  if (n >= 3) return ['trust', 'wary', romanceCandidates(s).length > 1 ? 'love' : 'rival'];
  // 「優勝できると思いますか」は、前の夜に聞かれたばかりなら聞かない（2晩続けて同じ問いだった。12-25 通し）
  const winBefore = (tvOf(s).conf[s.day - 1] ?? []).some((c) => c.kind === 'win');
  if (n === 2) return winBefore ? ['trust', 'rival'] : ['trust', 'rival', 'win'];
  const past = Object.values(tvOf(s).conf).flat();
  const asked = (k: ConfKind) => past.filter((c) => c.kind === k).length;
  const own: ConfKind[] = [];
  if (missCandidates(s).length > 1) own.push('miss');
  if (dayCandidates(s).length > 1) own.push('day');
  own.sort((a, b) => asked(a) - asked(b));
  const last: ConfKind = s.day === FINAL_DAY - 1 && aliveIds(s).length === 2 ? 'eve' : 'win';
  return last === 'win' && winBefore && own.length ? own.slice(0, 1) : [...own.slice(0, 1), last];
}
/** 館を去った人（去った順） */
export const missCandidates = (s: GameState): NpcId[] => (Object.keys(s.actors) as CharId[])
  .filter((id): id is NpcId => id !== 'hero' && !s.actors[id].alive).sort((a, b) => (s.actors[a].eliminatedDay ?? 0) - (s.actors[b].eliminatedDay ?? 0));
/** 忘れられない日に選べる日（メインマッチのあった日） */
export const dayCandidates = (s: GameState): { day: number; game: string }[] => s.history.filter((h) => !!h.main && h.mainRanking.length > 0).map((h) => ({ day: h.day, game: h.main }));
/** 名前を挙げられる人（主人公が奈落棟にいる時は、同じ棟の人だけ。12-10 本人） */
export function confCandidates(s: GameState): NpcId[] {
  const prison = s.actors.hero.house === 'prison';
  return aliveIds(s).filter((id): id is NpcId => id !== 'hero' && (!prison || s.actors[id].house === 'prison'));
}
/** 「気になる人」に選べる人（異性・色恋あり・既婚でない・名前を挙げられる人） */
export function romanceCandidates(s: GameState): NpcId[] {
  return confCandidates(s).filter((id) => genderOf(s, id) !== s.hero.gender && romanceOf(id) > 0 && !MARRIED.has(id));
}

export function recordConfession(s: GameState, answers: ConfAnswer[]): void {
  const tv = tvOf(s);
  tv.conf[s.day] = answers;
  if (!tv.confCalled.includes(s.day)) tv.confCalled.push(s.day);
}

/**
 * NPC の告白（夜ごとに 2 人。残りが少ない終盤は 1 人）。まだ呼ばれていない人から順に回す。
 * 好意のいちばん高い相手を「信用」、いちばん低い相手を「警戒」、色恋のある人は時々「気になる人」を言う。
 * 奈落棟の人は同じ棟の人だけを挙げる（主人公と同じ決まり）。夜のうちに撮れていなければ（主人公が早く寝た・場面が続いた）、翌朝の番組の前に決める
 */
export function npcConfessions(s: GameState, day = s.day): NpcClip[] {
  const tv = tvOf(s);
  if (tv.confNpc[day]) return tv.confNpc[day];
  const npcs = aliveIds(s).filter((id): id is NpcId => id !== 'hero');
  const out: NpcClip[] = [];
  // 決勝の前夜：残った 1 人が、主人公へ（言葉は data/late_nights.json の cam）
  if (npcs.length === 1 && s.actors.hero.alive) return (tv.confNpc[day] = [{ by: npcs[0], kind: 'final', who: 'hero', wing: 'living' }]);
  const n = npcs.length >= 4 ? 2 : 1;
  const past = Object.values(tv.confNpc).flat();
  const times = (id: NpcId) => past.filter((c) => c.by === id).length;
  const order = [...npcs].sort((a, b) => times(a) - times(b) || roll(s, `cn:${day}:${a}`) - roll(s, `cn:${day}:${b}`));
  for (const by of order) {
    if (out.length >= n) break;
    const wing = s.actors[by].house === 'prison' ? 'prison' as const : 'living' as const;
    const others = aliveIds(s).filter((x) => x !== by && (wing === 'living' || s.actors[x].house === 'prison'));
    if (!others.length) continue;
    const likes = others.map((x) => ({ x, v: rel(s, by, x).like + rel(s, by, x).trust * 0.3 })).sort((a, b) => b.v - a.v);
    // 気になる人：色恋のある未婚の人が、好意の高い異性を挙げる（NPC どうしの色恋に出ない人は主人公だけ）
    const flame = romanceOf(by) > 0 && !MARRIED.has(by)
      ? likes.find(({ x }) => genderOf(s, x) !== genderOf(s, by) && !MARRIED.has(x) && (x === 'hero' || (romanceOf(x) > 0 && !NO_NPC_DATING.has(by))) && rel(s, by, x).like >= TV.npcLoveFrom) : undefined;
    if (flame && roll(s, `cnl:${day}:${by}`) < TV.npcLoveChance) { out.push({ by, kind: 'love', who: flame.x, wing }); continue; }
    const wary = roll(s, `cnk:${day}:${by}`) < 0.45;
    out.push(wary && likes.length > 1 ? { by, kind: 'wary', who: likes[likes.length - 1].x, wing } : { by, kind: 'trust', who: likes[0].x, wing });
  }
  tv.confNpc[day] = out;
  return out;
}

// ---------------- 合コンの夜 ----------------

/** 今夜が合コンの夜になれるか（生活棟の人で、男女とも 2 人以上・セリーヌかランスがいる・1 大会 1 回・DAY 2 から） */
export function goukonPossible(s: GameState): boolean {
  if (s.day < 2 || tvOf(s).goukon) return false;
  const here = livingMembers(s);
  if (!GOUKON_KEYS.some((k) => here.includes(k))) return false;
  const m = here.filter((x) => genderOf(s, x) === 'm').length;
  return m >= 2 && here.length - m >= 2;
}
/** 今夜が合コンの夜か（できる夜のうち、DAY 2・3 は半々、DAY 4 からは必ず。夜ごとに決まる） */
export function goukonTonight(s: GameState): boolean {
  return goukonPossible(s) && (s.day >= 4 || roll(s, `gk:${s.day}`) < 0.55);
}
export function livingMembers(s: GameState): CharId[] {
  return aliveIds(s).filter((id) => s.actors[id].house === 'living');
}
/** 合コンに出ない人（2 周目のユリウスは参加を断る。2026-12-10 本人） */
export const GOUKON_DECLINE: ReadonlySet<string> = new Set(['npc_02_julius']);

/** 席（8 人まで）。セリーヌ・ランス・主人公を先に、残りは色恋の強い順。男女が交互になるように並べる */
export function goukonSeats(s: GameState): CharId[] {
  const here = livingMembers(s).filter((x) => !GOUKON_DECLINE.has(x));
  const rank = (id: CharId) => (id === 'hero' || GOUKON_KEYS.includes(id as NpcId) ? 10 : MARRIED.has(id) ? -1 : romanceOf(id)) + roll(s, `gs:${s.day}:${id}`) * 0.2;
  const pick = [...here].sort((a, b) => rank(b) - rank(a)).slice(0, 8);
  const ms = pick.filter((x) => genderOf(s, x) === 'm');
  const fs = pick.filter((x) => genderOf(s, x) === 'f');
  const seats: CharId[] = [];
  while (ms.length || fs.length) {
    if (ms.length) seats.push(ms.shift()!);
    if (fs.length) seats.push(fs.shift()!);
  }
  return seats;
}

/** 選べる相手（異性。いなければ全員） */
export function goukonTargets(s: GameState, seats: CharId[], who: CharId): CharId[] {
  const opp = seats.filter((x) => x !== who && genderOf(s, x) !== genderOf(s, who));
  return opp.length ? opp : seats.filter((x) => x !== who);
}

/** NPC の「二人きりで話したい人」。既婚の人は選ばない。好意・色恋・乱数で決まる（結果は固定しない） */
export function npcGoukonPick(s: GameState, seats: CharId[], npc: NpcId, near?: CharId): CharId | null {
  if (MARRIED.has(npc) || romanceOf(npc) <= 0) return null;
  const ts = goukonTargets(s, seats, npc).filter((x) => !MARRIED.has(x));
  if (!ts.length) return null;
  const devotedTo = s.dating?.devoted[npc] ?? (loverOf(s) === npc ? 'hero' : undefined);
  const score = (x: CharId): number => {
    if (devotedTo) return x === devotedTo ? 100 : -100;
    const r = rel(s, npc, x);
    let v = r.like + r.trust * 0.2 - r.hostility * 0.5 + romanceOf(x === 'hero' ? npc : x) * 10;
    if (isDating(s, npc, x)) v += 25;
    if (near === x) v += 8;
    return v + roll(s, `gp:${s.day}:${npc}:${x}`) * 30;
  };
  const best = [...ts].sort((a, b) => score(b) - score(a))[0];
  // 気持ちが薄い時は選ばない（全員が誰かを選ぶとは限らない）
  return score(best) < 6 ? null : best;
}

/** 合コンの結果を決めて、関係を動かす。heroPick が undefined なら主人公は出ていない */
export function resolveGoukon(s: GameState, seats: CharId[], heroPick: CharId | null | undefined, heroNear?: CharId, moments: GoukonMoment[] = []): GoukonResult {
  const picks: Partial<Record<CharId, CharId | null>> = {};
  for (const id of seats) if (id !== 'hero') picks[id] = npcGoukonPick(s, seats, id as NpcId, id === heroNear ? 'hero' : undefined);
  if (heroPick !== undefined) picks.hero = heroPick;
  const pairs: [CharId, CharId][] = [];
  for (const a of seats) {
    const b = picks[a];
    if (b && picks[b] === a && a < b) pairs.push([a, b]);
  }
  const dated: [CharId, CharId][] = [];
  const npcPairs = () => (s.dating?.pairs ?? []).filter((p) => p.a !== 'hero' && p.b !== 'hero').length;
  for (const [a, b] of pairs) {
    addHeat(s, a, 2);
    addHeat(s, b, 2);
    if (a === 'hero' || b === 'hero') {
      const o = (a === 'hero' ? b : a) as NpcId;
      addFriend(s, 'hero', o, TV.matchFriend, `goukon:${s.day}`);
      adjustRel(s, o, 'hero', { like: TV.matchLike });
    } else {
      adjustRel(s, a, b, { like: TV.npcMatchLike });
      adjustRel(s, b, a, { like: TV.npcMatchLike });
      if (canDate(s, a, b) && npcPairs() < DATING.npcPairsMax && roll(s, `gd:${s.day}:${a}:${b}`) < TV.npcMatchDate) {
        startDating(s, a, b);
        dated.push([a, b]);
      }
    }
  }
  // 付き合っている相手が、別の人を選んだ
  for (const a of seats) {
    const b = picks[a];
    if (!b) continue;
    for (const p of partnersOf(s, a)) if (p !== b && seats.includes(p) && p !== 'hero') adjustRel(s, p, a, { like: TV.goukonJealousLike, hostility: TV.goukonJealousHostility });
  }
  for (const k of GOUKON_KEYS) if (seats.includes(k)) addHeat(s, k, 1);
  const r: GoukonResult = { day: s.day, seats, picks, pairs, dated, heroPlayed: heroPick !== undefined, moments };
  tvOf(s).goukon = r;
  void datingStore(s);
  return r;
}

/** 隣に座った相手と話した（席替え） */
export function goukonSeatTalk(s: GameState, who: CharId): void {
  if (who === 'hero' || !live(s, who)) return;
  addFriend(s, 'hero', who as NpcId, TV.seatFriend, `goukonSeat:${s.day}`);
  adjustRel(s, who, 'hero', { like: 3 });
}

/** 合コンで、その人が最初に頼む一杯（好みの近い人と同じなら会話が弾む） */
export const DRINKS = ['wine', 'champagne', 'cocktail', 'beer', 'softdrink', 'snack'] as const;
export type Drink = (typeof DRINKS)[number];
const DRINK_OF: Partial<Record<NpcId, Drink>> = {
  npc_19_celine: 'champagne', npc_18_lance: 'cocktail', npc_10_kujo: 'wine', npc_06_kiryu: 'softdrink', npc_04_mido: 'wine',
  npc_05_shiraishi: 'cocktail', npc_03_kurose: 'cocktail', npc_17_allen: 'beer', npc_16_yulia: 'softdrink', npc_09_asahina: 'softdrink',
  npc_02_kanzaki: 'wine', npc_07_tachibana: 'beer', npc_15_helena: 'wine', npc_20_marlene: 'beer', npc_11_kisaragi: 'champagne',
  npc_24_watt: 'softdrink', npc_25_rex: 'beer', npc_26_monica: 'cocktail',
  npc_21_noir: 'wine', npc_22_niveal: 'champagne', npc_23_sebastian: 'beer',
};
export const drinkOf = (id: CharId): Drink => DRINK_OF[id as NpcId] ?? 'wine';

// ---------------- 文の名前の差し込み ----------------

/** 台詞の {a} {b} {hero} {votes} を埋める（{short:id} の形にして、表示は fillLine に任せる） */
export function fillTv(s: GameState, text: string, v: { a?: CharId; b?: CharId; votes?: string; m?: CharId } = {}): string {
  const nm = (id?: CharId) => (!id ? '' : id === 'hero' ? s.hero.name : `{short:${id}}`);
  return text
    .replace(/\{a\}/g, nm(v.a))
    .replace(/\{b\}/g, nm(v.b))
    .replace(/\{hero\}/g, s.hero.name)
    .replace(/\{votes\}/g, v.votes ?? '');
}
export const fmtVotes = (n: number): string => n.toLocaleString('ja-JP');

// ---------------- データの形 ----------------

export type TvLine = { s: string; t: string; e?: string };
type FalloutLines = Record<'ask' | FalloutAns, [string, string]>;
interface HL { telop: string; lines: TvLine[]; comments: string[]; /** 同性の二人など、色恋の目で見ない時の台詞とコメント */ pal?: { lines?: TvLine[]; comments?: string[] } }
interface TvData {
  show: {
    openFirst: TvLine[]; open: TvLine[][]; highlightIntro: TvLine[]; /** 告白部屋のコーナーの頭（{a}＝座った人たち。来なかった主人公だけの時は None） */ confIntro: TvLine[]; confIntroNone: TvLine[]; rankIntro: TvLine[]; rankIntroFirst: TvLine[]; half: TvLine[];
    call: string; callPrison: string; missed: string;
    /** 残り 4 人以下の朝の言い方（鍵は残りの人数。2＝決勝の朝） */
    few: Record<'4' | '3' | '2', { open: TvLine[]; rankIntro: TvLine[]; lowest: TvLine[]; close: TvLine[]; heroBand: Record<'top' | 'mid' | 'low', TvLine> }>;
    lowest: TvLine[]; firstNew: TvLine[]; firstSame: TvLine[]; heroBand: Record<'top' | 'mid' | 'low', TvLine[]>; absent: TvLine[]; absentCeline: TvLine[]; close: TvLine[][];
    /** メダルの順位のコーナー（2026-12-16）。{a}＝1 位、{votes}＝枚数、tie＝1 位が何人もいる時 */
    medal: { intro: TvLine[]; first: TvLine[][]; tie: TvLine[]; tie2: TvLine[]; hero: Record<'first' | 'top' | 'mid' | 'low', TvLine[]>; prison: TvLine[]; prisonOne: TvLine[] };
  };
  react: { top: Record<Attitude, string[]>; low: Record<Attitude, string[]>; hero: Record<'top' | 'mid' | 'low', string[]>; heroFinal: Record<'top' | 'low', string>; /** 型の文の一人称が口調に合わない人だけの文 */ byNpc?: Partial<Record<NpcId, { top?: string[]; low?: string[] }>> };
  highlights: Record<HighlightKind, HL>;
  confession: {
    call: string; callTitle: string; go: string; skip: string; skipHint: string; enterFirst: TvLine[]; enter: TvLine[]; allenFirst: TvLine[]; staff: string;
    q: Record<ConfKind, string>; none: string; win: Record<'strong' | 'humble' | 'silent', string>; say: Record<'trust' | 'wary' | 'love' | 'rival' | 'miss' | 'day' | 'none', string>; /** 決勝の相手への言葉 */ eve: Record<'strong' | 'humble' | 'silent', string>; dayLabel: string; out: TvLine[]; toast: string;
    prisonEnterFirst: TvLine[]; prisonEnter: TvLine[]; call_prison: string;
    fallout: {
      approach: string; title: string; hero: Record<FalloutKind, Record<FalloutAns, string>>; kinds: Record<FalloutAns, string>;
      jealous: Record<string, FalloutLines>; wary: Record<string, FalloutLines>; love: Record<string, FalloutLines>; trust: Record<string, FalloutLines>;
    };
  };
  goukon: {
    announce: TvLine[]; openLance: TvLine[]; openCeline: TvLine[]; openMarried: TvLine[]; drinkQ: string; drinks: Record<Drink, string>; drinkSame: TvLine[];
    toast: TvLine[]; banter: TvLine[]; seatQ: string; seatTalk: Record<string, TvLine[]>; pickQ: string; pickNone: string; reveal: string; arrow: string; arrowNone: string;
    match: string; matchNone: string; matchHero: TvLine[]; matchHeroLines: Record<string, TvLine[]>; heroMissed: TvLine[]; heroChosenBy: string; jealous: TvLine[]; close: TvLine[]; toastDone: string; fieldTitle: string;
    go: string; skip: string; skipHint: string; seatHint: string;
  };
  /** 脱落者インタビューの最後のひと言を紹介する MC の台詞（{text}） */
  elimWord?: TvLine;
  studioIntro: string; studioIntroPrison: string; rankTitle: string; votes: string; new: string; skip: string; onair: string;
  medalTitle: string; medals: string; prisonTag: string;
}
