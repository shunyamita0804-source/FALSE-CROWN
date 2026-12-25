import { describe, expect, it } from 'vitest';
import { CAST_SIZE, POOL_IDS, TWINS } from '../src/data/characters';
import { HALL_BG, HALL_SPOTS, HERO_SPOT, hallOrder } from '../src/core/hallorder';

/** 開会式の広間に並ぶ後ろ姿（2026-12-25） */
describe('開会式の並び順', () => {
  const casts = Array.from({ length: 300 }, (_, k) => {
    const pool = POOL_IDS.map((id, i) => ({ id, r: Math.sin((k + 1) * 97.3 + i * 13.7) })).sort((a, b) => a.r - b.r).map((x) => x.id).filter((id) => !(TWINS as readonly string[]).includes(id));
    return k % 2 ? [...TWINS, ...pool.slice(0, CAST_SIZE - 2)] : pool.slice(0, CAST_SIZE);
  });
  it('12 人全員が 1 度ずつ並び、主人公は決まった場所に立つ', () => {
    expect(HALL_SPOTS.length).toBe(CAST_SIZE + 1);
    for (const c of casts) {
      const o = hallOrder(c);
      expect([...o].sort()).toEqual([...c, 'hero'].sort());
      expect(o[HERO_SPOT]).toBe('hero');
    }
  });
  it('同じ顔ぶれなら、渡す順が違っても同じ並び', () => {
    for (const c of casts) expect(hallOrder([...c].reverse())).toEqual(hallOrder(c));
  });
  it('双子は隣どうし', () => {
    for (const c of casts.filter((x) => x.includes(TWINS[0]))) {
      const o = hallOrder(c);
      expect(o.indexOf(TWINS[1]) - o.indexOf(TWINS[0])).toBe(1);
    }
  });
  it('立つ場所は左右対称で、左から右へ並ぶ', () => {
    HALL_SPOTS.forEach((p, i) => {
      const q = HALL_SPOTS[HALL_SPOTS.length - 1 - i];
      expect(p.x + q.x).toBe(HALL_BG.w);
      if (i) expect(p.x).toBeGreaterThan(HALL_SPOTS[i - 1].x);
    });
  });
});
