import { describe, expect, it } from 'vitest';
import { STRATEGY_ROOMS } from '../src/core/strategy';
import { furnitureOf, seatsOf } from '../src/world/furniture';
import { gateWanted, hallGateMode, hallGateTiles, portalTiles } from '../src/world/hallgate';
import { LINEUP } from '../src/world/lineup';
import { ROOMS } from '../src/world/maps';
import { findPath, roomRoute } from '../src/world/path';
import { passFn } from '../src/world/access';
import { reserveSeat, seatTile, sitDown } from '../src/world/seats';
import { collisionOf, enterDoor, placeIn } from '../src/world/sim';
import { freshState } from './helpers';

/**
 * ゲームホール完成素材 v1（2026-11-29、docs/hall.md）の取り込みの確認。
 * 納品の検査（素材上の経路）とは別に、ゲームのマスの当たり判定で確かめる。
 */
const R = 'main_arena';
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
type Exit = { id: string; poly: number[][]; apron: number[][]; a: [number, number] };

describe('ゲームホール（完成素材 v1）', () => {
  const f = furnitureOf(R)!;
  const ex = f.exits as unknown as Exit[];

  it('1 室 64 × 18 マス（4096 × 1152）。ベンチは後ろと前の 2 枚だけ、鉄格子は左右の扉だけ（全体の絵は使わない）。v2 の審判台・扉 2 枚', () => {
    expect([ROOMS[R].w * T, ROOMS[R].h * T]).toEqual([4096, 1152]);
    expect(f.bg).toBe('maps/1f/game_hall');
    expect(f.props.filter((p) => !p.id.startsWith('lounge_')).map((p) => p.id)).toEqual(['referee_podium', 'door_reception', 'door_living', 'bench_01', 'door_meeting_a', 'door_meeting_b', 'door_meeting_c']);
    // 待合 v1（2026-12-01）：手前向きの肘掛け椅子 4 脚と大きな鉢植え 2（scripts/import-hall-lounge.py）
    expect(f.props.filter((p) => /^lounge_(armchair|plant)_\d$/.test(p.id)).length).toBe(6);
    const b = f.props.find((p) => p.id === 'bench_01')!;
    expect([b.x, b.y, b.w, b.h]).toEqual([2330, 850, 280, 80]);
    expect(b.img).toBe('props/hall/bench_rear');
    expect(b.fg!.img).toBe('props/hall/bench_foreground');
    expect([b.depth, b.fg!.depth]).toEqual([914, 916]);
    const g = f.gate!;
    expect([g.x, g.y, g.w, g.h, g.initial]).toEqual([3238, 880, 400, 272, 'open']);
    expect(JSON.stringify(g)).not.toContain('_full');
  });

  it('歩けるマスの足元は、どれも納品の歩行範囲の中', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
      if (g[y][x]) continue;
      if (!f.walkable.some((p) => footIn(p, { x, y }))) bad.push(`${x},${y}`);
    }
    expect(bad).toEqual([]);
  });

  it('6 つの出入口：リビング・受付室・監獄棟・会議室 A・B・C は扉。どれも納品の出入口の前の床（扉や壁の上ではない）', () => {
    const doors = Object.fromEntries(ROOMS[R].doors.map((d) => [d.id, d.to]));
    expect(doors).toEqual({ to_living: 'dining', to_reception: 'reception', to_prison: 'prison_cells', to_meeting_a: 'meeting_a', to_meeting_b: 'meeting_b', to_meeting_c: 'meeting_c' });
    const byExit: Record<string, string> = { to_living: 'living', to_reception: 'reception', to_prison: 'prison', to_meeting_a: 'meeting_a', to_meeting_b: 'meeting_b', to_meeting_c: 'meeting_c' };
    for (const d of ROOMS[R].doors) {
      const e = ex.find((x) => x.id === byExit[d.id])!;
      // 接近点は納品の出入口のそば（1 マス以内）で、扉そのもの（出入口の範囲）の上ではない。監獄棟の門だけは通路の中を歩く（梁と柱を前景で重ねる）
      const near = (p: number[][], q: { x: number; y: number }) => [[0, 0], [T, 0], [-T, 0], [0, T], [0, -T]].some(([dx, dy]) => footIn(p, { x: q.x + dx / T, y: q.y + dy / T }));
      for (const t of d.tiles) expect(near(e.apron, t) || near(e.poly, t), `${d.id} (${t.x},${t.y})`).toBe(true);
      if (d.id !== 'to_prison') for (const t of d.tiles) expect(footIn(e.poly, t), `${d.id} (${t.x},${t.y}) が扉の上`).toBe(false);
    }
  });

  it('リビングとゲームホールを往復できる（扉の行き先が対になっている）', () => {
    const s = freshState(2);
    const hero = s.actors.hero;
    const out = ROOMS[R].doors.find((d) => d.id === 'to_living')!;
    hero.pos = { room: R, x: out.tiles[0].x, y: out.tiles[0].y, dir: 'down' };
    expect(enterDoor(s, hero, out)).toBe(true);
    expect(hero.pos.room).toBe('dining');
    const back = ROOMS.dining.doors.find((d) => d.id === 'to_arena')!;
    expect(back.to).toBe(R);
    expect(back.toDoor).toBe('to_living');
    hero.pos = { room: 'dining', x: back.tiles[0].x, y: back.tiles[0].y, dir: 'up' };
    expect(enterDoor(s, hero, back)).toBe(true);
    expect(hero.pos.room).toBe(R);
    expect(out.tiles.some((t) => t.x === hero.pos.x && t.y === hero.pos.y)).toBe(true);
    // 自室からゲームホールへは、廊下 → リビング → ゲームホール
    expect(roomRoute('bedroom_hero', R, passFn(s, 'hero'))).toEqual(['living_hallway', 'dining', R]);
  });

  it('集合 12 人の立ち位置は、納品の集合位置の近く（横は 3 マスおきにそろえる）で、どの入口からも歩いて行ける。12 人が立っても入口とスクリーンへ回り込める', () => {
    const line = LINEUP[R];
    expect(line.length).toBe(12);
    const asm = f.assembly!;
    // 横は等間隔（3 マス）、中心は納品の集合位置の中心から半マス以内
    expect(line.slice(1, 6).map((t, i) => t.x - line[i].x)).toEqual([3, 3, 3, 3, 3]);
    const cx = (line[0].x + line[5].x) / 2 * T + 32;
    expect(Math.abs(cx - (asm[0].at[0] + asm[5].at[0]) / 2)).toBeLessThanOrEqual(32);
    asm.forEach((a, i) => {
      const t = line[i];
      expect(Math.abs(t.x * T + 32 - a.at[0]), a.id).toBeLessThanOrEqual(110);
      expect(Math.abs(t.y * T + 54 - a.at[1]), a.id).toBeLessThanOrEqual(32);
    });
    const s = freshState(3);
    const g = collisionOf(s, R);
    for (const d of ROOMS[R].doors) for (const t of line) expect(findPath(g, d.tiles[0], t, undefined, 20000), `${d.id}→(${t.x},${t.y})`).not.toBeNull();
    // 12 人が立っているマスをふさいでも、リビングの扉から各入口・スクリーン・ベンチへ行ける
    const occ = new Set(line.map((t) => `${t.x},${t.y}`));
    const g2 = g.map((row, y) => row.map((v, x) => v || occ.has(`${x},${y}`)));
    const screen = ROOMS[R].inspects.find((i) => i.id === 'arena_screen')!;
    const goals = [...ROOMS[R].doors.map((d) => d.tiles[0]), screen, ...STRATEGY_ROOMS.map((r) => ({ x: r.x, y: r.y })), ...seatsOf(R).map(seatTile)];
    for (const gl of goals) expect(findPath(g2, ROOMS[R].doors[0].tiles[0], gl, undefined, 20000), `(${gl.x},${gl.y})`).not.toBeNull();
  });

  it('スクリーンを調べる位置は納品の位置（1190,375・北向き）のマスで、範囲は表示面をおおう', () => {
    const i = ROOMS[R].inspects.find((x) => x.id === 'arena_screen')!;
    expect([i.x, i.y]).toEqual([Math.floor(1190 / T), Math.round((375 - 54) / T)]);
    const [x0, y0, x1, y1] = i.area!;
    const b = f.board!;
    expect(x0 * T).toBeLessThanOrEqual(b.x);
    expect((x1 + 1) * T).toBeGreaterThanOrEqual(b.x + b.width);
    expect(y1 * T).toBeLessThan(b.y + b.height + 64);
    expect(y0 * T).toBeLessThanOrEqual(b.y);
  });

  it('ベンチの 2 席と待合の肘掛け椅子 4 席に座れて、座った人は通路をふさがない', () => {
    const s = freshState(4);
    const seats = seatsOf(R);
    expect(seats.map((q) => q.id)).toEqual(['bench_1', 'bench_2', 'lounge_seat_1', 'lounge_seat_2', 'lounge_seat_3', 'lounge_seat_4']);
    const g = collisionOf(s, R);
    const ids = ['hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu'] as const;
    seats.forEach((q, i) => {
      const t = seatTile(q);
      expect(g[t.y][t.x], q.id).toBe(false);
      expect(findPath(g, ROOMS[R].doors[0].tiles[0], t, undefined, 20000), q.id).not.toBeNull();
      placeIn(s, ids[i], R, t);
      expect(reserveSeat(s, ids[i], R, q.id)).not.toBeNull();
      expect(sitDown(s, ids[i])).toBe(true);
    });
    expect(s.actors.hero.seat?.id).toBe('bench_1');
    expect(s.actors.npc_02_kanzaki.seat?.id).toBe('bench_2');
    expect(s.actors.npc_06_kiryu.seat?.id).toBe('lounge_seat_4');
  });

  it('たまり場は、扉の前（apron）と待機禁止の範囲の外で、歩ける', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (const p of ROOMS[R].spots) {
      if (g[p.y]?.[p.x] !== false) bad.push(`(${p.x},${p.y}) 歩けない`);
      for (const e of ex) if (footIn(e.apron, p)) bad.push(`(${p.x},${p.y}) ${e.id} の扉の前`);
      for (const c of f.noWait ?? []) if (footIn(c.poly, p)) bad.push(`(${p.x},${p.y}) ${c.id}`);
    }
    expect(bad).toEqual([]);
  });

  it('鉄格子：棟分けの前は開いていて監獄棟へ通れる。閉じると通れない。開け閉めの途中は全幅をふさぐ。門の中に人がいる間は閉めない', () => {
    const s = freshState(5);
    const door = ROOMS[R].doors.find((d) => d.id === 'to_prison')!;
    const from = { x: 53, y: 13 };
    expect(gateWanted(s)).toBe(true);
    expect(hallGateMode(s)).toBe('open');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).not.toBeNull();
    // 開いている時は、中央の 5 マス（扉の分の端は除く）が通れる
    const g0 = collisionOf(s, R);
    expect([51, 52, 53, 54, 55].every((x) => g0[16][x] === false)).toBe(true);
    // 生活棟の参加者になると閉まる（立入制限で監獄棟へ入れない）
    s.actors.hero.house = 'living';
    expect(gateWanted(s)).toBe(false);
    expect(hallGateMode(s)).toBe('closing');
    const mid = collisionOf(s, R);
    expect([51, 52, 53, 54, 55, 56].every((x) => mid[16][x])).toBe(true);
    s.simTime += 700;
    expect(hallGateMode(s)).toBe('closed');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).toBeNull();
    expect(hallGateTiles(s).every((t) => t.y === 16)).toBe(true);
    // 監獄棟へ入れるようになると開く（途中は通れない）
    s.actors.hero.house = undefined as never;
    expect(hallGateMode(s)).toBe('opening');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).toBeNull();
    s.simTime += 700;
    expect(hallGateMode(s)).toBe('open');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).not.toBeNull();
    // 門の中に人がいる間は閉めない
    placeIn(s, 'npc_03_kurose', R, { x: 53, y: 16 });
    expect(portalTiles().some((t) => t.x === 53 && t.y === 16)).toBe(true);
    s.actors.hero.house = 'living';
    expect(hallGateMode(s)).toBe('open');
    placeIn(s, 'npc_03_kurose', R, { x: 40, y: 10 });
    expect(hallGateMode(s)).toBe('closing');
  });

  it('監獄棟の扉は共同牢と往復できる（中央ホールの鉄扉は共同牢への片道）', () => {
    const s = freshState(6);
    const hero = s.actors.hero;
    const d = ROOMS[R].doors.find((x) => x.id === 'to_prison')!;
    hero.pos = { room: R, x: d.tiles[0].x, y: d.tiles[0].y, dir: 'down' };
    expect(enterDoor(s, hero, d)).toBe(true);
    expect(hero.pos.room).toBe('prison_cells');
    const back = ROOMS.prison_cells.doors.find((x) => x.id === 'to_hall')!;
    expect([back.to, back.toDoor]).toEqual([R, 'to_prison']);
  });
});
