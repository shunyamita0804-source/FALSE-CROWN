import { afterEach, describe, expect, it } from 'vitest';
import { aliveIds } from '../src/core/state';
import { morningLeft, CLOCK } from '../src/core/clock';
import { isMealSeat, tickNpcs } from '../src/npc/brain';
import { furnitureOf, livingTable, setLivingTable, seatsOf } from '../src/world/furniture';
import { ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { seatTile, syncLivingTable } from '../src/world/seats';
import { collisionOf, placeIn, setRouteTo } from '../src/world/sim';
import { freshState } from './helpers';

/**
 * リビングの食卓の 8 人掛け（2026-12-03 本人「生活棟は最大 8 人」。data/living_table8.json）。
 * DAY1 のメインマッチ前は 12 人全員が生活棟にいるので 12 人掛け、棟分けで 8 人以下になったら 8 人掛け。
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

describe('リビングの食卓：生活棟の人数で 12 人掛け／8 人掛け', () => {
  afterEach(() => setLivingTable(12));

  it('DAY1 のメインマッチ前（12 人全員が生活棟）は 12 人掛け、棟分けで監獄棟へ 4 人行くと 8 人掛け', () => {
    const s = freshState(1);
    syncLivingTable(s);
    expect(livingTable()).toBe(12);
    expect(seatsOf(R).filter((q) => isMealSeat(R, q)).length).toBe(12);
    const ids = aliveIds(s);
    ids.forEach((id, i) => { s.actors[id].house = i < 4 ? 'prison' : 'living'; });
    syncLivingTable(s);
    expect(livingTable()).toBe(8);
    // 脱落や監獄棟で生活棟が減っても 8 人掛けのまま（12 人掛けには戻らない）
    s.actors[ids[5]].alive = false;
    syncLivingTable(s);
    expect(livingTable()).toBe(8);
  });

  it('8 人掛け：長辺 3 席ずつ＋両端 1 席ずつ。食卓は 560px で中心は 12 人掛けと同じ、長辺の椅子は 12 人掛けの 2〜4 番目の位置', () => {
    const before = furnitureOf(R)!;
    const center = (id: string, f = furnitureOf(R)!) => { const p = f.props.find((q) => q.id === id)!; return p.x + p.w / 2; };
    const c12 = center('dining_table_01', before);
    const keep = ['dining_north_2', 'dining_north_3', 'dining_north_4', 'dining_south_2', 'dining_south_3', 'dining_south_4'].map((id) => before.props.find((p) => p.id === id)!.x);
    setLivingTable(8);
    const f = furnitureOf(R)!;
    const table = f.props.find((p) => p.id === 'dining_table_01')!;
    expect(table.w).toBe(560);
    expect(table.img).toBe('props/living/dining_table8');
    expect(Object.values(table.meal ?? {}).every((k) => k.includes('dining_table8_'))).toBe(true);
    expect(center('dining_table_01')).toBe(c12);
    expect(['dining_north_2', 'dining_north_3', 'dining_north_4', 'dining_south_2', 'dining_south_3', 'dining_south_4'].map((id) => f.props.find((p) => p.id === id)!.x)).toEqual(keep);
    for (const id of ['dining_north_1', 'dining_south_1', 'dining_north_5', 'dining_south_5']) {
      expect(f.props.some((p) => p.id === id), id).toBe(false);
      expect(f.colliders.some((c) => c.id === id), id).toBe(false);
    }
    const meal = seatsOf(R).filter((q) => isMealSeat(R, q));
    expect(meal.map((q) => q.id).sort()).toEqual(['dining_E', 'dining_N2', 'dining_N3', 'dining_N4', 'dining_S2', 'dining_S3', 'dining_S4', 'dining_W']);
    // 両端の椅子は食卓の端からの距離が 12 人掛けと同じ
    const w = f.props.find((p) => p.id === 'dining_west')!;
    const e = f.props.find((p) => p.id === 'dining_east')!;
    expect(table.x - w.x).toBe(120);
    expect(e.x - (table.x + table.w)).toBe(10);
    // ソファ・読書席はそのまま（全部で 16 席）
    expect(seatsOf(R).length).toBe(16);
  });

  it('8 人掛け：席の立つ位置は扉の前に入らず、重ならず、どの出入口からも歩いて行ける', () => {
    setLivingTable(8);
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
    // 両端の席は食卓の外側のマス
    expect(seatTile(seatsOf(R).find((q) => q.id === 'dining_W')!)).toEqual({ x: 10, y: 11 });
    expect(seatTile(seatsOf(R).find((q) => q.id === 'dining_E')!)).toEqual({ x: 24, y: 11 });
  });

  it('棟分けの後（生活棟 7 人）、そろって食事に来た NPC が食卓に 1 人 1 席で座る', () => {
    for (const seed of [1, 5, 8]) {
      const s = freshState(seed);
      s.phase = 'morning';
      s.phaseLeft = morningLeft() - (CLOCK.breakfast + 5 - CLOCK.wake) * 1000;
      const npcs = aliveIds(s).filter((id) => id !== 'hero');
      const prison = npcs.slice(0, 4);
      const living = npcs.slice(4);
      for (const id of prison) { s.actors[id].house = 'prison'; placeIn(s, id, 'prison_cells'); }
      for (const id of [...living, 'hero' as const]) s.actors[id].house = 'living';
      placeIn(s, 'hero', 'living_hallway', { x: 4, y: 5 });
      living.forEach((id, i) => {
        placeIn(s, id, 'living_hallway', { x: 18 + (i % 8), y: 5 + Math.floor(i / 8) });
        s.actors[id].goal = { kind: 'goto', room: R, spot: ROOMS[R].spots[i % 3], note: 'meal', until: s.simTime + 120_000 };
        setRouteTo(s, s.actors[id], R);
      });
      const seated = new Map<string, string>();
      for (let t = 0; t < 70_000; t += 100) {
        s.simTime += 100;
        tickNpcs(s, 100, false);
        for (const id of living) { const a = s.actors[id]; if (a.seat && !seated.has(id)) seated.set(id, a.seat.id); }
      }
      expect(livingTable()).toBe(8);
      expect(seated.size, `seed ${seed}`).toBe(living.length);
      expect(new Set(seated.values()).size).toBe(living.length);
      const ok = new Set(seatsOf(R).filter((q) => isMealSeat(R, q)).map((q) => q.id));
      for (const sid of seated.values()) expect(ok.has(sid), sid).toBe(true);
    }
  });
});
