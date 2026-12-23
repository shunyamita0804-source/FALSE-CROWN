/**
 * 逆転の鍵（2026-12-22 本人の決定。docs/reversal_key.md）。
 * 生活棟・奈落棟の謎のどちらかを初めて解いたごほうびで、1 大会に 1 本だけ。奈落棟へ行くと決まった時に使うと、生活棟に残れる。
 * - 代わりに奈落棟へ行くのは、クラウン・マッチの順位で生活棟に残るはずだった人のうち、順位が一番低い人。
 * - 使えるのは DAY 9 の結果発表まで。いつの日でもよいが 1 回だけ。誰の友好度も関係も動かさない。
 * - 使うかは、救いの鍵の結果を見る前に決める。救いの鍵で別の人が救われれば、入れ替わるのは最大 2 人。
 * - 救いの鍵の相手に選ばれた時にもう使うと決めていれば、救いの鍵は使ったことになって消える（誰も入れ替わらない）。
 * 仮の決め（本人未確認）：
 * - 1 位の人は入れ替わらない（DAY 9 は生活棟が 2 人なので、2 本とも使うと 1 位が落ちてしまうため）。
 * - その日の救いの鍵で生活棟から落とされた時も、奈落棟へ行くと決まった時なので、その場で使える。
 */
import { homeOf } from '../world/rooms';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { swapPrisonName } from './rescue';
import { fact, log, nameOf, publish } from './state';
import type { GameState } from './types';

/** 逆転の鍵を使える最後の日（DAY 10 は生活棟に 1 位しか残らない） */
export const REVERSAL_LAST_DAY = 9;

export interface ReversalKey {
  status: 'held' | 'used' | 'expired';
  /** 手に入れた日と、解いた謎の棟 */
  day: number;
  wing: 'living' | 'prison';
  usedDay?: number;
  swapped?: CharId;
}

/** その日の結果発表の場での、逆転の鍵の進み具合（today.rescueDay.reversal） */
export interface ReversalDay {
  /** 使うと決めたか */
  use: boolean;
  /** 代わりに奈落棟へ行った人（入れ替えた後） */
  swapped?: CharId;
  /** 救いの鍵を主人公に使って、無駄にした人 */
  wastedBy?: CharId;
}

/** いま手に入れた鍵に使い時があるか（DAY 9 の結果発表が済んだら無い） */
export const reversalUsable = (s: GameState): boolean => s.day < REVERSAL_LAST_DAY || (s.day === REVERSAL_LAST_DAY && !s.today.rescueDay?.done);

/** 謎のごほうびが逆転の鍵になるか（1 大会に 1 本。2 つ目と、もう使えない日はメダル） */
export const canEarnReversal = (s: GameState): boolean => !s.reversal && reversalUsable(s);

export function grantReversal(s: GameState, wing: ReversalKey['wing']): boolean {
  if (!canEarnReversal(s)) return false;
  s.reversal = { status: 'held', day: s.day, wing };
  fact(s, 'reversal_got', ['hero'], '逆転の鍵を手に入れた', { wing });
  return true;
}

export const holdsReversal = (s: GameState): boolean => s.reversal?.status === 'held';
/** 今日、使うと決めて、まだ入れ替えていない */
export const reversalArmed = (s: GameState): boolean => holdsReversal(s) && !!s.today.rescueDay?.reversal?.use;

/** いま使った時に、代わりに奈落棟へ行く人。その日に救われた人は、ほかに誰もいない時だけ */
export function reversalVictim(s: GameState): CharId | null {
  const ranking = s.today.mainRanking ?? [];
  const saved = s.today.rescueDay?.saved ?? [];
  const living = ranking.slice(1).filter((id) => id !== 'hero' && s.actors[id]?.alive && s.actors[id].house === 'living');
  return living.filter((id) => !saved.includes(id)).at(-1) ?? living.at(-1) ?? null;
}

/** 主人公に、使うかを聞く時か（奈落棟へ行くと決まっていて、鍵があり、今日まだ決めていない） */
export function canChooseReversal(s: GameState): boolean {
  const d = s.today.rescueDay;
  return !!d && holdsReversal(s) && !d.reversal && s.day <= REVERSAL_LAST_DAY && !!s.actors.hero?.alive && s.actors.hero.house === 'prison' && !!reversalVictim(s);
}

/** 使うかを決める（入れ替えは救いの鍵の後に applyReversal で） */
export function chooseReversal(s: GameState, use: boolean): void {
  if (!canChooseReversal(s)) return;
  s.today.rescueDay!.reversal = { use };
}

/** 使うと決めた鍵で入れ替える。代わりに奈落棟へ行く人を返す */
export function applyReversal(s: GameState): CharId | null {
  if (!reversalArmed(s) || s.actors.hero.house !== 'prison') return null;
  const swapped = reversalVictim(s);
  if (!swapped) return null;
  s.actors.hero.house = 'living';
  s.actors[swapped].house = 'prison';
  homeOf(s, 'hero');
  homeOf(s, swapped);
  Object.assign(s.reversal!, { status: 'used', usedDay: s.day, swapped });
  s.today.rescueDay!.reversal!.swapped = swapped;
  const text = t('tr.reversalUsed', { day: s.day, name: nameOf(s, 'hero'), swapped: nameOf(s, swapped) });
  fact(s, 'reversal', ['hero', swapped], text, { swapped });
  publish(s, { kind: 'result', text, truth: true, about: ['hero', swapped], value: 0, tags: ['result', 'reversal'] });
  // 掲示板の「奈落棟：」の一覧も入れ替え後の名前にする（救いの鍵と同じ）
  for (const b of s.board) if (b.day === s.day) b.text = swapPrisonName(b.text, nameOf(s, 'hero'), nameOf(s, swapped));
  s.board.push({ day: s.day, text });
  log(s, text, 'rescue');
  return swapped;
}

/** 結果発表の場の終わり。DAY 9 を過ぎたら、使わなかった鍵は失効する */
export function closeReversal(s: GameState): void {
  if (holdsReversal(s) && !reversalUsable(s)) s.reversal!.status = 'expired';
}

