import { describe, expect, it } from 'vitest';
import { isCold, pickReactions, trackTrust, wordWeight } from '../src/matches/talkcore';
import type { CharId } from '../src/data/characters';

describe('全競技共通の会話の中身（talkcore）', () => {
  it('結果の手応えは、重い順に 1 人 1 言で、自分とその場にいない人を外す', () => {
    const c = (who: string, key: string, w: number) => ({ who: who as CharId, key, w });
    const r = pickReactions([c('felix', 'a', 1), c('felix', 'b', 9), c('hero', 'x', 99), c('coco', 'c', 5), c('mike', 'd', 5), c('emily', 'e', 2)], 'hero' as CharId, { max: 3, present: (q) => q !== 'mike' });
    expect(r).toEqual([{ who: 'felix', key: 'b' }, { who: 'coco', key: 'c' }, { who: 'emily', key: 'e' }]);
  });
  it('言った通りに動きたい気持ちは、道徳と忠誠の高い人ほど強い', () => {
    expect(wordWeight(1, { morality: 100, loyalty: 100 })).toBeCloseTo(1.2);
    expect(wordWeight(1, { morality: 0, loyalty: 0 })).toBeCloseTo(0.4);
  });
  it('当たり続けた人の話は信じやすく、1 つでも外した人の話は割り引く', () => {
    expect(trackTrust(5, 0, { up: 0.1, cut: 0.3 })).toBeCloseTo(0.3);
    expect(trackTrust(2, 1, { up: 0.1, cut: 0.3 })).toBeCloseTo(-0.3);
    expect(isCold({ scheming: 60 })).toBe(true);
  });
});
