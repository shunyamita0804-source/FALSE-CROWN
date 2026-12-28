/**
 * 競技の途中の「1対1の時間」の組み合わせ（2026-12-28 本人の決定。D-3291、docs/late_volume.md）。DAY9 ポーカーの差し向かい（pk.ts）と、DAY10 フォートの幕間の会議室（fort.ts）が使う。
 * 残っている人の全部の組が1回ずつ会う。4人なら2組ずつ3回、3人なら1組ずつ3回（1人は外で待つ）、2人なら1回。
 */
import type { CharId } from '../data/characters';

export type Pair = [CharId, CharId];
/** 主人公がいる時は、主人公の番を先にする（最後の1回だけを外から見る形。会う回数と話せる事は全員同じ） */
export function pairRounds(alive: CharId[]): Pair[][] {
  const p = alive.includes('hero') ? ['hero' as CharId, ...alive.filter((x) => x !== 'hero')] : [...alive];
  if (p.length === 4) return [[[p[0], p[1]], [p[2], p[3]]], [[p[0], p[2]], [p[1], p[3]]], [[p[0], p[3]], [p[1], p[2]]]];
  if (p.length === 3) return [[[p[0], p[1]]], [[p[0], p[2]]], [[p[1], p[2]]]];
  return p.length === 2 ? [[[p[0], p[1]]]] : [];
}
export const mateIn = (pairs: Pair[] | undefined, p: CharId): CharId | null => {
  const x = pairs?.find((q) => q.includes(p));
  return x ? (x[0] === p ? x[1] : x[0]) : null;
};
