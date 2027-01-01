/**
 * 表の付き合い・二股の鉢合わせ・一途（2026-12-09 本人「1.2 どちらもOK」、design_1209/追加5人の出来事案_1209.md）。
 *
 * - 「表の付き合い」は恋人（core/lover.ts、友好度 100 で本気）とは別の軽い段。付き合える人は決まっていて（ランス 40〜・セリーヌ 50〜）、
 *   同時に 3 人まで（主人公を含む）。主人公から見ても NPC から見ても、二股・三股ができる。
 * - 二股は、相手どうしが同じ棟にいると日ごとにばれることがある（鉢合わせ）。ばれた相手どうしは険悪になり（敵意＝競技で狙う）、
 *   主人公が当事者なら、相手が問い詰めに来る（会話イベント spec_clash / spec_clashHero、core/talkEvents.ts）。
 * - NPC どうしの付き合いは 1 大会 2 組まで。ランスが言い寄れば、セリーヌは普通に付き合う（互いに本気ではない）。
 * - 一途：主人公の恋人になった人（本気の夜）、または NPC どうしで本気になった人。一途になると、ほかの表の相手とは別れる。
 * 結果は固定しない：付き合うか・ばれるかは見込みで決まる（Rng.derive）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { friendOf } from './friendship';
import { acceptedRival, heroLovers, isLover, MARRIED } from './lover';
import { Rng } from './rng';
import { addInfo, adjustRel, aliveNpcs, learn, rel, shortName, transfer } from './state';
import { ROMANCE } from './washEvents';
import { NO_NPC_DATING } from './romance';
import type { GameState } from './types';

export const DATING = {
  /** 表の付き合いができる人と、主人公との友好度の条件 */
  need: { npc_18_lance: 40, npc_19_celine: 50 } as Partial<Record<NpcId, number>>,
  /** 同時に付き合える人数（主人公を含む） */
  max: 3,
  /** NPC どうしの付き合いの組数（1 大会） */
  npcPairsMax: 2,
  /** NPC が NPC と付き合い始める、相手からの好意の下限と、日ごとの見込み */
  npcLike: 15,
  npcChance: 0.3,
  /** ランスが言い寄った時に、セリーヌが付き合う見込み（本人「普通に付き合う」） */
  lanceCeline: 0.8,
  /** 二股がばれる見込み（相手どうしが同じ棟にいる日ごと） */
  caughtChance: 0.3,
  /** ばれた相手どうしの敵意（競技で狙う）・二股をした人への好意の下がり */
  jealousHostility: 18,
  jealousLike: -8,
  /** NPC どうしで一途になる、互いの好意 */
  devoteLike: 70,
} as const;

export interface DatingPair { a: CharId; b: CharId; day: number; ended?: number }
export interface DatingState {
  pairs: DatingPair[];
  /** 一途になった NPC と、その相手（主人公の恋人は lover.ts が持つ） */
  devoted: Partial<Record<NpcId, CharId>>;
  /** ばれた二股（`${二股の人}:${相手1}:${相手2}`） */
  caught: string[];
  /** 主人公が問い詰められる番（会話イベントで流す） */
  clash: { day: number; by: NpcId; target: CharId; cheater: CharId; done?: boolean }[];
  /** 日ごとの処理を済ませた日 */
  last?: number;
  /** 主人公が表の付き合いを断った日（その人ごと） */
  declined: Partial<Record<NpcId, number>>;
}

export function datingStore(s: GameState): DatingState {
  return (s.dating ??= { pairs: [], devoted: {}, caught: [], clash: [], declined: {} });
}

export const DATERS = Object.keys(DATING.need) as NpcId[];
export const isDater = (id: CharId): boolean => DATERS.includes(id as NpcId);

const live = (s: GameState, id: CharId) => (id === 'hero' ? s.actors.hero.alive : !!s.actors[id]?.alive);
const gender = (s: GameState, id: CharId): 'm' | 'f' | undefined => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId]?.gender);
const sameWing = (s: GameState, a: CharId, b: CharId) => (s.actors[a]?.house === 'prison') === (s.actors[b]?.house === 'prison');

