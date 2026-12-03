import { describe, expect, it } from 'vitest';
import { isMealSeat } from '../src/npc/brain';
import { FURNITURE, furnitureOf, mealImage, seatsOf } from '../src/world/furniture';
import { ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { seatTile } from '../src/world/seats';
import { collisionOf } from '../src/world/sim';
import { freshState } from './helpers';

/**
 * リビングの食卓は 8 人掛けで、上には何も置かない（2026-12-03 本人。data/living_table8.json）。
 * furniture.json は納品の 12 人掛けのままで、読み込みの時に差分を当てる。
 */
const R = 'dining';
const T = 64;
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const footIn = (poly: number[][], t: { x: number; y: number }) => inPoly(poly, t.x * T + T / 2, t.y * T + T - 10);

describe('リビングの食卓（8 人掛け・上に何も置かない）', () => {
  it('長辺 3 席ずつ＋両端 1 席ずつ。食卓は 560px で中心は納品と同じ、長辺の椅子は納品の 2〜4 番目の位置', () => {
    const raw = FURNITURE[R];
    const center = (p: { x: number; w: number }) => p.x + p.w / 2;
    const f = furnitureOf(R)!;
    const table = f.props.find((p) => p.id === 'dining_table_01')!;
    expect(table.w).toBe(560);
    expect(center(table)).toBe(center(raw.props.find((p) => p.id === 'dining_table_01')!));
    const keep = ['dining_north_2', 'dining_north_3', 'dining_north_4', 'dining_south_2', 'dining_south_3', 'dining_south_4'];
    expect(keep.map((id) => f.props.find((p) => p.id === id)!.x)).toEqual(keep.map((id) => raw.props.find((p) => p.id === id)!.x));
    for (const id of ['dining_north_1', 'dining_south_1', 'dining_north_5', 'dining_south_5']) {
      expect(f.props.some((p) => p.id === id), id).toBe(false);
      expect(f.colliders.some((c) => c.id === id), id).toBe(false);
    }
    const meal = seatsOf(R).filter((q) => isMealSeat(R, q));
    expect(meal.map((q) => q.id).sort()).toEqual(['dining_E', 'dining_N2', 'dining_N3', 'dining_N4', 'dining_S2', 'dining_S3', 'dining_S4', 'dining_W']);
    // 両端の椅子は食卓の端からの距離が納品と同じ
    const w = f.props.find((p) => p.id === 'dining_west')!;
    const e = f.props.find((p) => p.id === 'dining_east')!;
    expect(table.x - w.x).toBe(120);
    expect(e.x - (table.x + table.w)).toBe(10);
    // ソファ・読書席はそのまま（全部で 16 席）
    expect(seatsOf(R).length).toBe(16);
  });

  it('天板には何も置かない：どの時間も何も無い天板の絵', () => {
    const table = furnitureOf(R)!.props.find((p) => p.id === 'dining_table_01')!;
    expect(table.img).toBe('props/lifeprops/dining_table8_bare');
    for (const art of [null, 'breakfast', 'dinner', 'used'] as const) expect(mealImage(table, art)).toBe('props/lifeprops/dining_table8_bare');
  });

  it('席の立つ位置は扉の前に入らず、重ならず、どの出入口からも歩いて行ける', () => {
    const f = furnitureOf(R)!;
    const s = freshState(1);
    const g = collisionOf(s, R);
    const ex = f.exits as unknown as { id: string; apron: number[][] }[];
    const doorTiles = new Set(ROOMS[R].doors.flatMap((d) => d.tiles).map((t) => `${t.x},${t.y}`));
    const used = new Map<string, string>();
    const bad: string[] = [];
    for (const q of seatsOf(R)) {
      const t = seatTile(q);
      const k = `${t.x},${t.y}`;
      for (const e of ex) if (footIn(e.apron, t)) bad.push(`${q.id} の立つマスが ${e.id} の扉の前`);
      if (doorTiles.has(k)) bad.push(`${q.id} の立つマスが扉のマス`);
      if (used.has(k)) bad.push(`${q.id} と ${used.get(k)} の立つマスが同じ`);
      used.set(k, q.id);
      if (g[t.y]?.[t.x] !== false) bad.push(`${q.id} の立つマス (${k}) が歩けない`);
      for (const d of ROOMS[R].doors) if (!findPath(g, d.tiles[0], t, undefined, 20000)) bad.push(`${d.id}→${q.id}`);
    }
    expect(bad).toEqual([]);
    expect(seatTile(seatsOf(R).find((q) => q.id === 'dining_W')!)).toEqual({ x: 10, y: 11 });
    expect(seatTile(seatsOf(R).find((q) => q.id === 'dining_E')!)).toEqual({ x: 24, y: 11 });
  });
});
