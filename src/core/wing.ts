/**
 * 奈落棟の団結と、生活棟への対抗心（2026-12-02 本人の依頼。docs/wing_rivalry.md）。
 *
 * - 団結（unity 0〜100）：その夜、奈落棟にいる人どうしの結びつき。奈落棟の出来事で上がる。
 * - 対抗心（rivalry 0〜100）：奈落棟の NPC 一人ずつが、生活棟にいる人へ向ける気持ち。負けず嫌い・誇りの高い人ほど強い。
 * - どちらも画面には出さない（本人の決定 12-02）。台詞と、翌日のクラウン・マッチでの動き方でにじませる。
 * - 効くのは翌日のクラウン・マッチ（集合・ルール・作戦・競技）の間だけ。競技の中で見える「関係」を一時的に足し引きする（記録の値は変えない）。
 *   奈落棟の仲間とは組みやすく、生活棟の人とは組みにくく・狙いやすくなる。
 * - 棟をまたいで効かなくなる条件：主人公との友好度 70 以上・真同盟、同盟・約束の相手、NPC どうしで仲が深い、大会前からの仲の良い知り合い（ties）。
 * - 主人公への補正はない：主人公も同じ式で扱う（主人公が生活棟なら、奈落棟の人から見て「向こうの人」）。
 */
import data from '../data/wing.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { friendOf, isTrueAlly } from './friendship';
import { adjustRel, aliveNpcs, allied, pledged, rel } from './state';
import type { GameState, Relation } from './types';

export type WingWhen = 'house' | 'night' | 'morning';
export type Line = { s: string; t: string; e?: string };
export interface WingOption {
  label: string;
  unity?: number;
  rivalry?: number;
  /** a・b への友好度（主人公との） */
  fa?: number;
  fb?: number;
  /** その場の全員への友好度 */
  friendAll?: number;
  /** a からの尊敬 */
  respectA?: number;
  /** 時計が進む（分） */
  min?: number;
  lines: Line[];
}
export interface WingScene { id: string; when: WingWhen; pre: Line[]; q: string; options: WingOption[]; auto: number }
export interface OldTie { a: NpcId; b: NpcId; kind: 'friend' | 'bad' | 'admire'; on: boolean; like: [number, number]; trust: [number, number]; wary?: [number, number]; note: string }

/** 2 人が同じ同盟の仲間か（core/bonds.ts sameAlliance と同じ。読み込みの輪を作らないよう、ここで読む） */
function sameAlliance(s: GameState, a: CharId, b: CharId): boolean {
  return (s.alliances ?? []).some((x) => x.endedDay === undefined && x.members.includes(a) && x.members.includes(b));
}

export const DATA = data as unknown as { ties: OldTie[]; voice: Partial<Record<NpcId, { rally: string; grumble: string }>>; scenes: WingScene[]; quiet: string };
export const WING_SCENES: readonly WingScene[] = DATA.scenes;
/** 効いている大会前からの知り合い */
export const OLD_TIES: readonly OldTie[] = DATA.ties.filter((x) => x.on);

/** 調整値（仮） */
export const WING = {
  /** 奈落棟で 1 夜を過ごした時の団結の始まり */
  unityStart: 25,
  /** 前の夜も奈落棟だった人が多いほど、団結が持ち越される割合 */
  unityCarry: 0.5,
  /** 対抗心の始まり = base + 野心・誇りから。情の深い人は少し弱い */
  rivalry: { base: 12, ambition: 0.25, pride: 0.2, warmth: -0.1, carry: 0.6 },
  /** 競技の中で見える関係への足し引き（団結・対抗心 1 あたり） */
  mate: { like: 0.25, trust: 0.2 },
  rival: { like: -0.3, hostility: 0.35, wary: 0.15 },
  /** 主人公との友好度がこの値で対抗心が消える（40 以下はそのまま、間はなめらかに） */
  heroFriendOff: 70,
  heroFriendFrom: 40,
  /** 同盟・約束の相手には、対抗心がこの割合だけ残る */
  allyKeep: 0.3,
  /** 1 つの時間帯に起きる出来事の数 */
  perSlot: 1,
  /**
   * 団結の始まりは、その夜に奈落棟へ入った顔ぶれの相性で変わる（2026-12-04 本人「相性が良ければ DAY2 のクラウン・マッチ前から団結が始まる」）。
   * 相性 = 2 人ずつの仲（好意・信頼・敵意・警戒。主人公との間は友好度）の平均。基準より上なら団結が高く始まる。
   */
  compat: { base: 16, k: 0.6, lo: -12, hi: 18, warmth: 0.1, lone: 3, loneAt: 90, min: 8, max: 55 },
  /** 朝の「そろい札」で奈落組がそろえた「いちばん手ごわい人」への、競技の中の敵意・警戒の上乗せ（対抗心が効く相手だけ） */
  target: { hostility: 8, wary: 6 },
} as const;

