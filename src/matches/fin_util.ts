/** 決勝の3競技（fin_hb・fin_mon・fin_rush）が共通で使う部品。乱数は競技の状態に残る数（セーブできる）から作る */
import { CONFIG, type Difficulty } from '../data/config';
import { noiseFactor } from '../data/abilities';
import { Rng } from '../core/rng';
import type { AiCtx } from './types';

/** 0＝左（主人公がいれば必ず主人公）、1＝右 */
export type Side = 0 | 1;
export const foe = (p: Side): Side => (p ? 0 : 1);

/** 3 競技の本体の形。fin.ts がくじの順に呼ぶ。live は画面で遊ぶ時（公開の間を next で進める） */
export interface FinSub<S, M, V> {
  init(rng: Rng, live: boolean): S;
  pending(s: S): Side[];
  time(s: S): number | undefined;
  /** 段が変わると変わる印（画面の時計の区切り） */
  key(s: S): string;
  label(s: S): string;
  validate(s: S, p: Side, m: M): boolean;
  fallback(s: S, p: Side): M;
  submit(s: S, p: Side, m: M): void;
  view(s: S, p: Side | null): V;
  ai(v: V, ctx: AiCtx): M;
  winner(s: S): Side | null;
}

/** 難易度は、文脈の「判断のぶれ」から戻す（NPC は難易度そのものを受け取らない） */
export function diffOf(ctx: AiCtx, matchId = 'fin'): Difficulty {
  if (ctx.level) return ctx.level;
  const n = ctx.noise / noiseFactor(matchId, ctx.stats);
  return (Object.keys(CONFIG.difficulty) as Difficulty[]).reduce((a, b) => (Math.abs(CONFIG.difficulty[b].noise - n) < Math.abs(CONFIG.difficulty[a].noise - n) ? b : a));
}

export const rngFrom = (s: { rng: { s: number } }) => new Rng(s.rng);
