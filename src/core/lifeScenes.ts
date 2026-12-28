/**
 * 生活パートの第2弾（2026-11-30 本人の案）：困りごとと、NPC どうしの出来事。画面から独立した決まりだけを置く（流れは app/lifeScenes.ts）。
 *
 * - 困りごと：生活棟の自由時間に、1 日 1 人が困っている（場所は個室・リビング・トイレ前・シャワー前など）。
 *   頭の上に「…」が出る。話しかける（個室ならノックする）と、その人の困りごとの場面になり、答えを選んで解決する。
 *   同じ部屋に向いている人（能力が高い人）がいるとヒントをくれ、解決するとその人とも仲が深まる。
 * - NPC どうしの出来事：人が決まっている出来事（pairs）と、遊ぶたびにランダムな 2 人組で起きる型（random）。
 *   ランダムな 2 人組はその大会の間は同じ（どちらかが脱落・奈落棟へ移ると組み直し）。1 日 1 つ、2 人が決まった部屋に集まって話し込む。
 *   主人公が近づくと場面が始まり、口を挟むかを選ぶ。1 つの出来事は同じ 2 人で 1 回。
 * 主人公への補正は無い。どれも任意で、無視しても大会は進む。台詞は data/life_scenes.json。
 */
import { lineText } from '../i18n/data';
import data from '../data/life_scenes.json';
import extra from '../data/life_scenes_1216.json';
import gossipData from '../data/gossip_scenes.json';
import { NPC_BY_ID, TWINS, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { addRespect, friendOf } from './friendship';
import { adjustRel } from './state';
import { twinGap } from './twins';
import { afterOf, afterPairCandidate, aloneToday, styledText } from './aftermath';
import { personaOne } from '../npc/persona';
import { aliveNpcs } from './state';
import { learnTaste, lifeFriend, lifeOf, tasteOf, type ItemId, type Taste } from './life';
import type { GameState } from './types';
import { RETIRED_ROOMS } from '../world/maps';
import { sameWingLastNight, sleptLiving } from './lastNight';
import { formLoverAccepted, loverOf, npcPartnerOf, setNpcLovers, splitNpcLovers } from './lover';
import { canDate, endDating, startDating } from './dating';

/** 使わなくなった部屋（生活棟ラウンジ・図書室など）は、今の部屋に置き換える（2026-11-30 夜：噂に廃止した部屋の名前が出た） */
const liveRoom = (room: string): string => { let r = room; for (let i = 0; i < 4 && RETIRED_ROOMS[r]; i++) r = RETIRED_ROOMS[r]; return r; };

/** 調整値（仮の値。設計書の 5 章・8 章） */
export const SCENES = {
  /** 困りごと（2026-12-01 から「助け方を選ぶ」形式。正解は無い）：一緒に取り組んだ・人に聞いて解決した時の、本人との友好度 */
  solved: 6,
  asked: 4,
  /** 断った後で気にかけた時 */
  followed: 2,
  /** 相談に乗ってくれた人（本人との友好度と、困っていた人との仲） */
  helper: 3,
  /** 人に聞くのにかかる時間（分） */
  askMin: 10,
  /** 向いている人とみなす能力（1〜10） */
  suitedAbility: 8,
};

type Line = { s: string; t: string; e?: string };
type Ability = 'logic' | 'memory' | 'observation' | 'strategy' | 'negotiation' | 'acting';
export interface Trouble {
  place: string; rumor: string; pre: Line[];
  /** 主人公を入れて、これだけ残っている間だけ（「十人分には足りない」が、6 人になった日に出る） */
  minAlive?: number;
  /** 解決した時の地の文と、本人のお礼 */
  found: Line[]; ok: Line[];
  /** 人に相談した時、相談された人が言う手がかり */
  hint: string | string[]; suited: Ability[];
  /** 一緒に取り組む（所要時間 min 分。その間の会話 talk） */
  together: { label: string; min: number; talk: Line[] };
  /** 今は断った時の返事と、後で気にかけた時の一言 */
  decline: Line[]; follow: Line[];
  /** 解決までの間の様子（歩く速さ・低い席に座らない・会話の始めの一言）。新しい絵は使わない */
  condition?: { kind: string; speed: number; noLowSeat?: boolean; line: string };
}
export interface PairOption {
  label: string; fa?: number; fb?: number; respect?: number; lines: Line[];
  /** 3 人以上の出来事：人ごとの友好度 */
  friend?: Partial<Record<NpcId, number>>;
  // ---- 選ぶ以外の要素（2026-12-02）。どれも書いてある出来事だけで働く ----
  /** 持ち物：この品を持っている時だけ出る選択肢。選ぶと 1 つ使う */
  need?: ItemId;
  /** 相手との関係：この人との友好度が min 以上の時だけ出る選択肢 */
  close?: { npc: NpcId; min: number };
  /** 分かったこと：その場で見えた好み（人と品）を覚える。冷蔵庫の一覧と差し入れで役に立つ */
  learn?: [NpcId, ItemId][];
  /** 2 人の仲（NPC どうしの好意）：＋は打ち解ける、−は気まずくなる。2 人組だけ */
  bond?: number;
  /** 時間：この選択肢は時計が進む（分） */
  min?: number;
  /** 翌日のひとこと：次の日、その人が主人公を見かけた時に頭の上に出す短い言葉 */
  echo?: { s: NpcId; t: string };
  // ---- 2026-12-16 本人（色恋と共同生活の出来事）。data/life_scenes_1216.json ----
  /** あとで話しかけた時の一言：その人（出来事に出ていなくてもよい）に次に話しかけた時、まずこの台詞を流す（その日と翌日まで） */
  later?: { s: NpcId; lines: Line[] };
  /** 次のクラウン・マッチの予想（PREDICT_KINDS の種類）。当たり外れは、その試合の後に出来事の predictEcho の人が一言で言う */
  predict?: string;
  // ---- 2026-12-17 本人（レックスの迫る・取られる、モニカの告白、ワットの恋人の条件）。決まりは core/lover.ts ----
  /** 主人公の性別がこの時だけ出る選択肢 */
  hero?: 'm' | 'f';
  /** 選んだ日を s.flags に残す（例：rex_ignored_<id>＝見捨てた、watt_stopfollow＝付きまといをやめた、rex_pushed＝レックスが迫った） */
  flag?: string | string[];
  /** この人の言ったことが皆に知れた：ほかの全員の、この人への好意が下がり敵意が上がる（票が寄りやすくなる。決めつけはしない） */
  against?: NpcId;
  /** a（出来事の言い出し役）と主人公が恋人になる（向こうから迫った・告白した時の「分かった」） */
  lover?: boolean;
  /** NPC どうしが付き合う（2 人組の a・b）／別れる（a の今の相手と） */
  npcLovers?: boolean; npcSplit?: boolean;
  /** 主人公への信用（rel.trust）の増減。ユリアを見捨てた時など（2026-12-17 本人「見捨てると傷が残る」） */
  trust?: Partial<Record<NpcId, number>>;
  /** 陰口（PairScene.gossip）への態度：agree＝乗った、defend＝かばった。翌日から本人に届くことがある（core/gossip.ts） */
  gossip?: 'agree' | 'defend';
}
/**
 * NPC どうしの出来事。2 人組は a・b、3 人以上は members。
 * prison があれば、全員と主人公が奈落棟にいる時にも起きる（部屋・前置き・問い・選択肢を差し替えられる。1 組 1 回は両棟で共通）。
 * night は生活棟の夜（19:00〜22:00）だけ。
 */
export interface PairScene {
  id: string; a?: NpcId; b?: NpcId; members?: NpcId[]; rooms: string[]; pre: Line[]; q: string; options: PairOption[]; post?: Line[];
  prison?: { rooms: string[]; pre?: Line[]; q?: string; options?: PairOption[]; learn?: [NpcId, ItemId][] };
  night?: boolean;
  /** 座って話す出来事の席（部屋ごとに、出る人の順の席の id。主人公が見ていない間に座らせる。空いていなければ立ったまま） */
  sit?: Record<string, string[]>;
  /** 前置きの中で見えた好み（どれを選んでも覚える） */
  learn?: [NpcId, ItemId][];
  // ---- 2026-12-16 本人（色恋と共同生活の出来事）。data/life_scenes_1216.json ----
  /** 主人公の性別がこの時だけ起きる（男女で入れ替えた版を別に書く） */
  hero?: 'm' | 'f';
  /** 同じ fam の出来事は大会で 1 回だけ。出る人が違う版を並べ、データの先の版ほど優先（言い出し役が代われる形。2026-12-04 本人の決まり） */
  fam?: string;
  /** 出来事に出ないが、同じ棟にいてほしい人（話の的・あとで話しかける相手） */
  needs?: NpcId[];
  /** その日の出来事を選ぶ時の重み（書いていなければ 1） */
  w?: number;
  /** 起きる日の範囲 */
  minDay?: number; maxDay?: number;
  /** 予想の当たり外れを言う人と、その一言（16 字まで） */
  predictEcho?: { s: NpcId; hit: string; miss: string };
  /** 図鑑の題名（data/zukan.json に無い時） */
  title?: string;
  // ---- 2026-12-17（レックス・モニカ・ワット） ----
  /** この印（s.flags）が前の日までに付いている時だけ */
  needFlag?: string;
  /** この印のどれかが付いていれば起きない */
  noFlag?: string[];
  /** 主人公に恋人がいない時だけ */
  heroFree?: boolean;
  /** この人たちが前の夜、生活棟にいた時だけ（「昨日の夜、部屋に来た」など。core/lastNight.ts） */
  slept?: CharId[];
  /** 話の中に「女の子」が出る。同じ棟に、話す人とは別の NPC の女性がいる時だけ（奈落棟が男だけの日にも起きていた。2026-12-25 通し） */
  womanBy?: boolean;
  /** 言い出し役（a）の主人公への友好度がこれ以上の時だけ */
  minFriend?: number;
  /** a と b が付き合いの相手になれる時だけ（core/dating.ts の canDate：異性・色恋あり・既婚でない・ほかの人と付き合っていない） */
  canDate?: boolean;
  /** 陰口：言われている人と中身（core/gossip.ts）。その人が同じ棟にいて、その場にいない時だけ起きる */
  gossip?: { about: NpcId; why: string };
}
/** 次のクラウン・マッチの予想の種類（PairOption.predict）と、競技ごとの答え。2026-12-16 Claude の仮の分け方 */
export const PREDICT_KINDS: Record<string, 'brain' | 'lie' | 'team'> = { cin: 'team', ark: 'lie', cg: 'team', ls: 'team', fh: 'lie', comp: 'lie', ct: 'brain', cbank: 'lie', tb: 'lie', park: 'lie' };
export type Wing = 'living' | 'prison';
/** 出来事に出る人（2 人組は a・b） */
export const sceneMembers = (sc: PairScene): NpcId[] => sc.members ?? [sc.a!, sc.b!];
/** その棟で使う前置き・問い・選択肢・部屋 */
export function sceneIn(sc: PairScene, wing: Wing): { rooms: string[]; pre: Line[]; q: string; options: PairOption[]; learn?: [NpcId, ItemId][] } {
  const p = wing === 'prison' ? sc.prison : undefined;
  // 前置きで見えた好みは、棟ごとに書く（奈落棟は配給の品に替わるので、生活棟の分は引き継がない）
  return { rooms: p?.rooms ?? sc.rooms, pre: p?.pre ?? sc.pre, q: p?.q ?? sc.q, options: p?.options ?? sc.options, learn: wing === 'prison' ? p?.learn : sc.learn };
}
type Voice = Record<'argue' | 'thanks' | 'agree' | 'laugh', string>;

const BASE = data as unknown as { troubles: Partial<Record<NpcId, Trouble>>; pairs: PairScene[]; random: PairScene[]; voice: Partial<Record<NpcId, Voice>>; requests: Partial<Record<NpcId, { ask: string; thanks: string }>>; merge: Partial<Record<NpcId, { merge: string; late: string; visit: string }>> };
/** 2026-12-16 本人の色恋と共同生活の出来事（data/life_scenes_1216.json）。waiting はオタク（NPC id 未定）が本編に入るまで起きない台本 */
export const EXTRA_SCENES = extra as unknown as { pairs: PairScene[]; waiting: PairScene[] };
/** 2026-12-23 陰口の出来事（data/gossip_scenes.json。結果は core/gossip.ts） */
export const GOSSIP_SCENES = (gossipData as unknown as { pairs: PairScene[] }).pairs;
const DATA = { ...BASE, pairs: [...BASE.pairs, ...EXTRA_SCENES.pairs, ...GOSSIP_SCENES] };
/** 奈落棟へ移る人が品を頼む台詞と、届けた時のお礼（core/life.ts makeRequests） */
export const requestLines = (npc: NpcId) => DATA.requests[npc];
/** 人ごとの短い声（argue・thanks・agree・laugh。奈落棟の出来事 core/wing.ts でも使う） */
export const voiceOf = (npc: NpcId, k: keyof Voice): string | undefined => DATA.voice[npc]?.[k];
export const troubleOf = (npc: NpcId): Trouble | undefined => DATA.troubles[npc];
/** 相談された人が言う手がかり。言う人の口調で（5 つの口調の型。2026-12-04 点検：全員が同じ男っぽい口調で言っていた） */
/** 相談された人（helper）が言う手がかり。その人の行（persona の trouble、鍵は困っている人）が先 */
export const troubleHint = (t: Trouble, helper: NpcId, owner: NpcId): string => lineText(personaOne(helper, 'trouble', owner) ?? styledText(t.hint, helper));
export const PAIR_SCENES: readonly PairScene[] = DATA.pairs;
export const RANDOM_SCENES: readonly PairScene[] = DATA.random;

/** 生活棟で過ごす時間（朝・試合の後・奈落マッチの間・夜）。消灯後と競技の間は起きない */
const LIFE_PHASES = new Set(['morning', 'house', 'watch', 'night']);
/** 奈落棟で過ごす時間（朝・試合の後の午後・奈落マッチの後の夜）。奈落マッチの間と消灯後は起きない */
const PRISON_PHASES = new Set(['morning', 'house', 'night']);

export interface SceneState {
  /** その日の困りごと（部屋は実際の部屋 ID） */
  trouble?: { day: number; npc: NpcId; room: string; done?: boolean; told?: boolean };
  troubleDone: NpcId[];
  /** 主人公が正しく解決した困りごとの人（恩。core/allianceArc.ts） */
  troubleSolved?: NpcId[];
  /** その日に集まって話し込む 2 人（3 人以上の出来事は members に全員。wing はどちらの棟の出来事か） */
  staged?: { day: number; key: string; id: string; a: NpcId; b: NpcId; members?: NpcId[]; wing?: Wing; room: string; done?: boolean; told?: boolean };
  /** 済んだ出来事（`出来事:人:人`） */
  pairsDone: string[];
  /** ランダムな型の 2 人組（型 → 2 人） */
  rnd: Record<string, [NpcId, NpcId]>;
  /** 組み直した回数（同じ 2 人に戻らないように乱数を変える） */
  rndGen: Record<string, number>;
  /** 翌日のひとこと（出す日・人・言葉。出したら said）。afterMain はその日のクラウン・マッチの後だけ出す（予想の当たり外れ） */
  echo?: { day: number; npc: NpcId; t: string; said?: boolean; afterMain?: boolean }[];
  /** あとで話しかけた時の一言（PairOption.later。出したら done） */
  later?: { day: number; npc: NpcId; lines: Line[]; done?: boolean }[];
}

export function scenesOf(s: GameState): SceneState {
  const l = lifeOf(s);
  l.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} };
  const c = l.scenes;
  c.troubleDone ??= []; c.pairsDone ??= []; c.rnd ??= {}; c.rndGen ??= {};
  return c;
}

