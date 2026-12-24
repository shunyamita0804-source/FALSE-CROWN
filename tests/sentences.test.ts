import { describe, expect, it } from 'vitest';
import { bubbleMs, splitSentences } from '../src/core/sentences';

describe('吹き出しを出しておく長さ（2026-12-24）', () => {
  it('短い一言は決まった長さのまま、2 文の台詞は読める長さまで延ばす', () => {
    expect(bubbleMs('平気だよ', 2400)).toBe(2400);
    const long = '疲れてない？ 俺はもう、へとへとだよ';
    expect(splitSentences(long)).toHaveLength(2);
    expect(bubbleMs(long, 2400)).toBeGreaterThan(2900);
  });

  it('延ばしても 7 秒まで。もともと長く出す物は縮めない', () => {
    expect(bubbleMs('あ'.repeat(200), 3200)).toBe(7000);
    expect(bubbleMs('短い', 9000)).toBe(9000);
  });
});
