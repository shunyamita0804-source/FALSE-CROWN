/**
 * 前の夜を過ごした棟。
 * 「昨日の夜、部屋に来た」のような話は、話に出る人がみんな前の夜に生活棟にいた時だけ成り立つ
 * （2026-12-25 通し：前の夜に奈落棟の牢にいた主人公へ、レックスが「昨日俺の部屋に来た」と言いふらしていた）。
 */
import type { CharId } from '../data/characters';
import type { GameState } from './types';

/** その人は前の夜、生活棟で寝たか。DAY1（まだ館で夜を越していない）は false。前の日の記録が無い時（開発者メニューから入った日）は true */
export function sleptLiving(s: Pick<GameState, 'day' | 'history'>, id: CharId): boolean {
  if (s.day < 2) return false;
  return !s.history.find((h) => h.day === s.day - 1)?.prisonRanking.includes(id);
}

/** その人たちは前の夜、同じ棟にいたか（「昨日、◯◯が△△に…」を見聞きできるのは同じ棟の人だけ）。前の日の記録が無い時は true */
export function sameWingLastNight(s: Pick<GameState, 'day' | 'history'>, ids: readonly CharId[]): boolean {
  if (s.day < 2) return true;
  const down = s.history.find((h) => h.day === s.day - 1)?.prisonRanking ?? [];
  return new Set(ids.map((id) => down.includes(id))).size <= 1;
}