/** 生活棟の時間で、主人公も生活棟にいる時だけ */
export function sceneTime(s: GameState): boolean {
  // 初日の朝は開会式と自己紹介があるので、2 日目の朝から
  if (s.phase === 'morning' && s.day < 2) return false;
  return LIFE_PHASES.has(s.phase) && s.actors.hero.house !== 'prison';
}

/** 生活棟で暮らしている、生きている人 */
export function livingNpcs(s: GameState): NpcId[] {
  return aliveNpcs(s).filter((id) => s.actors[id].house !== 'prison');
}

/** 主人公のいる棟 */
export const heroWing = (s: GameState): Wing => (s.actors.hero.house === 'prison' ? 'prison' : 'living');

/** NPC どうしの出来事が起きる時間か：生活棟は sceneTime と同じ。奈落棟は朝・午後・夜（2026-12-01 本人：両方の棟で起きるように） */
export function pairTime(s: GameState): boolean {
  if (s.phase === 'morning' && s.day < 2) return false;
  return heroWing(s) === 'prison' ? PRISON_PHASES.has(s.phase) : LIFE_PHASES.has(s.phase);
}

/** 主人公と同じ棟で暮らしている、生きている人 */
export function wingNpcs(s: GameState): NpcId[] {
  const prison = heroWing(s) === 'prison';
  return aliveNpcs(s).filter((id) => (s.actors[id].house === 'prison') === prison);
}

