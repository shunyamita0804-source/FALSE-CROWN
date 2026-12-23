/**
 * 2026-12-15 本人「本編に入れて遊べるようにして」：DAY6 クラウン・テリトリー v2（ct、7 人・1 卓）を本編に。
 * - 新しい大会は日程どおり DAY6＝ct。遊べる日の上限は DAY6 の夜まで。
 * - CPU だけで DAY1 から DAY7 の朝まで通り、DAY6 の結果で棟分け（下位が奈落棟）と脱落が進む。
 */
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { useNewDay1 } from '../src/core/day1proto';
import { mainOf } from '../src/core/lineup';
import { aliveIds } from '../src/core/state';
import { scheduleFor } from '../src/data/config';
import { PLAY_LIMIT_LAST_DAY } from '../src/config/playLimit';
import { freshState } from './helpers';

describe('DAY6 の本編（2026-12-15 テリトリー → 2026-12-23 クラウン・バンク）', () => {
  it('新しい大会は DAY6＝クラウン・バンク、遊べる日の上限は DAY6 の夜より先', () => {
    for (let seed = 1; seed <= 10; seed++) expect(mainOf(useNewDay1(freshState(seed)), 6)).toBe('cbank');
    expect(PLAY_LIMIT_LAST_DAY ?? Infinity).toBeGreaterThanOrEqual(6);
  });
  it('CPU だけで DAY1 から DAY7 の朝まで：DAY6 は 7 人のクラウン・バンクで、下位が奈落棟へ・1 人脱落', async () => {
    let reached = 0;
    for (let seed = 1; seed <= 6 && reached < 1; seed++) {
      const s = useNewDay1(freshState(seed));
      if (!(await autoAdvance(s, 7, 'morning'))) continue;
      reached++;
      const d6 = s.history.find((r) => r.day === 6)!;
      expect(d6.main).toBe('cbank');
      expect(d6.mainRanking.length).toBe(scheduleFor(6).players);
      expect(d6.prisonRanking.length).toBe(scheduleFor(6).prison);
      expect(d6.eliminated.length).toBe(1);
      expect(aliveIds(s).length).toBe(scheduleFor(7).players);
    }
    expect(reached).toBeGreaterThan(0);
  }, 600000);
});
