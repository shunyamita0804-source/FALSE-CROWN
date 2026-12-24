import { describe, expect, it } from 'vitest';
import { mayHold, newHoldSpell, SCENE_HOLD } from '../src/core/sceneHold';

/** 100ms ずつ進め、留めていた時間の合計を返す */
const run = (h: ReturnType<typeof newHoldSpell>, from: number, ms: number, here = false, key = 'a'): number => {
  let held = 0;
  for (let t = from; t < from + ms; t += 100) if (mayHold(h, key, t, here)) held += 100;
  return held;
};

describe('出来事の参加者を留める長さ', () => {
  it('主人公が来なければ 1 時間でほどけ、45 分後にまた集まる', () => {
    const h = newHoldSpell();
    expect(run(h, 0, SCENE_HOLD.wait)).toBeGreaterThan(SCENE_HOLD.wait - 500);
    expect(run(h, SCENE_HOLD.wait + 200, SCENE_HOLD.rest - 1000)).toBe(0);
    expect(mayHold(h, 'a', SCENE_HOLD.wait + SCENE_HOLD.rest + 1000, false)).toBe(true);
  });
  it('主人公がその部屋にいる間は、ほどけない', () => {
    const h = newHoldSpell();
    expect(run(h, 0, SCENE_HOLD.wait * 3, true)).toBe(SCENE_HOLD.wait * 3);
  });
  it('別の出来事や、開き直して時計が戻った時は数え直す', () => {
    const h = newHoldSpell();
    run(h, 0, SCENE_HOLD.wait + 1000);
    expect(mayHold(h, 'b', SCENE_HOLD.wait + 1100, false)).toBe(true);
    run(h, 0, SCENE_HOLD.wait + 1000, false, 'b');
    expect(mayHold(h, 'b', 0, false)).toBe(true);
  });
});