/** 今、表で付き合っている相手 */
export function partnersOf(s: GameState, id: CharId): CharId[] {
  const d = s.dating;
  if (!d) return [];
  return d.pairs.filter((p) => p.ended === undefined && (p.a === id || p.b === id)).map((p) => (p.a === id ? p.b : p.a)).filter((x) => live(s, x));
}
export const isDating = (s: GameState, a: CharId, b: CharId): boolean => partnersOf(s, a).includes(b);

/** 一途か（主人公の恋人、または NPC どうしで本気になった人） */
export function isDevoted(s: GameState, npc: NpcId): boolean {
  return isLover(s, npc) || !!s.dating?.devoted[npc];
}

/** 付き合いの相手になれる人（異性・色恋あり・既婚でない・ほかの人に一途でない）。主人公は、ほかに恋人がいても付き合える（二股） */
export function canDate(s: GameState, a: CharId, b: CharId): boolean {
  if (a === b || !live(s, a) || !live(s, b)) return false;
  const ga = gender(s, a), gb = gender(s, b);
  if (!ga || !gb || ga === gb) return false;
  for (const x of [a, b]) {
    if (x === 'hero') continue;
    if (MARRIED.has(x) || (ROMANCE[x] ?? 0) < 1) return false;
    // ユリアは NPC とは付き合わない（2026-12-16 本人の裏の設定。core/romance.ts）
    if (NO_NPC_DATING.has(x) && a !== 'hero' && b !== 'hero') return false;
    if (isDevoted(s, x as NpcId)) return false;
    // 付き合いを何人とも持てるのはランス・セリーヌだけ。ほかの人は 1 人まで
    const cap = isDater(x) ? DATING.max : 1;
    if (partnersOf(s, x).length >= cap) return false;
  }
  return !isDating(s, a, b);
}

export function startDating(s: GameState, a: CharId, b: CharId): void {
  const d = datingStore(s);
  if (isDating(s, a, b)) return;
  d.pairs.push({ a, b, day: s.day });
  // 同じ棟の人に知られる（噂）。主人公は同じ棟なら知る
  const info = addInfo(s, { kind: 'fact', text: `DAY ${s.day}：${shortName(s, a)}と${shortName(s, b)}が付き合い始めたらしい`, truth: true, about: [a, b], source: a, value: 1, tags: ['dating'] });
  for (const x of aliveNpcs(s)) if (sameWing(s, x, a)) learn(s, x, info.id, a, 0.7);
  if (a === 'hero' || b === 'hero' || sameWing(s, 'hero', a)) learn(s, 'hero', info.id, a === 'hero' ? 'self' : a, a === 'hero' || b === 'hero' ? 1 : 0.7);
}

export function endDating(s: GameState, a: CharId, b: CharId): void {
  for (const p of s.dating?.pairs ?? []) if (p.ended === undefined && ((p.a === a && p.b === b) || (p.a === b && p.b === a))) p.ended = s.day;
}

/** 一途になる：ほかの表の相手とは別れる。別れた相手の名前を返す（場面の台詞に使う） */
export function becomeDevoted(s: GameState, npc: NpcId, to: CharId): CharId[] {
  const d = datingStore(s);
  if (to !== 'hero') d.devoted[npc] = to;
  const gone = partnersOf(s, npc).filter((x) => x !== to);
  for (const x of gone) {
    endDating(s, npc, x);
    adjustRel(s, x, npc, { like: -10 });
  }
  if (to !== 'hero' && !isDating(s, npc, to)) d.pairs.push({ a: npc, b: to, day: s.day });
  return gone;
}

const npcPairsCount = (s: GameState) => (s.dating?.pairs ?? []).filter((p) => p.a !== 'hero' && p.b !== 'hero').length;

/** 主人公の相手（恋人と表の相手） */
export function heroPartners(s: GameState): CharId[] {
  return [...new Set([...heroLovers(s).filter((l) => s.actors[l]?.alive), ...partnersOf(s, 'hero')])];
}

