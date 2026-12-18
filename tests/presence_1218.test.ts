// ありえない状態の出来事を起こさない（2026-12-18 本人「人が個室にいるのにその人のイベントが発生しないか、出ていったのに発生しないか、
// 出入りの瞬間に位置が被って変な状態で会話が始まらないか」）。world/presence.ts と、水回りの出来事の相手の選び方
import { describe, expect, it } from 'vitest';
import { CLOCK } from '../src/core/clock';
import { aliveNpcs, newGame } from '../src/core/state';
import { startMorning } from '../src/core/tournament';
import { washPlan } from '../src/core/washEvents';
import { genderOf } from '../src/world/access';
import { freezeCast, inCubicle, justEntered, noteSeen, onStage, summonable } from '../src/world/presence';
import { enterDoor, heldForTalk, moveActor, placeIn } from '../src/world/sim';
import { ROOMS } from '../src/world/maps';
import { placeInCubicle } from '../src/world/toilet';
import type { NpcId } from '../src/data/characters';

const CAST11 = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene'];

function at(seed: number, minute: number, gender: 'm' | 'f' = 'm') {
  const s = newGame({ gender, name: '試験 太郎', seed, cast: CAST11 });
  s.phase = 'morning';
  startMorning(s);
  s.day = 2;
  s.phase = 'night';
  s.phaseLeft = (CLOCK.curfew - minute) * 1000;
  s.hero.gender = gender;
  s.actors.hero.house = 'living';
  aliveNpcs(s).forEach((id) => { s.actors[id].house = 'living'; });
  s.simTime = 1_000_000;
  return s;
}

describe('居場所の整合（world/presence.ts）', () => {
  it('個室にこもっている人・扉を通った直後の人・主人公と同じマスの人は、目の前の相手にならない', () => {
    const s = at(1, CLOCK.bath + 10);
    const [m] = aliveNpcs(s).filter((n) => genderOf(s, n) === 'm');
    placeIn(s, 'hero', 'shower_male', { x: 3, y: 7 });
    placeIn(s, m, 'shower_male', { x: 10, y: 7 });
    s.simTime += 5000;
    expect(onStage(s, m)).toBe(true);
    s.toilets = {};
    expect(placeInCubicle(s, m, 'shower_male', 20_000)).toBe(true);
    expect(inCubicle(s, m)).toBe(true);
    expect(onStage(s, m)).toBe(false);
    s.toilets = {};
    // 扉を通って入ってきたばかり
    placeIn(s, m, 'shower_vestibule');
    const d = ROOMS.shower_vestibule.doors.find((x) => x.to === 'shower_male')!;
    expect(enterDoor(s, s.actors[m], d)).toBe(true);
    expect(justEntered(s, m)).toBe(true);
    expect(onStage(s, m)).toBe(false);
    s.simTime += 2000;
    expect(onStage(s, m)).toBe(true);
  });

  it('呼び寄せるのは見えない所の人だけ：主人公の部屋の人・さっき見た人・個室の中の人・出来事の最中の人は呼ばない', () => {
    const s = at(2, CLOCK.bath + 10);
    const [a, b, c, d] = aliveNpcs(s);
    placeIn(s, 'hero', 'dining');
    placeIn(s, a, 'dining');
    placeIn(s, b, 'talk_room');
    placeIn(s, c, 'game_room');
    placeIn(s, d, 'study');
    noteSeen(s);
    expect(summonable(s, a, 'shower_vestibule')).toBe(false);
    // さっきまでリビングにいた人は、出て行ってすぐには呼ばない
    placeIn(s, a, 'talk_room');
    s.simTime += 2000;
    expect(summonable(s, a, 'shower_vestibule')).toBe(false);
    s.simTime += 10_000;
    expect(summonable(s, a, 'shower_vestibule')).toBe(true);
    expect(summonable(s, b, 'shower_vestibule')).toBe(true);
    freezeCast([c], true);
    expect(summonable(s, c, 'shower_vestibule')).toBe(false);
    freezeCast([c], false);
    expect(summonable(s, c, 'shower_vestibule')).toBe(true);
    s.toilets = {};
    const g = genderOf(s, d) === 'f' ? 'toilet_female' : 'toilet_male';
    placeInCubicle(s, d, g, 20_000);
    expect(summonable(s, d, 'shower_vestibule')).toBe(false);
  });

  it('出来事に出ている人は、話の間その場から歩いて行かない', () => {
    const s = at(3, CLOCK.bath + 10);
    const [a] = aliveNpcs(s);
    placeIn(s, a, 'dining', { x: 10, y: 10 });
    const before = { ...s.actors[a].pos };
    s.actors[a].route = ['talk_room'];
    freezeCast([a], true);
    expect(heldForTalk(a)).toBe(true);
    for (let i = 0; i < 50; i++) moveActor(s, s.actors[a], 100, 3);
    expect(s.actors[a].pos.room).toBe(before.room);
    expect([s.actors[a].pos.x, s.actors[a].pos.y]).toEqual([before.x, before.y]);
    freezeCast([a], false);
    expect(heldForTalk(a)).toBe(false);
  });
});

