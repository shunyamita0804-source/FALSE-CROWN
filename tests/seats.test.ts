import { describe, expect, it } from 'vitest';
import { aliveIds } from '../src/core/state';
import { eliminate, gatherAt } from '../src/core/tournament';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { isMealSeat, tickNpcs } from '../src/npc/brain';
import { furnitureOf, seatsOf, setMatchFurniture } from '../src/world/furniture';
import { ROOMS } from '../src/world/maps';
import { freeSeats, releaseSeat, reserveSeat, seatOf, seatTaker, sitDown, seatTile } from '../src/world/seats';
import { collisionOf, moveActor, nearbyAction, placeIn, setPathTo } from '../src/world/sim';
import { freshState } from './helpers';
import { morningLeft, CLOCK, phaseDuration } from '../src/core/clock';

const K = 'npc_02_kanzaki' as CharId;
const M = 'npc_04_mido' as CharId;

describe('席（建物改修の家具）', () => {
  it('席の表：リビングは 16 席（食卓 8、ソファ 6、読書席 2。食卓は 2026-12-03 から 8 人掛け）。ゲームホールの旧参加者卓（12 席）はふだん置かない。どの席も立つ位置へ歩いて行ける', () => {
    expect(seatsOf('dining').length).toBe(16);
    expect(seatsOf('dining').filter((q) => isMealSeat('dining', q)).length).toBe(8);
    expect(seatsOf('main_arena').filter((s) => s.role === 'player').length).toBe(0);
    const s = freshState(1);
    const bad: string[] = [];
    for (const room of Object.keys(ROOMS).filter((id) => furnitureOf(id))) {
      const g = collisionOf(s, room);
      for (const seat of seatsOf(room)) { if (seat.cell) continue; const t = seatTile(seat); if (g[t.y]?.[t.x] !== false) bad.push(`${room}:${seat.id} (${t.x},${t.y})`); }
    }
    expect(bad).toEqual([]);
  });

  it('1 つの席は 1 人だけ。1 人が持てる席も 1 つ。立つと空席に戻る', () => {
    const s = freshState(2);
    placeIn(s, K, 'dining');
    placeIn(s, M, 'dining');
    const a = reserveSeat(s, K, 'dining', 'dining_N2')!;
    expect(a.id).toBe('dining_N2');
    expect(reserveSeat(s, M, 'dining', 'dining_N2')).toBeNull();
    expect(seatTaker(s, 'dining', 'dining_N2')).toBe(K);
    reserveSeat(s, K, 'dining', 'dining_N4');
    expect(seatTaker(s, 'dining', 'dining_N2')).toBeNull();
    expect(seatOf(s, K)?.seat.id).toBe('dining_N4');
    expect(freeSeats(s, 'dining').length).toBe(15);
    releaseSeat(s, K);
    expect(freeSeats(s, 'dining').length).toBe(16);
  });

  it('席の立つ位置へ歩いて着くと座り、歩き出すと立つ。部屋を出ると席が空く', () => {
    const s = freshState(3);
    placeIn(s, K, 'dining');
    const seat = reserveSeat(s, K, 'dining', { near: { x: 14, y: 12 } })!;
    const t = seatTile(seat);
    expect(setPathTo(s, s.actors[K], t.x, t.y)).toBe(true);
    for (let i = 0; i < 400 && (s.actors[K].path.length || s.actors[K].step); i++) moveActor(s, s.actors[K], 50, 3);
    expect(sitDown(s, K)).toBe(true);
    expect(s.actors[K].seat).toEqual({ room: 'dining', id: seat.id });
    placeIn(s, K, 'common_hall');
    expect(s.actors[K].seat).toBeUndefined();
    expect(seatTaker(s, 'dining', seat.id)).toBeNull();
  });

  it('ゲームホールへ集まると、全員が立ち位置の列に立つ（席には着かない、1 マスに 1 人、スクリーンの方を向く）', () => {
    const s = freshState(4);
    gatherAt(s, 'main_arena');
    expect(ALL_IDS.filter((id) => s.actors[id].seat)).toEqual([]);
    const at = ALL_IDS.map((id) => `${s.actors[id].pos.x},${s.actors[id].pos.y}`);
    expect(new Set(at).size).toBe(at.length);
    const g = collisionOf(s, 'main_arena');
    for (const id of ALL_IDS) {
      const p = s.actors[id].pos;
      expect(p.room).toBe('main_arena');
      expect(g[p.y][p.x]).toBe(false);
      expect(p.dir).toBe('up');
    }
    // 並ぶスクリーンの前の広場は、何も置かず歩ける（左下の隅の観葉植物の所は除く）
    for (let x = 2; x <= 13; x++) for (const y of [6, 7, 8, 9, 10, 11]) expect(g[y][x], `${x},${y}`).toBe(false);
  });

  it('机を使う競技の時だけ、旧参加者卓を置ける（片付けると元に戻る）', () => {
    const s = freshState(4);
    setMatchFurniture('__test_table');
    // data/match_furniture.json に無い競技なので、置かれない
    expect(furnitureOf('main_arena')!.props.some((p) => p.id === 'main_arena_tournament')).toBe(false);
    setMatchFurniture(null);
    expect(collisionOf(s, 'main_arena')[11][8]).toBe(false);
  });

  it('食堂へ食事に来た NPC は、空いた席に座って食べる（同じ席に 2 人座らない）。食べ終わると立つ', () => {
    const s = freshState(7);
    s.phase = 'morning';
    // 朝食の時間帯（8:05）。食事の時間帯が終わってから着いた人は食べない（brain.ts の mealOver）
    s.phaseLeft = morningLeft() - (CLOCK.breakfast + 5 - CLOCK.wake) * 1000;
    // 生活棟は最大 8 人（主人公と NPC 7 人）。ほかの 4 人は奈落棟
    const all = aliveIds(s).filter((id) => id !== 'hero');
    for (const id of all.slice(7)) { s.actors[id].house = 'prison'; placeIn(s, id, 'prison_cells'); }
    const npcs = all.slice(0, 7);
    npcs.forEach((id, i) => {
      placeIn(s, id, 'dining', { x: 2 + ((i * 5) % 26), y: 12 + (i % 2) });
      s.actors[id].goal = { kind: 'goto', room: 'dining', note: 'meal', until: s.simTime + 120_000 };
    });
    let most = 0;
    for (let t = 0; t < 120_000; t += 100) {
      s.simTime += 100;
      tickNpcs(s, 100, false);
      const keys = npcs.map((id) => s.actors[id].seat).filter((x) => x).map((x) => `${x!.room}:${x!.id}`);
      expect(new Set(keys).size).toBe(keys.length);
      most = Math.max(most, keys.length);
    }
    expect(most).toBeGreaterThanOrEqual(Math.min(npcs.length, 8) - 2);
    expect(npcs.filter((id) => s.actors[id].seat).length).toBeLessThan(most);
  });

  it('主人公：空いた椅子の前で「座る」、座っていれば「立つ」', () => {
    const s = freshState(5);
    const seat = seatsOf('dining')[0];
    const t = seatTile(seat);
    s.actors.hero.pos = { room: 'dining', x: t.x, y: t.y, dir: 'down' };
    const act = nearbyAction(s);
    expect(act?.kind).toBe('sit');
    reserveSeat(s, 'hero', 'dining', seat.id);
    expect(sitDown(s, 'hero')).toBe(true);
    expect(nearbyAction(s)?.kind).toBe('stand');
  });
});
