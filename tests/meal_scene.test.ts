/** 食事の出来事（2026-12-23 本人「食事に誘うでご飯を食べても、何も起こらない」）：毎回 1 つ起きる・くり返さない・台本の決まり */
import { describe, expect, it } from 'vitest';
import { FREE_WINDOWS, CLOCK } from '../src/core/clock';
import { MEAL_PEOPLE, MEAL_SOLO, mealBeat, settleMeal, soloMeal, tickMealAfter } from '../src/core/mealScene';
import { afterDue } from '../src/core/afterline';
import { friendOf } from '../src/core/friendship';
import { aliveNpcs } from '../src/core/state';
import type { NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';
import { hasHeroAlt } from '../src/npc/heroAlt';
import DATA from '../src/data/meal_scenes.json';
import { freshState } from './helpers';

const setClock = (s: GameState, min: number): void => {
  s.phase = min < CLOCK.main ? 'morning' : 'night';
  s.phaseLeft = (FREE_WINDOWS[s.phase]!.to - min) * 1000;
};

describe('食事の出来事', () => {
  it('同じ人と 11 日間、朝夕食べても、毎回何か起きる。場面も一言もくり返さない', () => {
    for (const npc of aliveNpcs(freshState(1)).filter((x) => MEAL_PEOPLE[x])) {
      const s = freshState(1);
      const seen = new Set<string>();
      let scenes = 0;
      for (let day = 1; day <= 11; day++) for (const min of [8 * 60 + 10, CLOCK.dinner + 10]) {
        s.day = day;
        setClock(s, min);
        const b = mealBeat(s, [npc])!;
        expect(b).toBeTruthy();
        expect(b.npc).toBe(npc);
        const key = b.scene ? b.scene.id : b.small!.line?.[0];
        if (b.scene) scenes++;
        if (key) { expect(seen.has(key), `${npc} ${key}`).toBe(false); seen.add(key); }
        settleMeal(s, b, b.scene ? 0 : null);
      }
      expect(scenes).toBeGreaterThanOrEqual(2);
    }
  });

  it('台詞の無い人とでも落ちない', () => {
    const s = freshState(1);
    const b = mealBeat(s, ['npc_08_dojima' as NpcId])!;
    expect(b.small).toEqual({ kind: 'plain' });
    expect(settleMeal(s, b, null)).toBe(0);
  });

  it('2 人以上なら、もう 1 人もひとこと加わる', () => {
    const s = freshState(2);
    const at = aliveNpcs(s).filter((x) => MEAL_PEOPLE[x]).slice(0, 3);
    const b = mealBeat(s, at)!;
    expect(b.chime && at.includes(b.chime.npc) && b.chime.npc !== b.npc).toBe(true);
  });

  it('返事で友好度が 0〜+2 動き、次の食事を終えた後に最初の一言が出る', () => {
    const s = freshState(3);
    const npc = aliveNpcs(s)[0];
    s.day = 3;
    setClock(s, CLOCK.dinner + 10);
    const b = mealBeat(s, [npc])!;
    const before = friendOf(s, npc);
    settleMeal(s, b, 0);
    expect(friendOf(s, npc) - before).toBe(b.scene!.options[0].f);
    tickMealAfter(s);
    expect(afterDue(s, npc)).toBeUndefined();
    s.day = 4;
    setClock(s, 8 * 60 + 30);
    s.flags[`ate:4:breakfast:${npc}`] = true;
    tickMealAfter(s);
    expect(afterDue(s, npc)).toBeUndefined();
    setClock(s, CLOCK.free + 10);
    tickMealAfter(s);
    expect(afterDue(s, npc)?.lines[0][0]).toBe(b.scene!.options[0].after[0]);
  });

  it('ひとりの食事の地の文は、同じ物を 2 度出さない', () => {
    const s = freshState(4);
    const got: string[] = [];
    for (let d = 1; d <= 11; d++) { s.day = d; setClock(s, CLOCK.dinner + 5); const x = soloMeal(s); if (x) got.push(x); }
    expect(got.length).toBeGreaterThanOrEqual(5);
    expect(new Set(got).size).toBe(got.length);
  });

  it('台本：22 人に 3 本ずつ、返事は 2 つ、奈落棟の食べ物の話は奈落棟だけ', () => {
    expect(Object.keys(MEAL_PEOPLE).length).toBe(22);
    for (const [id, p] of Object.entries(MEAL_PEOPLE)) {
      expect(p!.scenes.length, id).toBe(3);
      // どちらの棟でも、使える場面が 2 本はある
      for (const w of ['living', 'prison']) expect(p!.scenes.filter((c) => !c.wing || c.wing === w).length, `${id} ${w}`).toBeGreaterThanOrEqual(2);
      for (const c of p!.scenes) {
        expect(c.options.length).toBe(2);
        for (const o of c.options) { expect(Math.abs(o.f)).toBeLessThanOrEqual(2); expect(o.after[0]).not.toMatch(/昨日|昨夜/); }
      }
    }
    for (const x of MEAL_SOLO) expect(x.text).not.toMatch(/「[^」]*$/);
  });

  it('男の主人公の時、ランスの見た目をほめる行は言い方が変わる（data/hero_alt.json の文と、台本の文が同じまま）', () => {
    const lance = JSON.stringify((DATA as unknown as { people: Record<string, unknown> }).people.npc_18_lance);
    for (const t of ['一つあげる。食べてる顔、もうちょい見たいし。', 'お、前髪いい感じじゃん。あのゴム、まだ使ってる？', 'ん、はい。……あ、いいじゃん。おでこ出した方が、明るく見えるよ。', 'ごめん、キミのえり足、整えたくて見てた。']) {
      expect(lance).toContain(t);
      expect(hasHeroAlt(t, 'm'), t).toBe(true);
      expect(hasHeroAlt(t, 'f'), t).toBe(false);
    }
  });
});
