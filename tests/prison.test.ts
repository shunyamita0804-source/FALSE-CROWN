import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_IDS } from '../src/data/characters';
import { CELLS, assignCell, cellAtTile, cellOwner, gateOpen, gateTiles } from '../src/world/cells';
import { furnitureOf, seatDepth } from '../src/world/furniture';
import { ROOMS, findDoor, isPendingLock } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { seatTile } from '../src/world/seats';
import { collisionOf, enterDoor } from '../src/world/sim';
import { freshState } from './helpers';
import { hasAsset } from './assetfile';

/**
 * 奈落棟（共同牢）の取り込みの確認。v7（2026-12-01）で 4 房に縮めた（背景と新しい家具は v7 の納品、房・格子・扉・食卓などは v6 の部品。docs/prison.md）。
 * 納品の検査（素材の上のピクセルの経路）とは別に、ゲームのマス（64px）の当たり判定で確かめる。
 */
const R = 'prison_cells';
const T = 64;
const f = furnitureOf(R)!;
const free = (g: boolean[][], x: number, y: number) => g[y]?.[x] === false;
const tile = (p: number[]) => ({ x: Math.floor(p[0] / T), y: Math.floor(p[1] / T) });
const entry = () => findDoor(ROOMS[R], 'to_hall')!.tiles[0];
const inRect = (r: number[][], x: number, y: number) => {
  const xs = r.map((p) => p[0]);
  const ys = r.map((p) => p[1]);
  return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys);
};

