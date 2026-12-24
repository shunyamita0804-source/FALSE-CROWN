/**
 * 「この場面の始めから」で戻れる場面の決まり（2026-12-23、仮の決め。画面は app/recover.ts）。
 * - 進めなくなった時の逃げ道で、負けた試合のやり直しには使えない：競技や奈落マッチの結果が決まった後は、その前へ戻れない
 * - ふつうは 1 つの場面で 1 回だけ。生活の乱数は控えた時のままなので、同じ事をすれば同じ結果になる
 * - 競技は、戻ると問題・役・配られる物が替わる（reroll）。答えや役を見てから戻り、知ったまま同じ試合をやり直せたため（2026-12-24）。
 *   作戦の時間と競技の始めの控えには、もう作った試合が入っているので、試合を作る前（ルール説明の始め）まで戻る
 * - 開けない・止まったと分かっている時（trouble）は回数を数えず、同じ場面の控えで直らなければ、もっと前の場面へも戻れる
 */
import { Rng } from './rng';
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

/** 戻り先が、結果の出た所をまたがないか */
export const sameSpan = (s: GameState, c: { day: number; phase: Phase }): boolean => s.day === c.day && spanOf(s.phase) === spanOf(c.phase);

/** 戻した回数の印（控えた場面ごと） */
export const redoKey = (c: { day: number; phase: Phase }): string => `redo:${c.day}:${c.phase}`;
export const redoCount = (s: GameState, c: { day: number; phase: Phase }): number => Number(s.flags[redoKey(c)] ?? 0);

/** 今の試合の決着がついているか（同点の決定戦の間も含む） */
export function matchDecided(s: GameState): boolean {
  if (!s.match || (s.phase !== 'main' && s.phase !== 'prison')) return false;
  try { return engineOf(s.match.id).done(s.match.state); } catch { return false; }
}

/** 試合を作った後の場面。同じ日のルール説明の控えがあれば、そちらを使う */
const AFTER_DEAL: readonly Phase[] = ['strategy', 'main'];
/** すぐ後に競技がある場面 */
const NEAR_MATCH: readonly Phase[] = ['gather', 'rules', 'strategy', 'main', 'gatherPrison', 'prison'];
const usable = (list: readonly Checkpoint[]): Checkpoint[] =>
  list.filter((c) => !(AFTER_DEAL.includes(c.phase) && list.some((x) => x.day === c.day && x.phase === 'rules')));

/** 戻した後の状態：この後に作る試合を、前と違う問題・役にする。控えに終わっていない試合が残っていれば捨てて、作り直させる */
export function reroll(x: GameState, times: number): void {
  x.counter += 1009 * times;
  // 始めに引く物が無い競技（クラウン・ゲートなど）でも、相手の選び方が前と同じにならないように。生活の場面はそのまま
  if (NEAR_MATCH.includes(x.phase)) x.rng = Rng.derive(x.seed, `redo:${x.day}:${times}:${x.rng.s}`).state;
  if (x.match && AFTER_DEAL.includes(x.phase) && x.match.kind === 'main') { x.match = null; delete x.strategy; }
}

/** 戻り先。無ければ null。list は古い順の控え */
export function redoTarget(s: GameState, list: readonly Checkpoint[], trouble = false): Checkpoint | null {
  if (s.phase === 'ending') return null;
  const newest = usable(list).reverse();
  if (trouble) return newest.find((c) => redoCount(s, c) === 0) ?? newest[newest.length - 1] ?? null;
  if (matchDecided(s)) return null;
  const c = newest.find((x) => sameSpan(s, x));
  return c && redoCount(s, c) === 0 ? c : null;
}
