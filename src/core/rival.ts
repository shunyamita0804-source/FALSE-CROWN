/**
 * 主人公にだけ嘘をつかない人と「正直な宿敵」（2026-12-09 本人。アレン・ユリア）。
 * - 2 人は主人公に嘘をつかない（競技の嘘の場面で、主人公だけは相手にしない。AiCtx.honestTo）。組む・助けるの優遇は無い。
 * - 仲良くなった後（友好度 RIVAL.friend 以上）に主人公が裏切ると、翌日「次は落としにいく」と正面から宣言し、以後は競技で主人公を狙う。
 *   宿敵になっても嘘はつかない（正直な宿敵）。宣言の場面は会話イベント spec_rival（core/talkEvents.ts）。
 */
import type { CharId, NpcId } from '../data/characters';
import { friendOf } from './friendship';
import { adjustRel } from './state';
import type { GameState } from './types';

export const HONEST_TO_HERO: NpcId[] = ['npc_17_allen', 'npc_16_yulia'];
export const RIVAL = { friend: 30, hostility: 40, threat: 20 } as const;

export const honestToHero = (id: CharId): boolean => HONEST_TO_HERO.includes(id as NpcId);
export const rivalDay = (s: GameState, npc: CharId): number | undefined => {
  const v = s.flags[`rival_${npc}`];
  return typeof v === 'number' ? v : undefined;
};
export const isRival = (s: GameState, npc: CharId): boolean => rivalDay(s, npc) !== undefined;

/** 主人公が裏切った（negotiation.ts の recordBetrayal から。友好度が下がる前に呼ぶ） */
export function noteHeroBetrayal(s: GameState, victim: CharId): void {
  if (!honestToHero(victim) || isRival(s, victim) || !s.actors[victim]?.alive) return;
  if (friendOf(s, victim) < RIVAL.friend) return;
  s.flags[`rival_${victim}`] = s.day;
  adjustRel(s, victim, 'hero', { hostility: RIVAL.hostility, threat: RIVAL.threat, trust: -30 });
}
