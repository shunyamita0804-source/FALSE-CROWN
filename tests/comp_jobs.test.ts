import { describe, expect, it, vi } from 'vitest';
import { Rng } from '../src/core/rng';
import { COMP, type CompJob, type CompState } from '../src/matches/comp';
import type { CharId } from '../src/data/characters';
vi.mock('../src/ui/games/comp/ctx', () => ({ GN: {} }));
import { GN } from '../src/ui/games/comp/ctx';
import { TRAY_LOW, trayBoxes } from '../src/ui/games/comp/devtray';
import { initGen } from '../src/ui/games/comp/gen';

/** 社員の仕事3つ：決めた手は戻せない。閉じて開き直しても、同じ盤の続き */
initGen();
const TOOLS: Record<string, string[]> = { sales: ['shoes', 'cart'], dev: ['lens', 'box'], pr: ['list', 'mega'] };

describe('仕事の盤', () => {
  it.each(['sales', 'dev', 'pr'])('%s：保存できる形にしても、同じ盤に戻る', (k) => {
    for (const lv of [0, 3]) {
      const m = GN.get(k, lv, 0, [], 60), z = GN.unpack(k, JSON.parse(JSON.stringify(GN.pack(m))));
      expect(z.all).toBe(m.all); expect(z.sol).toEqual(m.sol);
      if (k === 'sales') { expect(z.D).toEqual(m.D); expect(z.cut).toEqual(m.cut); expect(m.sol.seq.reduce((s: unknown, i: number) => GN.sales.step(z, s, i), GN.sales.s0(z)).got).toBe(m.sol.got); }
      if (k === 'dev') expect(GN.dev.score(z, z.sol.pos).s).toBe(m.sol.got);
      if (k === 'pr') expect(GN.pr.run(z, z.sol.L)).toBe(m.sol.got);
    }
  });
  it.each(['sales', 'dev', 'pr'])('%s：道具が2つあっても、100%にはならない', (k) => {
    for (let i = 0; i < 6; i++) { const m = GN.get(k, i % 4, i % 4, TOOLS[k]); expect(m.top).toBeLessThan(0.99); expect(m.top).toBeGreaterThan(0.75); }
  }, 60000);
});

describe('開発の部品箱', () => {
  it('部品は何個でも、画面の下端から離れた所に、重ならずに並ぶ', () => {
    for (let L = 0; L < 4; L++) for (let i = 0; i < 40; i++) {
      const m = GN.dev.make(i % 4, L); GN.tool(m, ['box']);
      const n = m.parts.length, low = 16 + Math.floor(329 / m.W) * 5, B = trayBoxes(n, low);
      expect(B).toHaveLength(n);
      B.forEach((a, j) => {
        expect(a.y + a.h).toBeLessThanOrEqual(TRAY_LOW); expect(a.x + a.w).toBeLessThanOrEqual(600); expect(Math.min(a.w, a.h)).toBeGreaterThan(60);
        if (a.x < 350) expect(a.y).toBeGreaterThan(low + 7); // 基板の枠にも重ならない
        B.slice(j + 1).forEach((b) => expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true));
      });
    }
  });
});

describe('仕事の控え', () => {
  const P = ['hero', 'coco', 'watt', 'max', 'rosalie', 'chloe', 'yuria', 'lance'] as CharId[];
  const at1 = (): CompState => {
    const s = COMP.init(P, Rng.from(5)); COMP.submit(s, 'hero', { t: 'role', role: null, bid: 0 });
    COMP.submit(s, 'hero', { t: 'step', at: 1, g: structuredClone(s.g!), ui: {} }); return s;
  };
  const job = (l: number[][], a?: number, m: Record<string, unknown> = { all: 9 }): CompJob => ({ d: 'dev', m, l, ...(a === undefined ? {} : { a }) });
  const ok = (s: CompState, j: CompJob, at = s.at) => COMP.validate(s, 'hero', { t: 'job', at, job: j });
  it('手は増えるだけで、減らす・替える・終えてから続けることはできない', () => {
    const s = at1(); COMP.submit(s, 'hero', { t: 'job', at: 1, job: job([]) }); COMP.submit(s, 'hero', { t: 'job', at: 1, job: job([[0, 1, 2, 3]]) });
    expect(ok(s, job([[0, 1, 2, 3], [1, 0, 0, 0]]))).toBe(true);
    expect(ok(s, job([]))).toBe(false); expect(ok(s, job([[0, 1, 2, 4]]))).toBe(false); expect(ok(s, { ...job([[0, 1, 2, 3]]), d: 'pr' })).toBe(false);
    COMP.submit(s, 'hero', { t: 'open', at: 1 }); expect(s.job!.l).toEqual([[0, 1, 2, 3]]);
    COMP.submit(s, 'hero', { t: 'job', at: 1, job: job([[0, 1, 2, 3]], 0.4) }); expect(ok(s, job([[0, 1, 2, 3]], 0.9))).toBe(false);
  });
  it('盤の取り替えはできない', () => { const s = at1(); COMP.submit(s, 'hero', { t: 'job', at: 1, job: job([]) }); expect(ok(s, job([], undefined, { all: 10 }))).toBe(false); });
  it('仕事の場面が終わると消える。ほかの場面では出せない', () => {
    const s = at1(); COMP.submit(s, 'hero', { t: 'job', at: 1, job: job([], 0.5) });
    COMP.submit(s, 'hero', { t: 'step', at: 2, g: structuredClone(s.g!), ui: {} }); expect(s.job).toBeUndefined(); expect(ok(s, job([]))).toBe(false);
    const z = at1(); COMP.submit(z, 'hero', { t: 'job', at: 1, job: job([]) }); COMP.submit(z, 'hero', { t: 'auto' }); expect(z.job).toBeUndefined();
  });
});
