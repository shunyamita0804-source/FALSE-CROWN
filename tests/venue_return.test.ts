import { describe, expect, it } from 'vitest';
import { aliveIds, aliveNpcs } from '../src/core/state';
import { gatherAt, outsideMainVenue, returnToMainVenue } from '../src/core/tournament';
import { ROOMS } from '../src/world/maps';
import { homeOf } from '../src/world/rooms';
import { placeIn } from '../src/world/sim';
import { freshState } from './helpers';

/** 2026-12-22 本人の試遊：合流の時間に自室へ歩き、個室にいるまま DAY2 の競技が始まって進めなくなった */
describe('競技の会場の外にいる人をホールへ戻す', () => {
  it('個室にいる主人公と、ついて来た相手だけがホールへ戻る。ほかの人は動かない', () => {
    const s = freshState(3);
    s.day = 2;
    s.phase = 'rules';
    gatherAt(s, 'main_arena');
    const [mate, waiting, queued] = aliveNpcs(s);
    placeIn(s, 'hero', homeOf(s, 'hero'));
    placeIn(s, mate, 'living_hallway');
    s.actors[mate].goal = { kind: 'follow', target: 'hero', note: 'private', until: s.simTime + 60_000 };
    placeIn(s, waiting, 'reception');
    placeIn(s, queued, 'main_hall');
    s.actors[queued].goal = { kind: 'goto', room: 'reception', note: 'reception', until: s.simTime + 60_000 };
    const before = JSON.stringify(aliveIds(s).filter((id) => !['hero', mate, queued].includes(id)).map((id) => s.actors[id].pos));
    expect(returnToMainVenue(s).sort()).toEqual(['hero', mate, queued].sort());
    for (const id of ['hero', mate, queued] as const) expect(s.actors[id].pos.room).toBe('main_arena');
    expect(s.actors[mate].goal).toBeUndefined();
    expect(s.actors[queued].goal?.note).toBe('reception');
    expect(JSON.stringify(aliveIds(s).filter((id) => !['hero', mate, queued].includes(id)).map((id) => s.actors[id].pos))).toBe(before);
    const at = aliveIds(s).filter((id) => s.actors[id].pos.room === 'main_arena').map((id) => `${s.actors[id].pos.x},${s.actors[id].pos.y}`);
    expect(new Set(at).size).toBe(at.length);
    expect(returnToMainVenue(s)).toEqual([]);
  });

  it('ホール・受付室・会議室・競技の部屋は会場の内、生活の部屋は外', () => {
    for (const id of ['main_arena', 'reception', 'meeting_a', 'meeting_b', 'meeting_c', 'ark_exploration', 'ark_concourse', 'quest_plaza', 'ls_common']) expect(outsideMainVenue(id), id).toBe(false);
    for (const id of ['bedroom_hero', 'living_hallway', 'dining', 'main_hall', 'entrance', 'prison_cells', 'prison_arena']) expect(ROOMS[id] && outsideMainVenue(id), id).toBe(true);
  });
});
