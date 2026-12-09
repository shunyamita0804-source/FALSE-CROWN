import { describe, expect, it } from 'vitest';
import { CLOCK } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { startMorning } from '../src/core/tournament';
import { NPC_IDS } from '../src/data/characters';
import { fastForward } from '../src/npc/brain';
import { MORNING_SHOWER, nightShowerAt, toiletPerDay } from '../src/core/routine';
import { wakeAt } from '../src/core/morning';
import { genderOf, canEnter } from '../src/world/access';
import { homeOf } from '../src/world/rooms';
import { placeIn } from '../src/world/sim';
import { freshState } from './helpers';
import { wearingNight } from '../src/core/nightCircle';

function at(seed: number, phase: 'night' | 'house' | 'morning', minute: number) {
  const s = freshState(seed);
  s.phase = 'morning';
  startMorning(s);
  s.day = 2;
  s.phase = phase;
  s.phaseLeft = ((phase === 'night' ? CLOCK.curfew : phase === 'house' ? CLOCK.prison : CLOCK.main) - minute) * 1000;
  s.actors.hero.house = 'living';
  aliveNpcs(s).forEach((id, i) => { s.actors[id].house = i < 3 ? 'prison' : 'living'; });
  return s;
}

describe('水回りの暮らし（2026-12-05 本人了承）', () => {
  it('トイレの回数：女性は男性より多め、最高 5 回', () => {
    const s = freshState(1);
    const f = NPC_IDS.filter((id) => genderOf(s, id) === 'f').map(toiletPerDay);
    const m = NPC_IDS.filter((id) => genderOf(s, id) === 'm').map(toiletPerDay);
    expect(Math.max(...f, ...m)).toBeLessThanOrEqual(5);
    expect(Math.min(...f)).toBeGreaterThanOrEqual(Math.max(...m));
    expect(f.reduce((a, b) => a + b, 0) / f.length).toBeGreaterThan(m.reduce((a, b) => a + b, 0) / m.length);
  });

  it('朝のシャワーは 5 人（ロザリー・ココ・レオン・リチャード・フェリックス）、夜は 20:30〜21:20 に散らばる', () => {
    expect([...MORNING_SHOWER].sort()).toEqual(['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_10_kujo', 'npc_11_kisaragi']);
    for (const id of NPC_IDS) {
      const t = nightShowerAt({ day: 2 }, id);
      expect(t).toBeGreaterThanOrEqual(CLOCK.bath);
      expect(t).toBeLessThan(CLOCK.bath + 50);
    }
  });

  it('夕食の後、22:30 までにほぼ全員がシャワーを浴びる（奈落棟の人も）', () => {
    const s = at(7, 'night', CLOCK.bath);
    for (const id of aliveNpcs(s)) placeIn(s, id, homeOf(s, id));
    for (let i = 0; i < 120; i++) { fastForward(s, Math.round(1000 / CLOCK.realRate)); s.phaseLeft -= 1000; }
    const done = aliveNpcs(s).filter((id) => s.flags[`sh:${s.day}:${id}`]);
    expect(done.length).toBeGreaterThanOrEqual(aliveNpcs(s).length - 1);
  });

  it('夜のシャワーは、個室に着替えを取りに戻ってから。浴びて出てきた人から部屋着（2026-12-05 本人）', () => {
    const s = at(7, 'night', CLOCK.bath);
    const living = aliveNpcs(s).filter((id) => s.actors[id].house === 'living');
    for (const id of aliveNpcs(s)) placeIn(s, id, s.actors[id].house === 'living' ? 'dining' : homeOf(s, id));
    const wentHome = new Set<string>();
    const order: string[] = [];
    for (let i = 0; i < 120; i++) {
      fastForward(s, Math.round(1000 / CLOCK.realRate)); s.phaseLeft -= 1000;
      for (const id of living) {
        const r = s.actors[id].pos.room;
        if (r === homeOf(s, id) && !wentHome.has(id)) wentHome.add(id);
        if (/shower_(male|female)$/.test(r) && !wentHome.has(id) && !order.includes(id)) order.push(id);
        // 浴びていない人は部屋着にならない
        if (!s.flags[`bathed:${s.day}:${id}`]) expect(wearingNight(s, id), `${id} ${i}`).toBe(false);
      }
    }
    expect(order, 'シャワー室へ直行した人').toEqual([]);
    const bathed = living.filter((id) => s.flags[`bathed:${s.day}:${id}`]);
    expect(bathed.length).toBeGreaterThanOrEqual(living.length - 1);
    for (const id of bathed) expect(wearingNight(s, id)).toBe(true);
  });

  it('朝のシャワーの人は、起きてから浴びる（朝食の前に起きる人は朝食の前に、遅起きの人も 10:00 までに）', () => {
    let early = 0, earlyDone = 0, all = 0, allDone = 0;
    for (const seed of [8, 9, 10]) {
      const s = at(seed, 'morning', CLOCK.wake);
      for (const id of aliveNpcs(s)) placeIn(s, id, homeOf(s, id));
      const morn = aliveNpcs(s).filter((id) => MORNING_SHOWER.has(id));
      const byBreakfast: string[] = [];
      for (let i = 0; i < 180; i++) {
        fastForward(s, Math.round(1000 / CLOCK.realRate));
        s.phaseLeft -= 1000;
        if (i === 59) byBreakfast.push(...morn.filter((id) => s.flags[`shm:${s.day}:${id}`]));
      }
      const earlyRisers = morn.filter((id) => wakeAt(s, id) <= CLOCK.breakfast - 25);
      early += earlyRisers.length;
      earlyDone += earlyRisers.filter((id) => byBreakfast.includes(id)).length;
      all += morn.length;
      allDone += morn.filter((id) => s.flags[`shm:${s.day}:${id}`]).length;
      expect(aliveNpcs(s).filter((id) => !MORNING_SHOWER.has(id) && s.flags[`shm:${s.day}:${id}`])).toEqual([]);
    }
    expect(earlyDone).toBeGreaterThanOrEqual(early - 1);
    expect(allDone).toBeGreaterThanOrEqual(all - 1);
  });

  it('生活棟の人は、クラウン・マッチの後から翌朝まで 1F の会場（ゲームホールなど）へ行けない', () => {
    for (const ph of ['house', 'watch', 'night'] as const) {
      const s = at(3, 'night', 22 * 60);
      s.phase = ph;
      expect(canEnter(s, 'hero', 'main_arena')).toBe(false);
      expect(canEnter(s, 'hero', 'main_hall')).toBe(false);
      expect(canEnter(s, 'hero', 'game_room')).toBe(true);
    }
    const s = at(3, 'morning', 9 * 60);
    expect(canEnter(s, 'hero', 'main_arena')).toBe(true);
  });
});

describe('時間を進める：大きな区切りから選ぶ（2026-12-05 本人）', () => {
  it('夜（19:00）は 夕食・入浴・部屋着の時間・消灯 の 4 つ、最後が自由時間の終わり', async () => {
    const { skipTargets } = await import('../src/core/clock');
    const s = { phase: 'night' as const, phaseLeft: 300_000, day: 2 };
    const l = skipTargets(s);
    expect(l.map((x) => x.key)).toEqual(['dinner', 'bath', 'nightwear', 'curfew']);
    expect(l.map((x) => x.end)).toEqual([false, false, false, true]);
    const h = skipTargets({ phase: 'house', phaseLeft: 210_000, day: 2 });
    expect(h.map((x) => x.key)).toEqual(['prisonPrep', 'prison']);
    expect(skipTargets({ phase: 'curfew', phaseLeft: 0, day: 2 })).toEqual([]);
  });
});
