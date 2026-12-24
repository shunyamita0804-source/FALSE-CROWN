import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { newSlot, runToEnd } from '../src/core/runner';
import { freshState } from './helpers';
import { ALL_IDS } from '../src/data/characters';
import { ASM, ASM_ENGINE, ASM_ROUNDS, limitTenths, type AsmState } from '../src/matches/asm';
import { t } from '../src/i18n/i18n';

/** アセンブルパズル：画面に出る「完成」「残りの割合」「何で上か」「あと何点」が、記録と合っているか */
const sum = (L: number[]) => L.reduce((a, b) => a + b, 0);

describe('アセンブルパズルの文と結果', () => {
  it('順位の理由と点差は、記録から計算し直しても同じ', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 24; seed++) {
      const g = freshState(seed), slot = newSlot(g, 'asm', [...ALL_IDS].slice(0, 12), 'free');
      runToEnd(g, slot);
      const s = slot.state as AsmState, v = ASM_ENGINE.view(s, 'hero');
      expect(v.rows.length).toBe(12);
      v.rows.forEach((r, i) => {
        const R = v.results[r.id]!, up = v.rows[i - 1];
        expect(R.length).toBe(ASM_ROUNDS);
        expect(r.total).toBe(sum(R.map((x) => x.score)));
        expect(r.count).toBe(R.filter((x) => x.complete).length);
        R.forEach((x, k) => {
          expect(x.complete).toBe(x.covered === x.free);
          if (x.complete) expect(x.score).toBeGreaterThanOrEqual(ASM.completeBase); else { expect(x.score).toBeLessThan(ASM.completeBase); expect(x.score).toBeLessThanOrEqual(ASM.partialMax); }
          expect(x.tenths).toBeLessThanOrEqual(limitTenths(k));
        });
        expect(r.rank).toBe(i + 1);
        if (!up) { expect(r.by).toBeNull(); return; }
        seen.add(r.by!);
        expect(r.gap).toBe(up.total - r.total);
        expect(r.by === 'score').toBe(up.total > r.total);
        if (r.by === 'count') expect(up.count).toBeGreaterThan(r.count);
        if (r.by === 'time') { expect(up.count).toBe(r.count); expect(up.time).toBeLessThan(r.time); }
        if (r.by === 'lottery') expect(v.lottery.indexOf(up.id)).toBeLessThan(v.lottery.indexOf(r.id));
      });
    }
    expect(seen.has('score')).toBe(true);
  }, 60000);
  it('同点の時の決め方の説明は、実際に比べる順番と同じ', () => {
    const p = [...ALL_IDS].slice(0, 2), text = t('asmv.tieOrder');
    const order = ['完成数', '合計時間', '後のラウンド', '抽選'].map((x) => text.indexOf(x));
    expect(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1]!))).toBe(true);
    const by = (a: [boolean, number, number][], b: [boolean, number, number][]) => {
      const mk = (L: [boolean, number, number][]) => L.map(([complete, tenths, score]) => ({ complete, tenths, score, covered: 0, free: 1 }));
      const s = { ...(ASM_ENGINE.init(p, Rng.from(1), {} as never) as AsmState), results: { [p[0]!]: mk(a), [p[1]!]: mk(b) } } as AsmState;
      return ASM_ENGINE.view(s, 'spectator').rows[1]!.by;
    };
    expect(by([[true, 100, 900], [false, 0, 100]], [[true, 100, 500], [true, 50, 500]])).toBe('count');
    expect(by([[true, 100, 500]], [[true, 90, 500]])).toBe('time');
    expect(by([[true, 90, 400], [true, 90, 600]], [[true, 90, 600], [true, 90, 400]])).toBe('round');
    expect(by([[true, 90, 500]], [[true, 90, 500]])).toBe('lottery');
  });
});
