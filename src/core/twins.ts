/**
 * 双子（ノワール・ニヴェール、2 周目から参加）の始まりの関係。2026-12-23。
 * - 2 人は必ずそろって出て、初日から強い同盟（生活中の同盟）を組んでいる。好意・信頼も初めから高い（2026-12-09 本人の要望）
 * - 崩せる道も残す：同盟の引き抜き（bonds.ts poachVerdict）、棟が分かれる、出来事で姉妹の仲が動く。ここでは特別な守りを付けない
 */
import { TWINS } from '../data/characters';
import { joinAlliance } from './bonds';
import { adjustRel } from './state';
import type { GameState } from './types';

export const TWIN_START = { like: 45, trust: 40, wary: -20 } as const;

export function applyTwins(s: GameState): void {
  const [a, b] = TWINS;
  if (!s.actors[a] || !s.actors[b]) return;
  adjustRel(s, a, b, TWIN_START);
  adjustRel(s, b, a, TWIN_START);
  joinAlliance(s, a, b);
}