/** 困りごとの部屋。own は、その人の個室（homeOf を渡す） */
export function troubleRoom(t: Trouble, home: string): string {
  return t.place === 'own' ? home : t.place;
}

/**
 * 相談ごとの無い日（2026-12-28 本人「〇〇が困っているとかもいいけど、こういうイベントのほうが楽しい」→ 毎日だったのを、初めて出る DAY2 の後は 2 日に 1 度にした。仮の決め）。
 * 空いた日は、日の範囲の中で起きる出来事（core/chanceEvents.ts）や誘い（core/callon.ts）が主役になる
 */
export const restDay = (s: Pick<GameState, 'day'>): boolean => s.day > 2 && s.day % 2 === 1;
/** その日の困りごと（まだ決まっていなければ決める。候補がいなければ undefined） */
export function todaysTrouble(s: GameState, homeOf: (npc: NpcId) => string): SceneState['trouble'] {
  const c = scenesOf(s);
  if (c.trouble?.day === s.day) { c.trouble.room = liveRoom(c.trouble.room); return c.trouble; }
  if (loneLiving(s)) return undefined;
  // ニヴェールの困りごと（姉のコーヒー）は、姉が同じ棟にいる間だけ
  const left = Object.values(s.actors).filter((a) => a?.alive).length;
  const cand = livingNpcs(s).filter((n) => DATA.troubles[n] && (DATA.troubles[n]!.minAlive ?? 0) <= left && troubleFits(s, DATA.troubles[n]!) && !c.troubleDone.includes(n) && !(n === TWINS[1] && twinGap(s)) && n !== aloneToday(s));
  if (!cand.length || restDay(s)) { c.trouble = undefined; return undefined; }
  const rng = Rng.derive(s.seed, `trouble:${s.day}`);
  const npc = rng.pick(cand.sort());
  c.trouble = { day: s.day, npc, room: liveRoom(troubleRoom(DATA.troubles[npc]!, homeOf(npc))) };
  return c.trouble;
}

