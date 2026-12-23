import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { startMorning } from '../src/core/tournament';
import { morningLeft, CLOCK, clockMinutes, phaseDuration } from '../src/core/clock';
import { mealStay, shareMeal, tickNpcs } from '../src/npc/brain';
import { placeIn } from '../src/world/sim';
import { rel as relOf } from '../src/core/state';

describe('食事の着席（本人の指示 2026-11-29）', () => {
  it('朝食の時間帯の半ばには、食堂にいる NPC の多くが食卓の席に着いている', () => {
    // 1 回ごとの人数は 4〜8 人に散らばる（40 通りの平均 6.6 人）。1 通りの 1 人の差で止まらないよう、平均で見る
    const seats: number[] = [];
    for (const seed of [1, 2, 3, 4]) {
      const s = freshState(seed);
      s.phase = 'morning';
      startMorning(s);
      s.phaseLeft = morningLeft();
      let best = 0;
      let sat = 0;
      for (let t = 0; t < 400_000; t += 100) {
        s.simTime += 100;
        s.phaseLeft -= 100 * CLOCK.realRate;
        tickNpcs(s, 100, false);
        const m = clockMinutes(s);
        if (m >= CLOCK.breakfast + 30 && m < CLOCK.free - 5) {
          const here = Object.values(s.actors).filter((a) => a.alive && a.id !== 'hero' && a.pos.room === 'dining');
          sat = here.filter((a) => a.seat).length;
          best = Math.max(best, sat);
        }
        if (m >= CLOCK.free + 15) break;
      }
      seats.push(best);
      expect(best, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      // 食事の時間帯が終わると、食べ続けている人はいない（くつろいで座っている人はいてよい）
      expect(Object.values(s.actors).filter((a) => a.bubble?.text === '🍽' && a.bubble.until > s.simTime).length, `seed ${seed}`).toBe(0);
    }
    expect(seats.reduce((a, b) => a + b, 0) / seats.length, seats.join(' ')).toBeGreaterThanOrEqual(6);
  });

  it('席にいる長さは、食事の時間帯の終わりを越えない', () => {
    const s = freshState(1);
    s.phase = 'morning';
    s.phaseLeft = morningLeft() - (CLOCK.free - 3 - CLOCK.wake) * 1000; // 8:57
    expect(Math.round(clockMinutes(s))).toBe(CLOCK.free - 3);
    expect(mealStay(s, 40)).toBeLessThanOrEqual(Math.ceil(8 * 1000 / CLOCK.realRate));
  });

  it('主人公も NPC と同じ決まりで食卓に加われる（同じ食卓の相手と 1 食につき 1 回だけ打ち解ける）', () => {
    const s = freshState(2);
    s.phase = 'morning';
    s.phaseLeft = morningLeft() - (CLOCK.breakfast + 10 - CLOCK.wake) * 1000;
    const npc = 'npc_02_kanzaki' as const;
    placeIn(s, npc, 'dining');
    placeIn(s, 'hero', 'dining');
    shareMeal(s, npc);
    const before = relOf(s, npc, 'hero').like;
    shareMeal(s, 'hero');
    expect(relOf(s, npc, 'hero').like).toBe(before + 1);
    shareMeal(s, 'hero');
    expect(relOf(s, npc, 'hero').like).toBe(before + 1);
  });
});
