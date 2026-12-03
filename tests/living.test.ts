import { describe, expect, it } from 'vitest';
import { aliveIds } from '../src/core/state';
import { morningLeft, CLOCK, phaseDuration } from '../src/core/clock';
import { WATCH_SPOTS } from '../src/core/broadcast';
import { isMealSeat, tickNpcs } from '../src/npc/brain';
import { furnitureOf, seatsOf } from '../src/world/furniture';
import { ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { reserveSeat, seatTile } from '../src/world/seats';
import { collisionOf, enterDoor, placeIn, setRouteTo } from '../src/world/sim';
import { freshState } from './helpers';

/**
 * リビング完成素材 v2（2026-11-29、docs/living.md）の取り込みの確認。
 * 納品の検査（素材上の経路）とは別に、ゲームのマスの当たり判定と NPC の動きで確かめる。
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
/** マスの足元（マスの下から 10 ピクセル）が、多角形の中か */
const footIn = (poly: number[][], t: { x: number; y: number }) => inPoly(poly, t.x * T + T / 2, t.y * T + T - 10);

describe('リビング（完成素材 v2）', () => {
  const f = furnitureOf(R)!;

  it('1 室 64 × 18 マス（4096 × 1152）。家具 20 点＋丸机の楽譜 1＋扉 4＋台 3（v7）、席 20（食卓 12 = 長辺 5 ずつ＋両端 1 ずつ、ソファ 6、読書席 2）。食卓は 8 人掛けに直して使う（家具 29・席 16、tests/living_table8.test.ts）', () => {
    expect([ROOMS[R].w * T, ROOMS[R].h * T]).toEqual([4096, 1152]);
    expect(f.bg).toBe('maps/3f/living');
    // 28 点＋小物の取り込み（個人用 2、2026-12-01）の額絵 2・飾り棚・鉢植え
    // ＋冷蔵庫（建物② 1202_1、2026-12-02）
    // 食卓の 8 人掛け（2026-12-03、data/living_table8.json）：長辺の真ん中 2 脚と両端 2 脚を片付ける
    expect(f.props.length).toBe(29);
    const seats = seatsOf(R);
    expect(seats.length).toBe(16);
    const meal = seats.filter((q) => isMealSeat(R, q));
    expect(meal.length).toBe(8);
    expect(meal.filter((q) => q.facing === 'S').length).toBe(4);
    expect(meal.filter((q) => q.facing === 'N').length).toBe(4);
    expect(meal.filter((q) => q.facing === 'E' || q.facing === 'W').length).toBe(0);
    // 前後に分かれた家具は、後ろと前の 2 枚だけを使う（全体の絵と同時に描かない）
    for (const p of f.props) {
      if (p.fg) { expect(p.img.endsWith('_rear'), p.id).toBe(true); expect(p.fg.img.endsWith('_foreground'), p.id).toBe(true); expect(p.layered).toBe(true); }
      expect(p.fg ? p.depth < p.fg.depth : true).toBe(true);
    }
  });

  it('ソファと机の位置が v2 の配置（ソファの間 150px）', () => {
    const at = (id: string) => f.props.find((p) => p.id === id)!;
    expect([at('sofa_1').x, at('sofa_2').x, at('coffee_table_1').x, at('coffee_table_2').x]).toEqual([1990, 2720, 2105, 2835]);
    expect(at('sofa_2').x - (at('sofa_1').x + at('sofa_1').w)).toBe(150);
  });

  it('8 つの出入口が、実際の部屋へつながる', () => {
    const doors = Object.fromEntries(ROOMS[R].doors.map((d) => [d.id, d.to]));
    expect(doors).toEqual({
      to_arena: 'main_arena', from_hall: 'living_hallway', to_talk: 'talk_room', to_study: 'study',
      stairs: 'entrance_side', to_game: 'game_room', to_toilet: 'toilet_vestibule', to_bath: 'shower_vestibule',
    });
    // 扉は納品の出入口（trigger と apron）の位置に合う：扉の手前のマスの足元が、その出入口の apron か trigger の中
    const byExit: Record<string, string> = { to_arena: 'game_hall', from_hall: 'private_corridor', to_talk: 'talk_room', to_study: 'study', stairs: 'entrance', to_game: 'games_room', to_toilet: 'toilet', to_bath: 'shower' };
    const ex = f.exits as unknown as { id: string; poly: number[][]; apron: number[][] }[];
    for (const d of ROOMS[R].doors) {
      const e = ex.find((x) => x.id === byExit[d.id])!;
      for (const t of d.tiles) expect(footIn(e.apron, t) || footIn(e.poly, t), `${d.id} (${t.x},${t.y})`).toBe(true);
    }
  });

  it('どの出入口からも、全席の立つ位置へ歩いて行ける（ゲームの当たり判定で）', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (const d of ROOMS[R].doors) for (const q of seatsOf(R)) {
      const t = seatTile(q);
      if (!findPath(g, d.tiles[0], t, undefined, 20000)) bad.push(`${d.id}→${q.id}`);
    }
    expect(bad).toEqual([]);
  });

  it('ソファの間（横 40〜42 マス）を、上下に通り抜けられる', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const p = findPath(g, { x: 41, y: 8 }, { x: 41, y: 14 }, undefined, 20000)!;
    expect(p).not.toBeNull();
    // 回り道をせず、ソファの間を通る（縦 9〜12 のマスはすべて横 40〜42）
    expect(p.filter((t) => t.y >= 9 && t.y <= 12).every((t) => t.x >= 40 && t.x <= 42)).toBe(true);
    expect(p.length).toBeLessThanOrEqual(8);
  });

  it('たまり場・観戦の位置・調べる位置が、扉の前（apron）と予約通路の外にあり、歩ける', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const ex = f.exits as unknown as { id: string; apron: number[][] }[];
    const bad: string[] = [];
    for (const [kind, pts] of [['spot', ROOMS[R].spots], ['watch', WATCH_SPOTS], ['inspect', ROOMS[R].inspects]] as const) {
      for (const p of pts) {
        if (g[p.y]?.[p.x] !== false) bad.push(`${kind}(${p.x},${p.y}) 歩けない`);
        if (kind === 'inspect') continue;
        for (const e of ex) if (footIn(e.apron, p)) bad.push(`${kind}(${p.x},${p.y}) ${e.id} の扉の前`);
        for (const c of f.noWait ?? []) if (footIn(c.poly, p)) bad.push(`${kind}(${p.x},${p.y}) 予約通路 ${c.id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('席の接近位置は、どの扉の前（apron）にも入らず、扉のマスや他の席の立つマスと重ならない（本人の指示 2026-11-29：手前の列の 4 番目）', () => {
    const ex = f.exits as unknown as { id: string; apron: number[][] }[];
    const doorTiles = new Set(ROOMS[R].doors.flatMap((d) => d.tiles).map((t) => `${t.x},${t.y}`));
    const bad: string[] = [];
    const used = new Map<string, string>();
    for (const q of seatsOf(R)) {
      for (const e of ex) {
        if (inPoly(e.apron, q.a[0], q.a[1])) bad.push(`${q.id} の接近位置 (${q.a}) が ${e.id} の扉の前`);
        if (footIn(e.apron, seatTile(q))) bad.push(`${q.id} の立つマスが ${e.id} の扉の前`);
      }
      const t = seatTile(q);
      const k = `${t.x},${t.y}`;
      if (doorTiles.has(k)) bad.push(`${q.id} の立つマスが扉のマス`);
      if (used.has(k)) bad.push(`${q.id} と ${used.get(k)} の立つマスが同じ`);
      used.set(k, q.id);
    }
    expect(bad).toEqual([]);
    // 8 人掛け（2026-12-03）でも手前の列の 4 番目は書斎の入口の前を避けて横 17、5 番目は入口の右の横 21
    const s4 = seatsOf(R).find((q) => q.id === 'dining_S4')!;
    expect(s4.hip).toEqual([1185, 780]);
    expect(seatTile(s4)).toEqual({ x: 17, y: 14 });
    expect(seatTile(seatsOf(R).find((q) => q.id === 'dining_S5')!)).toEqual({ x: 21, y: 14 });
  });

  it('扉を通って出入りできる（玄関側は玄関ホールへ）', () => {
    const s = freshState(2);
    for (const a of Object.values(s.actors)) if (a.id !== 'hero') placeIn(s, a.id, `bedroom_${a.id}`);
    const hero = s.actors.hero;
    for (const d of ROOMS[R].doors) {
      hero.pos = { room: R, x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
      hero.step = undefined;
      expect(enterDoor(s, hero, d), d.id).toBe(true);
      expect(hero.pos.room).toBe(d.to);
      const back = ROOMS[d.to].doors.find((x) => x.id === d.toDoor)!;
      expect(enterDoor(s, hero, back), `${d.id} 戻り`).toBe(true);
      expect(hero.pos.room, `${d.id} 戻り`).toBe(R);
    }
  });

  it('生活棟の NPC 7 人が廊下からそろって食事に来ても、入口で詰まらず、食卓に 1 人 1 席で座る', () => {
    for (const seed of [1, 5, 8]) {
      const s = freshState(seed);
      s.phase = 'morning';
      s.phaseLeft = morningLeft() - (CLOCK.breakfast + 5 - CLOCK.wake) * 1000;
      // 生活棟は最大 8 人（主人公と NPC 7 人）。ほかの 4 人は監獄棟
      const all = aliveIds(s).filter((id) => id !== 'hero');
      for (const id of all.slice(7)) { s.actors[id].house = 'prison'; placeIn(s, id, 'prison_cells'); }
      const npcs = all.slice(0, 7);
      npcs.forEach((id, i) => {
        placeIn(s, id, 'living_hallway', { x: 18 + (i % 8), y: 5 + Math.floor(i / 8) });
        s.actors[id].goal = { kind: 'goto', room: R, spot: ROOMS[R].spots[i % 3], note: 'meal', until: s.simTime + 120_000 };
        setRouteTo(s, s.actors[id], R);
      });
      const seated = new Map<string, string>();
      for (let t = 0; t < 70_000; t += 100) {
        s.simTime += 100;
        tickNpcs(s, 100, false);
        for (const id of npcs) { const a = s.actors[id]; if (a.seat && !seated.has(id)) seated.set(id, a.seat.id); }
      }
      expect(seated.size, `seed ${seed}`).toBe(npcs.length);
      expect(new Set(seated.values()).size).toBe(npcs.length);
      for (const sid of seated.values()) expect(sid.startsWith('dining_'), sid).toBe(true);
    }
  });

  it('食卓が満席の時、食事に来た人は扉の前や通路に立ち止まらない', () => {
    const s = freshState(3);
    s.phase = 'morning';
    s.phaseLeft = morningLeft() - (CLOCK.breakfast + 5 - CLOCK.wake) * 1000;
    // 食卓の席を全部埋めておく（座る人の代わりに、予約だけを主人公と他の人で持つ）
    const npcs = aliveIds(s).filter((id) => id !== 'hero');
    const meal = seatsOf(R).filter((q) => isMealSeat(R, q));
    // 生活棟は最大 8 人で食卓は 8 席なので、ふだんは満席にならない。予約の表だけで満席を作る（予約した人＝主人公はリビングの隅に立つ）
    placeIn(s, 'hero', R, { x: 3, y: 13 });
    s.seatsTaken = {};
    for (const q of meal) s.seatsTaken[`${R}:${q.id}`] = 'hero';
    const id = npcs[0];
    placeIn(s, id, 'living_hallway', { x: 26, y: 6 });
    s.actors[id].goal = { kind: 'goto', room: R, spot: ROOMS[R].spots[0], note: 'meal', until: s.simTime + 120_000 };
    setRouteTo(s, s.actors[id], R);
    for (let t = 0; t < 40_000; t += 100) { s.simTime += 100; tickNpcs(s, 100, false); }
    const a = s.actors[id];
    expect(a.seat).toBeUndefined();
    expect(reserveSeat(s, id, R, meal[0].id)).toBeNull();
    const ex = f.exits as unknown as { id: string; apron: number[][] }[];
    if (a.pos.room === R) {
      for (const e of ex) expect(footIn(e.apron, a.pos), `${e.id} (${a.pos.x},${a.pos.y})`).toBe(false);
    }
  });
});
