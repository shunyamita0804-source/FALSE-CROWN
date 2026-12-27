import { describe, expect, it } from 'vitest';
import { inspectMark, ROOMS, ROOM_IDS, buildCollision, isPendingLock, isRetired } from '../src/world/maps';
import { canEnter, denyReason, passFn } from '../src/world/access';
import { roomRoute } from '../src/world/path';
import { enterDoor, placeIn, relocateStranded, rescueTrapped } from '../src/world/sim';
import { furnitureOf } from '../src/world/furniture';
import { freshState } from './helpers';

/**
 * 建物全体の接続と当たり判定の整理（2026-11-29 本人の依頼。docs/building.md）
 * - 旧の中央ホールは通常の動線から外す。玄関側は未接続（行き先の部屋が未納品）で、別の部屋へ黙ってつながない
 * - 出入口の接近点は歩ける床の上。扉の絵・壁の中・張り出した扉の枠の上に立たない
 */
const T = 64;
const FOOT = (t: { x: number; y: number }) => ({ x: t.x * T + T / 2, y: t.y * T + T - 10 });
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

describe('建物全体の接続', () => {
  it('採用した構造：リビング・ゲームホール・奈落棟・書斎のつながり', () => {
    const links = (id: string) => ROOMS[id].doors.filter((d) => !isPendingLock(d.lock)).map((d) => d.to).sort();
    expect(links('dining')).toEqual(['entrance_side', 'game_room', 'living_hallway', 'main_arena', 'shower_vestibule', 'study', 'talk_room', 'toilet_vestibule'].sort());
    expect(links('main_arena')).toEqual(['dining', 'meeting_a', 'meeting_b', 'meeting_c', 'prison_cells', 'reception'].sort());
    // 玄関側は玄関ホール v1（2026-12-01）へ。旧の中央ホールへはつながない
    const ent = ROOMS.dining.doors.find((d) => d.id === 'stairs')!;
    expect(isPendingLock(ent.lock)).toBe(false);
    expect(ent.to).toBe('entrance_side');
    expect(links('entrance_side')).toEqual(['dining']);
  });

  it('旧の中央ホールは通常の動線から外した：どの使い続ける部屋の扉からも行けない', () => {
    expect(isRetired('main_hall')).toBe(true);
    for (const id of ROOM_IDS) if (!isRetired(id)) for (const d of ROOMS[id].doors) expect(d.to === 'main_hall', `${id}.${d.id}`).toBe(false);
  });

  it('図書室（と奥の隠し書斎）は消した：どの使い続ける部屋の扉からも行けない。古いセーブで中にいた人は廊下へ', () => {
    for (const r of ['library', 'secret_study']) {
      expect(isRetired(r)).toBe(true);
      for (const id of ROOM_IDS) if (!isRetired(id)) for (const d of ROOMS[id].doors) expect(d.to === r, `${id}.${d.id}`).toBe(false);
    }
    const s = freshState(1);
    placeIn(s, 'hero', 'library', { x: 12, y: 10 });
    relocateStranded(s);
    expect(s.actors.hero.pos.room).toBe('living_hallway');
  });

  it('玄関側は玄関ホールへ通れて往復できる。旧の中央ホール・旧の玄関へは行けない', () => {
    const s = freshState(1);
    const d = ROOMS.dining.doors.find((x) => x.id === 'stairs')!;
    expect(canEnter(s, 'hero', d.to, d.lock)).toBe(true);
    placeIn(s, 'hero', 'dining', d.tiles[0]);
    expect(enterDoor(s, s.actors.hero, d)).toBe(true);
    expect(s.actors.hero.pos.room).toBe('entrance_side');
    const back = ROOMS.entrance_side.doors.find((x) => x.id === d.toDoor)!;
    expect(enterDoor(s, s.actors.hero, back)).toBe(true);
    expect(s.actors.hero.pos.room).toBe('dining');
    for (const to of ['main_hall', 'entrance']) expect(roomRoute('dining', to, passFn(s, 'hero'))).toBeNull();
  });

  it('古いセーブで旧の中央ホールにいた人は、ゲームホールへ移る（閉じ込めない）', () => {
    const s = freshState(1);
    placeIn(s, 'hero', 'main_hall', { x: 16, y: 12 });
    placeIn(s, 'npc_02_kanzaki', 'main_hall', { x: 10, y: 9 });
    s.actors.npc_02_kanzaki.goal = { kind: 'goto', room: 'main_hall', until: 1e12 } as never;
    relocateStranded(s);
    expect(s.actors.hero.pos.room).toBe('main_arena');
    expect(s.actors.npc_02_kanzaki.pos.room).toBe('main_arena');
    expect(s.actors.npc_02_kanzaki.goal).toBeUndefined();
    const g = buildCollision(ROOMS.main_arena);
    expect(g[s.actors.hero.pos.y][s.actors.hero.pos.x]).toBe(false);
  });

  it('古いセーブで、歩けなくなったマス（ゲームホールのリビング扉の枠の上など）に立っていた人は、そばの床へ', () => {
    const s = freshState(1);
    const a = s.actors.hero;
    a.pos = { room: 'main_arena', x: 14, y: 15, dir: 'down' };
    relocateStranded(s);
    expect(buildCollision(ROOMS.main_arena)[a.pos.y][a.pos.x]).toBe(false);
  });
});

