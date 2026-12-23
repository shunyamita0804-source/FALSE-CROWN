import { afterEach, describe, expect, it } from 'vitest';
import { WP_STANDS } from '../src/matches/wp_podium';
import { ALL_IDS } from '../src/data/characters';
import { furnitureOf, setMatchFurniture } from '../src/world/furniture';
import { collisionOf, placeIn, setPathTo } from '../src/world/sim';
import { freshState } from './helpers';
afterEach(() => setMatchFurniture(null));
// 12-22 本人（動画）「この台が貫通できます」：2番と5番の台は当たり判定が足元の升にほとんど掛からず、通り抜けられた
describe('DAY8の演台は通り抜けられない', () => {
  it('5台とも、台の立っている升が通れない', () => {
    setMatchFurniture('wp');
    const g = freshState(1), grid = collisionOf(g, 'main_arena');
    const podiums = furnitureOf('main_arena')!.props.filter((p) => /^wp_podium_\d$/.test(p.id));
    expect(podiums).toHaveLength(5);
    for (const p of podiums) {
      const x = Math.floor((p.x + p.w / 2) / 64), foot = Math.floor((p.y + p.h - 24) / 64);
      expect(grid[foot][x], `${p.id} (${x},${foot})`).toBe(true);
    }
  });
  it('5人の立ち位置は空いていて、集合の場所から歩いて行ける', () => {
    setMatchFurniture('wp');
    const g = freshState(1);
    for (const [i, s] of WP_STANDS.entries()) {
      placeIn(g, ALL_IDS[i], 'main_arena', { x: 18, y: 11 });
      expect(collisionOf(g, 'main_arena')[s.y][s.x]).toBe(false);
      expect(setPathTo(g, g.actors[ALL_IDS[i]], s.x, s.y)).toBe(true);
    }
  });
});
