/**
 * クラウン・テリトリー（DAY1 メインの候補、docs/ct.md）：ルールの決まりと、CPU だけの対戦の数字。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { boardOf, CT, CT_NUMS, CT_ROUNDS, occOf, placements, sizeOf, stockOf, type CtMove, type CtState } from '../src/matches/ct';
import { freshState } from './helpers';

const P12 = ALL_IDS.slice(0, 12) as CharId[];

function play(seed: number, players = P12, opts: Record<string, unknown> = {}) {
  const g = freshState(seed);
  const s = CT.init(players, Rng.from(seed), { priority: players, ...opts }) as CtState;
  const rng = Rng.from(seed * 7 + 1);
  for (let k = 0; k < 5000 && !CT.done(s); k++) {
    const p = CT.pending(s)[0];
    if (!p) throw new Error(`stuck at ${s.phase}`);
    let m = CT.ai(CT.view(s, p), buildCtx(g, p, 'ct', rng)) as CtMove;
    if (!CT.validate(s, p, m)) m = CT.defaultMove(s, p);
    CT.submit(s, p, m);
  }
  return { s, g };
}

describe('クラウン・テリトリー：決まり', () => {
  it('12 人は 6 人ずつ 2 卓、11 人は 6・5、8 人以下は 1 卓（卓の数はデータと opts.tables で変えられる）', () => {
    const a = CT.init(P12, Rng.from(1), {}) as CtState;
    expect(a.tables.map((x) => x.members.length)).toEqual([6, 6]);
    expect((CT.init(P12.slice(0, 11), Rng.from(1), {}) as CtState).tables.map((x) => x.members.length).sort()).toEqual([5, 6]);
    expect((CT.init(P12.slice(0, 8), Rng.from(1), {}) as CtState).tables.length).toBe(1);
    expect((CT.init(P12, Rng.from(1), { tables: 1 }) as CtState).tables.length).toBe(1);
  });
  it('駒は 1〜8 番（1〜4 番は 2 枚、5〜8 番は 1 枚）、番号が大きいほどマスが多い（同じか多い）', () => {
    expect(CT_NUMS).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (let i = 1; i < CT_NUMS.length; i++) expect(sizeOf(CT_NUMS[i])).toBeGreaterThanOrEqual(sizeOf(CT_NUMS[i - 1]));
    const s = CT.init(P12, Rng.from(2), {}) as CtState;
    expect(stockOf(s.tables[0])).toEqual({ 1: 2, 2: 2, 3: 2, 4: 2, 5: 1, 6: 1, 7: 1, 8: 1 });
  });
  it('くじ → 相談 → 取る（くじ順）→ 置く（番号の小さい順、同じ番号はくじ順）。置ける所があれば必ず置く', () => {
    const s = CT.init(P12, Rng.from(3), {}) as CtState;
    expect(s.phase).toBe('lottery');
    for (const p of P12) CT.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('talk');
    for (const p of P12) CT.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('pick');
    const tb = s.tables[0];
    expect(CT.pending(s)[0]).toBe(tb.order[0]);
    // 全員が 8 番を取ろうとしても、1 枚より多くは取れない
    for (let k = 0; k < 12; k++) {
      for (const p of CT.pending(s)) {
        const st = stockOf(s.tables[s.seat[p]]);
        const n = st[8] > 0 ? 8 : CT_NUMS.find((x) => st[x] > 0)!;
        CT.submit(s, p, { t: 'pick', num: n });
      }
      if (s.phase !== 'pick') break;
    }
    // v2（2026-12-15）：取った後の相談を挟む
    expect([s.phase, s.talkStep]).toEqual(['talk', 1]);
    for (const p of P12) CT.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('place');
    expect(Object.values(tb.picks).filter((n) => n === 8).length).toBe(1);
    const nums = tb.placeOrder.map((p) => tb.picks[p]);
    expect([...nums].sort((a, b) => a - b)).toEqual(nums);
    const first = tb.placeOrder[0];
    expect(CT.validate(s, first, { t: 'place', at: null, stone: null })).toBe(false);
    const at = placements(boardOf(0), tb.picks[first], occOf(tb))[0];
    expect(CT.validate(s, first, { t: 'place', at, stone: null })).toBe(true);
  });
  it('置いた駒の番号がそのまま点、置けなければ 0 点。3 ラウンドで終わる', () => {
    const { s } = play(11);
    expect(s.history.length).toBe(CT_ROUNDS);
    for (const h of s.history) for (const tb of h.tables) for (const pl of tb.placed) expect(pl.gain).toBe(pl.cells ? pl.num : 0);
    for (const p of P12) expect(s.totals[p]).toBe(s.history.reduce((a, h) => a + h.gain[p], 0));
    expect(CT.ranking(s).flat().length).toBe(12);
  });
});

describe('クラウン・テリトリー：CPU だけの対戦', () => {
  it('置けなかった駒の割合・番号ごとの成功率・取られ方（数字は docs/ct.md に写す）', () => {
    const N = Number(process.env.CT_N ?? 20);
    const byNum: Record<number, { taken: number; ok: number }> = Object.fromEntries(CT_NUMS.map((n) => [n, { taken: 0, ok: 0 }]));
    let fail = 0;
    let all = 0;
    let stones = 0;
    const spread: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const { s } = play(seed);
      for (const h of s.history) for (const tb of h.tables) for (const pl of tb.placed) {
        all++;
        byNum[pl.num].taken++;
        if (pl.cells) byNum[pl.num].ok++; else fail++;
        if (pl.stone !== null) stones++;
      }
      const tot = Object.values(s.totals);
      spread.push(Math.max(...tot) - Math.min(...tot));
    }
    const line = CT_NUMS.map((n) => `${n}:${byNum[n].taken}/${byNum[n].ok}`).join(' ');
    console.log(`置けなかった ${(fail / all).toFixed(2)}　石 ${(stones / all).toFixed(2)}　番号:取られた/置けた ${line}　最高と最低の差 平均 ${(spread.reduce((a, b) => a + b, 0) / N).toFixed(1)}`);
    expect(fail / all).toBeGreaterThan(0.05);
    expect(fail / all).toBeLessThan(0.5);
  }, 600_000);
});
