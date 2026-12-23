import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS } from '../src/data/characters';
import { H01, h01Candidates, type H01State } from '../src/matches/h01';
import { SAFE_COUNT, safePuzzle } from '../src/story/safe_puzzles';

const ALL = [0, 1, 2, 3, 4, 5];
const NUMS = Array.from({ length: SAFE_COUNT }, (_, i) => i + 1);

describe('賢者の金庫の問題集', () => {
  it('30 組以上あり、答えは全部違う。前の版の答えとも違う', () => {
    expect(SAFE_COUNT).toBeGreaterThanOrEqual(30);
    const answers = NUMS.map((n) => safePuzzle(n).answer);
    expect(new Set([...answers, safePuzzle(0).answer]).size).toBe(SAFE_COUNT + 1);
  });
  it('どの組も、6 つの条件を満たす数は答え 1 つだけ。どの条件を抜いても 1 つに決まらない', () => {
    for (const n of NUMS) {
      expect(h01Candidates(n), String(n)).toEqual([safePuzzle(n).answer]);
      for (const skip of ALL.slice(1)) expect(h01Candidates(n, ALL.filter((i) => i !== skip)).length, `${n} ${skip}`).toBeGreaterThan(1);
    }
  });
  it('条件 1 つだけでは、どの桁も決まらない（前の「4 桁目は 1」のような条件が無い）', () => {
    for (const n of NUMS) for (const only of ALL.slice(1)) {
      const c = h01Candidates(n, [0, only]);
      for (let i = 0; i < 6; i++) expect(new Set(c.map((x) => x[i])).size, `${n} ${only} ${i}`).toBeGreaterThan(1);
    }
  });
  it('条件の文に、入れ忘れや答えが無い。画面に渡す中身にも答えは無い', () => {
    for (const n of NUMS) {
      const s = H01.init([ALL_IDS[0]], Rng.from(1), { q: n }) as H01State;
      const v = H01.view(s, ALL_IDS[0]);
      expect(v.clues).toHaveLength(6);
      for (const c of v.clues) expect(c, String(n)).not.toMatch(/[{}]|undefined|NaN|safe\./);
      expect(JSON.stringify(v)).not.toContain(safePuzzle(n).answer);
      H01.submit(s, ALL_IDS[0], { t: 'try', code: safePuzzle(n).answer });
      expect(s.solved).toBe(true);
    }
  });
});