describe('出入口の接近点と当たり判定', () => {
  it('完成素材の部屋：接近点の足元は納品の出入口（扉の絵の範囲）の外。奈落棟の門だけは通路の中を歩く', () => {
    const map: Record<string, Record<string, string>> = {
      main_arena: { to_living: 'living', to_reception: 'reception', to_meeting_a: 'meeting_a', to_meeting_b: 'meeting_b', to_meeting_c: 'meeting_c' },
      // トイレ・シャワーは、2026-11-30 本人の実機の指摘で扉の開口部の真ん前（横 62）で出入りする（下のテスト）
      dining: { to_arena: 'game_hall', from_hall: 'private_corridor' },
    };
    for (const [room, doors] of Object.entries(map)) {
      const ex = furnitureOf(room)!.exits as unknown as { id: string; poly: number[][] }[];
      for (const [door, exit] of Object.entries(doors)) {
        const d = ROOMS[room].doors.find((x) => x.id === door)!;
        const e = ex.find((x) => x.id === exit)!;
        // ゲームホールの上の壁の扉（受付室・会議室 A）は壁ぎわの縦 5 で出入りする（2026-12-18 本人「扉の横をすっと通れない」）。
        // 納品の出入口の範囲は扉の枠の下の床（y 325〜385）まで含むので、その 2 つは扉の絵（部品）の下端より下にあることを確かめる
        const prop = room === 'main_arena' && d.dir === 'up' ? furnitureOf(room)!.props.find((p) => (p as { door?: { pass?: string } }).door?.pass === door) : undefined;
        for (const t of d.tiles) { const f = FOOT(t); expect(prop ? f.y <= prop.y + prop.h : inPoly(e.poly, f.x, f.y), `${room}.${door} (${t.x},${t.y})`).toBe(false); }
      }
    }
  });

  it('リビングのトイレ・シャワー：扉の開口部の真ん前で出入りし、出てくる所は納品の接近点の高さ。扉の絵には重ならない', () => {
    const ex = furnitureOf('dining')!.exits as unknown as { id: string; a: number[] }[];
    const props = furnitureOf('dining')!.props;
    const g = buildCollision(ROOMS.dining);
    for (const [door, exit, prop] of [['to_toilet', 'toilet', 'door_toilet'], ['to_bath', 'shower', 'door_shower']]) {
      const d = ROOMS.dining.doors.find((x) => x.id === door)!;
      const e = ex.find((x) => x.id === exit)!;
      const p = props.find((x) => x.id === prop)!;
      for (const t of d.tiles) {
        expect(g[t.y][t.x], `${door} (${t.x},${t.y})`).toBe(false);
        expect(FOOT(t).x + 24, `${door} の人の右端が扉の絵の左`).toBeLessThanOrEqual(p.x);
        expect(FOOT(t).y, `${door} 扉の高さの中`).toBeGreaterThan(p.y);
        expect(FOOT(t).y, `${door} 扉の高さの中`).toBeLessThan(p.y + p.h);
      }
      expect(Math.abs(FOOT(d.tiles[0]).y - e.a[1]), `${door} 出てくる所`).toBeLessThan(20);
    }
  });

  it('ゲームホール：リビング扉の枠の前（縦 14）と枠の上（縦 15）は歩けない。接近点は縦 13', () => {
    const g = buildCollision(ROOMS.main_arena);
    for (let x = 5; x <= 11; x++) { expect(g[14][x], `(${x},14)`).toBe(true); expect(g[15][x], `(${x},15)`).toBe(true); }
    const d = ROOMS.main_arena.doors.find((x) => x.id === 'to_living')!;
    expect(d.tiles.every((t) => t.y === 13 && !g[13][t.x])).toBe(true);
  });

  it('ゲームホール：奈落棟の門の左右の柱は前景 front_wall_foreground の中で、通路の中の人より上に描く（2026-12-01 床ごとの切り出しと梁の重ねをやめた）', () => {
    expect(ROOMS.main_arena.fore ?? []).toEqual([]);
    const fg = ROOMS.main_arena.decals!.find((x) => x.image === 'props/hall/front_wall_foreground')!;
    const gate = furnitureOf('main_arena')!.gate!;
    const d = ROOMS.main_arena.doors.find((x) => x.id === 'to_prison')!;
    // 通路の中（縦 14〜17）の人の足元より前（depth が大きい）、門の扉の絵より後ろ
    expect(fg.depth).toBeGreaterThan(Math.max(...d.tiles.map((t) => FOOT(t).y)));
    expect(fg.depth).toBeLessThan(gate.depth);
  });

  it('左右の壁の扉は、壁の中ではなく床の端に立つ（リビング・ゲームホール・会議室・廊下。会議室 A は 12-03 から上下の壁）', () => {
    const want: [string, string, number][] = [['dining', 'from_hall', 2], ['dining', 'to_toilet', 53], ['dining', 'to_bath', 53], ['main_arena', 'to_meeting_b', 32], ['main_arena', 'to_meeting_c', 32],
      ['meeting_b', 'to_hall', 1], ['meeting_c', 'to_hall', 1]];
    for (const [room, door, x] of want) {
      const d = ROOMS[room].doors.find((q) => q.id === door)!;
      const g = buildCollision(ROOMS[room]);
      expect(d.tiles.every((t) => t.x === x), `${room}.${door}`).toBe(true);
      const v = d.dir === 'left' ? -1 : 1;
      for (const t of d.tiles) expect(g[t.y][t.x + v], `${room}.${door} の先`).not.toBe(false);
    }
  });
});

