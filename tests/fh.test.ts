/**
 * フォールス・ハンド（DAY5 のクラウン・マッチ、docs/fh.md）：決まりと、CPU だけの対戦の数字。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { FH, FH_MAX_VS, FH_ROUNDS, FH_TOTAL, handTotal, type FhMove, type FhState } from '../src/matches/fh';
import { freshState } from './helpers';

const P8 = ALL_IDS.slice(0, 8) as CharId[];

function play(seed: number, players = P8) {
  const g = freshState(seed);
  const s = FH.init(players, Rng.from(seed), { priority: players }) as FhState;
  const rng = Rng.from(seed * 7 + 1);
  for (let k = 0; k < 20000 && !FH.done(s); k++) {
    const p = FH.pending(s)[0];
    if (!p) throw new Error(`stuck at ${s.phase} r${s.round}`);
    let m = FH.ai(FH.view(s, p), buildCtx(g, p, 'fh', rng)) as FhMove;
    if (!FH.validate(s, p, m)) m = FH.defaultMove(s, p);
    FH.submit(s, p, m);
  }
  return { s, g };
}

const A = P8[0], B = P8[1];
function pair(s: FhState) {
  const before = s.challenges.length;
  FH.submit(s, A, { t: 'challenge', to: B });
  FH.submit(s, B, { t: 'answer', id: s.challenges[before].id, yes: true });
}

describe('フォールス・ハンド：決まり', () => {
  it('手札は 3 色×4 枚、申し込みを受けると組になる', () => {
    const s = FH.init(P8, Rng.from(1), {}) as FhState;
    expect(handTotal(s.hands[A])).toBe(FH_TOTAL);
    pair(s);
    expect(s.pairs).toEqual([{ a: A, b: B }]);
    // 組んだ人へは、ほかの人は申し込めない
    expect(FH.validate(s, P8[2], { t: 'challenge', to: A })).toBe(false);
  });
  it('同じ札は 2 人とも 1 枚、勝ちは 2 枚（出した札＋好きな 1 枚）、負けは 0 枚で札は戻る', () => {
    const s = FH.init([A, B], Rng.from(2), {}) as FhState;
    pair(s);
    // 相談では札を選べない。2 人とも相談を終えると対戦画面
    expect(FH.validate(s, A, { t: 'pick', color: 'red' })).toBe(false);
    FH.submit(s, A, { t: 'ready' });
    FH.submit(s, B, { t: 'ready' });
    expect(s.phase).toBe('duel');
    FH.submit(s, A, { t: 'pick', color: 'red' });
    FH.submit(s, B, { t: 'pick', color: 'red' });
    FH.submit(s, A, { t: 'ready' });
    FH.submit(s, B, { t: 'ready' });
    expect(s.phase).toBe('reveal');
    expect([handTotal(s.hands[A]), handTotal(s.hands[B])]).toEqual([11, 11]);
    FH.submit(s, A, { t: 'ready' });
    FH.submit(s, B, { t: 'ready' });
    pair(s);
    FH.submit(s, A, { t: 'ready' });
    FH.submit(s, B, { t: 'ready' });
    FH.submit(s, A, { t: 'pick', color: 'red' });
    FH.submit(s, B, { t: 'pick', color: 'green' });
    FH.submit(s, A, { t: 'ready' });
    FH.submit(s, B, { t: 'ready' });
    expect(s.extraDue[A]).toBe(true);
    expect(FH.validate(s, A, { t: 'ready' })).toBe(false);
    FH.submit(s, A, { t: 'extra', color: 'blue' });
    expect(s.hands[A]).toEqual({ red: 2, blue: 3, green: 4 });
    expect(handTotal(s.hands[B])).toBe(11);
    // もう 1 枚の色は本人だけに見える
    expect(FH.view(s, B).log[1].bouts[0].extra).toBeUndefined();
    expect(FH.view(s, A).log[1].bouts[0].extra).toBe('blue');
  });
  it('組めない人は締切まで待つだけ。対戦画面は組んだ 2 人だけ', () => {
    const s = FH.init(P8.slice(0, 3), Rng.from(3), {}) as FhState;
    pair(s);
    for (const p of P8.slice(0, 3)) FH.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('duel');
    expect(FH.pending(s)).toEqual([A, B]);
    FH.submit(s, A, { t: 'ready' });
    FH.submit(s, B, { t: 'ready' });
    expect(s.phase).toBe('reveal');
    expect(s.log[0].idle).toEqual([P8[2]]);
  });
  it(`同じ相手とは ${FH_MAX_VS} 回まで。上限の相手には申し込めない`, () => {
    const s = FH.init([A, B, P8[2]], Rng.from(4), {}) as FhState;
    for (let i = 0; i < FH_MAX_VS; i++) {
      expect(FH.validate(s, A, { t: 'challenge', to: B })).toBe(true);
      pair(s);
      for (const p of [A, B, P8[2]]) FH.submit(s, p, { t: 'ready' });
      FH.submit(s, A, { t: 'pick', color: 'red' });
      FH.submit(s, B, { t: 'pick', color: 'red' });
      FH.submit(s, A, { t: 'ready' });
      FH.submit(s, B, { t: 'ready' });
      for (const p of [A, B, P8[2]]) FH.submit(s, p, { t: 'ready' });
    }
    expect(FH.validate(s, A, { t: 'challenge', to: B })).toBe(false);
    expect(FH.validate(s, A, { t: 'challenge', to: P8[2] })).toBe(true);
    expect(FH.view(s, A).met[B]).toBe(FH_MAX_VS);
  });
});

describe('フォールス・ハンド：CPU だけの対戦', () => {
  const N = Number(process.env.FH_SIM ?? 200);
  for (const n of [8, 9]) {
    it(`${n} 人：必ず終わり、全員が順位に並ぶ（${N} 試合）`, () => {
      let rounds = 0, outs = 0, deals = 0, broken = 0, bouts = 0, same = 0, fullRounds = 0, fullIdle = 0;
      const ends: Record<string, number> = {};
      for (let i = 0; i < N; i++) {
        const players = ALL_IDS.slice(0, n) as CharId[];
        const { s } = play(1000 + i * 13 + n, players);
        expect(FH.done(s)).toBe(true);
        const rank = FH.ranking(s).flat();
        expect(new Set(rank).size).toBe(n);
        expect(s.round).toBeLessThan(FH_ROUNDS);
        for (const p of players) expect(handTotal(s.hands[p])).toBeGreaterThanOrEqual(0);
        rounds += s.round + 1;
        outs += Object.keys(s.outAt).length;
        ends[s.end ?? '?'] = (ends[s.end ?? '?'] ?? 0) + 1;
        // 全員が手札を持っている間（誰も上がっていない）のラウンドで、組めずにあぶれた人数
        for (const r of s.log) if (r.bouts.length * 2 + r.idle.length === n) { fullRounds++; fullIdle += r.idle.length; }
        for (const r of s.log) for (const b of r.bouts) {
          bouts++;
          if (!b.winner) same++;
          if (b.deal) { deals++; if (b.ca !== b.deal || b.cb !== b.deal) broken++; }
        }
      }
      // 数字の目安（docs/fh.md に残す）
      console.log(`fh ${n}人 ${N}試合: 平均 ${(rounds / N).toFixed(1)} ラウンド・上がり ${(outs / N).toFixed(1)} 人・同じ札 ${(same / bouts * 100).toFixed(0)}%・合意 ${(deals / bouts * 100).toFixed(0)}%・合意の破り ${(broken / Math.max(1, deals) * 100).toFixed(0)}%・全員残りのラウンドのあぶれ ${(fullIdle / Math.max(1, fullRounds)).toFixed(2)} 人・終わり方 ${JSON.stringify(ends)}`);
      // 8 人（偶数）なら、全員が残っている間はほぼ全員が組める
      // （同じ相手の上限があるので、終盤に残った 2 人がもう当たれない時だけ、あぶれる。12-12：1 ラウンドあたり 0.05 人）
      if (n % 2 === 0) expect(fullIdle / Math.max(1, fullRounds)).toBeLessThan(0.15);
    });
  }
});
