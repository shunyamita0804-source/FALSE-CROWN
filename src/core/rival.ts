/**
 * アレン・ユリアの、主人公に対してだけの始まりの値と「正直な宿敵」。
 * - 2026-12-17 本人の決定：入口や自己紹介の後の「組もう」の声かけは無くした。組むのはインサイトの中で、ほかの人と同じ形だけ。
 *   代わりに、主人公に対する素直さを DAY1 だけ 10（9 以上＝主人公に嘘をつかない。競技の AiCtx.honestTo）、
 *   主人公との友好度を +15 から始める（core/friendship.ts friendFromRel）。値は data/hero_honest.json（仮の値）。
 *   次の日からは npc_hidden.json の本人の素直さに戻り、ほかの NPC と同じ（嘘もつきうる）。
 * - 主人公補正なし：嘘をつかないだけで、組む・助けるの優遇は無い（組むかどうかは、ほかの人と同じ式）。
 * - 仲良くなった後（友好度 RIVAL.friend 以上）に主人公が裏切ると、翌日「次は落としにいく」と正面から宣言し、以後は競技で主人公を狙う。
 *   宣言の場面は会話イベント spec_rival（core/talkEvents.ts）。
 */
import type { CharId, NpcId } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import HONEST from '../data/hero_honest.json';
import { friendOf } from './friendship';
import { adjustRel } from './state';
import type { GameState } from './types';

/** 主人公に対してだけ始まりの値が違う 2 人（アレン・ユリア） */
export const HONEST_TO_HERO: readonly NpcId[] = HONEST.npcs as NpcId[];
export const HERO_HONEST = { honesty: HONEST.heroHonesty.value, untilDay: HONEST.heroHonesty.untilDay, friendStart: HONEST.heroFriendStart.value } as const;
export const RIVAL = { friend: 30, hostility: 40, threat: 20 } as const;

/** アレン・ユリアか（宿敵の宣言・友好度の始まりの上乗せの対象） */
export const heroHonestNpc = (id: CharId): boolean => HONEST_TO_HERO.includes(id as NpcId);

/** その人の、主人公に対する素直さ（1〜10）。アレン・ユリアは untilDay の日まで HERO_HONEST.honesty、ほかは npc_hidden.json の素直さ */
export function heroHonesty(s: Pick<GameState, 'day'>, id: CharId): number {
  if (heroHonestNpc(id) && s.day <= HERO_HONEST.untilDay) return HERO_HONEST.honesty;
  return Math.round((NPC_BY_ID[id as NpcId]?.personality.honesty ?? 50) / 10);
}

/** 主人公に嘘をつかない（主人公に対する素直さが 9 以上。ほかの人の高い素直さは今まで通り性格の側で効くので、ここはアレン・ユリアだけ） */
export const honestToHero = (s: Pick<GameState, 'day'>, id: CharId): boolean => heroHonestNpc(id) && heroHonesty(s, id) >= 9;

export const rivalDay = (s: GameState, npc: CharId): number | undefined => {
  const v = s.flags[`rival_${npc}`];
  return typeof v === 'number' ? v : undefined;
};
export const isRival = (s: GameState, npc: CharId): boolean => rivalDay(s, npc) !== undefined;

/** 主人公が裏切った（negotiation.ts の recordBetrayal から。友好度が下がる前に呼ぶ） */
export function noteHeroBetrayal(s: GameState, victim: CharId): void {
  if (!heroHonestNpc(victim) || isRival(s, victim) || !s.actors[victim]?.alive) return;
  if (friendOf(s, victim) < RIVAL.friend) return;
  s.flags[`rival_${victim}`] = s.day;
  adjustRel(s, victim, 'hero', { hostility: RIVAL.hostility, threat: RIVAL.threat, trust: -30 });
}
