import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { ALL_IDS } from '../src/data/characters';
import { aliveIds } from '../src/core/state';
import { tickNpcs } from '../src/npc/brain';
import { ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { actorsIn, collisionOf, enterDoor, moveActor, placeIn, setRouteTo, speedOf } from '../src/world/sim';
import { freshState } from './helpers';

/**
 * トイレ共通前室 完成素材 v1（2026-11-29、docs/toilet.md）の取り込みの確認。
 * 納品の placement.json（docs/assets/toilet/placement.json）の範囲と、ゲームのマスの当たり判定・NPC の動きで確かめる。
 */
const R = 'toilet_vestibule';
const T = 64;
const P = JSON.parse(readFileSync('docs/assets/toilet/placement.json', 'utf8'));
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inRect = (r: number[], x: number, y: number) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
/** マスの足元（マスの下から 10 ピクセル） */
const foot = (t: { x: number; y: number }) => [t.x * T + T / 2, t.y * T + T - 10] as const;
const entrance = (id: string) => P.entrances.find((e: { id: string }) => e.id === id);

/** 家具でふさいだマス（maps.ts の block。個人用 2 の長椅子・鉢植えなど） */
const inBlock = (b: [number, number, number, number][], x: number, y: number) => b.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);

describe('トイレ共通前室', () => {
  const room = ROOMS[R];

  it('1280×720 の 1 画面（20×12 マス、絵の高さ 720）。背景と案内板 2 枚は納品のまま、案内板は納品の位置', () => {
    expect([room.w * T, room.ph]).toEqual(P.map_size);
    expect(room.h * T).toBeGreaterThanOrEqual(720);
    expect(existsSync(`public/assets/${room.image}.png`)).toBe(true);
    const signs = Object.fromEntries((room.decals ?? []).map((d) => [d.image.split('/').pop(), d]));
    for (const a of P.assets) {
      const d = signs[a.id];
      expect(d, a.id).toBeTruthy();
      expect([d.x, d.y, d.w, d.h, d.depth]).toEqual([...a.position, ...a.size, a.render_order]);
      expect(existsSync(`public/assets/${d.image}.png`)).toBe(true);
    }
    // 席は無い。家具（個人用 2、2026-12-01）は男女の扉の間の長椅子と鉢植え、右の奥の鉢植えだけがマスをふさぐ
    expect(room.block).toEqual([[8, 5, 10, 5], [17, 5, 17, 5]]);
  });

  it('歩けるマスは、足元が納品の歩行範囲の中。歩行範囲の中に足元が入るマスは全部歩ける', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
      const [fx, fy] = foot({ x, y });
      const inside = inPoly(P.navigation.walkable_foot_center_polygon, fx, fy) && !inBlock(room.block, x, y);
      if (inside !== (g[y][x] === false)) bad.push(`${x},${y}:${inside ? '範囲内なのに歩けない' : '範囲外なのに歩ける'}`);
    }
    expect(bad).toEqual([]);
  });

  it('出入口 3：左の壁のリビングの扉、上の男性用・女性用の扉。扉の手前のマスは納品の入口の前（待機禁止の範囲）の中', () => {
    expect(room.doors.map((d) => [d.id, d.to, d.toDoor])).toEqual([['to_living', 'dining', 'to_toilet'], ['to_male', 'toilet_male', 'to_vestibule'], ['to_female', 'toilet_female', 'to_vestibule']]);
    const e = entrance('to_living');
    for (const t of room.doors[0].tiles) expect(inPoly(e.no_wait_polygon, ...foot(t)), `${t.x},${t.y}`).toBe(true);
    // 男女の扉：手前のマスの足元が扉の前の帯（no_wait_rect）の中、真上の 1 歩が納品の遷移範囲（trigger_rect）の左右の中
    for (const d of room.doors.slice(1)) {
      const en = entrance(d.id);
      for (const t of d.tiles) {
        expect(inRect(en.no_wait_rect, ...foot(t)), `${d.id} ${t.x},${t.y}`).toBe(true);
        const [fx] = foot(t);
        expect(fx >= en.trigger_rect[0] && fx <= en.trigger_rect[0] + en.trigger_rect[2]).toBe(true);
      }
    }
    expect(room.inspects).toEqual([]);
    // リビングの右の上の扉は前室へ。シャワー室（右の下）はシャワー前室へ（2026-11-29 シャワー完成素材、tests/shower.test.ts）
    const living = Object.fromEntries(ROOMS.dining.doors.map((d) => [d.id, [d.to, d.toDoor]]));
    expect(living.to_toilet).toEqual([R, 'to_living']);
    expect(living.to_bath).toEqual(['shower_vestibule', 'to_living']);
  });

  it('たまり場は納品の待機候補 2 点と、待機禁止の範囲（扉の前・入口の前・部屋を横切る道）の外の点', () => {
    // 初めの 2 点は、足元がそれぞれの待機候補から 8 ピクセル以内（マスに乗せた分のずれ）
    room.spots.slice(0, 2).forEach((p, i) => { const [fx, fy] = foot(p); const [wx, wy] = P.optional_wait_positions[i]; expect(Math.hypot(fx - wx, fy - wy)).toBeLessThanOrEqual(8); });
    for (const p of room.spots) {
      const [fx, fy] = foot(p);
      for (const r of P.npc_no_wait_regions) expect(r.polygon ? inPoly(r.polygon, fx, fy) : inRect(r.rect, fx, fy), `${p.x},${p.y} ${r.id}`).toBe(false);
    }
  });

  it('リビングと往復できる：入ると入口の前、戻るとリビングのトイレの扉の前', () => {
    const s = freshState(2);
    const a = s.actors.hero;
    const out = ROOMS.dining.doors.find((d) => d.id === 'to_toilet')!;
    a.pos = { room: 'dining', x: out.tiles[0].x, y: out.tiles[0].y, dir: 'right' };
    expect(enterDoor(s, a, out)).toBe(true);
    expect(a.pos.room).toBe(R);
    expect(room.doors[0].tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
    expect(a.pos.dir).toBe('right');
    expect(enterDoor(s, a, room.doors[0])).toBe(true);
    expect(a.pos.room).toBe('dining');
    expect(out.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
  });

  it('入口から、男女の扉の前・たまり場へ歩いて行ける（ゲームの当たり判定で）', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const goals = [...room.doors.slice(1).flatMap((d) => d.tiles), ...room.spots];
    for (const t of room.doors[0].tiles) for (const p of goals) expect(findPath(g, t, { x: p.x, y: p.y }, undefined, 20000), `${t.x},${t.y}→${p.x},${p.y}`).toBeTruthy();
  });

  it('入口の詰まり：8 人がそろってリビングから来ても、入口の前で止まらず、部屋の中（たまり場のそば）で過ごす', () => {
    const s = freshState(3);
    s.phase = 'free';
    const npcs = aliveIds(s).filter((id) => id !== 'hero').slice(0, 8);
    const door = room.doors[0].tiles.map((t) => `${t.x},${t.y}`);
    npcs.forEach((id, i) => {
      placeIn(s, id, 'dining', { x: 56 + (i % 4), y: 8 + Math.floor(i / 4) * 2 });
      s.actors[id].goal = { kind: 'wander', room: R, spot: room.spots[i % room.spots.length], until: s.simTime + 120_000, seat: '-' };
      expect(setRouteTo(s, s.actors[id], R)).toBe(true);
    });
    const at: Record<string, { x: number; y: number }> = {};
    for (let t = 0; t < 60_000; t += 100) {
      s.simTime += 100;
      tickNpcs(s, 100, false);
      for (const id of npcs) {
        const a = s.actors[id];
        if (!at[id] && a.goal?.note === 'at' && a.pos.room === R) at[id] = { x: a.pos.x, y: a.pos.y };
      }
    }
    expect(Object.keys(at).length).toBe(npcs.length);
    // 入口の前（扉のマスとその隣）で過ごし始めた人はいない
    const nearDoor = (p: { x: number; y: number }) => room.doors[0].tiles.some((t) => Math.abs(t.x - p.x) + Math.abs(t.y - p.y) <= 1);
    expect(Object.entries(at).filter(([, p]) => nearDoor(p)).map(([id]) => id)).toEqual([]);
    expect(actorsIn(s, R).filter((a) => door.includes(`${a.pos.x},${a.pos.y}`)).map((a) => a.id)).toEqual([]);
  });

  it('入口の詰まり：主人公が入口の前に立っていても、中にいる 8 人は全員リビングへ出られる', () => {
    const s = freshState(5);
    const npcs = ALL_IDS.filter((x) => x !== 'hero').slice(0, 8);
    for (const id of ALL_IDS) placeIn(s, id, 'observatory');
    const hero = s.actors.hero;
    enterDoor(s, hero, ROOMS.dining.doors.find((d) => d.id === 'to_toilet')!);
    expect(hero.pos.room).toBe(R);
    npcs.forEach((id, i) => {
      placeIn(s, id, R, { x: 5 + (i % 4) * 3, y: 6 + Math.floor(i / 4) * 2 });
      expect(setRouteTo(s, s.actors[id], 'dining')).toBe(true);
    });
    for (let t = 0; t < 40_000; t += 50) for (const id of npcs) moveActor(s, s.actors[id], 50, speedOf(id));
    expect(actorsIn(s, R).map((a) => a.id)).toEqual(['hero']);
  });
});