describe('水回りの出来事の相手（2026-12-18）', () => {
  it('シャワーの中で個室を使っている人とは、順番待ち・最後のタオルの話を目の前でしない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = at(seed, CLOCK.bath + 10);
      const men = aliveNpcs(s).filter((n) => genderOf(s, n) === 'm');
      placeIn(s, 'hero', 'shower_male', { x: 3, y: 7 });
      s.toilets = {};
      expect(placeInCubicle(s, men[0], 'shower_male', 20_000)).toBe(true);
      // ほかの男性は全員、主人公が今見ている（呼べない）
      for (const n of men.slice(1)) placeIn(s, n, 'shower_male');
      noteSeen(s);
      for (const n of men.slice(1)) placeIn(s, n, 'dining');
      const p = washPlan(s, 'shower_male', [men[0]]);
      if (p) expect([p.a, p.b], `seed ${seed} ${p.id}`).not.toContain(men[0]);
      if (p && p.a && p.id !== 'sh_forgot') expect(summonable(s, p.a, 'shower_male') || p.a === undefined, `seed ${seed} ${p.id} ${p.a}`).toBe(true);
    }
  });

  it('紙がない人は、この部屋の個室にもうこもっている人を選ぶ（目の前に立っている人を個室へ移さない）', () => {
    let hit = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = at(seed, CLOCK.nightwear + 30);
      const men = aliveNpcs(s).filter((n) => genderOf(s, n) === 'm');
      placeIn(s, 'hero', 'toilet_male', { x: 3, y: 8 });
      s.toilets = {};
      placeInCubicle(s, men[0], 'toilet_male', 20_000);
      placeIn(s, men[1], 'toilet_male', { x: 10, y: 8 });
      s.simTime += 3000;
      noteSeen(s);
      const p = washPlan(s, 'toilet_male', [men[0], men[1]]);
      if (p?.id !== 'wc_paper') continue;
      hit++;
      expect(p.a, `seed ${seed}`).toBe(men[0]);
    }
    expect(hit).toBeGreaterThan(0);
  });

  it('鍵が壊れて出られない人は、中の個室にもうこもっている人がいればその人', () => {
    let hit = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = at(seed, CLOCK.nightwear + 30);
      const women = aliveNpcs(s).filter((n) => genderOf(s, n) === 'f');
      placeIn(s, 'hero', 'toilet_vestibule');
      s.toilets = {};
      placeInCubicle(s, women[0], 'toilet_female', 20_000);
      const p = washPlan(s, 'toilet_vestibule', [women[0]] as NpcId[]);
      if (p?.id !== 'x_stuck') continue;
      hit++;
      expect(p.a).toBe(women[0]);
    }
    expect(hit).toBeGreaterThan(0);
  });

  it('鍵が壊れて出られない人に、主人公の目の前（前室）に立っている人は選ばない（目の前から中へ消えるため）', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = at(seed, CLOCK.nightwear + 30);
      const women = aliveNpcs(s).filter((n) => genderOf(s, n) === 'f');
      placeIn(s, 'hero', 'toilet_vestibule', { x: 4, y: 6 });
      s.toilets = {};
      for (const w of women) placeIn(s, w, 'toilet_vestibule');
      s.simTime += 5000;
      const p = washPlan(s, 'toilet_vestibule', women as NpcId[]);
      if (p?.id === 'x_stuck') expect(women.includes(p.a as NpcId), `seed ${seed}`).toBe(false);
    }
  });
});

describe('違う棟の人は出てこない', () => {
  it('空いた部屋のつぶやき（missOf）は、主人公と同じ棟の人だけ', async () => {
    const { missOf } = await import('../src/core/lifeLate');
    const s = at(3, CLOCK.bath);
    s.day = 4;
    const ids = aliveNpcs(s);
    const gone = ids[0];
    s.actors[gone].alive = false;
    s.actors[gone].eliminatedDay = 3;
    // つぶやきそうな人を全員奈落棟に
    for (const id of ids.slice(1)) { s.actors[id].house = 'prison'; s.actors[id].rel[gone] = { ...(s.actors[id].rel[gone] ?? {}), like: 80 } as never; }
    expect(missOf(s)).toBeNull();
    const near = ids[1];
    s.actors[near].house = 'living';
    delete s.flags[`miss:${s.day}`];
    const m = missOf(s);
    if (m) expect(m.who).toBe(near);
  });
});
