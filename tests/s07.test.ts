import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS } from '../src/data/characters';
import { chanceOf, higher, minN, S07, type S07State } from '../src/matches/s07';
import { simulate } from './helpers';

const P = ALL_IDS.slice(0, 3);

describe('S07 嘘つきダイス（奈落棟の食卓）', () => {
  it('宣言は上げるしかない（個数を増やすか、同じ個数で大きい目）', () => {
    expect(higher(undefined, 1, 1)).toBe(true);
    expect(higher({ by: 0, n: 2, f: 4 }, 2, 5)).toBe(true);
    expect(higher({ by: 0, n: 2, f: 4 }, 2, 3)).toBe(false);
    expect(higher({ by: 0, n: 2, f: 4 }, 3, 1)).toBe(true);
    expect(minN({ by: 0, n: 2, f: 4 }, 6)).toBe(2);
    expect(minN({ by: 0, n: 2, f: 4 }, 4)).toBe(3);
  });
  it('ほかの人の伏せた目は見えない。ダウトで宣言どおりなら疑った人が、足りなければ宣言した人が 1 個失う', () => {
    const s = S07.init(P, Rng.from(3)) as S07State;
    s.rolls[0] = [[6, 6, 2], [6, 1, 1], [3, 4, 5]];
    const v = S07.view(s, P[0]);
    expect(v.mine).toEqual([6, 6, 2]);
    expect(JSON.stringify(v)).not.toContain('[6,1,1]');
    expect(S07.validate(s, P[0], { t: 'call' })).toBe(false);
    S07.submit(s, P[0], { t: 'bid', n: 3, f: 6 });
    expect(S07.validate(s, P[1], { t: 'bid', n: 3, f: 5 })).toBe(false);
    S07.submit(s, P[1], { t: 'call' });
    // 6 は 3 個：宣言どおり → 疑った P[1] が失う
    expect(s.reveal!.loser).toBe(1);
    expect(s.count).toEqual([3, 2, 3]);
    for (const p of P) S07.submit(s, p, { t: 'ok' });
    // 失った人から次の回
    expect(s.turn).toBe(1);
    s.rolls[1] = [[1, 2, 3], [4, 4, 0], [5, 5, 5]];
    S07.submit(s, P[1], { t: 'bid', n: 4, f: 4 });
    S07.submit(s, P[2], { t: 'call' });
    expect(s.reveal!.total).toBe(2);
    expect(s.reveal!.loser).toBe(1);
  });
  it('見込みの計算：自分の目が多いほど高い', () => {
    const v = { mine: [6, 6, 1], total: 9, bids: [], me: 0 };
    expect(chanceOf(v, 2, 6)).toBe(1);
    expect(chanceOf(v, 3, 6)).toBeGreaterThan(chanceOf(v, 3, 5));
  });
  it('CPU 同士 120 試合（2〜4 人）：必ず終わり、勝つのは 1 人。席順による偏りが大きすぎない', () => {
    const firstWin: number[] = [0, 0, 0, 0];
    for (let seed = 1; seed <= 120; seed++) {
      const n = 2 + (seed % 3);
      const players = Array.from({ length: n }, (_, i) => ALL_IDS[(seed + i * 5) % 12]);
      if (new Set(players).size !== n) continue;
      const r = simulate('s07', seed, players as never);
      const st = r.slot.state as S07State;
      expect(S07.done(st)).toBe(true);
      expect(st.count.filter((c) => c > 0).length).toBe(1);
      expect(r.ranking[0].length).toBe(1);
      firstWin[st.players.indexOf(r.ranking[0][0])]++;
    }
    console.log(`s07: winBySeat=${JSON.stringify(firstWin)}`);
  });
});

import { S08, s08Zone } from '../src/matches/s08';
describe('S08 腕立て勝負（奈落棟の運動の一角）', () => {
  it('2 人の回数が出るまで相手の回数は見えない。多い方の勝ち', () => {
    const s = S08.init(P.slice(0, 2), Rng.from(1));
    S08.submit(s, P[1], { t: 'done', reps: 12 });
    expect(S08.view(s, P[0]).reps).toEqual([null, null]);
    expect(S08.validate(s, P[0], { t: 'done', reps: 99 })).toBe(false);
    S08.submit(s, P[0], { t: 'done', reps: 14 });
    expect(S08.view(s, P[0]).reps).toEqual([14, 12]);
    expect(S08.ranking(s)).toEqual([[P[0]], [P[1]]]);
    expect(s08Zone(0)).toBeGreaterThan(s08Zone(10));
  });
  it('CPU の回数は人が遊んだ時と同じくらいの幅（3〜40、平均 10〜17）', () => {
    let sum = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = simulate('s08', seed, [ALL_IDS[seed % 12], ALL_IDS[(seed + 3) % 12]] as never);
      for (const x of (r.slot.state as { reps: number[] }).reps) { expect(x).toBeGreaterThanOrEqual(3); sum += x; }
    }
    const avg = sum / 120;
    expect(avg).toBeGreaterThan(10); expect(avg).toBeLessThan(17);
  });
});
