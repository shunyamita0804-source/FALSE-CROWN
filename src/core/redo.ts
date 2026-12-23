/**
 * 「この場面の始めから」で戻れる場面の決まり（2026-12-23、仮の決め。画面は app/recover.ts）。
 * - 進めなくなった時の逃げ道で、負けた試合のやり直しには使えない：競技や奈落マッチの結果が決まった後は、その前へ戻れない
 * - ふつうは 1 つの場面で 1 回だけ。乱数も控えた時のままなので、同じ事をすれば同じ結果になる
 * - 開けない・止まったと分かっている時（trouble）は回数を数えず、同じ場面の控えで直らなければ、もっと前の場面へも戻れる
 */
import { engineOf } from './runner';
import type { Checkpoint } from '../save/save';
import type { GameState, Phase } from './types';

/** 結果の出る所で区切った、場面のまとまり。まとまりをまたいで前へは戻れない */
const SPANS: readonly (readonly Phase[])[] = [
  ['prologue', 'morning', 'gather', 'rules', 'strategy', 'main'],
  ['reward', 'house', 'gatherPrison', 'prison'],
  ['watch', 'elimination', 'night', 'curfew'],
];
const spanOf = (p: Phase): number => SPANS.findIndex((x) => x.includes(p));

/** 戻した回数の印（控えた場面ごと） */
export const redoKey = (c: { day: number; phase: Phase }): string => `redo:${c.day}:${c.phase}`;
export const redoCount = (s: GameState, c: { day: number; phase: Phase }): number => Number(s.flags[redoKey(c)] ?? 0);

/** 今の試合の決着がついているか（同点の決定戦の間も含む） */
export function matchDecided(s: GameState): boolean {
  if (!s.match || (s.phase !== 'main' && s.phase !== 'prison')) return false;
  try { return engineOf(s.match.id).done(s.match.state); } catch { return false; }
}

/** 戻り先。無ければ null。list は古い順の控え */
export function redoTarget(s: GameState, list: readonly Checkpoint[], trouble = false): Checkpoint | null {
  if (s.phase === 'ending') return null;
  const newest = [...list].reverse();
  if (trouble) return newest.find((c) => redoCount(s, c) === 0) ?? newest[newest.length - 1] ?? null;
  if (matchDecided(s)) return null;
  const c = newest.find((x) => x.day === s.day && spanOf(x.phase) === spanOf(s.phase));
  return c && redoCount(s, c) === 0 ? c : null;
}
