import { Sound } from './audio';

/**
 * 残り時間のカウントダウンの音（本人の指示 2026-11-30：待機時間・競技中の時間が残り 10 秒以下になったら分かるように）。
 * 時間を表示する所から毎回呼ぶ。同じ表示（key）で秒が変わった時だけ 1 回鳴らす。
 * 残り 10 秒より多い時と、0 以下の時は鳴らさない。時間が止まっている間は秒が変わらないので鳴らない。
 */
const last = new Map<string, number>();
export const COUNTDOWN_FROM = 10;

export function countdownSe(key: string, msLeft: number): void {
  const sec = Math.ceil(msLeft / 1000);
  const prev = last.get(key);
  last.set(key, sec);
  if (prev === undefined || prev === sec) return;
  if (sec < 1 || sec > COUNTDOWN_FROM || sec > prev) return;
  Sound.countdown(sec);
}

/** 表示を閉じた時に呼ぶ（次に開いた時、最初の 1 回で鳴らさないように） */
export function countdownReset(key: string): void {
  last.delete(key);
}