/**
 * 日ごとの処理（主人公の棟で自由時間が始まった時に 1 回。core/talkEvents.ts の todaysTalk から）。
 * NPC どうしの付き合い → NPC どうしの一途 → 二股の鉢合わせ
 */
export function datingDaily(s: GameState): void {
  const d = datingStore(s);
  if (d.last === s.day) return;
  d.last = s.day;
  const rng = Rng.derive(s.seed, `dating:${s.day}`);
  // NPC どうしの付き合い（ランス・セリーヌから。1 大会 2 組まで）
  for (const x of DATERS) {
    if (!live(s, x) || isDevoted(s, x) || npcPairsCount(s) >= DATING.npcPairsMax) continue;
    const cands = aliveNpcs(s).filter((y) => y !== x && sameWing(s, x, y) && canDate(s, x, y) && rel(s, y, x).like >= DATING.npcLike)
      .sort((a, b) => rel(s, b, x).like - rel(s, a, x).like || a.localeCompare(b));
    // ランスとセリーヌ：言い寄れば普通に付き合う（好意の下限なし）
    const other = x === 'npc_18_lance' ? 'npc_19_celine' : 'npc_18_lance';
    if (sameWing(s, x, other) && canDate(s, x, other) && !cands.includes(other) && s.day >= 2) cands.unshift(other);
    const y = cands[0];
    if (!y) continue;
    const p = (x === 'npc_18_lance' && y === 'npc_19_celine') || (y === 'npc_18_lance' && x === 'npc_19_celine') ? DATING.lanceCeline : DATING.npcChance;
    if (rng.chance(p)) startDating(s, x, y);
  }
  // NPC どうしの一途（互いの好意が深い時。どちらかがランス・セリーヌなら、ほかの相手と別れる）
  for (const p of d.pairs) {
    if (p.ended !== undefined || p.a === 'hero' || p.b === 'hero') continue;
    const a = p.a as NpcId, b = p.b as NpcId;
    if (!live(s, a) || !live(s, b) || d.devoted[a] || d.devoted[b]) continue;
    if (rel(s, a, b).like >= DATING.devoteLike && rel(s, b, a).like >= DATING.devoteLike && rng.chance(0.4)) {
      becomeDevoted(s, a, b);
      becomeDevoted(s, b, a);
    }
  }
  // NPC の男性もセリーヌにメダルを貢ぐ（2026-12-09 本人 C6。1 大会 TRIBUTE.max 枚まで）
  tribute(s, rng);
  // 主人公の恋人になった人（本気の夜）は一途：ほかの表の相手と別れる
  for (const lv of heroLovers(s)) if (partnersOf(s, lv).some((x) => x !== 'hero')) becomeDevoted(s, lv, 'hero');
  // 二股の鉢合わせ
  const people: CharId[] = ['hero', ...aliveNpcs(s)];
  for (const c of people) {
    const ps = c === 'hero' ? heroPartners(s) : partnersOf(s, c);
    if (ps.length < 2) continue;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const [q, r] = [ps[i], ps[j]].sort() as [CharId, CharId];
      const key = `${c}:${q}:${r}`;
      if (d.caught.includes(key) || !sameWing(s, q, r) || !rng.chance(DATING.caughtChance)) continue;
      d.caught.push(key);
      caught(s, c, q, r);
    }
  }
}

/** NPC の男性がセリーヌに貢ぐ：好意が深く、手持ちに余裕のある人が、日ごとの見込みで 1 枚。同じ棟の人（主人公も）は見て知る */
export const TRIBUTE = { to: 'npc_19_celine' as NpcId, like: 30, chance: 0.25, keep: 3, max: 3 } as const;
function tribute(s: GameState, rng: Rng): void {
  const c = TRIBUTE.to;
  if (!live(s, c) || isDevoted(s, c) || Number(s.flags.tributeN ?? 0) >= TRIBUTE.max) return;
  const givers = aliveNpcs(s).filter((m) => m !== c && gender(s, m) === 'm' && sameWing(s, m, c) && rel(s, m, c).like >= TRIBUTE.like && s.actors[m].pieces > TRIBUTE.keep).sort();
  for (const m of givers) {
    if (!rng.chance(TRIBUTE.chance) || !transfer(s, m, c, 1, '貢いだメダル')) continue;
    s.flags.tributeN = Number(s.flags.tributeN ?? 0) + 1;
    adjustRel(s, c, m, { like: 3 });
    const info = addInfo(s, { kind: 'fact', text: `DAY ${s.day}：${shortName(s, m)}が${shortName(s, c)}にメダルを渡していた`, truth: true, about: [m, c], source: m, value: 1, tags: ['dating', 'tribute'] });
    for (const x of aliveNpcs(s)) if (sameWing(s, x, c)) learn(s, x, info.id, m, 0.8);
    if (sameWing(s, 'hero', c)) learn(s, 'hero', info.id, m, 0.8);
    return;
  }
}