describe('実機の指摘（2026-11-29 夜）', () => {
  it('リビングの食卓：手前の椅子の下（縦 13）を左右に通り抜けられ、奥の左端の椅子の上（12,7）も通れる', () => {
    const g = buildCollision(ROOMS.dining);
    for (let x = 11; x <= 23; x++) expect(g[13][x], `(${x},13)`).toBe(false);
    for (let x = 8; x <= 16; x++) expect(g[7][x], `(${x},7)`).toBe(false);
  });
  it('遊戯室の名札は絵の開口部（x 2568〜2753。2026-12-03 にリビングを縮めて 512 左へ）の中央', () => {
    const d = ROOMS.dining.doors.find((x) => x.id === 'to_game')!;
    expect(Math.abs((d.markX ?? 0) - (2568 + 2753) / 2)).toBeLessThan(10);
  });
  it('談話室・書斎の調べる目印は、物の絵の上（床に浮かせない）', () => {
    for (const id of ['talk_clock', 'talk_cabinet']) expect(inspectMark(ROOMS.talk_room, ROOMS.talk_room.inspects.find((i) => i.id === id)!)[1]).toBeLessThan(192);
    for (const id of ['study_desk_books', 'study_desk_clock']) { const m = inspectMark(ROOMS.study, ROOMS.study.inspects.find((i) => i.id === id)!); expect(m[0]).toBeGreaterThan(680); expect(m[0]).toBeLessThan(1110); expect(m[1]).toBeLessThan(400); }
  });
});

describe('閉じ込めの救済', () => {
  it('上下左右がどれも歩けないマスにいると、近くの歩ける床へ出す。ふつうの床では動かさない', () => {
    const s = freshState(1);
    const a = s.actors.hero;
    placeIn(s, 'hero', 'main_arena', { x: 30, y: 9 });
    expect(rescueTrapped(s, 'hero')).toBe(false);
    a.pos = { room: 'main_arena', x: 14, y: 16, dir: 'down' };
    expect(rescueTrapped(s, 'hero')).toBe(true);
    const g = buildCollision(ROOMS.main_arena);
    expect(g[a.pos.y][a.pos.x]).toBe(false);
    expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[a.pos.y + dy]?.[a.pos.x + dx] === false)).toBe(true);
  });
});

describe('実機の指摘（2026-11-30 夜）', () => {
  it('リビングの 2 つのソファの間：体がソファの端に重なるマスは歩けず、間の通り道は残る', () => {
    const g = buildCollision(ROOMS.dining);
    const rows = [11, 12];
    const line = (x: number) => rows.map((y) => (g[y][x] ? '#' : '.')).join('');
    // 横 36・37 は通れる（ソファ 1 の右端 2302、ソファ 2 の左端 2476 に体が届かない）。横 38 は体の右がソファ 2 にかかる
    // （2026-12-03 にリビングを縮めて、ソファはちょうど 256＝4 マス左へ）
    expect(line(36) + line(37), 'ソファの間').toBe('....');
    expect(line(38), 'ソファ 2 の左端').toBe('##');
    expect(line(35), 'ソファ 1 の右端').toBe('##');
  });
});