export interface WingState {
  /** 棟分けをした日（その夜を奈落棟で過ごす） */
  day: number;
  /** その夜に奈落棟へ入った人 */
  members: CharId[];
  unity: number;
  rivalry: Partial<Record<NpcId, number>>;
  /** 済んだ時間帯（`日:時間帯`） */
  slots: string[];
  /** 主人公が見た出来事（同じ出来事は 2 度見せない） */
  seen: string[];
  /** 起きた出来事の記録（`日:出来事:選んだ番号:主人公がいたか`） */
  log: string[];
  /** 棟分けの時の顔ぶれの相性（2 人ずつの仲の平均。古いセーブには無い） */
  compat?: number;
  /** 翌朝の「そろい札」の結果（core/wingMorning.ts。古いセーブには無い） */
  soroe?: import('./wingMorning').SoroeResult;
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const pct = (v: number | undefined) => (v ?? 50);

export function baseRivalry(id: NpcId): number {
  const p = NPC_BY_ID[id]?.personality;
  if (!p) return WING.rivalry.base;
  const r = WING.rivalry;
  return clamp(r.base + pct(p.ambition) * r.ambition + pct(p.pride) * r.pride + pct(p.warmth) * r.warmth);
}

/**
 * 棟分けの直後（core/tournament.ts applyMainResult）に呼ぶ。奈落棟に入った人で、その夜の団結と対抗心を作り直す。
 * 前の夜も奈落棟だった人の対抗心は、少し持ち越す。
 */
export function startWingNight(s: GameState): WingState {
  const prev = s.wing;
  const members = (Object.keys(s.actors) as CharId[]).filter((id) => s.actors[id].alive && s.actors[id].house === 'prison');
  const stayed = prev ? members.filter((m) => prev.members.includes(m)).length : 0;
  const compat = groupCompat(s, members);
  const unity = clamp(compatUnity(compat, members) + (prev && members.length ? prev.unity * WING.unityCarry * (stayed / members.length) : 0));
  const rivalry: Partial<Record<NpcId, number>> = {};
  for (const id of members) {
    if (id === 'hero') continue;
    const carry = prev?.members.includes(id) ? (prev.rivalry[id as NpcId] ?? 0) * WING.rivalry.carry : 0;
    rivalry[id as NpcId] = Math.round(clamp(Math.max(baseRivalry(id as NpcId), carry)));
  }
  s.wing = { day: s.day, members, unity: Math.round(unity), rivalry, slots: [], seen: prev?.seen ?? [], log: prev?.log ?? [], compat: Math.round(compat) };
  return s.wing;
}

/**
 * a から見た b との仲（0〜100 くらい。友好度と同じ目盛り）。主人公との間は友好度、NPC どうしは関係の値から。
 * 友好度の式（core/friendship.ts friendFromRel）から人柄の分を除いたもの。
 */
export function affOf(s: GameState, a: CharId, b: CharId): number {
  if (a === b) return 100;
  if (a === 'hero') return friendOf(s, b);
  if (b === 'hero') return friendOf(s, a);
  const r = rel(s, a, b);
  return 15 + r.like * 0.45 + (r.trust - 40) * 0.35 - r.hostility * 0.4 - (r.wary - 30) * 0.15;
}

/** 顔ぶれの相性：2 人ずつの仲（両方向の平均）の平均。2 人未満なら基準の値 */
export function groupCompat(s: GameState, members: readonly CharId[]): number {
  let sum = 0, n = 0;
  for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
    sum += (affOf(s, members[i], members[j]) + affOf(s, members[j], members[i])) / 2;
    n++;
  }
  return n ? sum / n : WING.compat.base;
}

