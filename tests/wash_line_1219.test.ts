/**
 * 2026-12-19 本人の通しプレイ：トイレ・シャワーの個室の前の部屋（男女の中）に人が溜まる → 手前の前室で並ぶ。
 * ユリアが部屋着に着替えない（向かう途中で用事が変わると浴びないままだった）→ 浴び終えるまで行き直す。
 */
import { describe, expect, it } from 'vitest';
import { CLOCK, clockMinutes } from '../src/core/clock';
import { aliveNpcs, newGame } from '../src/core/state';
import { startMorning } from '../src/core/tournament';
import { wearingNight } from '../src/core/nightCircle';
import { fastForward } from '../src/npc/brain';
import { placeIn } from '../src/world/sim';
import { cubicleOf, cubiclesOf, washVestibuleOf } from '../src/world/toilet';
import type { CharId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

const CUB_ROOMS = ['shower_female', 'shower_male', 'toilet_female', 'toilet_male'];

function night(seed: number): GameState {
  const s = newGame({ gender: 'm', name: '試験', seed, castMode: 'random' });
  s.phase = 'morning';
  startMorning(s);
  s.day = 1;
  s.phase = 'night';
  s.phaseLeft = (CLOCK.curfew - CLOCK.dinner) * 1000;
  s.actors.hero.house = 'living';
  aliveNpcs(s).forEach((id, i) => { s.actors[id].house = i < 1 ? 'prison' : 'living'; });
  for (const id of aliveNpcs(s)) placeIn(s, id, s.actors[id].house === 'living' ? 'dining' : 'prison_cells');
  return s;
}
const minute = (s: GameState) => { fastForward(s, Math.round(1000 / CLOCK.realRate)); s.phaseLeft -= 1000; };

describe('水回りの順番待ちは手前の前室で（2026-12-19）', () => {
  for (const seed of [3, 7, 11, 21]) {
    it(`男女の中には、個室を使う人と使い終えて出ていく人だけ（種 ${seed}）`, () => {
      const s = night(seed);
      let worst = 0;
      let lineMax = 0;
      for (let i = 0; i < CLOCK.curfew - CLOCK.dinner - 5; i++) {
        minute(s);
        for (const room of CUB_ROOMS) {
          const ids = aliveNpcs(s).filter((id) => s.actors[id].pos.room === room);
          // 個室を待つ・取りに行く人（使い終えた人・個室の中の人・出ていく人は除く）
          const waiting = ids.filter((id) => !cubicleOf(s, id) && s.toiletVisits?.[id] && s.toiletVisits[id]!.stage !== 'basin');
          const using = ids.filter((id) => cubicleOf(s, id));
          worst = Math.max(worst, waiting.length + using.length - cubiclesOf(room).length);
          const line = Object.values(s.washLines ?? {}).filter((l) => l?.room === room && l.go === undefined).length;
          lineMax = Math.max(lineMax, line);
          if (line) expect(aliveNpcs(s).filter((id) => s.washLines?.[id]?.room === room && s.washLines[id]!.go === undefined).every((id) => s.actors[id].pos.room === washVestibuleOf(room))).toBe(true);
        }
      }
      // 空いた個室の数を超えて中で待つのは、扉の入れ替わりの一瞬だけ（1 人まで）
      expect(worst).toBeLessThanOrEqual(1);
      expect(lineMax).toBeLessThanOrEqual(2);
    });
  }

  it('向かう途中で用事が変わっても、消灯までに全員が浴びて部屋着になる（ユリアの件）', () => {
    for (const seed of [3, 7, 21, 33]) {
      const s = night(seed);
      const living = aliveNpcs(s).filter((id) => s.actors[id].house === 'living');
      const cut = new Set<CharId>();
      for (let i = 0; i < CLOCK.curfew - CLOCK.dinner - 2; i++) {
        minute(s);
        // シャワーへ向かい始めた人を、一度だけ途中で止める（出来事に呼ばれた・話しかけられた時と同じ）
        for (const id of living) {
          const a = s.actors[id];
          if (!cut.has(id) && a.goal?.note === 'shower' && a.pos.room === 'dining') { cut.add(id); a.goal = undefined; a.path = []; a.route = []; }
        }
      }
      expect(cut.size).toBeGreaterThan(0);
      const not = living.filter((id) => !wearingNight(s, id));
      expect(not, `種 ${seed} ${clockMinutes(s)}`).toEqual([]);
    }
  });
});
