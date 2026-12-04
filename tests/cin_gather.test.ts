import { describe, expect, it } from 'vitest';
import { collisionOf } from '../src/world/sim';
import { GATHER_HERO, GATHER_ROWS, HALL_SCREEN } from '../src/world/hallspots';
import { furnitureOf } from '../src/world/furniture';
import { freshState } from './helpers';

/** インサイトのお題の発表：全員がホールの大型スクリーンの前に並ぶ（2026-12-04 本人：受付の前に集まっていた） */
describe('インサイトの集合', () => {
  it('並ぶ所は歩ける床で、重ならず、スクリーンの幅の前にある', () => {
    const g = collisionOf(freshState(1), 'main_arena');
    const b = furnitureOf('main_arena')!.board!;
    const all = [[GATHER_HERO.x, GATHER_HERO.y], ...GATHER_ROWS];
    expect(new Set(all.map(([x, y]) => `${x},${y}`)).size).toBe(all.length);
    expect(GATHER_ROWS.length).toBeGreaterThanOrEqual(11);
    for (const [x, y] of all) {
      expect(g[y][x], `${x},${y}`).toBe(false);
      expect(x * 64 + 32).toBeGreaterThanOrEqual(b.x - 64);
      expect(x * 64 + 32).toBeLessThanOrEqual(b.x + b.width + 64);
      expect(y).toBeLessThanOrEqual(9);
    }
    expect(HALL_SCREEN.x * 64).toBeGreaterThan(b.x);
    expect(HALL_SCREEN.x * 64).toBeLessThan(b.x + b.width);
  });
});