/** 終盤、生活棟に残った NPC が 1 人だけ：その人が困りごとで自室にこもると、一晩中リビングに誰もいなくなるので起こさない（2026-12-24） */
const loneLiving = (s: GameState): boolean => s.day >= 8 && livingNpcs(s).length <= 1;

/** 今まさに困っている人（解決前） */
export function troubledNpc(s: GameState): NpcId | null {
  const t = scenesOf(s).trouble;
  if (!t || t.day !== s.day || t.done || loneLiving(s) || !s.actors[t.npc]?.alive || s.actors[t.npc].house === 'prison') return null;
  return t.npc;
}

/** 同じ部屋にいて、困りごとに向いている人（ヒントをくれる） */
export function troubleHelpers(s: GameState, npc: NpcId, room: string): NpcId[] {
  const t = DATA.troubles[npc];
  if (!t) return [];
  return aliveNpcs(s).filter((n) => n !== npc && s.actors[n].pos.room === room
    && t.suited.some((k) => (NPC_BY_ID[n]?.stats?.[k] ?? 0) >= SCENES.suitedAbility));
}

/**
 * 困りごとの結末：どう関わったかを記録し、友好度を動かす（2026-12-01 本人の依頼：助けたかどうかだけでなく、どう関わったか）。
 * - together：一緒に取り組んだ（時間を使う。呼ぶ側が時計を進める）
 * - asked：見かけた人に聞いた（その人と困っていた人の間にも接点ができる）
 * - declined：今は断った（減点しない。後で気にかけられる）
 * 呼ぶ側の helpers は、同じ部屋でヒントをくれた人、または相談した相手
 */
export function solveTrouble(s: GameState, npc: NpcId, how: 'together' | 'asked' | 'declined', helpers: NpcId[]): number {
  const c = scenesOf(s);
  if (c.trouble?.npc === npc) c.trouble.done = true;
  if (!c.troubleDone.includes(npc)) c.troubleDone.push(npc);
  const A = afterOf(s);
  (A.trouble ??= {})[npc] = { day: s.day, how, helper: helpers[0] };
  if (how === 'declined') return 0;
  if (!(c.troubleSolved ??= []).includes(npc)) c.troubleSolved.push(npc);
  let moved = lifeFriend(s, npc, how === 'together' ? SCENES.solved : SCENES.asked, `trouble:${npc}`);
  for (const h of helpers) {
    moved += lifeFriend(s, h, SCENES.helper, `troubleHelp:${npc}:${h}`);
    // 相談された人と困っていた人の間に、接点ができる
    if (how === 'asked') { adjustRel(s, npc, h, { like: 4, trust: 2 }); adjustRel(s, h, npc, { like: 3 }); }
  }
  return moved;
}

/** 断った困りごとを、後で気にかけられるか（断った日と翌日。1 回だけ） */
export function followable(s: GameState, npc: NpcId): boolean {
  const t = afterOf(s).trouble?.[npc];
  return !!t && t.how === 'declined' && s.day - t.day <= 1 && !!DATA.troubles[npc];
}

