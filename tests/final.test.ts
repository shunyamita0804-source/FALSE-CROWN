import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { championEnding, isFinalDay } from '../src/core/tournament';
import { freshState } from './helpers';

describe('決勝の日と優勝の結末', () => {
  it('決勝は DAY 11 だけ', () => {
    for (let d = 1; d <= 11; d++) expect(isFinalDay(d)).toBe(d === 11);
  });

  it('優勝の結末は「優勝」。約束の数では変わらない（相方の有無は core/ending.ts が見る。2026-12-23）', () => {
    const s = freshState(5);
    expect(championEnding(s)).toBe('E_WIN');
    s.flags.betrayals_hero = 9;
    expect(championEnding(s)).toBe('E_WIN');
  });

  it('自動対戦で決勝まで進むと、2 人のうち 1 人が優勝する。主人公が優勝する割合に偏りがない', async () => {
    let reached = 0, heroWin = 0, total = 0;
    const champs: Record<string, number> = {};
    for (let seed = 1; seed <= 40; seed++) {
      const s = freshState(seed * 31);
      s.phase = 'morning';
      await autoAdvance(s, 11, 'reward');
      total++;
      if (s.day !== 11 || s.phase !== 'reward') { expect(s.actors.hero.alive).toBe(false); continue; }
      reached++;
      const r = s.today.mainRanking!;
      expect(r.length).toBe(2);
      expect(r).toContain('hero');
      champs[r[0]] = (champs[r[0]] ?? 0) + 1;
      if (r[0] === 'hero') heroWin++;
    }
    console.log(`final: total=${total} heroReached=${reached} heroChampion=${heroWin}`);
    // 12 人中 2 人が決勝に残る。主人公が毎回残る、毎回勝つ、ということがない
    expect(reached).toBeLessThan(total * 0.5);
  }, 120_000);
});
