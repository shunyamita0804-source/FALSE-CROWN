import { describe, expect, it } from 'vitest';
import { phaseDuration } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { tickNpcs } from '../src/npc/brain';
import { collisionOf, placeIn } from '../src/world/sim';
import { HANGOUTS, PRISON_SPOTS, hangoutOf } from '../src/data/hangouts';
import { homeOf } from '../src/world/rooms';
import type { NpcId } from '../src/data/characters';
import { freshState } from './helpers';

/** 人ごとの溜まり場（2026-12-05 本人「溜まりやすい場所を確率で。玄関ホールには基本だれも行かない」） */
describe('溜まり場', () => {
  it('候補の全員と、外した 2 人の分がある（17 人、2026-12-09）', () => {
    expect(Object.keys(HANGOUTS).length).toBe(24); // 2026-12-17 ワット・レックス・モニカ、2026-12-23 2 周目の 4 人を足した
  });

  it('共同牢の居場所のマスは歩ける', () => {
    const s = freshState(1);
    const col = collisionOf(s, 'prison_cells');
    for (const p of Object.values(PRISON_SPOTS)) expect(col[p.y]?.[p.x], JSON.stringify(p)).toBe(false);
  });

  it('生活棟の午後：玄関ホールに行かず、人ごとの溜まり場で過ごす時間が長い', () => {
    const where: Record<string, Record<string, number>> = {};
    for (const seed of [1, 2]) {
      const s = freshState(seed);
      s.day = 2;
      s.phase = 'house';
      s.phaseLeft = phaseDuration('house') * 0.95;
      for (const id of aliveNpcs(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
      s.actors.hero.house = 'living';
      placeIn(s, 'hero', 'study');
      for (let t = 0; t < 15 * 60_000; t += 200) {
        s.simTime += 200;
        tickNpcs(s, 200, true);
        if (t < 3 * 60_000) continue;
        for (const id of aliveNpcs(s)) {
          const r = s.actors[id].pos.room;
          const k = r === homeOf(s, id) ? 'home' : r;
          (where[id] ??= {})[k] = (where[id][k] ?? 0) + 1;
        }
      }
    }
    let hit = 0, n = 0;
    for (const [id, m] of Object.entries(where)) {
      const tot = Object.values(m).reduce((x, y) => x + y, 0);
      expect((m.entrance_side ?? 0) / tot, `${id} ${JSON.stringify(m)}`).toBeLessThan(0.02);
      const hg = hangoutOf(id as NpcId);
      hit += ((m[hg.main] ?? 0) + (m[hg.sub] ?? 0)) / tot;
      n++;
    }
    // ◎○の部屋で過ごす割合の平均が 45% を超える。主人公のいる部屋へ話しに行く人もいる（行き来・トイレ・シャワー・探索の時間もある）
    expect(hit / n).toBeGreaterThan(0.45);
  });
});
