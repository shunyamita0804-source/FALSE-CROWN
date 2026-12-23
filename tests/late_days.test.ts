import { describe, expect, it } from 'vitest';
import { PLAY_LIMIT_LAST_DAY } from '../src/config/playLimit';
import { autoAdvance } from '../src/core/autoplay';
import { mainOpts, useNewDay1 } from '../src/core/day1proto';
import { mainOf, prisonOf, refreshFutureMains } from '../src/core/lineup';
import { aliveIds } from '../src/core/state';
import { isFinalDay } from '../src/core/tournament';
import { MATCHES } from '../src/matches/registry';
import { loadGame, saveGame, setStorage } from '../src/save/save';
import { freshState } from './helpers';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });
const LATE: [number, string, number][] = [[9, 'pk', 4], [10, 'fort', 3], [11, 'fin', 2]];

// 2026-12-23：DAY9〜決勝の入口（docs/late_days.md）
describe('DAY9〜決勝の入口', () => {
  it('新しい大会の DAY9・10・11 は pk・fort・fin。人数も合う', () => {
    for (let n = 1; n <= 10; n++) {
      const g = useNewDay1(freshState(n));
      for (const [day, id, players] of LATE) {
        expect(mainOf(g, day)).toBe(id);
        expect(MATCHES[id].minPlayers).toBeLessThanOrEqual(players);
        expect(MATCHES[id].maxPlayers).toBeGreaterThanOrEqual(players);
      }
      expect(prisonOf(g, 9)).toBeTruthy();
      expect(prisonOf(g, 10)).toBeTruthy();
      expect(prisonOf(g, 11)).toBeNull();
    }
  });
  it('DAY8 の消灯で止まった既存セーブは、DAY9 からの競技だけ差し替わる', () => {
    const g = useNewDay1(freshState(14));
    g.day = 8; g.phase = 'curfew'; g.flags.playLimitReached = 8;
    g.lineup!.main.splice(8, 3, 'm09', 'm10', 'm11');
    for (const [day] of LATE) delete g.lineup!.daily![String(day)];
    const past = g.lineup!.main.slice(0, 8);
    expect(saveGame(g)).toBe(true);
    const saved = loadGame()!.state;
    for (const [day, id] of LATE) expect(mainOf(saved, day)).toBe(id);
    expect(saved.lineup!.main.slice(0, 8)).toEqual(past);
  });
  it('旧競技をもう始めたセーブと、旧い大会（印なし）は変えない', () => {
    const g = useNewDay1(freshState(14));
    g.day = 9; g.phase = 'rules'; g.lineup!.main[8] = 'm09';
    refreshFutureMains(g);
    expect(mainOf(g, 9)).toBe('m09');
    const old = freshState(14);
    expect(refreshFutureMains(old)).toEqual([]);
    expect(mainOf(old, 11)).toBe('m11');
  });
  it('始めの設定：砦はアセンブルパズルの順位を受け取る。決勝は 1 競技だけ試す時の印だけ', () => {
    const g = useNewDay1(freshState(3));
    g.tiePriority = aliveIds(g);
    expect(mainOpts(g, 'fort')).toEqual({ priority: g.tiePriority });
    expect(mainOpts(g, 'fin')).toBeUndefined();
    g.flags.finOnly = 'mon';
    expect(mainOpts(g, 'fin')).toEqual({ only: 'mon' });
  });
  it('keepHero（開発者メニューの検証専用）は 1 回で DAY11 まで残す。付けなければ入れ替えない', async () => {
    for (const seed of [1, 2, 3]) {
      const g = useNewDay1(freshState(seed));
      expect(await autoAdvance(g, 11, 'main', { keepHero: true })).toBe(true);
      expect(g.actors.hero.alive).toBe(true);
      expect(aliveIds(g)).toHaveLength(2);
      for (const [day, id, players] of LATE.slice(0, 2)) {
        const d = g.history.find((x) => x.day === day)!;
        expect(d.main).toBe(id);
        expect(d.mainRanking).toHaveLength(players);
        expect(d.prisonRanking).toHaveLength(2);
        expect(d.eliminated).toHaveLength(1);
      }
      // 決勝：2 人の順位が付き、だれも奈落棟へ行かない
      expect(isFinalDay(g.day)).toBe(true);
      expect(await autoAdvance(g, 11, 'reward')).toBe(true);
      expect(g.today.mainRanking).toHaveLength(2);
      expect(g.today.mainScores?.[g.today.mainRanking![0]]).toBeGreaterThan(g.today.mainScores?.[g.today.mainRanking![1]] ?? 0);
    }
    const plain = useNewDay1(freshState(1));
    await autoAdvance(plain, 11, 'main');
    expect(plain.flags.devSwap).toBeUndefined();
  }, 300000);
  it('遊べる日の上限は無い（終盤の競技とエンディングがそろった、2026-12-24）', () => {
    expect(PLAY_LIMIT_LAST_DAY).toBeNull();
  });
});
