/**
 * 朝の番組で流れる、NPC の告白部屋での本人の言葉（data/tv_confess.json）。
 * 2026-12-23 本人：主人公が呼ばれた時は番組に出るのに、NPC の告白部屋が出ない → 毎朝、本人の口で必ず流す。
 */
import data from '../data/tv_confess.json';
import type { NpcId } from '../data/characters';
import { lateLines } from './lateNights';
import { fillB } from './goukonTalk';
import type { Highlight, TvLine } from './tvshow';
import type { GameState } from './types';

type Kind = 'trust' | 'wary' | 'love';
export const CONFESS = data as unknown as { people: Record<string, Partial<Record<Kind, string>>>; expr: Record<Kind, string> };
const KIND: Partial<Record<Highlight['kind'], Kind>> = { npcConfTrust: 'trust', npcConfWary: 'wary', npcConfLove: 'love' };

/** NPC の告白の名場面なら、本人の言葉（相手の呼び方もその人の物）。ほかは空 */
export function npcConfessLines(s: GameState, hl: Highlight): TvLine[] {
  // 決勝の前夜の言葉（主人公へ）
  if (hl.kind === 'npcConfFinal' && hl.a) { const l = lateLines(hl.a as NpcId); return l ? [{ s: '{a}', t: l.cam, e: 'resolve' }] : []; }
  const k = KIND[hl.kind];
  if (!k || !hl.a || !hl.b) return [];
  const t = CONFESS.people[hl.a as NpcId]?.[k] ?? CONFESS.people._default[k]!;
  return [{ s: '{a}', t: fillB(s, hl.a, t, hl.b), e: CONFESS.expr[k] }];
}