/** 相性から団結の始まり。情の深い人が多いと少し高く、一匹狼（自立志向 80 以上）がいると少し低い */
export function compatUnity(compat: number, members: readonly CharId[]): number {
  const c = WING.compat;
  const npcs = members.filter((m) => m !== 'hero') as NpcId[];
  const warm = npcs.length ? npcs.reduce((t, n) => t + pct(NPC_BY_ID[n]?.personality.warmth), 0) / npcs.length : 50;
  const lone = npcs.filter((n) => pct(NPC_BY_ID[n]?.personality.independence) >= c.loneAt).length;
  const v = WING.unityStart + clamp((compat - c.base) * c.k, c.lo, c.hi) + (warm - 50) * c.warmth - lone * c.lone;
  return clamp(Math.round(v), c.min, c.max);
}

/** その人の対抗心（救いの鍵で後から奈落棟へ入った人は、始まりの値） */
export function rivalryOf(s: GameState, n: NpcId): number {
  const w = s.wing;
  if (!w) return 0;
  return w.rivalry[n] ?? baseRivalry(n);
}

/** いまの棟の状態（その夜の分。まだ棟分けをしていなければ無し） */
export function wingOf(s: GameState): WingState | undefined {
  return s.wing;
}

/** 翌日のクラウン・マッチの間か（棟の気持ちが競技に効く時） */
export function wingActive(s: GameState): boolean {
  const w = s.wing;
  if (!w || s.day !== w.day + 1) return false;
  if (!['gather', 'rules', 'strategy', 'main'].includes(s.phase)) return false;
  return !s.match || s.match.kind === 'main';
}

const inPrison = (s: GameState, id: CharId) => s.actors[id]?.alive && s.actors[id].house === 'prison';

/** 大会前からの知り合い（a→b の向き。無ければ undefined） */
export function oldTie(a: CharId, b: CharId): { tie: OldTie; dir: 0 | 1 } | undefined {
  for (const tie of OLD_TIES) {
    if (tie.a === a && tie.b === b) return { tie, dir: 0 };
    if (tie.a === b && tie.b === a) return { tie, dir: 1 };
  }
  return undefined;
}

/**
 * a（奈落棟の NPC）の b（生活棟の人）への対抗心のうち、どれだけ効くか（0〜1）。
 * 仲の良さが勝てば、棟をまたいでも協力する（本人の依頼 12-02）。
 */
export function rivalryKeep(s: GameState, a: CharId, b: CharId): number {
  let k = 1;
  if (b === 'hero' || a === 'hero') {
    const npc = a === 'hero' ? b : a;
    if (isTrueAlly(s, npc)) return 0;
    const f = friendOf(s, npc);
    k = Math.min(k, clamp((WING.heroFriendOff - f) / (WING.heroFriendOff - WING.heroFriendFrom), 0, 1));
  } else {
    const t = oldTie(a, b);
    if (t && t.tie.kind !== 'bad' && t.tie.like[t.dir] > 0) return 0;
    if (t?.tie.kind === 'bad') k = 1.2;
    // NPC どうしで仲が深い（好意と信頼の平均が 70 で消える、40 以下はそのまま）
    const r = rel(s, a, b);
    k = Math.min(k, clamp((70 - (r.like + r.trust) / 2) / 30, 0, 1.2));
  }
  if (allied(s, a, b) || pledged(s, a, b) || sameAlliance(s, a, b)) k = Math.min(k, WING.allyKeep);
  return k;
}

/** a から見た b への、棟の気持ちの足し引き（関係の値の差分）。効かない時は null */
export function wingDelta(s: GameState, a: CharId, b: CharId): Partial<Relation> | null {
  if (a === b || !wingActive(s)) return null;
  const w = s.wing!;
  const ap = inPrison(s, a);
  const bp = inPrison(s, b);
  if (ap && bp) {
    const u = w.unity;
    return { like: u * WING.mate.like, trust: u * WING.mate.trust };
  }
  if (ap && !bp && a !== 'hero' && s.actors[b]?.alive) {
    const keep = rivalryKeep(s, a, b);
    const r = rivalryOf(s, a as NpcId) * keep;
    if (r <= 0) return null;
    // 朝の「そろい札」で、奈落組みんながいちばん手ごわいとそろえた相手（core/wingMorning.ts）
    const tg = w.soroe && w.soroe.day === s.day && w.soroe.target === b && w.soroe.members.includes(a) ? Math.min(1, keep) : 0;
    return { like: r * WING.rival.like, hostility: r * WING.rival.hostility + tg * WING.target.hostility, wary: r * WING.rival.wary + tg * WING.target.wary };
  }
  return null;
}