/** 後で気にかけた：減点の埋め合わせではなく、気にかけたこと自体が少し伝わる */
export function followTrouble(s: GameState, npc: NpcId): number {
  const A = afterOf(s);
  const t = A.trouble?.[npc];
  if (!t) return 0;
  t.how = 'followed';
  if (!(scenesOf(s).troubleSolved ??= []).includes(npc)) scenesOf(s).troubleSolved!.push(npc);
  return lifeFriend(s, npc, SCENES.followed, `troubleFollow:${npc}`);
}

/** 相談できる「見かけた人」：生活棟にいて起きている人（困っている本人以外）。向いている人を先に */
export function askCandidates(s: GameState, npc: NpcId): NpcId[] {
  const t = DATA.troubles[npc];
  if (!t) return [];
  const score = (n: NpcId) => Math.max(...t.suited.map((k) => NPC_BY_ID[n]?.stats?.[k] ?? 0));
  return livingNpcs(s).filter((n) => n !== npc).sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}

/** 困りごとが解決するまでの間の様子（断った・まだ来ていない人。その日の夜まで。解決したら消える） */
export function conditionOf(s: GameState, npc: CharId): Trouble['condition'] | null {
  const t = DATA.troubles[npc as NpcId];
  if (!t?.condition) return null;
  const c = scenesOf(s);
  if (c.trouble?.day !== s.day || c.trouble.npc !== npc) return null;
  if (s.phase === 'night' || s.phase === 'curfew') return null;
  const how = afterOf(s).trouble?.[npc as NpcId];
  if (how && how.day === s.day && (how.how === 'together' || how.how === 'asked')) return null;
  return t.condition;
}

/** 歩く速さの倍率（腰を痛めている人はゆっくり歩く） */
export const conditionSpeed = (s: GameState, npc: CharId): number => conditionOf(s, npc)?.speed ?? 1;

/** 低い席（ソファ・長椅子）に座らない */
export const avoidsLowSeat = (s: GameState, npc: CharId): boolean => !!conditionOf(s, npc)?.noLowSeat;

/**
 * 台詞の「昨日」「初日の」「三日連続」から決まる、その出来事が起きてよい最初の日。
 * （DAY1 の夜に「それ、きのうの夜にもやってたよ」「初日のネタと、きのうの転んだやつ」と話していた。2026-12-25 通し）
 * 後の日に出る文（echo・later・follow）は見ない
 */
export function earliestDay(text: string): number {
  if (/三日連続|三日、同じ|おととい|一昨日/.test(text)) return 3;
  return /昨日|きのう|昨夜|昨晩|ゆうべ|この前|初日の|一日目の/.test(text) ? 2 : 1;
}
/** 「昨日の夜、ここで」の話か（話す人が前の夜に別の棟にいたら成り立たない） */
const LAST_NIGHT = /(昨日|きのう)の夜|昨夜|昨晩|ゆうべ/;
const saidIn = (pre: Line[], options: PairOption[]): string => [...pre.map((l) => l.t), ...options.flatMap((o) => [o.label, ...o.lines.map((l) => l.t)])].join('\n');
/** その出来事の台詞が、今日の日付と前の夜の棟に合うか */
export function timeFits(s: GameState, sc: PairScene, wing: Wing): boolean {
  const { pre, options } = sceneIn(sc, wing);
  const text = saidIn(pre, options);
  return s.day >= earliestDay(text) && (!LAST_NIGHT.test(text) || !!sc.slept || sameWingLastNight(s, sceneMembers(sc)));
}
const troubleFits = (s: GameState, t: Trouble): boolean => s.day >= earliestDay([...t.pre, ...t.together.talk, ...t.ok, ...t.decline].map((l) => l.t).join('\n'));

const pairKey = (id: string, ...ids: NpcId[]) => `${id}:${[...ids].sort().join(':')}`;

/** ランダムな型の 2 人組。その大会の間は同じ。どちらかが生活棟にいなくなったら組み直す */
export function randomPairs(s: GameState): Record<string, [NpcId, NpcId]> {
  const c = scenesOf(s);
  const here = new Set(livingNpcs(s));
  const used = new Set<string>();
  for (const sc of DATA.random) {
    const cur = c.rnd[sc.id];
    if (cur && here.has(cur[0]) && here.has(cur[1]) && !used.has(cur.join(':'))) { used.add(cur.join(':')); continue; }
    if (cur) c.rndGen[sc.id] = (c.rndGen[sc.id] ?? 0) + 1;
    const ids = [...here].sort();
    if (ids.length < 2) { delete c.rnd[sc.id]; continue; }
    const rng = Rng.derive(s.seed, `pair:${sc.id}:${c.rndGen[sc.id] ?? 0}`);
    let pick: [NpcId, NpcId] | null = null;
    for (let i = 0; i < 12 && !pick; i++) {
      const [x, y] = rng.shuffle([...ids]).slice(0, 2) as [NpcId, NpcId];
      if (!used.has([x, y].join(':'))) pick = [x, y];
    }
    if (!pick) { delete c.rnd[sc.id]; continue; }
    used.add(pick.join(':'));
    c.rnd[sc.id] = pick;
  }
  return c.rnd;
}

/**
 * まだ起きていない出来事（出る人が全員、主人公と同じ棟にいるものだけ）。
 * 奈落棟では、奈落棟の版（prison）がある出来事だけ。夜だけの出来事（night）は生活棟の夜だけ。
 * 1 組 1 回は両棟で共通（どちらかで見たら、もう一方では起きない）
 */
