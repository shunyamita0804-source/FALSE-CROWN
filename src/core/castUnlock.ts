/**
 * 1 周目の参加者の初回ロック（2026-12-16 本人決定）。
 * - 初めて遊ぶ時は 7 人が抽選に入らない（2026-12-18 本人：マイクとフェリックスを足して 7 人。候補 18 人−7 人＝11 人なので、初回の「はじめから」は抽選なしの固定 11 人＝男 5・女 6）（図鑑・参加者を選ぶ画面では黒いシルエットに「？」）。
 * - 解放は条件を満たした時点で端末の記録（Meta.castUnlocked）に残す。脱落しても、クリアしなくても残り、次の「はじめから」から抽選に入る。
 *   「すべてのデータを削除」では消える。「この大会をあきらめる」では残る。
 * - 条件の「誰か」は誰でもよい（ロック中の本人は初回の大会にいないので、本人を相手にする条件にはできない）。
 * - 図鑑・選ぶ画面には細かい条件を書かず「特定の条件をクリアしたら解放」とだけ出す（本人）。
 * ここは表と判定だけ（画面を持たない）。記録するのは app/castUnlock.ts
 */
import type { NpcId } from '../data/characters';

/**
 * 解放のきっかけ。
 * puzzle1＝アセンブルパズルで 1 位、confess＝誰か本人に告白する（恋人になってほしいと切り出す。返事は問わない）。告白部屋で「気になっている人」を答えるのは告白ではない（2026-12-22 本人）、
 * confSkip＝告白部屋に呼ばれて「今夜は断る」（告白しない）、meal＝誰かとご飯を食べる、
 * gameRoom＝遊戯室の卓で 1 回遊ぶ（サブゲームか練習卓を最後まで。2026-12-18 本人）、abyss＝奈落棟に入る（メインマッチの結果で奈落棟へ移る。2026-12-18 本人が選んで確定）
 */
export type CastUnlockCond = 'puzzle1' | 'confess' | 'confSkip' | 'meal' | 'gameRoom' | 'abyss';

/** 初回ロックの 7 人と、それぞれの解放のきっかけ（レオン・マイク・フェリックス・ヘレナ・ランス・セリーヌ・マレーネ） */
export const FIRST_LOCKED: Readonly<Partial<Record<NpcId, CastUnlockCond>>> = {
  npc_02_kanzaki: 'puzzle1',
  npc_06_kiryu: 'gameRoom',
  npc_10_kujo: 'abyss',
  npc_15_helena: 'confSkip',
  npc_18_lance: 'confess',
  npc_19_celine: 'confess',
  npc_20_marlene: 'meal',
};
export const FIRST_LOCKED_IDS = Object.keys(FIRST_LOCKED) as NpcId[];

/** まだロックされている人（unlocked＝端末に残った解放の記録） */
export function lockedCast(unlocked: readonly string[] | undefined): NpcId[] {
  const got = new Set(unlocked ?? []);
  return FIRST_LOCKED_IDS.filter((id) => !got.has(id));
}

/** そのきっかけで新しく解放される人（もう解放済みの人は入れない） */
export function unlocksBy(cond: CastUnlockCond, unlocked: readonly string[] | undefined): NpcId[] {
  return lockedCast(unlocked).filter((id) => FIRST_LOCKED[id] === cond);
}
