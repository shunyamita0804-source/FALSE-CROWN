import { beforeEach, describe, expect, it, vi } from 'vitest';

// 本物の音は鳴らさず、鳴った秒だけ記録する
const beeps: number[] = [];
vi.mock('../src/audio/audio', () => ({ Sound: { countdown: (sec: number) => beeps.push(sec) } }));

import { countdownReset, countdownSe } from '../src/audio/countdown';

/**
 * 同じ締切を 2 つの表示が少しずれた間隔で数えている時（会場の時計 200ms ごと＋ホール/パズルの盤 100ms ごと）、
 * 1 秒に 1 回だけ鳴ること（12-05 本人の指摘：「ぴぴ、ぴぴ」と鳴っていた）
 */
describe('残り 10 秒のカウント音は 1 秒に 1 回', () => {
  beforeEach(() => {
    beeps.length = 0;
    countdownReset('stage');
    countdownReset('hall');
    countdownReset('asm');
  });

  it('2 つのタイマーが同じ締切を数えても 10 回だけ鳴る', () => {
    let now = 100_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const deadline = now + 15_000;
    // 'stage' は 200ms ごと、'asm' は 130ms ずれて 100ms ごと
    for (let t = 0; t <= 15_000; t += 10) {
      now = 100_000 + t;
      if (t % 200 === 0) countdownSe('stage', deadline - now);
      if ((t + 130) % 100 === 0 || t % 100 === 30) countdownSe('asm', deadline - now - 40);
    }
    expect(beeps).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    vi.restoreAllMocks();
  });

  it('1 つのタイマーなら今まで通り毎秒鳴る', () => {
    let now = 500_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const deadline = now + 12_000;
    for (let t = 0; t <= 12_000; t += 200) {
      now = 500_000 + t;
      countdownSe('hall', deadline - now);
    }
    expect(beeps).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    vi.restoreAllMocks();
  });
});
