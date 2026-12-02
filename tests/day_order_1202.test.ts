/**
 * 日程の入れ替え（本人の決定 2026-12-02 夕）に伴う人数の確認：
 * コントラバンド 12 人（DAY1）、インサイト・シグナル 11 人（DAY2）、テリトリー 10 人は 5 人×2 卓（DAY3）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { newSlot, runToEnd } from '../src/core/runner';
import { CONTRABAND, couriersOf, type CbState } from '../src/matches/contraband';
import { MATCHES } from '../src/matches/registry';
const engineOf = (id: string) => MATCHES[id];
import { freshState } from './helpers';

describe('日程の入れ替え：人数', () => {
  it('コントラバンド 12 人：捜査員 9・内通者 1・運び屋 2、班は 4・3・3 人', () => {
    const P12 = ALL_IDS.slice(0, 12) as CharId[];
    for (let seed = 1; seed <= 30; seed++) {
      const s = CONTRABAND.init(P12, Rng.from(seed)) as CbState;
      expect(P12.filter((p) => s.role[p] === 'inv').length).toBe(9);
      expect(P12.filter((p) => s.role[p] === 'mole').length).toBe(1);
      expect(couriersOf(s).length).toBe(2);
      const sizes = [0, 1, 2].map((i) => P12.filter((p) => s.squad[p] === i).length).sort();
      expect(sizes).toEqual([3, 3, 4]);
    }
  });
  it('コントラバンド 12 人を最後まで自動対戦できる', () => {
    const state = freshState(3);
    const slot = newSlot(state, 'crown_contraband', ALL_IDS.slice(0, 12) as CharId[], 'free');
    runToEnd(state, slot);
    expect(CONTRABAND.done(slot.state)).toBe(true);
    expect(CONTRABAND.ranking(slot.state).flat().length).toBe(12);
  }, 60000);
  for (const id of ['crown_insight', 'crown_signal']) {
    it(`${id} 11 人を最後まで自動対戦できる（シグナルは全員が 1 回ずつ出題で 11 ラウンド）`, () => {
      const state = freshState(4);
      const P11 = ALL_IDS.slice(0, 11) as CharId[];
      const slot = newSlot(state, id, P11, 'free');
      runToEnd(state, slot);
      const eng = engineOf(id);
      expect(eng.done(slot.state)).toBe(true);
      expect(eng.ranking(slot.state).flat().length).toBe(11);
      if (id === 'crown_signal') expect((slot.state as { setters: string[] }).setters.length).toBe(11);
    }, 60000);
  }
  it('テリトリー 10 人は 5 人×2 卓', () => {
    const s = engineOf('ct').init(ALL_IDS.slice(0, 10) as CharId[], Rng.from(2), {}) as { tables: { members: string[] }[] };
    expect(s.tables.map((t) => t.members.length)).toEqual([5, 5]);
  });
});