/** 二股がばれた：相手どうしが険悪に、二股をした人への好意が下がる。主人公が当事者なら問い詰めの場面を積む */
function caught(s: GameState, cheater: CharId, q: CharId, r: CharId): void {
  const d = datingStore(s);
  // 主人公の相手で、もう 1 人の事をまだ承知していない人（先に付き合った恋人から）。2 人とも承知なら、もめない
  const order = heroLovers(s);
  const rank = (x: CharId) => (order.includes(x as NpcId) ? order.indexOf(x as NpcId) : order.length);
  const angry = cheater === 'hero' ? ([[q, r], [r, q]] as [CharId, CharId][]).filter(([x, y]) => !acceptedRival(s, x, y)).map(([x]) => x as NpcId).sort((x, y) => rank(x) - rank(y)) : [];
  if (cheater === 'hero' && !angry.length) return;
  for (const [x, y] of [[q, r], [r, q]] as [CharId, CharId][]) {
    if (x !== 'hero') {
      adjustRel(s, x, y, { hostility: DATING.jealousHostility, like: -10 });
      if (cheater !== 'hero') adjustRel(s, x, cheater, { like: DATING.jealousLike });
    }
  }
  if (cheater === 'hero') {
    // 主人公の二股：相手の 1 人（恋人がいれば恋人。恋人どうしなら先に付き合った方）が問い詰めに来る
    const by = angry[0];
    const target = by === q ? r : q;
    if (isLover(s, target)) learn(s, by, `lover_${target}`, 'self', 1);
    adjustRel(s, by, 'hero', { like: -10, wary: 8 });
    d.clash.push({ day: s.day, by, target, cheater: 'hero' });
  } else if (q === 'hero' || r === 'hero') {
    const other = (q === 'hero' ? r : q) as NpcId;
    d.clash.push({ day: s.day, by: other, target: cheater, cheater });
  }
  const info = addInfo(s, { kind: 'fact', text: `DAY ${s.day}：${shortName(s, cheater)}の二股がばれて、${shortName(s, q)}と${shortName(s, r)}が鉢合わせしたらしい`, truth: true, about: [cheater, q, r], source: q, value: 1, tags: ['dating'] });
  for (const x of aliveNpcs(s)) if (sameWing(s, x, q) || sameWing(s, x, r)) learn(s, x, info.id, q, 0.7);
  if (cheater !== 'hero' && q !== 'hero' && r !== 'hero' && (sameWing(s, 'hero', q) || sameWing(s, 'hero', r))) learn(s, 'hero', info.id, q, 0.7);
}

/** 今日、主人公を問い詰めに来る人（同じ棟にいる時だけ） */
export function clashFor(s: GameState, here: NpcId[]): DatingState['clash'][number] | undefined {
  return s.dating?.clash.find((c) => !c.done && here.includes(c.by) && live(s, c.by) && c.day <= s.day);
}

/** 主人公に「付き合っちゃう？」と言ってくる人（友好度の条件・まだ付き合っていない・一途でない・断られて 2 日は待つ） */
export function dateAskFor(s: GameState, here: NpcId[]): NpcId | undefined {
  const d = datingStore(s);
  return DATERS.find((x) => here.includes(x) && friendOf(s, x) >= (DATING.need[x] ?? 101) && canDate(s, x, 'hero') && !isLover(s, x)
    && (d.declined[x] ?? -9) + 2 <= s.day);
}
