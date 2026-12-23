/** 奈落マッチのラウンドの結果で、前と後の順位を並べる計算（画面は ui/games/abyssscene.ts、2026-12-23） */
import type { CharId } from '../data/characters';

export interface StandRow { id: CharId; before: number; after: number; from: number; to: number }

/** 同点は同じ順位。並びは今の並びを保つ（前の順位が上の人が上） */
export function standRows(players: CharId[], before: Record<string, number>, after: Record<string, number>): (StandRow & { at: number; next: number })[] {
  const first = [...players].sort((a, b) => before[b] - before[a]);
  const then = [...first].sort((a, b) => after[b] - after[a]);
  const rank = (x: Record<string, number>, p: CharId) => 1 + players.filter((q) => x[q] > x[p]).length;
  return first.map((id, at) => ({ id, before: before[id], after: after[id], from: rank(before, id), to: rank(after, id), at, next: then.indexOf(id) }));
}
