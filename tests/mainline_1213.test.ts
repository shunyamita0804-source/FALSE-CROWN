/**
 * 2026-12-13 本人「本編に入れてください」：DAY4 ラスト・サバイバル（ls）・DAY5 フォールス・ハンド（fh）を本編に。
 * - 新しい大会は日程どおり DAY4＝ls・DAY5＝fh。
 * - DAY3 までで止まっている既存セーブ（DAY4 が四択の回廊 cq のまま）は、読み込み時に始まっていない日だけ差し替える（core/lineup.ts の refreshFutureMains）。
 * - CPU だけで DAY1 から DAY6 の朝まで通り、DAY4・DAY5 の結果で棟分け（下位が奈落棟）と脱落が進む。
 */
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { useNewDay1 } from '../src/core/day1proto';
import { mainOf, refreshFutureMains } from '../src/core/lineup';
import { aliveIds } from '../src/core/state';
import { scheduleFor } from '../src/data/config';
import { PLAY_LIMIT_LAST_DAY } from '../src/config/playLimit';
import { freshState } from './helpers';
import { loadGame, saveGame, setStorage } from '../src/save/save';
import { LS } from '../src/matches/ls';
import { t } from '../src/i18n/i18n';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });

const oldSave = (seed: number) => {
  const s = useNewDay1(freshState(seed));
  // 12-13 より前の大会：DAY4 は四択の回廊として抽選済み
  s.lineup!.main[3] = 'cq';
  s.lineup!.daily!['4'] = ['cq'];
  return s;
};

describe('DAY4・DAY5 の本編入り（2026-12-13）', () => {
  it('新しい大会は DAY4＝ラスト・サバイバル、DAY5＝フォールス・ハンド', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = useNewDay1(freshState(seed));
      expect(mainOf(s, 4)).toBe('ls');
      expect(mainOf(s, 5)).toBe('comp');
    }
  });
  it('競技名は「ラスト・サバイバル ～極寒の生存～」（2026-12-14 本人）', () => {
    expect(LS.name).toBe('ラスト・サバイバル');
    expect(t('eng.ls.name')).toBe('ラスト・サバイバル');
    expect(t('eng.ls.sub')).toBe('～極寒の生存～');
  });
  it('遊べる日の上限は DAY5 の夜より先（12-15 に DAY6 へ。tests/mainline_1215.test.ts）', () => {
    expect(PLAY_LIMIT_LAST_DAY ?? Infinity).toBeGreaterThanOrEqual(5);
  });
  it('DAY3 の夜で止まった既存セーブは、DAY4 を四択の回廊からラスト・サバイバルへ差し替える', () => {
    const s = oldSave(3);
    s.day = 3;
    s.phase = 'curfew';
    expect(refreshFutureMains(s)).toEqual([4]);
    expect(mainOf(s, 4)).toBe('ls');
    expect(s.lineup!.daily!['4']).toEqual(['ls']);
    expect(refreshFutureMains(s)).toEqual([]);
  });
  it('保存して読み込むと差し替わる（DAY3 の夜のセーブ → つづきから）', () => {
    const s = oldSave(11);
    s.day = 3;
    s.phase = 'curfew';
    expect(saveGame(s)).toBe(true);
    expect(mainOf(loadGame()!.state, 4)).toBe('ls');
  });
  it('DAY4 の朝・集合ならまだ差し替える。説明に入った後・競技中・終わった日は変えない', () => {
    for (const phase of ['morning', 'gather'] as const) {
      const s = oldSave(4);
      s.day = 4;
      s.phase = phase;
      refreshFutureMains(s);
      expect(mainOf(s, 4)).toBe('ls');
    }
    for (const phase of ['rules', 'strategy', 'main', 'reward', 'night'] as const) {
      const s = oldSave(4);
      s.day = 4;
      s.phase = phase;
      refreshFutureMains(s);
      expect(mainOf(s, 4), phase).toBe('cq');
    }
    const s = oldSave(4);
    s.day = 5;
    s.phase = 'morning';
    refreshFutureMains(s);
    expect(mainOf(s, 4)).toBe('cq');
  });
  it('古い形の大会（印なし）は変えない', () => {
    const s = freshState(9);
    const before = [...s.lineup!.main];
    expect(refreshFutureMains(s)).toEqual([]);
    expect(s.lineup!.main).toEqual(before);
  });
  it('CPU だけで DAY1 から DAY6 の朝まで：DAY4 はラスト・サバイバル、DAY5 はフォールス・ハンドで、下位が奈落棟へ', async () => {
    let reached = 0;
    for (let seed = 1; seed <= 6 && reached < 2; seed++) {
      const s = useNewDay1(freshState(seed));
      if (!(await autoAdvance(s, 6, 'morning'))) continue;
      reached++;
      const d4 = s.history.find((r) => r.day === 4)!;
      const d5 = s.history.find((r) => r.day === 5)!;
      expect(d4.main).toBe('ls');
      expect(d5.main).toBe('comp');
      expect(d4.mainRanking.length).toBe(scheduleFor(4).players);
      expect(d5.mainRanking.length).toBe(scheduleFor(5).players);
      // 下位（奈落棟の人数分）が奈落マッチに出て、1 人が脱落する。救いのメダル（core/rescue.ts）で1人入れ替わることがある
      const n4 = scheduleFor(4).prison;
      expect(d4.prisonRanking.length).toBe(n4);
      expect(d4.prisonRanking.filter((id) => d4.mainRanking.slice(-n4).includes(id)).length).toBeGreaterThanOrEqual(n4 - 1);
      expect(d4.eliminated.length).toBe(1);
      expect(d5.eliminated.length).toBe(1);
      expect(aliveIds(s).length).toBe(scheduleFor(6).players);
    }
    expect(reached).toBeGreaterThan(0);
  }, 240000);
});
