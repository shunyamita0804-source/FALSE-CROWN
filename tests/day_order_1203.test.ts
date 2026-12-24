/**
 * 日程の見直し（本人の決定 2026-12-03）：クラウン・マッチは 1 日 1 本。DAY1・DAY2 は新しい案が届くまで準備中（hold：棟分けだけ）、
 * DAY3 はクラウン・ゲート、7 人の日（DAY6）はクラウン・テリトリー。アウトブレイクとコントラバンドは日程から外す。
 * 2026-12-11 本人：DAY5（8 人）はフォールス・ハンド。DAY4 は保留（今までの割り当てのまま）。
 */
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { holdOrder, useNewDay1 } from '../src/core/day1proto';
import { mainOf } from '../src/core/lineup';
import { aliveIds } from '../src/core/state';
import { freshState } from './helpers';

describe('日程の見直し 2026-12-03', () => {
  it('新しい大会の日ごとのメイン：DAY1 はインサイト、DAY2 はPANDEMIC ARK、DAY3 はゲート、DAY5 はフォールス・ハンド、DAY6 はテリトリー。アウトブレイク・コントラバンドは出ない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = useNewDay1(freshState(seed));
      expect([1, 2, 3, 5, 6].map((d) => mainOf(s, d))).toEqual(['cin', 'ark', 'cg', 'comp', 'cbank']);
      expect(s.lineup!.main).not.toContain('ob');
      expect(s.lineup!.main).not.toContain('crown_contraband');
    }
  });
  it('準備中の日の棟分け：所持メダルの多い順、同じならアセンブルパズルの順位', () => {
    const s = useNewDay1(freshState(5));
    const ids = aliveIds(s);
    s.tiePriority = [...ids].reverse();
    for (const id of ids) s.actors[id].pieces = 10;
    s.actors[ids[3]].pieces = 20;
    const o = holdOrder(s);
    expect(o[0]).toBe(ids[3]);
    expect(o.slice(1)).toEqual([...ids].reverse().filter((x) => x !== ids[3]));
  });
  it('DAY1 から DAY7 の朝まで自動で進められ、各日の人数が日程どおり（DAY1 は 4 人が奈落棟へ）', async () => {
    let reached = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = useNewDay1(freshState(seed));
      s.flags.introDone = true;
      s.phase = 'morning';
      if (!(await autoAdvance(s, 1, 'house', { free: false }))) continue;
      expect(Object.values(s.actors).filter((a) => a.alive && a.house === 'prison').length).toBe(4);
      if (!(await autoAdvance(s, 7, 'morning', { free: false }))) continue;
      expect(aliveIds(s).length).toBe(6);
      expect(s.history.find((r) => r.day === 6)?.main).toBe('cbank');
      // DAY5 のフォールス・ハンドは 8 人（12 人から毎日 1 人）
      const d5 = s.history.find((r) => r.day === 5);
      expect(d5?.main).toBe('comp');
      expect(d5?.mainRanking.length).toBe(8);
      reached++;
    }
    expect(reached).toBeGreaterThan(0);
  }, 300000);
});