export function pendingPairs(s: GameState): { scene: PairScene; a: NpcId; b: NpcId; members: NpcId[]; key: string }[] {
  const c = scenesOf(s);
  const wing = heroWing(s);
  const here = new Set(wingNpcs(s));
  const out: { scene: PairScene; a: NpcId; b: NpcId; members: NpcId[]; key: string }[] = [];
  const fams = new Set<string>();
  for (const sc of DATA.pairs) {
    if (wing === 'prison' && !sc.prison) continue;
    if (sc.night && (wing === 'prison' || s.phase !== 'night')) continue;
    if (sc.hero && sc.hero !== s.hero.gender) continue;
    if ((sc.minDay && s.day < sc.minDay) || (sc.maxDay && s.day > sc.maxDay)) continue;
    if (!flagsReady(s, sc) || !timeFits(s, sc, wing)) continue;
    // 陰口は続けては起きない（中 1 日あける。言われている人は needs にも書いてある）
    if (sc.gossip && s.day - Number(s.flags.gossipDay ?? -9) < 2) continue;
    // 同じ fam は大会で 1 回。版が何本か起きられる時は、データの先の版だけ
    if (sc.fam && (fams.has(sc.fam) || c.pairsDone.includes(`fam:${sc.fam}`))) continue;
    const m = sceneMembers(sc);
    if (!m.every((n) => here.has(n)) || !(sc.needs ?? []).every((n) => here.has(n))) continue;
    if (sc.minFriend !== undefined && friendOf(s, m[0]) < sc.minFriend) continue;
    const key = pairKey(sc.id, ...m);
    if (c.pairsDone.includes(key)) continue;
    if (sc.fam) fams.add(sc.fam);
    out.push({ scene: sc, a: m[0], b: m[1], members: m, key });
  }
  // 誰でも起きる型（プリンの取り合いなど）は、生活棟の部屋に合わせた台本なので生活棟だけ
  if (wing === 'prison') return out;
  const rnd = randomPairs(s);
  for (const sc of DATA.random) {
    const p = rnd[sc.id];
    if (!p) continue;
    const key = pairKey(sc.id, p[0], p[1]);
    if (!c.pairsDone.includes(key)) out.push({ scene: sc, a: p[0], b: p[1], members: p, key });
  }
  return out;
}

/** 印（s.flags）の条件：needFlag は前の日までに付いた印（日の数）、noFlag はどれも無い、heroFree は主人公に恋人がいない */
function flagsReady(s: GameState, sc: PairScene): boolean {
  if (sc.needFlag) {
    const v = s.flags[sc.needFlag];
    if (typeof v !== 'number' || v >= s.day) return false;
  }
  if (sc.noFlag?.some((f) => s.flags[f] !== undefined)) return false;
  if (sc.heroFree && loverOf(s)) return false;
  if (sc.womanBy && !wingNpcs(s).some((id) => id !== sc.a && id !== sc.b && NPC_BY_ID[id].gender === 'f')) return false;
  if (sc.slept?.some((id) => !sleptLiving(s, id))) return false;
  if (sc.canDate && !canDate(s, sc.a!, sc.b!)) return false;
  return true;
}

/** 今日の揉め事・良い出来事（core/drama.ts）で、これから出番のある人。同じ2人が同じ部屋で「教えている」と「話し込んでいる」の2つを同時に抱えない */
const dramaCast = (s: GameState): NpcId[] => [s.drama?.today, s.drama?.extra].flatMap((x) => (x && x.day === s.day && !x.done ? x.cast ?? [] : []));

/** その日に集まって話し込む 2 人（困っている人は選ばない） */
export function todaysPair(s: GameState): SceneState['staged'] {
  const c = scenesOf(s);
  const wing = heroWing(s);
  // まだ始まっていない話し込みの顔ぶれに、その後「一人にしてくれ」と言った人がいたら選び直す
  const lone = aloneToday(s);
  if (lone && c.staged?.day === s.day && !c.staged.done && (c.staged.members ?? [c.staged.a, c.staged.b]).includes(lone)) c.staged = undefined;
  // 1 日 1 つ。済んでいればその日はもう起きない。まだで、主人公が別の棟へ移った（クラウン・マッチの後）なら選び直す
  if (c.staged?.day === s.day && (c.staged.done || (c.staged.wing ?? 'living') === wing)) { c.staged.room = liveRoom(c.staged.room); return c.staged; }
  const busy = new Set<CharId | null>([troubledNpc(s), aloneToday(s), ...dramaCast(s)]);
  // 競技の出来事（NPC 同士の約束破り・救いの鍵・協力）があれば、その 2 人が話し込む（core/aftermath.ts）。台本は実際の応じ方から作る
  const h = wing === 'living' ? afterPairCandidate(s) : null;
  if (h && !busy.has(h.a) && !busy.has(h.b)) {
    const rng = Rng.derive(s.seed, `stageAfter:${s.day}`);
    c.staged = { day: s.day, key: `after:${h.id}`, id: `after:${h.id}`, a: h.a as NpcId, b: h.b as NpcId, wing, room: rng.pick(['dining', 'talk_room', 'game_room']) };
    return c.staged;
  }
  // 今日の揉め事・良い出来事が済んだ後でも、同じ2人をもう一度並べない（レックスがロザリーに詰め寄る場面の直後に、同じ2人の同じやり取りが始まった。12-25 の通し）
  const been = s.drama?.beenDay === s.day ? s.drama.been ?? [] : [];
  const list = pendingPairs(s).filter((p) => !p.members.some((n) => busy.has(n)) && !been.some((c) => p.members.filter((n) => c.includes(n)).length > 1));
  if (!list.length) { c.staged = undefined; return undefined; }
  const rng = Rng.derive(s.seed, `stage:${s.day}:${wing}`);
  // 夜だけの出来事は、夜になってから選ぶ（昼に選ばれて夜まで待たせない）。夜にまだ選んでいなければ夜の出来事を先に
  const night = list.filter((p) => p.scene.night);
  const pool = night.length ? night : list;
  // 重み（w）のある出来事が混ざる時だけ重みで選ぶ（無ければ今までどおり）
  const p = pool.some((x) => x.scene.w) ? weighted(rng, pool, (x) => x.scene.w ?? 1) : rng.pick(pool);
  c.staged = { day: s.day, key: p.key, id: p.scene.id, a: p.a, b: p.b, ...(p.members.length > 2 ? { members: p.members } : {}), wing, room: liveRoom(rng.pick(sceneIn(p.scene, wing).rooms)) };
  return c.staged;
}

