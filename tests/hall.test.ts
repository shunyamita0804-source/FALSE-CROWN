import { describe, expect, it } from 'vitest';
import { STRATEGY_ROOMS } from '../src/core/strategy';
import { furnitureOf, seatDepth, seatsOf } from '../src/world/furniture';
import { gateWanted, hallGateMode, hallGateTiles, portalTiles } from '../src/world/hallgate';
import { LINEUP } from '../src/world/lineup';
import { ROOMS } from '../src/world/maps';
import { findPath, roomRoute } from '../src/world/path';
import { passFn } from '../src/world/access';
import { reserveSeat, seatHipTile, seatTile, sitDown } from '../src/world/seats';
import { LOUNGE_NOOKS } from '../src/world/hallspots';
import { collisionOf, enterDoor, placeIn } from '../src/world/sim';
import { freshState } from './helpers';

/**
 * ゲームホール v4（建物 1203_5、2026-12-03、docs/hall.md）の取り込みの確認。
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

describe('ゲームホール（v4）', () => {
  const f = furnitureOf(R)!;
  const ex = f.exits as unknown as Exit[];

  it('1 室 35 × 18 マス（2240 × 1152。横に長すぎて歩くのがストレス、の試遊の指摘で 3392 から詰めた）。審判台は無い。門は幅 320', () => {
    expect([ROOMS[R].w * T, ROOMS[R].h * T]).toEqual([2240, 1152]);
    expect(f.bg).toBe('maps/1f/game_hall');
    const main = (p: { id: string }) => !p.id.endsWith('_shadow') && !p.id.endsWith('_items');
    expect(f.props.filter((p) => main(p) && !p.id.startsWith('hall_')).map((p) => p.id).sort()).toEqual(['door_living', 'door_meeting_a', 'door_meeting_b', 'door_meeting_c', 'door_reception', 'plant_north', 'plant_west']);
    // ラウンジ（ソファーの組 2 つ＝奥・手前のソファーとローテーブル、敷物、広場とラウンジの間のハイテーブル）と、門の右のハイテーブル 2 つ
    expect(f.props.filter((p) => main(p) && p.id.startsWith('hall_lounge_')).length).toBe(8);
    expect(f.props.filter((p) => main(p) && p.id.startsWith('hall_high_table_')).map((p) => p.id)).toEqual(['hall_high_table_1', 'hall_high_table_2']);
    expect(JSON.stringify(f.props)).not.toMatch(/judge|podium/);
    const g = f.gate!;
    expect([g.x, g.y, g.w, g.h, g.initial]).toEqual([1408, 880, 320, 272, 'open']);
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

  it('6 つの出入口：リビング・受付室・奈落棟・会議室 A・B・C は扉。どれも納品の出入口の前の床（扉や壁の上ではない）', () => {
    const doors = Object.fromEntries(ROOMS[R].doors.map((d) => [d.id, d.to]));
    expect(doors).toEqual({ to_living: 'dining', to_reception: 'reception', to_prison: 'prison_cells', to_meeting_a: 'meeting_a', to_meeting_b: 'meeting_b', to_meeting_c: 'meeting_c' });
    const byExit: Record<string, string> = { to_living: 'living', to_reception: 'reception', to_prison: 'prison', to_meeting_a: 'meeting_a', to_meeting_b: 'meeting_b', to_meeting_c: 'meeting_c' };
    for (const d of ROOMS[R].doors) {
      const e = ex.find((x) => x.id === byExit[d.id])!;
      // 接近点は納品の出入口のそば（1 マス以内）で、扉そのもの（出入口の範囲）の上ではない。奈落棟の門だけは通路の中を歩く（梁と柱を前景で重ねる）
      const near = (p: number[][], q: { x: number; y: number }) => [[0, 0], [T, 0], [-T, 0], [0, T], [0, -T]].some(([dx, dy]) => footIn(p, { x: q.x + dx / T, y: q.y + dy / T }));
      for (const t of d.tiles) expect(near(e.apron, t) || near(e.poly, t), `${d.id} (${t.x},${t.y})`).toBe(true);
      // 足元は扉の絵（furniture.json の扉の部品）の外。受付室・会議室 A は壁ぎわの縦 5（扉の枠の下端 y 325 より下の床）で、
      // 納品の出入口の範囲（y 385 まで）の中だが扉の絵には乗らない（2026-12-18 本人「扉の横をすっと通れない」で縦 5 を通れるようにした）
      const prop = f.props.find((p) => (p as { door?: { pass?: string } }).door?.pass === d.id);
      if (d.id !== 'to_prison') {
        expect(prop, `${d.id} の扉の部品`).toBeTruthy();
        for (const t of d.tiles) {
          const fx = t.x * T + T / 2, fy = t.y * T + T - 10;
          expect(fx > prop!.x && fx < prop!.x + prop!.w && fy > prop!.y && fy < prop!.y + prop!.h, `${d.id} (${t.x},${t.y}) が扉の上`).toBe(false);
        }
      }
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

  it('集合 12 人はスクリーンの前の広場に 4 人ずつ 3 列（納品の集合位置のマス）で、どの入口からも歩いて行ける。12 人が立っても入口とスクリーン・席へ回り込める', () => {
    const line = LINEUP[R];
    expect(line.length).toBe(12);
    const asm = f.assembly!;
    // 横は 2・3・2 マスおき（真ん中に通路。左の列が観葉植物に隠れない）、中心はスクリーンの中心（x 512）
    expect(line.slice(1, 4).map((t, i) => t.x - line[i].x)).toEqual([2, 3, 2]);
    expect((line[0].x + line[3].x) / 2 * T + 32).toBe(512);
    asm.forEach((a, i) => {
      const t = line[i];
      expect([t.x * T + 32, t.y * T + 54], a.id).toEqual(a.at);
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

  it('スクリーンを調べる位置は納品の位置（512,375・北向き）のマスで、範囲は表示面をおおう', () => {
    const i = ROOMS[R].inspects.find((x) => x.id === 'arena_screen')!;
    expect([i.x, i.y]).toEqual([Math.floor(512 / T), Math.round((375 - 54) / T)]);
    const [x0, y0, x1, y1] = i.area!;
    const b = f.board!;
    expect(x0 * T).toBeLessThanOrEqual(b.x);
    expect((x1 + 1) * T).toBeGreaterThanOrEqual(b.x + b.width);
    expect(y1 * T).toBeLessThan(b.y + b.height + 64);
    expect(y0 * T).toBeLessThanOrEqual(b.y);
  });

  it('席はラウンジの 2 人掛けソファー 4 脚の 8 人分。家具の当たり判定は観葉植物 2・ハイテーブル・ソファー・ローテーブル', () => {
    expect(seatsOf(R).map((q) => q.id).sort()).toEqual([1, 2].flatMap((i) => ['n1', 'n2', 's1', 's2'].map((k) => `hall_lounge_${i}_${k}`)));
    expect(f.colliders.map((c) => c.id).filter((id) => !id.startsWith('hall_lounge_')).sort()).toEqual(['hall_high_table_1', 'hall_high_table_2', 'plant_north', 'plant_west']);
  });

  it('家具をすり抜けない：家具の接地範囲が上下 2 つのマスの足の間に入る時は、どちらかのマスが歩けない（縦に歩くと家具の上を通ってしまう）', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const foot = (ty: number) => ty * T + 53;
    const bad: string[] = [];
    for (const c of f.colliders) {
      const xs = c.poly.map((p) => p[0]);
      const ys = c.poly.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) {
        // 足の幅（横 18〜46）の半分以上に掛かる列だけ
        if (Math.min(x1, tx * T + 46) - Math.max(x0, tx * T + 18) < 14) continue;
        for (let ty = 0; ty + 1 < g.length; ty++) {
          if (g[ty][tx] || g[ty + 1][tx]) continue;
          if (foot(ty) < y1 && foot(ty + 1) > y0) bad.push(`${c.id} (${tx},${ty})→(${tx},${ty + 1})`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('正面を向いてソファー・椅子に座った人は、座面の縁（前の絵）より手前に描く（足が切れない。2026-12-03 本人の実機の指摘）。背を向けて座る人は背もたれの奥のまま', () => {
    const cases: [string, string[]][] = [[R, ['hall_lounge_1_s1', 'hall_lounge_1_s2', 'hall_lounge_2_s1', 'hall_lounge_2_s2']], ['library', ['LSL1', 'LSL2', 'LSR1', 'LSR2', 'RL1', 'RR1']], ['secret_vault', ['vault_chair']]];
    for (const [room, ids] of cases) {
      const f = furnitureOf(room)!;
      for (const id of ids) {
        const seat = f.seats.find((q) => q.id === id)!;
        const p = f.props.find((q) => q.id === seat.prop)!;
        expect(seat.facing, `${room} ${id}`).toBe('S');
        expect(seatDepth(room, seat), `${room} ${id}`).toBeGreaterThan(p.fg!.depth);
      }
    }
    for (const seat of furnitureOf(R)!.seats.filter((q) => q.facing === 'N')) {
      const p = furnitureOf(R)!.props.find((q) => q.id === seat.prop)!;
      expect(seatDepth(R, seat)).toBeLessThan(p.fg!.depth);
    }
  });

  it('ハイテーブルのグラスは天板の真ん中（グラスの絵は台と同じ幅で、上に 14px だけ高い画布。2026-12-03 本人「テーブルの下の方に来てる」・2026-12-22「もう少し真ん中に」。置き方は scripts/fix-props-1223.py）', () => {
    const props = furnitureOf(R)!.props;
    for (const id of ['hall_lounge_high_table', 'hall_high_table_1', 'hall_high_table_2']) {
      const table = props.find((q) => q.id === id)!;
      const items = props.find((q) => q.id === `${id}_items`)!;
      expect(items.x).toBe(table.x);
      expect(table.y - items.y).toBe(14);
      expect(items.h).toBe(table.h + 14);
      expect(items.depth).toBeGreaterThan(table.depth);
    }
  });

  it('ソファーに座った 8 人の誰にでも、すぐ脇（腰のマスの隣）まで歩いて行って話しかけられる。ラウンジのそばに人が立っていても', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const stand = new Set(LOUNGE_NOOKS.flatMap((n) => n.stand).map(([x, y]) => `${x},${y}`));
    const g2 = g.map((row, y) => row.map((v, x) => v || stand.has(`${x},${y}`)));
    const from = ROOMS[R].doors.find((d) => d.id === 'to_living')!.tiles[0];
    for (const q of seatsOf(R)) {
      const h = seatHipTile(q);
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: h.x + dx, y: h.y + dy })).filter((t) => g2[t.y]?.[t.x] === false);
      expect(near.some((t) => findPath(g2, from, t, undefined, 20000)), q.id).toBe(true);
      // 席の立つ位置にも歩いて行ける（座る）
      expect(findPath(g, from, seatTile(q), undefined, 20000), `${q.id} の立つ位置`).not.toBeNull();
    }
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

  it('鉄格子：棟分けの前は開いていて奈落棟へ通れる。閉じると通れない。開け閉めの途中は全幅をふさぐ。門の中に人がいる間は閉めない', () => {
    const s = freshState(5);
    const door = ROOMS[R].doors.find((d) => d.id === 'to_prison')!;
    const from = { x: 24, y: 13 };
    expect(gateWanted(s)).toBe(true);
    expect(hallGateMode(s)).toBe('open');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).not.toBeNull();
    // 開いている時は、中央の 3 マス（扉の分の端は除く）が通れる
    const g0 = collisionOf(s, R);
    expect([23, 24, 25].every((x) => g0[16][x] === false)).toBe(true);
    // 生活棟の参加者になると閉まる（立入制限で奈落棟へ入れない）
    s.actors.hero.house = 'living';
    expect(gateWanted(s)).toBe(false);
    expect(hallGateMode(s)).toBe('closing');
    const mid = collisionOf(s, R);
    expect([22, 23, 24, 25, 26].every((x) => mid[16][x])).toBe(true);
    s.simTime += 700;
    expect(hallGateMode(s)).toBe('closed');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).toBeNull();
    expect(hallGateTiles(s).every((t) => t.y === 16)).toBe(true);
    // 奈落棟へ入れるようになると開く（途中は通れない）
    s.actors.hero.house = undefined as never;
    expect(hallGateMode(s)).toBe('opening');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).toBeNull();
    s.simTime += 700;
    expect(hallGateMode(s)).toBe('open');
    expect(findPath(collisionOf(s, R), from, door.tiles[0], undefined, 20000)).not.toBeNull();
    // 門の中に人がいる間は閉めない
    placeIn(s, 'npc_03_kurose', R, { x: 24, y: 16 });
    expect(portalTiles().some((t) => t.x === 24 && t.y === 16)).toBe(true);
    s.actors.hero.house = 'living';
    expect(hallGateMode(s)).toBe('open');
    placeIn(s, 'npc_03_kurose', R, { x: 12, y: 10 });
    expect(hallGateMode(s)).toBe('closing');
  });

  it('鉄格子：主人公が生活棟でも、奈落棟の NPC が会場から奈落棟へ下りる間は開き、下り切ると閉じる（2026-12-21）', () => {
    const s = freshState(5);
    s.actors.hero.house = 'living';
    s.phase = 'house';
    const id = 'npc_03_kurose';
    const a = s.actors[id];
    a.house = 'prison';
    placeIn(s, id, R, { x: 12, y: 10 });
    expect(gateWanted(s)).toBe(false);
    a.goal = { kind: 'goto', room: 'prison_cells', until: s.simTime + 180_000, note: 'toWing' };
    expect(gateWanted(s)).toBe(true);
    hallGateMode(s);
    s.simTime += 700;
    expect(hallGateMode(s)).toBe('open');
    const door = ROOMS[R].doors.find((d) => d.id === 'to_prison')!;
    expect(findPath(collisionOf(s, R), { x: 12, y: 10 }, door.tiles[0], undefined, 20000)).not.toBeNull();
    placeIn(s, id, 'prison_cells');
    expect(gateWanted(s)).toBe(false);
    expect(hallGateMode(s)).toBe('closing');
  });

  it('奈落棟の扉は共同牢と往復できる（中央ホールの鉄扉は共同牢への片道）', () => {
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
