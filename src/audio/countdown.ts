import { Sound } from './audio';

/**
 * 残り時間のカウントダウンの音（本人の指示 2026-11-30：待機時間・競技中の時間が残り 10 秒以下になったら分かるように）。
 * 時間を表示する所から毎回呼ぶ。同じ表示（key）で秒が変わった時だけ 1 回鳴らす。
 * 残り 10 秒より多い時と、0 以下の時は鳴らさない。時間が止まっている間は秒が変わらないので鳴らない。
 *
 * 1 秒に鳴るのは全体で 1 回だけ（本人の指摘 2026-12-05：「ぴ、ぴ、ぴ」のはずが「ぴぴ、ぴぴ」と 2 回ずつ鳴っていた）。
 * 同じ締切を複数の表示が数えていることがある（会場の時計 'stage' とゲームホールの 'hall'、
 * 'stage' とアセンブルパズルの盤の 'asm' など）。それぞれのタイマーは少しずれて秒が変わるので、
 * key ごとに 1 回ずつ鳴らすと 1 秒に 2 回になる。そこで、前に鳴らしてから GAP_MS 以内なら key が違っても鳴らさない。
 */
const last = new Map<string, number>();
export const COUNTDOWN_FROM = 10;
/** 前の音からこの時間以内は鳴らさない（1 秒より短く、同じ秒の 2 回目を確実に消せる長さ） */
export const COUNTDOWN_GAP_MS = 700;
let lastBeepAt = -Infinity;

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function countdownSe(key: string, msLeft: number): void {
  const sec = Math.ceil(msLeft / 1000);
  const prev = last.get(key);
  last.set(key, sec);
  if (prev === undefined || prev === sec) return;
  if (sec < 1 || sec > COUNTDOWN_FROM || sec > prev) return;
  const t = nowMs();
  if (t - lastBeepAt < COUNTDOWN_GAP_MS) return;
  lastBeepAt = t;
  Sound.countdown(sec);
}

/** 表示を閉じた時に呼ぶ（次に開いた時、最初の 1 回で鳴らさないように） */
export function countdownReset(key: string): void {
  last.delete(key);
}