function weighted<T>(rng: Rng, xs: T[], w: (x: T) => number): T {
  let r = rng.next() * xs.reduce((a, x) => a + w(x), 0);
  for (const x of xs) { r -= w(x); if (r <= 0) return x; }
  return xs[xs.length - 1];
}

export function sceneById(id: string): PairScene | undefined {
  return DATA.pairs.find((x) => x.id === id) ?? DATA.random.find((x) => x.id === id);
}

/** ランダムな型の台詞：@argue などを人ごとの台詞に、話し手 a・b を実際の人に置き換える */
export function castLines(lines: Line[], a: NpcId, b: NpcId): Line[] {
  return lines.map((l) => {
    const who = l.s === 'a' ? a : l.s === 'b' ? b : l.s;
    let t = l.t;
    const m = /^@(argue|thanks|agree|laugh)$/.exec(t);
    if (m) t = DATA.voice[who as NpcId]?.[m[1] as keyof Voice] ?? '……。';
    t = lineText(t).replace(/\{short:a\}/g, `{short:${a}}`).replace(/\{short:b\}/g, `{short:${b}}`);
    return { ...l, s: who, t };
  });
}

/** 口を挟んだ結果を残し、その出来事を済ませる */
export function finishPair(s: GameState, staged: NonNullable<SceneState['staged']>, opt: PairOption | null): number {
  const c = scenesOf(s);
  staged.done = true;
  if (!c.pairsDone.includes(staged.key)) c.pairsDone.push(staged.key);
  const fam = sceneById(staged.id)?.fam;
  if (fam && !c.pairsDone.includes(`fam:${fam}`)) c.pairsDone.push(`fam:${fam}`);
  if (!opt) return 0;
  let moved = 0;
  if (opt.friend) {
    for (const [n, v] of Object.entries(opt.friend) as [NpcId, number][]) if (v) moved += lifeFriend(s, n, v, `pair:${staged.key}:${n}`);
    return moved;
  }
  if (opt.fa) moved += lifeFriend(s, staged.a, opt.fa, `pair:${staged.key}:a`);
  if (opt.fb) moved += lifeFriend(s, staged.b, opt.fb, `pair:${staged.key}:b`);
  if (opt.respect) { addRespect(s, staged.a, opt.respect, `pairR:${staged.key}:a`); addRespect(s, staged.b, opt.respect, `pairR:${staged.key}:b`); }
  return moved;
}

// ---------------- 選ぶ以外の要素（持ち物・相手との関係・分かったこと・2 人の仲・時間・翌日のひとこと） ----------------

/** 翌日のひとことを出せる近さ（マス） */
export const ECHO_NEAR = 4;

/** いま選べる選択肢（元の並びの番号つき）。持ち物の選択肢は持っている時だけ、関係の選択肢は仲がいい時だけ出る */
export function visibleOptions(s: GameState, options: PairOption[]): { opt: PairOption; index: number }[] {
  const bag = lifeOf(s).bag;
  return options.map((opt, index) => ({ opt, index })).filter(({ opt }) => {
    if (opt.need && !bag.some((b) => b.id === opt.need)) return false;
    if (opt.close && friendOf(s, opt.close.npc) < opt.close.min) return false;
    if (opt.hero && opt.hero !== s.hero.gender) return false;
    return true;
  });
}

export interface PairExtras {
  /** 使った持ち物 */
  used?: ItemId;
  /** 新しく覚えた好み */
  learned: { npc: NpcId; item: ItemId; taste: Taste }[];
  /** 進んだ時間（分。時計は呼ぶ側が進める） */
  min: number;
  /** 翌日のひとことを残した */
  echo: boolean;
}

/**
 * 友好度のほかに残るもの。finishPair の後に呼ぶ。
 * - 持ち物を 1 つ使う／見えた好みを覚える／2 人の仲が動く／翌日のひとことを残す。時間は量だけ返す
 */
