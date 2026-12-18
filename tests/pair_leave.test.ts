import { describe, expect, it } from 'vitest';
import { phaseDuration } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { tickNpcs } from '../src/npc/brain';
import { dismissGuest } from '../src/npc/social';
import { placeIn } from '../src/world/sim';
import { homeOf } from '../src/world/rooms';
import { ROOMS } from '../src/world/maps';
import type { NpcId } from '../src/data/characters';
import { freshState } from './helpers';

/**
 * 2 人で話した後、相手は主人公の個室から廊下へ出て、そこで立ち止まらずに次の行き先へ歩き出す
 * （2026-12-18 本人の通しプレイ：個室から出た相手がしばらく止まっていた。前は廊下に着いても用事が 20 秒残り、その後さらに 6〜14 秒その場で過ごしていた）
 */
describe('2 人で話した後の相手', () => {
  it.each([1, 2, 3, 4, 5])('廊下に出たら 4 秒以内に次の用事を決める（seed %i）', (seed) => {
    const s = freshState(seed);
    s.day = 2;
    s.phase = 'house';
    s.phaseLeft = phaseDuration('house') * 0.8;
    const id = aliveNpcs(s)[0] as NpcId;
    s.actors.hero.house = 'living';
    s.actors[id].house = 'living';
    const home = homeOf(s, 'hero');
    placeIn(s, 'hero', home);
    placeIn(s, id, home);
    s.actors[id].goal = { kind: 'follow', target: 'hero', note: 'private', until: s.simTime + 60_000 };
    dismissGuest(s, id);
    const a = s.actors[id];
    const leave = a.goal;
    expect(leave?.kind).toBe('goto');
    const hall = ROOMS[home].doors[0].to;
    let outAt = -1;
    let movedAt = -1;
    for (let t = 0; t < 40_000 && movedAt < 0; t += 100) {
      s.simTime += 100;
      tickNpcs(s, 100, false);
      if (outAt < 0 && a.pos.room === hall && !a.step) outAt = s.simTime;
      if (outAt >= 0 && a.goal && a.goal !== leave) movedAt = s.simTime;
    }
    expect(outAt, '廊下に出た').toBeGreaterThan(0);
    expect(movedAt - outAt, '廊下に出てから次の用事まで').toBeLessThanOrEqual(4000);
  });
});
