import { describe, it, expect } from 'vitest';
import { useNewDay1, mainOpts } from '../src/core/day1proto';
import { mainOf, refreshFutureMains } from '../src/core/lineup';
import { autoAdvance } from '../src/core/autoplay';
import { aliveIds } from '../src/core/state';
import { applyMainResult } from '../src/core/tournament';
import { PLAY_LIMIT_LAST_DAY, stopsAfter } from '../src/config/playLimit';
import { freshState } from './helpers';
import { saveGame, loadGame, setStorage } from '../src/save/save';
import { PARK } from '../src/matches/park';
import { Rng } from '../src/core/rng';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });

// 2026-12-23 本人「本編に組み込みと開発メニューから遊べるように」：DAY8 クラウン・パーク（docs/park.md）。ワード・ファントムと入れ替え
describe('DAY8 の本編入り', () => {
  it('新しい大会の DAY8 は 5 人のクラウン・パーク。上限は DAY8 の夜', () => {
    for (let n = 1; n <= 10; n++) expect(mainOf(useNewDay1(freshState(n)), 8)).toBe('park');
    expect(PLAY_LIMIT_LAST_DAY).toBe(8);
    expect(stopsAfter(7)).toBe(false);
    expect(stopsAfter(8)).toBe(true);
  });
  it('DAY7 の消灯で止まった既存セーブは、まだ始まっていない DAY8 だけ差し替わる', () => {
    const g = useNewDay1(freshState(14));
    g.day = 7; g.phase = 'curfew'; g.flags.playLimitReached = 7;
    g.lineup!.main[7] = 'm08'; g.lineup!.daily!['8'] = ['m08'];
    const past = g.lineup!.main.slice(0, 7);
    expect(saveGame(g)).toBe(true);
    const saved = loadGame()!.state;
    expect(mainOf(saved, 8)).toBe('park');
    expect(saved.lineup!.main.slice(0, 7)).toEqual(past);
  });
  it('DAY8 のワード・ファントムを始めたセーブは、そのまま続けられる', () => {
    const g = useNewDay1(freshState(14));
    g.day = 8; g.phase = 'rules'; g.lineup!.main[7] = 'wp';
    expect(refreshFutureMains(g)).toEqual([]);
    expect(mainOf(g, 8)).toBe('wp');
  });
  it('既に DAY8 の競技を始めた旧セーブは壊さない', () => {
    const g = useNewDay1(freshState(14));
    g.day = 8; g.phase = 'rules'; g.lineup!.main[7] = 'm08';
    expect(refreshFutureMains(g)).toEqual([]);
    expect(mainOf(g, 8)).toBe('m08');
  });
  it('5 人の確定順位から下位 2 人が奈落棟', () => {
    const g = useNewDay1(freshState(3)); g.day = 8;
    const ids = aliveIds(g).slice(0, 5);
    for (const id of aliveIds(g)) if (!ids.includes(id)) g.actors[id].alive = false;
    const st = PARK.init(ids, Rng.from(3), mainOpts(g, 'park'));
    const r = applyMainResult(g, ids, PARK.scores(st));
    expect(r.prison).toEqual(ids.slice(3));
    expect(r.living).toEqual(ids.slice(0, 3));
  });
  it('DAY1 から DAY9 の朝まで CPU で通り、DAY8 の試合・奈落・脱落が記録される', async () => {
    let reached = 0;
    for (let seed = 1; seed <= 12 && reached < 1; seed++) {
      const g = useNewDay1(freshState(seed));
      if (!(await autoAdvance(g, 9, 'morning'))) continue;
      reached++;
      const d = g.history.find((x) => x.day === 8)!;
      expect(d.main).toBe('park');
      expect(d.mainRanking).toHaveLength(5);
      expect(d.prisonRanking).toHaveLength(2);
      expect(d.eliminated).toHaveLength(1);
      expect(aliveIds(g)).toHaveLength(4);
    }
    expect(reached).toBe(1);
  }, 900000);
});