export function applyPairExtras(s: GameState, staged: NonNullable<SceneState['staged']>, scene: Pick<PairScene, 'learn' | 'predictEcho'> | undefined, opt: PairOption | null): PairExtras {
  const out: PairExtras = { learned: [], min: 0, echo: false };
  const l = lifeOf(s);
  const learn = [...(scene?.learn ?? []), ...(opt?.learn ?? [])];
  for (const [npc, item] of learn) {
    const taste = tasteOf(npc, item);
    if (l.known[npc]?.[item] === taste) continue;
    learnTaste(s, npc, item, taste);
    out.learned.push({ npc, item, taste });
  }
  if (!opt) return out;
  if (opt.need) {
    const i = l.bag.findIndex((b) => b.id === opt.need);
    if (i >= 0) { l.bag.splice(i, 1); out.used = opt.need; }
  }
  if (opt.bond && !staged.members) {
    adjustRel(s, staged.a, staged.b, { like: opt.bond });
    adjustRel(s, staged.b, staged.a, { like: opt.bond });
  }
  if (opt.min) out.min = opt.min;
  if (opt.echo) {
    const c = scenesOf(s);
    (c.echo ??= []).push({ day: s.day + 1, npc: opt.echo.s, t: opt.echo.t });
    out.echo = true;
  }
  if (opt.later) (scenesOf(s).later ??= []).push({ day: s.day, npc: opt.later.s, lines: opt.later.lines });
  for (const f of opt.flag ? ([] as string[]).concat(opt.flag) : []) if (s.flags[f] === undefined) s.flags[f] = s.day;
  for (const [n, v] of Object.entries(opt.trust ?? {})) if (s.actors[n as NpcId]) adjustRel(s, n as NpcId, 'hero', { trust: v });
  if (opt.against) for (const n of aliveNpcs(s)) if (n !== opt.against) adjustRel(s, n, opt.against, { like: -6, hostility: 6 });
  // NPC どうしの恋人は、表の付き合い（core/dating.ts）にも載せる。ランス・セリーヌの言い寄りや、二股の鉢合わせと食い違わないように
  if (opt.npcSplit) {
    const p = npcPartnerOf(s, staged.a);
    if (p) endDating(s, staged.a, p);
    splitNpcLovers(s, staged.a);
  }
  if (opt.npcLovers && !npcPartnerOf(s, staged.a) && canDate(s, staged.a, staged.b)) {
    setNpcLovers(s, staged.a, staged.b);
    startDating(s, staged.a, staged.b);
  }
  if (opt.lover) formLoverAccepted(s, staged.a);
  if (opt.predict && scene?.predictEcho) {
    // 次のクラウン・マッチ：今日の試合が済んでいれば明日、まだなら今日
    const next = s.today.mainRanking?.length ? s.day + 1 : s.day;
    const id = s.lineup?.main[next - 1];
    const kind = id ? PREDICT_KINDS[id] : undefined;
    if (kind) {
      const e = scene.predictEcho;
      (scenesOf(s).echo ??= []).push({ day: next, npc: e.s, t: kind === opt.predict ? e.hit : e.miss, afterMain: true });
      s.flags[`predict:${next}`] = `${opt.predict}:${kind === opt.predict ? 1 : 0}`;
    }
  }
  return out;
}

/** あとで話しかけた時の一言が、その人に残っているか（その日と翌日まで。同じ棟の自由時間だけ） */
export function laterFor(s: GameState, npc: NpcId): NonNullable<SceneState['later']>[number] | undefined {
  const c = scenesOf(s);
  if (!c.later?.length) return undefined;
  c.later = c.later.filter((x) => !x.done && s.day - x.day <= 1);
  if (!pairTime(s)) return undefined;
  const a = s.actors[npc];
  if (!a?.alive || (a.house === 'prison') !== (heroWing(s) === 'prison')) return undefined;
  return c.later.find((x) => x.npc === npc);
}

/**
 * 翌日のひとこと：きょう出す分のうち、主人公と同じ部屋で近くにいる人のもの。済んだ日の分は捨てる。
 * 出来事と同じく、同じ棟で過ごす時間だけ（合流の時間・競技の間・消灯後は出さない）
 */
export function dueEcho(s: GameState, near: (npc: NpcId) => boolean): { npc: NpcId; t: string } | null {
  const c = scenesOf(s);
  if (!c.echo?.length) return null;
  c.echo = c.echo.filter((e) => e.day >= s.day && !e.said);
  if (!pairTime(s)) return null;
  const prison = heroWing(s) === 'prison';
  for (const e of c.echo) {
    if (e.day !== s.day || (e.afterMain && !s.today.mainRanking?.length)) continue;
    const a = s.actors[e.npc];
    if (!a?.alive || (a.house === 'prison') !== prison || a.pos.room !== s.actors.hero.pos.room || !near(e.npc)) continue;
    e.said = true;
    return { npc: e.npc, t: e.t };
  }
  return null;
}

// ---------------- 合流の時間（クラウン・マッチの集合の後） ----------------

/** 人数が減った後半とみなす残り人数（主人公を含む） */
export const MERGE_LATE = 6;

/**
 * 合流の時間があるか：生活棟と奈落棟の両方に人がいる時（決勝の日は除く。呼ぶ側で判断）。
 * 主人公が生活棟なら奈落棟の人、奈落棟なら生活棟の人が、話しかけに来る相手の候補
 */
export function mergeOthers(s: GameState): NpcId[] {
  const heroPrison = s.actors.hero.house === 'prison';
  return aliveNpcs(s).filter((n) => (s.actors[n].house === 'prison') !== heroPrison);
}

/** 合流の時間に話しかけに来る人と、その一言（頼みごとのある人、なければ仲のいい人。友好度 30 未満は来ない） */
export function mergeGreeter(s: GameState, friendOf: (n: NpcId) => number, requested: (n: NpcId) => boolean): { npc: NpcId; text: string } | null {
  const heroPrison = s.actors.hero.house === 'prison';
  const late = aliveNpcs(s).length + 1 <= MERGE_LATE;
  const textOf = (n: NpcId) => { const m = DATA.merge[n]!; return late ? m.late : heroPrison ? m.visit : m.merge; };
  // 前の日と同じ一言は言わない（「ここまで残ったか」を2日続けて言っていた。12-25 通し）
  const others = mergeOthers(s).filter((n) => DATA.merge[n] && friendOf(n) >= 30 && s.day >= earliestDay(textOf(n)) && !s.flags[mergeSaidKey(n, textOf(n))]);
  if (!others.length) return null;
  const npc = [...others].sort((a, b) => Number(requested(b)) - Number(requested(a)) || friendOf(b) - friendOf(a) || a.localeCompare(b))[0];
  return { npc, text: textOf(npc) };
}

/** 合流の時間の一言を言った印 */
export function mergeSaidKey(npc: NpcId, text: string): string {
  const m = DATA.merge[npc];
  return `mergeSaid:${npc}:${text === m?.late ? 'late' : text === m?.visit ? 'visit' : 'merge'}`;
}