/**
 * 競技の中で使う「信頼」（棟の気持ちの分を含む）。奈落棟の仲間は上がり、対抗心を向ける相手は敵意の分だけ下がる。
 * クラウン・クエストの CPU の信頼の初期値に使う（core/day1proto.ts mainOpts。2026-12-04 まではいまの関係の値だけで、団結が効いていなかった）
 */
export function matchTrust(s: GameState, a: CharId, b: CharId): number {
  const r = rel(s, a, b);
  const d = wingDelta(s, a, b);
  if (!d) return r.trust;
  return clamp(r.trust + (d.trust ?? 0) - (d.hostility ?? 0) * 0.4);
}

/**
 * 競技の中で見える a→b の関係（記録の値に、棟の気持ちを一時的に足したもの）。
 * 効かない時は記録の値そのもの（書き換えない約束で読むだけに使う）。
 */
export function matchRel(s: GameState, a: CharId, b: CharId): Relation {
  const r = rel(s, a, b);
  const d = wingDelta(s, a, b);
  if (!d) return r;
  return {
    ...r,
    like: Math.max(-100, Math.min(100, r.like + (d.like ?? 0))),
    trust: clamp(r.trust + (d.trust ?? 0)),
    wary: clamp(r.wary + (d.wary ?? 0)),
    hostility: clamp(r.hostility + (d.hostility ?? 0)),
  };
}

// ---------------- 大会前からの知り合い ----------------

/** 新しい大会の始めと、古いセーブの読み込みで 1 度だけ。知り合いの好意・信頼を入れる */
export function applyOldTies(s: GameState): void {
  for (const tie of OLD_TIES) {
    const key = `oldTie:${tie.a}:${tie.b}`;
    if (s.flags[key] || !s.actors[tie.a] || !s.actors[tie.b]) continue;
    s.flags[key] = true;
    adjustRel(s, tie.a, tie.b, { like: tie.like[0], trust: tie.trust[0], wary: tie.wary?.[0] });
    adjustRel(s, tie.b, tie.a, { like: tie.like[1], trust: tie.trust[1], wary: tie.wary?.[1] });
  }
}

// ---------------- 奈落棟の出来事 ----------------

/** いまの時間帯（奈落棟の出来事が起きる時）。棟分けの日の午後・夜、翌朝 */
export function wingSlot(s: GameState): WingWhen | null {
  const w = s.wing;
  if (!w) return null;
  if (s.day === w.day && (s.phase === 'house' || s.phase === 'night')) return s.phase;
  if (s.day === w.day + 1 && s.phase === 'morning') return 'morning';
  return null;
}

/** 奈落棟にいる NPC（その場にいる人） */
export const prisonNpcs = (s: GameState): NpcId[] => aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');

/**
 * 合流の時間・翌日のクラウン・マッチの集合で、奈落棟の人が生活棟の人を見かけた時の一言（頭の上）。
 * 対抗心が強く、相手との間で効いている時だけ。1 日 1 人 1 回
 */
export function rivalBubble(s: GameState, npc: NpcId, seen: CharId): string | null {
  const w = s.wing;
  if (!w || s.day !== w.day + 1 || !inPrison(s, npc) || inPrison(s, seen)) return null;
  const key = `wingBubble:${s.day}:${npc}`;
  if (s.flags[key]) return null;
  const r = rivalryOf(s, npc) * rivalryKeep(s, npc, seen);
  if (r < 45) return null;
  // 会場で本人を前にして「今ごろベッドで寝てんだろうな」「こんな冷たい床で寝るとか」とは言わない（12-25 通し）
  const line = DATA.voice[npc]?.grumble;
  if (!line || /今ごろ|こんな冷たい|このベッド|寝台で/.test(line)) return null;
  s.flags[key] = true;
  return line;
}
/** 夜にだけ合う「生活棟への一言」か（寝ている・風呂・食後の酒）。昼の出来事では使わない */
export const nightGrumble = (npc: NpcId): boolean => /ベッドで寝て|寝台で、|お風呂|食後/.test(DATA.voice[npc]?.grumble ?? '');

/** 人ごとの一言（台本づくり用） */
export const wingVoice = (npc: NpcId) => DATA.voice[npc];
