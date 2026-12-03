import { describe, expect, it } from 'vitest';
import { genQuest, validateQuest, questSig, aSolutions, bShortest } from '../src/matches/quest_gen';

const PLAYERS = ['hero', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10'];
const SEEDS = Number(process.env.QUEST_SEEDS ?? 120);

describe('クラウン・クエストの問題生成', () => {
  it(`${SEEDS} 個の種で、全部の問題が検証を通る`, () => {
    const t0 = Date.now();
    const stats = { clues: [] as number[], dist: [] as number[], spread: [] as number[], sols: [] as number[] };
    const sigs = new Set<string>();
    for (let s = 1; s <= SEEDS; s++) {
      const q = genQuest(s * 7919, PLAYERS);
      expect(validateQuest(q, PLAYERS)).toEqual([]);
      sigs.add(questSig(q));
      stats.clues.push(q.a.clues.length);
      const ds = PLAYERS.map((p) => q.b.dist[p]);
      stats.dist.push(...ds);
      stats.spread.push(Math.max(...ds) - Math.min(...ds));
      stats.sols.push(...PLAYERS.map((p) => q.c.sols[p]));
    }
    expect(sigs.size).toBe(SEEDS);
    const avg = (a: number[]) => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
    console.log(`quest gen ${SEEDS} seeds ${Date.now() - t0}ms clues avg ${avg(stats.clues)} B dist avg ${avg(stats.dist)} spread avg ${avg(stats.spread)} C sols avg ${avg(stats.sols)}`);
  }, 600_000);
  it('同じ種なら同じ問題、前の周回と同じ問題は避ける', () => {
    const a = genQuest(42, PLAYERS);
    const b = genQuest(42, PLAYERS);
    expect(questSig(a)).toBe(questSig(b));
    const c = genQuest(42, PLAYERS, [questSig(a)]);
    const [a1, b1, c1] = questSig(a).split('|');
    const [a2, b2, c2] = questSig(c).split('|');
    expect(a1 === a2 || b1 === b2 || c1 === c2).toBe(false);
  });
  it('A は全部のヒントで 1 つに決まり、B は全員がゴールできる', () => {
    const q = genQuest(5, PLAYERS);
    expect(aSolutions(q.a.clues)).toBe(1);
    for (const p of PLAYERS) expect(bShortest(q.b, q.b.req[p])).toBeGreaterThan(0);
  });
});
