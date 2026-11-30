import { describe, expect, it } from 'vitest';
import { aliveIds } from '../src/core/state';
import { tickNpcs } from '../src/npc/brain';
import { BG_DEFS, openLock, recOf } from '../src/story/backgames';
import { FURNITURE, furnitureOf, seatDepth, seatsOf } from '../src/world/furniture';
import { ROOMS, inspectsOf } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { reserveSeat, seatTile, sitDown } from '../src/world/seats';
import { collisionOf, enterDoor, placeIn, relocateStranded, setPathTo, setRouteTo } from '../src/world/sim';
import { OPEN_FLAG, passageTiles, requestShelfOpen, studyShelfDef, studyShelfMode } from '../src/world/studyshelf';
import { freshState } from './helpers';

/**
 * 談話室・書斎 完成素材 v1（2026-11-29、docs/talk_study.md）の取り込みの確認。
 * 納品の検査（素材上の仮の足元判定）とは別に、ゲームのマスの当たり判定・NPC の動き・裏ゲームの記録で確かめる。
 */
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
const ROOMS_TS = ['talk_room', 'study'] as const;

describe('談話室・書斎（完成素材 v1）', () => {
  it('1280 × 720 の 1 画面（20 × 12 マス）。談話室は家具 3・席 4、書斎は家具 3・席 2。全体の絵は使わず前後の層だけ', () => {
    for (const r of ROOMS_TS) {
      expect(ROOMS[r].w).toBe(20);
      expect(ROOMS[r].h).toBe(12);
      expect(ROOMS[r].ph).toBe(720);
      expect(ROOMS[r].image).toBe(`maps/3f/${r}`);
      const f = furnitureOf(r)!;
      expect(f.props.length).toBe(3);
      for (const p of f.props) expect(p.img.endsWith('_full'), p.img).toBe(p.id === 'coffee_table');
    }
    expect(seatsOf('talk_room').map((q) => q.id)).toEqual(['talk_L1', 'talk_L2', 'talk_R1', 'talk_R2']);
    expect(seatsOf('study').map((q) => q.id)).toEqual(['reading_1', 'reading_2']);
  });

  it('腰の位置：談話室の手前 2 席は前の縁に脚が隠れない高さ、書斎の 2 席は背もたれの上に肩が出る高さ（納品から直した 4 席）', () => {
    const hip = Object.fromEntries([...seatsOf('talk_room'), ...seatsOf('study')].map((q) => [q.id, q.hip]));
    expect(hip).toEqual({ talk_L1: [390, 400], talk_L2: [390, 480], talk_R1: [890, 400], talk_R2: [890, 480], reading_1: [800, 470], reading_2: [1010, 470] });
    // 同じソファの 2 人は、手前の人が上（どちらも前の絵より奥、後ろの絵より手前）
    const f = furnitureOf('talk_room')!;
    for (const [back, front, prop] of [['talk_L1', 'talk_L2', 'left_sofa'], ['talk_R1', 'talk_R2', 'right_sofa']]) {
      const p = f.props.find((x) => x.id === prop)!;
      const db = seatDepth('talk_room', seatsOf('talk_room').find((q) => q.id === back)!);
      const df = seatDepth('talk_room', seatsOf('talk_room').find((q) => q.id === front)!);
      expect(df).toBeGreaterThan(db);
      expect(db).toBeGreaterThan(p.depth);
      expect(df).toBeLessThan(p.fg!.depth);
    }
  });

  it('リビングと往復できる（上の中央の入口だけ）', () => {
    const s = freshState(2);
    for (const a of Object.values(s.actors)) if (a.id !== 'hero') placeIn(s, a.id, `bedroom_${a.id}`);
    const hero = s.actors.hero;
    for (const [door, room] of [['to_talk', 'talk_room'], ['to_study', 'study']]) {
      const d = ROOMS.dining.doors.find((x) => x.id === door)!;
      hero.pos = { room: 'dining', x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
      expect(enterDoor(s, hero, d)).toBe(true);
      expect(hero.pos.room).toBe(room);
      // 書斎の隠し金庫室への扉は、本棚が開き切っている間だけ（錠 study_shelf_open）。ふつうの出入口はリビングだけ
      expect(ROOMS[room].doors.filter((x) => !x.lock).length).toBe(1);
      const back = ROOMS[room].doors[0];
      expect(enterDoor(s, hero, back)).toBe(true);
      expect(hero.pos.room).toBe('dining');
      expect(hero.pos.x === d.tiles[0].x || hero.pos.x === d.tiles[1].x).toBe(true);
    }
  });

  it('入口から全 6 席の立つ位置・調べる所・たまり場へ歩ける。たまり場は待機禁止の区域の外', () => {
    const s = freshState(1);
    const bad: string[] = [];
    for (const r of ROOMS_TS) {
      const g = collisionOf(s, r);
      const start = ROOMS[r].doors[0].tiles[0];
      for (const q of seatsOf(r)) if (!findPath(g, start, seatTile(q), undefined, 20000)) bad.push(`${r}:${q.id}`);
      for (const i of inspectsOf(ROOMS[r], s.flags)) if (!findPath(g, start, i, undefined, 20000)) bad.push(`${r}:${i.id}`);
      for (const p of ROOMS[r].spots) {
        if (!findPath(g, start, p, undefined, 20000)) bad.push(`${r}:spot(${p.x},${p.y})`);
        for (const c of furnitureOf(r)!.noWait ?? []) if (footIn(c.poly, p)) bad.push(`${r}:spot(${p.x},${p.y}) ${c.id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('NPC が入口から歩いて全 6 席に座れる（予約してから歩く）', () => {
    const s = freshState(3);
    const npcs = aliveIds(s).filter((id) => id !== 'hero');
    for (const a of Object.values(s.actors)) if (a.id !== 'hero') placeIn(s, a.id, `bedroom_${a.id}`);
    const plan: [string, string][] = [...seatsOf('talk_room').map((q) => ['talk_room', q.id] as [string, string]), ...seatsOf('study').map((q) => ['study', q.id] as [string, string])];
    plan.forEach(([room], i) => {
      const id = npcs[i];
      placeIn(s, id, 'dining', { x: 14 + i, y: 12 });
      s.actors[id].goal = { kind: 'wander', room, note: 'at', until: s.simTime + 300_000 };
      setRouteTo(s, s.actors[id], room);
    });
    const sat = new Map<string, string>();
    for (let t = 0; t < 60_000; t += 100) {
      s.simTime += 100;
      tickNpcs(s, 100, false);
      // 部屋に着いたら、決めた席を予約してその立つ位置へ（brain の takeSeat と同じ手順。席は確率で選ばずに決め打ち）
      plan.forEach(([room, seat], i) => {
        const a = s.actors[npcs[i]];
        // 立つ位置に着いたら座る（brain の settleSeat と同じ関数）。着く前に止まっていたら歩き直す（settleSeat の歩き直しと同じ）
        if (a.goal?.seat && !a.seat && !a.step && !sitDown(s, a.id) && !a.path.length) setPathTo(s, a, a.goal.spot!.x, a.goal.spot!.y);
        if (a.pos.room !== room || a.step || !a.goal || a.goal.seat) return;
        const q = reserveSeat(s, a.id, room, seat)!;
        a.goal.seat = q.id;
        a.goal.spot = seatTile(q);
        setPathTo(s, a, a.goal.spot.x, a.goal.spot.y);
      });
      plan.forEach((_, i) => { const a = s.actors[npcs[i]]; if (a.seat) sat.set(npcs[i], `${a.seat.room}:${a.seat.id}`); });
    }
    expect([...sat.values()].sort()).toEqual(plan.map(([r, q]) => `${r}:${q}`).sort());
  });

  it('隠し本棚：閉じている間は通路を通れない。入室・調べるだけでは開かない。手帳で解いて金具を押した時だけ開き、開き切った時だけ通れる', () => {
    const s = freshState(4);
    for (const a of Object.values(s.actors)) if (a.id !== 'hero') placeIn(s, a.id, `bedroom_${a.id}`);
    const def = studyShelfDef()!;
    expect(def.closed).toEqual([0, 0]);
    expect(def.open).toEqual([95, -175]);
    const passage = passageTiles();
    expect(passage.map((t) => `${t.x},${t.y}`).sort()).toEqual(['1,5', '1,6', '1,7', '2,5', '2,6', '2,7']);
    const blocked = () => passage.every((t) => collisionOf(s, 'study')[t.y][t.x]);
    // 入室しただけ
    const hero = s.actors.hero;
    const d = ROOMS.dining.doors.find((x) => x.id === 'to_study')!;
    hero.pos = { room: 'dining', x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
    enterDoor(s, hero, d);
    expect(studyShelfMode(s)).toBe('closed');
    expect(blocked()).toBe(true);
    expect(inspectsOf(ROOMS.study, s.flags).some((i) => i.id === 'study_passage')).toBe(false);
    // 解いていない時は錠を開けられない（openLock は解放済みの時だけ）
    expect(openLock(s, 'living')).toBe(false);
    expect(recOf(s, 'living').openedDay).toBeNull();
    // 手帳で解いた（解放済み）。押すと決めるまでは閉じたまま
    recOf(s, 'living').unlockedDay = s.day;
    s.simTime += 5000;
    expect(studyShelfMode(s)).toBe('closed');
    expect(openLock(s, 'living')).toBe(true);
    requestShelfOpen(s);
    expect(studyShelfMode(s)).toBe('opening');
    s.simTime += def.ms / 2;
    expect(studyShelfMode(s)).toBe('opening');
    expect(blocked()).toBe(true);
    s.simTime += def.ms;
    expect(studyShelfMode(s)).toBe('open');
    expect(s.flags[OPEN_FLAG]).toBe(true);
    expect(passage.some((t) => collisionOf(s, 'study')[t.y][t.x])).toBe(false);
    // 通路の奥は隠し金庫室への扉（2026-11-30 建物担当 secret_vault_v1）。開き切っている間だけ通れて、奥の金庫で挑む
    const toVault = ROOMS.study.doors.find((x) => x.id === 'to_vault')!;
    expect(toVault.lock).toBe(OPEN_FLAG);
    const g = collisionOf(s, 'study');
    expect(findPath(g, ROOMS.study.doors[0].tiles[0], toVault.tiles[1], undefined, 20000)).not.toBeNull();
    const play = ROOMS.secret_vault.inspects.find((i) => i.event === BG_DEFS.living.playEvent)!;
    expect(play.id).toBe('vault_safe');
    // 金庫室に入っても本棚は開いたまま（戻る時に通路をふさがない）。金庫の前まで歩ける
    hero.pos = { room: 'study', x: toVault.tiles[1].x, y: toVault.tiles[1].y, dir: 'left' };
    expect(enterDoor(s, hero, toVault)).toBe(true);
    expect(hero.pos.room).toBe('secret_vault');
    s.simTime += 5000;
    expect(studyShelfMode(s)).toBe('open');
    const gv = collisionOf(s, 'secret_vault');
    for (const i of ROOMS.secret_vault.inspects) expect(findPath(gv, { x: hero.pos.x, y: hero.pos.y }, i, undefined, 20000), i.id).not.toBeNull();
    const backDoor = ROOMS.secret_vault.doors[0];
    hero.pos = { room: 'secret_vault', x: backDoor.tiles[1].x, y: backDoor.tiles[1].y, dir: 'right' };
    expect(enterDoor(s, hero, backDoor)).toBe(true);
    expect(hero.pos.room).toBe('study');
    expect(collisionOf(s, 'study')[hero.pos.y][hero.pos.x]).toBe(false);
    // 通路に人がいる間は閉めない
    hero.pos = { room: 'study', x: 1, y: 6, dir: 'left' };
    placeIn(s, npcsOf(s)[0], 'study', { x: 1, y: 5 });
    hero.pos = { room: 'dining', x: 20, y: 14, dir: 'down' };
    s.simTime += 100;
    expect(studyShelfMode(s)).toBe('open');
    placeIn(s, npcsOf(s)[0], 'dining');
    s.simTime += 100;
    expect(studyShelfMode(s)).toBe('closing');
    expect(blocked()).toBe(true);
    s.simTime += def.ms;
    expect(studyShelfMode(s)).toBe('closed');
    expect(s.flags[OPEN_FLAG]).toBeUndefined();
    // 次に来ても、押すまでは閉じたまま
    hero.pos = { room: 'dining', x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
    enterDoor(s, hero, d);
    s.simTime += 5000;
    expect(studyShelfMode(s)).toBe('closed');
  });

  it('隠し通路の先は隠し区画（館内図は入るまで出さない）。錠の調べる所は書斎、リビングの本棚はふつうの本棚', () => {
    for (const r of Object.values(ROOMS)) for (const d of r.doors) expect(d.label.includes('通路') && r.id === 'study', `${r.id}.${d.id}`).toBe(false);
    expect(ROOMS.study.doors.map((d) => d.to)).toEqual(['dining', 'secret_vault']);
    expect(ROOMS.secret_vault.area).toBe('secret');
    expect(ROOMS.study.doors[1].kind).toBe('hidden');
    expect(ROOMS.study.inspects.find((i) => i.event === BG_DEFS.living.lockEvent)?.id).toBe('study_hidden_shelf');
    expect(ROOMS.dining.inspects.find((i) => i.id === 'living_bookcase')?.event).toBeUndefined();
    expect(FURNITURE.study.shelf).toBeDefined();
  });

  it('古いセーブ：仮の談話室（28 × 18 マス）の席や壁の外にいた人は、新しい部屋の歩ける所へ移る', () => {
    const s = freshState(5);
    const [n1, n2] = npcsOf(s);
    s.actors[n1].pos = { room: 'talk_room', x: 22, y: 14, dir: 'down' };
    s.actors[n1].seat = { room: 'talk_room', id: 'CL_SOFA_1' };
    s.actors[n2].pos = { room: 'study', x: 25, y: 16, dir: 'down' };
    relocateStranded(s);
    for (const id of [n1, n2]) {
      const a = s.actors[id];
      expect(a.seat).toBeUndefined();
      expect(collisionOf(s, a.pos.room)[a.pos.y]?.[a.pos.x], `${id} ${JSON.stringify(a.pos)}`).toBe(false);
    }
  });
});

const npcsOf = (s: ReturnType<typeof freshState>) => aliveIds(s).filter((id) => id !== 'hero');
