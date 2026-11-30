import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { furnitureOf, seatsOf } from '../src/world/furniture';
import { ROOMS } from '../src/world/maps';

// 建物担当の納品（2026-11-30）：リビングとゲームホールの手前の壁・柱の前景。
// 絵が背景と同じ画素であることは scripts/check-front-wall.py（Python）で確かめる
describe('手前の壁の前景（リビング・ゲームホール）', () => {
  const cases = [
    { room: 'dining', image: 'props/living/front_wall_foreground', y: 943 },
    { room: 'main_arena', image: 'props/hall/front_wall_foreground', y: 908 },
  ];
  for (const c of cases) {
    it(`${c.room}: 前景は原寸・同じ原点で、人物（足元）と席より上に描く`, () => {
      const r = ROOMS[c.room];
      const d = r.decals?.find((x) => x.image === c.image);
      expect(d).toBeTruthy();
      expect(existsSync(`public/assets/${c.image}.png`)).toBe(true);
      expect([d!.x, d!.y, d!.w, d!.y + d!.h]).toEqual([0, c.y, 4096, 1152]);
      expect(d!.underlay).toBeUndefined();
      // 一番下の歩けるマスの足元（マスの上から 54px）より上の層
      const maxFoot = Math.max(...r.walk.map((w) => w[3] * 64 + 54));
      expect(d!.depth).toBeGreaterThan(maxFoot);
      for (const s of seatsOf(c.room)) expect(d!.depth).toBeGreaterThan(s.hip[1]);
      for (const p of furnitureOf(c.room)?.props ?? []) expect(d!.depth).toBeGreaterThan(Math.max(p.depth, p.fg?.depth ?? 0));
    });
  }
  it('ゲームホール：動く鉄格子は前景の後（上）に描く', () => {
    const g = furnitureOf('main_arena')!.gate!;
    const d = ROOMS.main_arena.decals!.find((x) => x.image === 'props/hall/front_wall_foreground')!;
    expect(g.depth).toBeGreaterThan(d.depth);
  });
});