describe('奈落棟（4 房に縮めた v7）', () => {
  it('2720 × 1280 の 1 室に 4 房。房の扉は横に動く格子戸の 7 枚。絵はすべて揃っている', () => {
    expect(ROOMS[R].px).toEqual([2720, 1280]);
    expect([ROOMS[R].w, ROOMS[R].h]).toEqual([43, 20]);
    expect(f.cells.map((c) => c.id)).toEqual(Array.from({ length: 4 }, (_, i) => `cell_${String(i + 1).padStart(2, '0')}`));
    expect(f.cells.map((c) => c.side)).toEqual(['top', 'top', 'top', 'top']);
    const doors = f.props.filter((p) => p.door?.cell);
    expect(doors).toHaveLength(4);
    // 第零牢への隠し通路の石板（奈落の残りの部屋 v1）：閉・25・50・75%・開の 5 枚、h04_open で開く
    const hw = f.props.find((p) => p.id === 'hidden_wall')!;
    expect(hw.door!.frames).toHaveLength(5);
    expect(hw.door!.flag).toBe('h04_open');
    expect([hw.x, hw.y, hw.w, hw.h]).toEqual([1792, 1024, 256, 256]);
    for (const p of doors) {
      // 横に動く格子戸（奈落 1201b）：閉（右端）から開（左へ 110px）まで 7 枚。開き戸の影は無い
      expect(p.door!.frames).toHaveLength(7);
      expect(p.door!.frames![0]).toBe('props/prison/cell_door_slide_0');
      expect(p.door!.shadow).toBeUndefined();
      expect(p.door!.initial).toBe('open');
    }
    const imgs = f.props.flatMap((p) => [p.img, p.fg?.img, ...(p.door?.frames ?? []), ...(p.door?.shadow?.frames ?? [])]).filter((x): x is string => !!x);
    const missing = [...new Set(imgs)].filter((k) => !hasAsset(`${k}`));
    expect(missing).toEqual([]);
    expect(hasAsset(`${f.bg}`)).toBe(true);
  });

  it('房の中と外が隣り合うマスは、扉のマスだけ（格子・壁を通り抜けられない）', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const regionOf = (x: number, y: number) => cellAtTile(R, x, y)?.cell.id ?? 'out';
    const gates = new Map(f.cells.map((c) => [c.id, gateTiles(R, c.id).map((t) => `${t.x},${t.y}`)]));
    const bad: string[] = [];
    for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
      if (!free(g, x, y)) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        if (!free(g, x + dx, y + dy)) continue;
        const a = regionOf(x, y);
        const b = regionOf(x + dx, y + dy);
        if (a === b) continue;
        const cell = a === 'out' ? b : a;
        const via = gates.get(cell) ?? [];
        if (!via.includes(`${x},${y}`) && !via.includes(`${x + dx},${y + dy}`)) bad.push(`${x},${y}↔${x + dx},${y + dy}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('扉が開いていれば、ゲームホールの入口から 4 房すべての中・寝台の前へ歩いて行け、戻れる', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (const c of f.cells) {
      const inside = tile(c.inside);
      const bed = seatTile(f.seats.find((q) => q.cell === c.id)!);
      if (!findPath(g, entry(), inside)) bad.push(`${c.id}: 中へ行けない`);
      if (!findPath(g, entry(), bed)) bad.push(`${c.id}: 寝台へ行けない`);
      if (!findPath(g, bed, entry())) bad.push(`${c.id}: 戻れない`);
    }
    expect(bad).toEqual([]);
  });

  it('主人公の房は 1 番に固定（2026-12-21 本人）。NPC は 2 番から入り、主人公がいない間だけ 1 番を使う。主人公が来たら 1 番の NPC は空いた房へ移る', () => {
    const s = freshState(1);
    const npcs = ALL_IDS.filter((id) => id !== 'hero');
    const no = (id: (typeof ALL_IDS)[number]) => CELLS.find((c) => `${c.room}:${c.cell.id}` === s.cells?.[id])?.no;
    for (const id of npcs.slice(0, 2)) assignCell(s, id);
    expect(npcs.slice(0, 2).map(no)).toEqual(['2', '3']);
    assignCell(s, 'hero');
    expect(no('hero')).toBe('1');
    // 主人公のいない夜：NPC 4 人で 1 番まで埋まる
    const t = freshState(1);
    for (const id of npcs.slice(0, 4)) assignCell(t, id);
    expect(npcs.slice(0, 4).map((id) => CELLS.find((c) => `${c.room}:${c.cell.id}` === t.cells?.[id])?.no)).toEqual(['2', '3', '4', '1']);
    // 1 番の NPC がいるまま主人公が来ると、その NPC は空いた房へ
    delete t.cells![npcs[0]];
    assignCell(t, 'hero');
    expect(CELLS.find((c) => `${c.room}:${c.cell.id}` === t.cells?.hero)?.no).toBe('1');
    expect(CELLS.find((c) => `${c.room}:${c.cell.id}` === t.cells?.[npcs[3]])?.no).toBe('2');
  });

  it('消灯で人が入っている房の扉は閉まり、扉のマスがふさがって出入りできない。空いている房は開いたまま', () => {
    const s = freshState(1);
    for (const id of ALL_IDS) assignCell(s, id);
    s.phase = 'curfew';
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (const c of f.cells) {
      const owned = !!cellOwner(s, R, c.id);
      expect(gateOpen(s, R, c.id)).toBe(!owned);
      const reach = !!findPath(g, entry(), tile(c.inside));
      if (owned && reach) bad.push(`${c.id}: 閉じているのに入れる`);
      if (!owned && !reach) bad.push(`${c.id}: 空いているのに入れない`);
      for (const t of gateTiles(R, c.id)) if (owned !== !free(g, t.x, t.y)) bad.push(`${c.id}: 扉のマス`);
    }
    expect(bad).toEqual([]);
    expect(f.cells.filter((c) => cellOwner(s, R, c.id))).toHaveLength(Math.min(4, ALL_IDS.length));
  });

  it('13 席（寝台 4・食卓 4〈2026-12-03 に 12 人掛けから縮めた〉・会話のベンチ 4・運動と読書の一角の腰かけ 1）の立つ位置へ、入口から歩いて行ける。房の寝台はその房の人だけ', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    expect(f.seats).toHaveLength(13);
    expect(f.seats.filter((q) => q.id.startsWith('dining_')).map((q) => q.id).sort()).toEqual(['dining_lower_3', 'dining_lower_4', 'dining_upper_3', 'dining_upper_4']);
    expect(f.seats.filter((q) => q.cell)).toHaveLength(4);
    const bad = f.seats.filter((q) => !findPath(g, entry(), seatTile(q))).map((q) => q.id);
    expect(bad).toEqual([]);
    // 立つ位置は納品の接近点（standing_mount_point）から 1 マスより離れない
    for (const q of f.seats as unknown as { id: string; aSrc: number[]; a: number[] }[]) expect(Math.hypot(q.a[0] - q.aSrc[0], q.a[1] - q.aSrc[1])).toBeLessThan(T);
  });

  it('描き順：座った人は家具の後ろの絵と前の絵の間。食卓の奥の席は食卓より奥（食卓が膝を隠す）', () => {
    for (const q of f.seats) {
      const p = f.props.find((x) => x.id === q.prop)!;
      const d = seatDepth(R, q);
      expect(d).toBeGreaterThan(p.depth);
      // 前後に分けていない家具（運動と読書の一角の腰かけ）は、座った人が家具全体より手前
      // 話し台の奥の長椅子（正面向き）は、ひざから下が座面の前に出る（2026-12-26 本人：足が地面に付くように）
      if (p.fg && p.id === 'talk_bench_upper') expect(d).toBeGreaterThan(p.fg.depth);
      else if (p.fg) expect(d).toBeLessThan(p.fg.depth);
    }
    const table = f.props.find((p) => p.id === 'table')!;
    for (const q of f.seats.filter((x) => x.id.startsWith('dining_upper'))) expect(seatDepth(R, q)).toBeLessThan(table.depth);
    for (const q of f.seats.filter((x) => x.id.startsWith('dining_lower'))) expect(seatDepth(R, q)).toBeGreaterThan(table.depth);
    // 扉は全角度とも門の床の線で前後を決める（納品の door_sort）
    for (const p of f.props.filter((x) => x.door?.cell)) {
      const c = f.cells.find((x) => x.id === p.door!.cell)!;
      expect(p.depth).toBe(c.side === 'top' ? 563 : 800 + (c.floor[0][1] - 625));
    }
  });

  it('出入口：ゲームホールと奈落マッチ会場は往復。トイレ・シャワーは奈落棟の前室へ。第零牢は h04_open の後だけ', () => {
    const s = freshState(1);
    const hero = s.actors.hero;
    const go = (id: string) => {
      const d = findDoor(ROOMS[R], id)!;
      hero.pos = { room: R, x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
      hero.step = undefined;
      return enterDoor(s, hero, d);
    };
    expect(go('to_hall')).toBe(true);
    expect(hero.pos.room).toBe('main_arena');
    expect(go('to_arena')).toBe(true);
    expect(hero.pos.room).toBe('prison_arena');
    // トイレ・シャワーは奈落棟の前室へ（奈落 水回り v1、tests/prison_wc.test.ts）
    for (const [id, to] of [['to_toilet', 'prison_toilet'], ['to_shower', 'prison_shower']]) {
      expect(isPendingLock(findDoor(ROOMS[R], id)!.lock)).toBe(false);
      expect(go(id)).toBe(true);
      expect(hero.pos.room).toBe(to);
    }
    expect(go('secret')).toBe(false);
    s.flags.h04_open = true;
    expect(go('secret')).toBe(true);
    expect(hero.pos.room).toBe('cell_zero');
    // 隠し通路の扉のマスは、石板が下がった開口部（納品の調整案 x 1892〜2020）の中
    for (const t of findDoor(ROOMS[R], 'secret')!.tiles) { expect(t.x * T + 32).toBeGreaterThan(1892); expect(t.x * T + 32).toBeLessThan(2020); }
  });

  it('NPC のたまり場と調べる地点は、歩けるマスで、待機禁止の範囲（入口・扉の可動域・出口の前）の外', () => {
    const s = freshState(1);
    const g = collisionOf(s, R);
    const bad: string[] = [];
    for (const sp of ROOMS[R].spots) {
      if (!free(g, sp.x, sp.y)) bad.push(`spot ${sp.x},${sp.y}: 歩けない`);
      const nw = (f.noWait ?? []).find((q) => inRect(q.poly, sp.x * T + 32, sp.y * T + 54));
      if (nw) bad.push(`spot ${sp.x},${sp.y}: ${nw.id}`);
    }
    for (const i of ROOMS[R].inspects) if (!free(g, i.x, i.y)) bad.push(`${i.id}: 歩けない`);
    expect(bad).toEqual([]);
  });

  it('房の番号は 1〜4 の通し（ほかの部屋に房は無い）。格子の入口の上に同じ番号の札がある', () => {
    expect(CELLS.map((c) => `${c.room}:${c.no}`)).toEqual(f.cells.map((c, i) => `${R}:${i + 1}`));
    const fu = furnitureOf(R)!;
    for (let i = 1; i <= f.cells.length; i++) expect(fu.props.find((p) => p.id === `cell_plate_${i}`)?.img).toBe(`props/prison/cell_plate_${i}`);
  });
});

describe('共同牢の食卓（4 人掛け、2026-12-03）', () => {
  it('食卓・長椅子は 4 人掛けの絵で、席 4 つの真ん中にそろう。食卓の両脇の空いたマスは歩け、ダイスは食卓の右端から調べられる', () => {
    const fu = furnitureOf('prison_cells')!;
    const at = (id: string) => fu.props.find((p) => p.id === id)!;
    expect(at('table').img).toBe('props/prison/table_4seat');
    expect(at('table').x + at('table').w / 2).toBe(1055);
    expect(at('bench_upper').x + at('bench_upper').w / 2).toBe(1055);
    expect(at('bench_lower').fg?.img).toBe('props/prison/bench_lower_foreground_4seat');
    const s = freshState(1);
    const g = collisionOf(s, 'prison_cells');
    for (const [x, y] of [[12, 11], [13, 12], [20, 11], [21, 12], [19, 13]]) expect(g[y][x], `${x},${y}`).toBe(false);
    for (let x = 14; x <= 18; x++) for (const y of [11, 12, 13]) expect(g[y][x], `${x},${y}`).toBe(true);
    const dice = ROOMS.prison_cells.inspects.find((i) => i.id === 'cells_dice')!;
    expect(g[dice.y][dice.x]).toBe(false);
    expect(findPath(g, entry(), { x: dice.x, y: dice.y })).not.toBeNull();
  });
});
