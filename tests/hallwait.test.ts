import { describe, expect, it } from 'vitest';
import { aliveIds } from '../src/core/state';
import { CLOCK, clockMinutes } from '../src/core/clock';
import { HALL_WAIT_FROM, hallWaiting, WAIT_ROOM, waitPlacement } from '../src/core/hallwait';
import { tickNpcs } from '../src/npc/brain';
import { canEnter, denyReason } from '../src/world/access';
import { gateWanted } from '../src/world/hallgate';
import { ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { collisionOf, placeIn } from '../src/world/sim';
import { freshState } from './helpers';

/** DAY1 のパズル後、クラウン・マッチまでのゲームホールの待機（本人の決定 2026-12-03、core/hallwait.ts） */
function waiting(seed: number) {
  const s = freshState(seed);
  s.day = 1;
  s.phase = 'morning';
  s.flags.hallWait = 1;
  s.phaseLeft = 30 * 1000;
  for (const p of waitPlacement(s)) {
    placeIn(s, p.id, WAIT_ROOM, { x: p.x, y: p.y });
    s.actors[p.id].pos.dir = p.dir;
  }
  return s;
}

describe('クラウン・マッチ前のゲームホールの待機', () => {
  it('時計は 11:30 から 12:00 まで', () => {
    const s = waiting(1);
    expect(HALL_WAIT_FROM).toBe(CLOCK.main - 30);
    expect(clockMinutes(s)).toBe(11 * 60 + 30);
  });

  it('12 人全員がホールの歩ける床の、決めた位置に立つ（ずれない・重ならない。ラウンジの椅子の人は座る）', () => {
    for (const seed of [1, 2, 3, 7]) {
      const s = waiting(seed);
      const grid = collisionOf(s, WAIT_ROOM);
      const want = waitPlacement(s);
      expect(want.length).toBe(aliveIds(s).length);
      const seen = new Set<string>();
      for (const p of want) {
        const a = s.actors[p.id];
        expect(a.pos.room).toBe(WAIT_ROOM);
        expect([a.pos.x, a.pos.y]).toEqual([p.x, p.y]);
        expect(grid[p.y][p.x]).toBe(false);
        const k = `${p.x},${p.y}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
  });

  it('輪の中に立っていても、主人公はホールの出入口・スクリーン・集合の列のどこへでも歩いて行ける', () => {
    const s = waiting(1);
    const base = collisionOf(s, WAIT_ROOM);
    const grid = base.map((row) => row.slice());
    for (const p of waitPlacement(s)) if (p.id !== 'hero') grid[p.y][p.x] = true;
    const hero = s.actors.hero.pos;
    const goals = [
      // 奈落棟の門は待機の間は閉じている（下の試験）ので除く
      ...ROOMS[WAIT_ROOM].doors.filter((d) => d.id !== 'to_prison').map((d) => d.tiles[0]),
      { x: 18, y: 6 },
      ...ROOMS[WAIT_ROOM].spots,
    ];
    for (const g of goals) {
      // 人が立っているマス（スクリーンの前などのたまり場）は行き先にしない
      const to = base[g.y]?.[g.x] === false && !grid[g.y][g.x] ? g : null;
      if (!to) continue;
      expect(findPath(grid, { x: hero.x, y: hero.y }, to), `${g.x},${g.y}`).not.toBeNull();
    }
  });

  it('待機の間は、主人公も NPC もゲームホールから出られない（会議室・受付室・生活棟・奈落棟）。鉄格子は閉じる', () => {
    const s = waiting(1);
    expect(hallWaiting(s)).toBe(true);
    for (const who of ['hero', 'npc_05_shiraishi'] as const) {
      expect(canEnter(s, who, WAIT_ROOM)).toBe(true);
      for (const r of ['meeting_a', 'meeting_b', 'meeting_c', 'reception', 'dining', 'prison_cells']) expect(canEnter(s, who, r)).toBe(false);
    }
    expect(gateWanted(s)).toBe(false);
    expect(denyReason(s, 'dining')).toContain('ゲームホールで待機');
    // 待機が終われば（集合へ進めば）いつもどおり
    s.phase = 'gather';
    expect(hallWaiting(s)).toBe(false);
    expect(canEnter(s, 'hero', 'dining')).toBe(true);
  });

  it('NPC は 30 分（ゲーム内）動き回っても、ホールの外へ出ない', () => {
    for (const seed of [1, 5]) {
      const s = waiting(seed);
      const npcs = aliveIds(s).filter((id) => id !== 'hero');
      // 実時間 約 86 秒（30 分 ÷ 0.35）より長めに
      for (let t = 0; t < 120_000; t += 100) {
        s.simTime += 100;
        tickNpcs(s, 100, false);
        for (const id of npcs) expect(s.actors[id].pos.room).toBe(WAIT_ROOM);
      }
    }
  });

  it('旧セーブ・ほかの日は待機にならない', () => {
    const s = freshState(1);
    s.day = 1;
    s.phase = 'morning';
    expect(hallWaiting(s)).toBe(false);
    s.flags.hallWait = 1;
    s.day = 2;
    expect(hallWaiting(s)).toBe(false);
  });
});
