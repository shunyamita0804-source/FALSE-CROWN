import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { ALL_IDS, type CharId, type NpcId } from '../src/data/characters';
import { furnitureOf, seatDepth, seatsOf } from '../src/world/furniture';
import { ROOMS, ONE_WAY_DOORS, isRetired } from '../src/world/maps';
import { findPath, roomRoute } from '../src/world/path';
import { passFn } from '../src/world/access';
import { seatTile } from '../src/world/seats';
import { collisionOf, enterDoor, occupiedSet, placeIn, setRouteTo } from '../src/world/sim';
import { clearMeetingRooms, footTile, MEETING_CAPACITY, MEETING_MAPS, settled, standingTiles, walkOutOfMeeting, walkToMeeting } from '../src/world/meeting';
import { canQueue, EXIT_TILES, QUEUE_TILES, recState, RECEPTION, receptionStatus, reserveQueue, SERVICE_TILE, tickReception } from '../src/world/reception';
import { tickNpcs } from '../src/npc/brain';
import { CLOCK } from '../src/core/clock';
import type { GameState } from '../src/core/types';
import { freshState } from './helpers';

/**
 * 会議室 A・B・C と受付室の完成素材 v1（2026-11-29、docs/meeting.md）の取り込みの確認。
 * 納品の検査（素材上の仮の経路）とは別に、ゲームの 64px のマスの当たり判定・経路探索・席の予約で確かめる。
 */
const T = 64;
const MEETINGS = ['meeting_a', 'meeting_b', 'meeting_c'];
const ROOMS4 = [...MEETINGS, RECEPTION];
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** マスの足元（マスの上から 54px）が多角形の中か */
const footIn = (poly: number[][], t: { x: number; y: number }) => inPoly(poly, t.x * T + T / 2, t.y * T + 54);
const key = (t: { x: number; y: number }) => `${t.x},${t.y}`;
const NPCS = ALL_IDS.filter((x) => x !== 'hero') as NpcId[];

/** 自由時間の 10:00 にする（受付の営業時間） */
function daytime(s: GameState): void {
  s.phase = 'morning';
  s.phaseLeft = (CLOCK.main - 10 * 60) * (1000 / CLOCK.minutesPerSecond);
}

/** 部屋の中で、from から to へ（人を避けて）歩けるか */
function reach(s: GameState, room: string, from: { x: number; y: number }, to: { x: number; y: number }, except?: CharId): boolean {
  return !!findPath(collisionOf(s, room), from, to, occupiedSet(s, room, except));
}

