/**
 * 周回をまたぐ記録（端末に残る物）の書き方と読み方。入れ物は save/save.ts の Meta。
 * - 優勝：難易度ごとの回数。2 周目の参加者の解放（core/castUnlock.ts）が読む。裏ルートの結末（脱出・告発など）は優勝に数えない
 * - 謎：生活棟・奈落棟。別々の大会で解いてもよく、両方そろうとトゥルーエンドの条件の片方になる
 * - 結末の印：endings の id より細かい物（どちらを選んだか・相手は誰か）
 * どれも同じ大会で 2 度呼んでも 1 回だけ数える（読み直しで増えない）
 */
import type { Difficulty } from '../data/config';
import { runOf, type Meta, type SecretId } from '../save/save';
import type { GameState } from './types';

/** 優勝の結末（大会を最後まで勝ち抜いた時だけ。E_LONE・E_BOND は 2026-12-23 に E_WIN へまとめた前の版の id） */
export const WIN_ENDINGS: readonly string[] = ['E_WIN', 'E_WIN_MATE', 'E_LONE', 'E_BOND', 'E_TRUE', 'E_ANOTHER'];

/**
 * 結末を記録する（見た結末と、優勝なら難易度ごとの回数）。同じ大会を何度記録しても優勝は 1 回だけ数える。
 * 何か増えたら true。state（大会の印が付く）と meta の保存は呼んだ側
 */
export function recordEnding(meta: Meta, s: GameState, endingId: string): boolean {
  let changed = false;
  if (!meta.endings.includes(endingId)) { meta.endings.push(endingId); changed = true; }
  if (WIN_ENDINGS.includes(endingId) && recordWin(meta, s)) changed = true;
  return changed;
}

/** 優勝だけを数える（結末がまだ決まっていない「優勝の夜」の始まり。結末を記録する時に 2 度は数えない） */
export function recordWin(meta: Meta, s: GameState): boolean {
  const run = runOf(s);
  if (meta.wonRuns?.includes(run)) return false;
  meta.wonRuns = [...(meta.wonRuns ?? []), run].slice(-5);
  meta.wins = { ...meta.wins, [s.difficulty]: (meta.wins?.[s.difficulty] ?? 0) + 1 };
  meta.clears += 1;
  return true;
}

export const winsOn = (meta: Meta, d: Difficulty): number => meta.wins?.[d] ?? 0;

/** 謎を解いた記録。初めてなら true */
export function recordSecret(meta: Meta, id: SecretId): boolean {
  if (meta.secrets?.includes(id)) return false;
  meta.secrets = [...(meta.secrets ?? []), id];
  return true;
}

export const bothSecrets = (meta: Meta): boolean => (['living', 'prison'] as const).every((x) => meta.secrets?.includes(x));

/** 結末の細かい印。初めてなら true */
export function markEnding(meta: Meta, mark: string): boolean {
  if (meta.endingMarks?.includes(mark)) return false;
  meta.endingMarks = [...(meta.endingMarks ?? []), mark];
  return true;
}
