/**
 * 賢者の金庫（H01）の問題集。大会ごとに 1 問を選ぶ（story/bgpuzzle.ts）。0 番は旧裏ルート・前の版のセーブの問題（hiddendata.ts）。
 * 1 番からは data/safe_puzzles.json：条件を 2 つ以上組み合わせないと決まらない（2026-12-22 本人「問題も難しくする」）。
 */
import DATA from '../data/safe_puzzles.json';
import { t } from '../i18n/i18n';
import { H01_ANSWER, H01_CLUES } from './hiddendata';

/** 条件：種類と、桁の番号（1 から）か数字 */
export type SafeClue = [string, ...number[]];
const SETS = DATA.sets as unknown as { answer: string; clues: SafeClue[] }[];

/** 問題の数（0 番の旧の問題は数えない） */
export const SAFE_COUNT = SETS.length;

const RULES: Record<string, (d: number[], a: number[]) => boolean> = {
  sum: (d, [a, b, n]) => d[a - 1] + d[b - 1] === n,
  diff: (d, [a, b, n]) => Math.abs(d[a - 1] - d[b - 1]) === n,
  mul: (d, [a, b, n]) => d[a - 1] * d[b - 1] === n,
  dbl: (d, [a, b]) => d[a - 1] === d[b - 1] * 2,
  gt: (d, [a, b]) => d[a - 1] > d[b - 1],
  even: (d, [a, b]) => d[a - 1] % 2 === 0 && d[b - 1] % 2 === 0,
  odd: (d, [a, b]) => d[a - 1] % 2 === 1 && d[b - 1] % 2 === 1,
  left: (d, [x, y]) => d.indexOf(x) < d.indexOf(y),
  adj: (d, [x, y]) => Math.abs(d.indexOf(x) - d.indexOf(y)) === 1,
  half: (d, [n]) => d[0] + d[1] + d[2] - d[3] - d[4] - d[5] === n,
};

export interface SafePuzzle { answer: string; clues: { text: string; ok: (d: number[]) => boolean }[] }

export function safePuzzle(n = 0): SafePuzzle {
  const p = SETS[n - 1];
  if (!p) return { answer: H01_ANSWER, clues: H01_CLUES };
  return {
    answer: p.answer,
    clues: [
      { text: t('safe.once'), ok: (d) => new Set(d).size === 6 && d.every((x) => x >= 1 && x <= 6) },
      ...p.clues.map(([kind, ...a]) => ({ text: t(kind === 'half' && a[0] < 0 ? 'safe.halfLess' : `safe.${kind}`, { a: a[0], b: a[1], n: Math.abs(a.at(-1)!) }), ok: (d: number[]) => RULES[kind](d, a) })),
    ],
  };
}
