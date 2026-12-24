/** 難易度の3段（docs/difficulty.md）。NPC のうまさだけを変える。数字は difficulty.json */
import DATA from './difficulty.json';
import type { Difficulty } from './config';
import type { Stats } from './characters';

/** 嘘を見抜く確率の倍率 */
export const LEVEL_LIE: Record<Difficulty, number> = DATA.lie;

/** その競技の間だけの能力。ふつうは元のまま。運は変えない */
export function levelStats(stats: Stats, matchId: string, level: Difficulty): Stats {
  const add = level === 'normal' ? 0 : (DATA.stats as Record<string, { easy: number; hard: number }>)[matchId]?.[level] ?? 0;
  if (!add) return stats;
  return Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, k === 'luck' ? v : Math.max(1, Math.min(10, v + add))])) as unknown as Stats;
}

/** 競技ごとの段（書いてある物だけ） */
export const CG_LEVEL = DATA.cg as Pick<typeof DATA.cg, Difficulty>;
export const TB_LEVEL = DATA.tb as Pick<typeof DATA.tb, Difficulty>;
export const ARK_LEVEL = DATA.ark as Pick<typeof DATA.ark, Difficulty>;
export const CBANK_LEVEL = DATA.cbank as Pick<typeof DATA.cbank, Difficulty>;
export const LS_LEVEL = DATA.ls as Pick<typeof DATA.ls, Difficulty>;
export const ASM_LEVEL = DATA.asm as Pick<typeof DATA.asm, Difficulty>;
export const COMP_LEVEL = DATA.comp as Pick<typeof DATA.comp, Difficulty>;