describe('会議室・受付室（完成素材 v1）', () => {
  it('4 室とも 1280×720 の 1 画面。背景は原寸、マスは 20×12（絵の外の 12 行目は歩けない）', () => {
    for (const id of ROOMS4) {
      const r = ROOMS[id];
      expect(r.px, id).toEqual([1280, 720]);
      expect([r.w, r.h]).toEqual([20, 12]);
      const f = furnitureOf(id)!;
      expect(f.px).toEqual([1280, 720]);
      const png = readFileSync(`public/assets/${f.bg}.png`);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], id).toEqual([1280, 720]);
      const g = collisionOf(freshState(1), id);
      expect(g[11].every((b) => b), `${id} 12 行目`).toBe(true);
    }
    // B と C は同じ背景（納品の SHA-256 一致）、室名札と差し色は別
    expect(furnitureOf('meeting_b')!.bg).toBe(furnitureOf('meeting_c')!.bg);
    expect(MEETINGS.map((m) => furnitureOf(m)!.accent)).toEqual(['#405f94', '#376e70', '#6a5d81']);
    expect(MEETINGS.map((m) => ROOMS[m].name)).toEqual(['会議室 A', '会議室 B', '会議室 C']);
    expect(MEETINGS.map((m) => furnitureOf(m)!.props.find((p) => p.id === 'nameplate')!.img)).toEqual(['props/meeting/meeting_A_nameplate', 'props/meeting/meeting_B_nameplate', 'props/meeting/meeting_C_nameplate']);
  });

  it('家具は前後 2 枚（rear／foreground）か 1 枚だけ。全体の絵（*_full）は円卓のほかは写していない＝二重に描かない', () => {
    const files = readdirSync('public/assets/props/meeting');
    expect(files.filter((f) => f.includes('_full'))).toEqual(['meeting_table_full.png']);
    for (const id of ROOMS4) {
      const f = furnitureOf(id)!;
      for (const p of f.props) {
        expect(existsSync(`public/assets/${p.img}.png`), p.img).toBe(true);
        if (p.fg) {
          expect(p.layered).toBe(true);
          expect(p.img.endsWith('_rear')).toBe(true);
          expect(p.fg.img.endsWith('_foreground')).toBe(true);
          expect(p.fg.depth - p.depth).toBe(2);
        }
      }
      // 室名札は人物より奥（背景のすぐ上）
      const plate = f.props.find((p) => p.id === 'nameplate');
      if (plate) expect(plate.depth).toBeLessThan(1);
      // 座った人は、その椅子の rear と foreground の間
      for (const seat of f.seats) {
        const p = f.props.find((q) => q.id === seat.prop)!;
        const d = seatDepth(id, seat);
        expect(d > p.depth && d < p.fg!.depth, `${id} ${seat.id}`).toBe(true);
      }
    }
    // 受付係は受付台の rear と foreground の間
    const rc = furnitureOf(RECEPTION)!;
    const counter = rc.props.find((p) => p.id === 'service_counter')!;
    const clerk = rc.staff![0];
    expect(clerk.img).toBe('characters/reception_clerk/stand');
    expect(clerk.depth > counter.depth && clerk.depth < counter.fg!.depth).toBe(true);
  });

  it('歩けるマスは、足元が納品の歩行範囲の中のマスだけ', () => {
    const s = freshState(1);
    for (const id of ROOMS4) {
      const f = furnitureOf(id)!;
      const g = collisionOf(s, id);
      for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
        if (g[y][x]) continue;
        expect(f.walkable.some((p) => footIn(p, { x, y })), `${id} (${x},${y})`).toBe(true);
      }
    }
  });

  it('ゲームホールの扉と往復できる（A は下の中央（12-03 から）、B・C は左の壁、受付室は下の中央）。旧の中央ホールからはつながない', () => {
    const s = freshState(2);
    const hero = s.actors.hero;
    const sides: Record<string, string> = { meeting_a: 'down', meeting_b: 'left', meeting_c: 'left', reception: 'down' };
    for (const id of ROOMS4) {
      const d = ROOMS[id].doors[0];
      // 受付室の奥の扉（DAY2 クラウン・クエストの広場へ、競技の間だけ開く）は数えない
      expect(ROOMS[id].doors.filter((x) => !['quest_plaza', 'ark_concourse', 'ark_exploration'].includes(x.to)).length).toBe(1);
      expect(d.dir).toBe(sides[id]);
      // 扉のマスは、納品の入口の範囲（trigger）か入口の前（apron）
      const e = furnitureOf(id)!.exits[0] as unknown as { poly: number[][]; apron: number[][] };
      for (const t of d.tiles) expect(footIn(e.poly, t) || footIn(e.apron, t), `${id} (${t.x},${t.y})`).toBe(true);
      const hallDoor = ROOMS.main_arena.doors.find((x) => x.to === id)!;
      hero.pos = { room: 'main_arena', x: hallDoor.tiles[0].x, y: hallDoor.tiles[0].y, dir: hallDoor.dir };
      expect(enterDoor(s, hero, hallDoor)).toBe(true);
      expect(hero.pos.room).toBe(id);
      expect(d.tiles.some((t) => t.x === hero.pos.x && t.y === hero.pos.y)).toBe(true);
      expect(enterDoor(s, hero, d)).toBe(true);
      expect(hero.pos.room).toBe('main_arena');
      expect(hallDoor.tiles.some((t) => t.x === hero.pos.x && t.y === hero.pos.y)).toBe(true);
    }
    // 旧の中央ホールは通常の動線から外した（2026-11-29）。ゲームホールの扉はどれも中央ホールへ行かない
    expect(isRetired('main_hall')).toBe(true);
    expect(ROOMS.main_arena.doors.some((d) => d.to === 'main_hall')).toBe(false);
    expect(Object.keys(ONE_WAY_DOORS)).toEqual([]);
    // 自室から歩いて行ける（廊下 → リビング → ゲームホール → 各室）
    for (const id of ROOMS4) expect(roomRoute('bedroom_hero', id, passFn(s, 'hero')), id).not.toBeNull();
  });

  it('会議室：入口から 4 席の接近位置・離席の位置へ、立ち位置 2 人がいても歩ける。立ち位置とたまり場は待機禁止の範囲の外', () => {
    for (const id of MEETINGS) {
      const s = freshState(3);
      const f = furnitureOf(id)!;
      const st = standingTiles(id);
      expect(st.map(key)).toEqual(['4,3', '15,3']);
      expect(f.seats.length).toBe(4);
      expect(f.capacity).toEqual({ seated: 4, standing: 2, total: 6 });
      for (const t of [...st, ...ROOMS[id].spots]) for (const nw of f.noWait!) expect(footIn(nw.poly, t), `${id} ${key(t)} ${nw.id}`).toBe(false);
      // 立ち位置に 2 人
      placeIn(s, NPCS[0], id, st[0]);
      placeIn(s, NPCS[1], id, st[1]);
      expect(key(s.actors[NPCS[0]].pos)).toBe(key(st[0]));
      const door = ROOMS[id].doors[0].tiles[0];
      for (const seat of f.seats) {
        const a = seatTile(seat);
        const ex = footTile(seat.exit![0], seat.exit![1]);
        expect(reach(s, id, door, a), `${id} ${seat.id} 接近`).toBe(true);
        expect(reach(s, id, door, ex), `${id} ${seat.id} 離席`).toBe(true);
        // 接近位置は扉のマスではない・立ち位置と重ならない
        expect(ROOMS[id].doors[0].tiles.some((t) => key(t) === key(a))).toBe(false);
        expect(st.some((t) => key(t) === key(a))).toBe(false);
      }
      expect(new Set(f.seats.map((q) => key(seatTile(q)))).size).toBe(4);
    }
  });

  it('会議室：NPC 6 人が入口から入って 4 席に座り、2 人が立ち位置に立つ。座った人は通路をふさがず、入口から全部の席へ歩ける。終わったら全員ホールへ出る', () => {
    for (const letter of ['A', 'B', 'C']) {
      const s = freshState(5);
      const room = MEETING_MAPS[letter];
      const six = NPCS.slice(0, MEETING_CAPACITY);
      const hallDoor = ROOMS.main_arena.doors.find((d) => d.to === room)!;
      // ホールのあちこちから
      six.forEach((id, i) => placeIn(s, id, 'main_arena', { x: 20 + i * 4, y: 9 + (i % 3) }));
      let ms = 0;
      while (ms < 90_000 && !six.every((id) => settled(s, id, letter))) {
        for (const id of six) walkToMeeting(s, s.actors[id], letter, 100);
        s.simTime += 100;
        ms += 100;
      }
      expect(six.every((id) => settled(s, id, letter)), `${letter}: ${six.map((id) => `${id}@${s.actors[id].pos.room}(${s.actors[id].pos.x},${s.actors[id].pos.y})`).join(' ')}`).toBe(true);
      const seated = six.filter((id) => s.actors[id].seat?.room === room);
      expect(seated.length).toBe(4);
      const standing = six.filter((id) => !s.actors[id].seat).map((id) => key(s.actors[id].pos)).sort();
      expect(standing).toEqual(['15,3', '4,3']);
      // 入口と入口の前に誰も残っていない
      const apron = (furnitureOf(room)!.exits[0] as unknown as { apron: number[][] }).apron;
      for (const id of six) expect(footIn(apron, s.actors[id].pos) && !s.actors[id].seat, `${id} 入口の前`).toBe(false);
      // 主人公が入口から、どの席の接近位置にも歩ける（座った人は通路をふさがない）
      const door = ROOMS[room].doors[0].tiles[0];
      for (const seat of seatsOf(room)) expect(reach(s, room, door, seatTile(seat), 'hero'), `${letter} ${seat.id}`).toBe(true);
      // 解散：全員ホールへ戻る
      ms = 0;
      while (ms < 60_000 && six.some((id) => s.actors[id].pos.room !== 'main_arena' || s.actors[id].moving)) {
        for (const id of six) walkOutOfMeeting(s, s.actors[id], 100, { x: 30, y: 9 });
        s.simTime += 100;
        ms += 100;
      }
      expect(six.every((id) => s.actors[id].pos.room === 'main_arena'), letter).toBe(true);
      expect(six.every((id) => !s.actors[id].seat)).toBe(true);
      expect(hallDoor).toBeTruthy();
    }
  });

  it('場面の終わりに会議室に残った人（主人公も）は、ホールの入口の前へ移る', () => {
    const s = freshState(6);
    placeIn(s, 'hero', 'meeting_b', { x: 10, y: 8 });
    placeIn(s, NPCS[2], 'meeting_a', { x: 6, y: 8 });
    clearMeetingRooms(s);
    expect(s.actors.hero.pos.room).toBe('main_arena');
    expect(s.actors[NPCS[2]].pos.room).toBe('main_arena');
    // 会議室 B の入口はホールの右の壁（横 32）。入口の左の床へ
    expect(s.actors.hero.pos.x).toBeGreaterThanOrEqual(28);
    expect(s.actors.hero.pos.x).toBeLessThanOrEqual(31);
    // 会議室 A の入口はホールの上の壁の右（受付室の右、横 26〜29。ホール v4）。入口の下の床へ
    expect(s.actors[NPCS[2]].pos.x).toBeGreaterThanOrEqual(25);
    expect(s.actors[NPCS[2]].pos.x).toBeLessThanOrEqual(30);
    expect(s.actors[NPCS[2]].pos.y).toBeLessThanOrEqual(9);
  });

  it('受付室：待機 3 枠・受付位置・退出の道はマスに乗り、互いに重ならず、入口の前・退出の通路を待つ場所にしない', () => {
    const s = freshState(7);
    const f = furnitureOf(RECEPTION)!;
    expect(QUEUE_TILES.map(key)).toEqual(['3,5', '3,6', '3,7']);
    expect(key(SERVICE_TILE)).toBe('10,6');
    expect(EXIT_TILES.map(key)).toEqual(['15,6', '15,8', '10,8']);
    const g = collisionOf(s, RECEPTION);
    for (const t of [...QUEUE_TILES, SERVICE_TILE, ...EXIT_TILES]) expect(g[t.y][t.x], key(t)).toBe(false);
    const apron = (f.exits[0] as unknown as { apron: number[][] }).apron;
    for (const t of QUEUE_TILES) {
      expect(footIn(apron, t)).toBe(false);
      expect(footIn(f.service!.exitCorridor, t)).toBe(false);
      expect(footIn(f.queues![0].poly, t)).toBe(true);
    }
    // 受付位置は受付台の前（受付台を調べる位置）
    expect(ROOMS[RECEPTION].inspects.find((i) => i.id === 'reception_desk')).toMatchObject({ x: SERVICE_TILE.x, y: SERVICE_TILE.y });
  });

  it('受付室：3 人が待ち、1 人が受付中でも、入口から右側の退出の道を通って入口へ戻れる', () => {
    const s = freshState(8);
    QUEUE_TILES.forEach((t, i) => placeIn(s, NPCS[i], RECEPTION, t));
    placeIn(s, NPCS[3], RECEPTION, SERVICE_TILE);
    const door = ROOMS[RECEPTION].doors[0].tiles;
    // 受付中の人：受付位置 → 右 → 右下 → 入口の前 → 扉
    let at = SERVICE_TILE;
    for (const t of [...EXIT_TILES, door[1]]) {
      expect(reach(s, RECEPTION, at, t, NPCS[3]), `${key(at)}→${key(t)}`).toBe(true);
      at = t;
    }
    // 入口から入った人も、待っている人をよけて退出の道へ
    expect(reach(s, RECEPTION, door[0], EXIT_TILES[0])).toBe(true);
  });

  it('受付室：待機枠は 3 つまで。4 人目は枠を作らない（並ばない）。休止中は予約できない。営業中／対応中／休止中', () => {
    const s = freshState(9);
    daytime(s);
    expect(receptionStatus(s)).toBe('open');
    expect(reserveQueue(s, NPCS[0])).toBe(0);
    expect(reserveQueue(s, NPCS[1])).toBe(1);
    expect(reserveQueue(s, NPCS[2])).toBe(2);
    expect(reserveQueue(s, NPCS[3])).toBe('full');
    expect(recState(s).queue.length).toBe(3);
    expect(canQueue(s)).toBe(false);
    recState(s).serving = NPCS[4];
    expect(receptionStatus(s)).toBe('busy');
    // 休止（消灯・集合・競技の間）
    const s2 = freshState(9);
    s2.phase = 'curfew';
    expect(receptionStatus(s2)).toBe('closed');
    expect(reserveQueue(s2, NPCS[0])).toBe('closed');
    s2.phase = 'gather';
    expect(receptionStatus(s2)).toBe('closed');
  });

  it('受付室：NPC がホールから来て、待機枠に並び、1 人ずつ受付して右側から出る。4 人目は来ない。休止になったら待っている人は帰る', () => {
    const s = freshState(10);
    daytime(s);
    const who = NPCS.slice(0, 4);
    who.forEach((id, i) => placeIn(s, id, 'main_arena', { x: 12 + i * 2, y: 8 }));
    for (const id of who) {
      const r = reserveQueue(s, id);
      if (typeof r === 'number') { s.actors[id].goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s.simTime + 600_000 }; setRouteTo(s, s.actors[id], RECEPTION); }
    }
    expect(who.filter((id) => s.actors[id].goal?.note === 'reception').length).toBe(3);
    const done = (id: NpcId) => !!s.flags[`rcp:${s.day}:${id}`];
    const seen = new Set<string>();
    let maxQueue = 0;
    let ms = 0;
    // 来ない 4 人目はホールにとどまる
    s.actors[who[3]].goal = { kind: 'idle', until: s.simTime + 600_000 };
    while (ms < 180_000 && !who.slice(0, 3).every((id) => done(id) && s.actors[id].pos.room === 'main_arena')) {
      tickNpcs(s, 100, true);
      s.simTime += 100;
      ms += 100;
      const inRoom = who.filter((id) => s.actors[id].pos.room === RECEPTION);
      maxQueue = Math.max(maxQueue, recState(s).queue.filter(Boolean).length);
      for (const id of inRoom) seen.add(key(s.actors[id].pos));
      expect(inRoom.length).toBeLessThanOrEqual(3);
    }
    expect(who.slice(0, 3).map(done), `${ms}ms`).toEqual([true, true, true]);
    expect(who.slice(0, 3).every((id) => s.actors[id].pos.room === 'main_arena')).toBe(true);
    expect(s.actors[who[3]].pos.room).toBe('main_arena');
    expect(maxQueue).toBeLessThanOrEqual(3);
    // 受付位置・退出の道を通った
    for (const t of [SERVICE_TILE, ...EXIT_TILES]) expect(seen.has(key(t)), key(t)).toBe(true);
    expect(recState(s).queue.every((q) => q === null)).toBe(true);
    // 休止：待っている人は帰る
    const s3 = freshState(11);
    daytime(s3);
    placeIn(s3, NPCS[5], RECEPTION, QUEUE_TILES[0]);
    reserveQueue(s3, NPCS[5]);
    s3.actors[NPCS[5]].goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s3.simTime + 600_000 };
    s3.phase = 'gather';
    tickReception(s3, 100);
    expect(recState(s3).queue.every((q) => q === null)).toBe(true);
  });

  it('受付室：ふだんの生活で NPC が自分から受付に寄る（1 日 1 回まで）。待機枠は 3 を超えず、受付の用事の無い人は受付室に残らない', () => {
    for (const seed of [1, 2, 3]) {
      const s = freshState(seed);
      daytime(s);
      let maxQ = 0;
      let stray = 0;
      // 2026-11-30 から NPC がその場で長く過ごす（予定の切り替えが減った）ので、見る長さを 15 分 → 25 分に
      for (let ms = 0; ms < 1_500_000; ms += 100) {
        tickNpcs(s, 100, true);
        s.simTime += 100;
        const r = recState(s);
        maxQ = Math.max(maxQ, r.queue.filter(Boolean).length);
        stray += NPCS.filter((id) => s.actors[id].pos.room === RECEPTION && !r.queue.includes(id) && r.serving !== id && r.leaving[id] === undefined && s.actors[id].goal?.note !== 'reception_done' && !s.actors[id].moving).length;
      }
      const done = NPCS.filter((id) => s.flags[`rcp:${s.day}:${id}`]).length;
      expect(done, `seed ${seed}`).toBeGreaterThan(0);
      expect(maxQ).toBeLessThanOrEqual(3);
      // 受付の用事の無い人が受付室で立ち止まっていた時間（0.1 秒単位）。思い直すまでのわずかな間だけ
      expect(stray, `seed ${seed}`).toBeLessThan(100);
    }
  });

  it('保存と再開：受付の待機枠は保存される。古いセーブ（受付の記録が無い）からも受付室・会議室へ入れる', () => {
    const s = freshState(12);
    daytime(s);
    reserveQueue(s, NPCS[0]);
    const back = JSON.parse(JSON.stringify(s)) as GameState;
    expect(recState(back).queue[0]).toBe(NPCS[0]);
    const old = JSON.parse(JSON.stringify(freshState(13))) as GameState;
    delete (old as { reception?: unknown }).reception;
    daytime(old);
    expect(receptionStatus(old)).toBe('open');
    const hero = old.actors.hero;
    for (const id of ROOMS4) {
      const d = ROOMS.main_arena.doors.find((x) => x.to === id)!;
      hero.pos = { room: 'main_arena', x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
      expect(enterDoor(old, hero, d)).toBe(true);
      expect(hero.pos.room).toBe(id);
    }
  });
});
