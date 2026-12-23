/**
 * 1 周目の参加者の初回ロック（2026-12-16 本人決定）。
 * - 初めて遊ぶ時は 7 人が抽選に入らない（2026-12-18 本人：マイクとフェリックスを足して 7 人。候補 18 人−7 人＝11 人なので、初回の「はじめから」は抽選なしの固定 11 人＝男 5・女 6）（図鑑・参加者を選ぶ画面では黒いシルエットに「？」）。
 * - 解放は条件を満たした時点で端末の記録（Meta.castUnlocked）に残す。脱落しても、クリアしなくても残り、次の「はじめから」から抽選に入る。
 *   「すべてのデータを削除」では消える。「この大会をあきらめる」では残る。
 * - 条件の「誰か」は誰でもよい（ロック中の本人は初回の大会にいないので、本人を相手にする条件にはできない）。
 * - 図鑑・選ぶ画面には細かい条件を書かず「特定の条件をクリアしたら解放」とだけ出す（本人）。
 * ここは表と判定だけ（画面を持たない）。記録するのは app/castUnlock.ts
 */
import { SECOND_IDS, type NpcId } from '../data/characters';
import type { Difficulty } from '../data/config';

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

// ---------------- 2 周目から参加する 4 人（2026-12-08 本人：やさしいで優勝→双子、ふつう→ユリウス、むずかしい→セバスチャン） ----------------

/** その難易度で優勝すると解放される人 */
export const SECOND_CAST: Readonly<Record<string, Difficulty>> = {
  npc_21_noir: 'easy', npc_22_niveal: 'easy', npc_02_julius: 'normal', npc_23_sebastian: 'hard',
};

/** まだ解放していない 2 周目の人。1 周目の初回ロックと違い、開発版でも解放するまで抽選に入れない */
export function lockedSecond(unlocked: readonly string[] | undefined): NpcId[] {
  return SECOND_IDS.filter((id) => !(unlocked ?? []).includes(id));
}

/** 難易度ごとの優勝の回数（save の Meta.wins）から、新しく解放する 2 周目の人 */
export function secondUnlocksBy(wins: Partial<Record<Difficulty, number>> | undefined, unlocked: readonly string[] | undefined): NpcId[] {
  return lockedSecond(unlocked).filter((id) => (wins?.[SECOND_CAST[id]] ?? 0) > 0);
}
