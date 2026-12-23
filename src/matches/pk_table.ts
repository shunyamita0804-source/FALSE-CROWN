/** DAY9 クラウン・ホールデムの、ホールに置く卓：NPC の立ち位置と、主人公が席につける場所。座標はホールのマス（64px） */
import type { Dir, GameState } from '../core/types';

/** 主人公から見た席の順（左・奥・右）。卓の画面の席（ui/games/pkstage.ts）と同じ並び */
export const PK_STANDS: readonly { x: number; y: number; dir: Dir }[] = [{ x: 12, y: 12, dir: 'right' }, { x: 18, y: 10, dir: 'down' }, { x: 25, y: 12, dir: 'left' }];
/** 卓のそばにいるか */
export function pkCanSit(g: Pick<GameState, 'actors'>): boolean {
  const a = g.actors.hero;
  if (a.pos.room !== 'main_arena' || a.step) return false;
  const x = a.pos.x * 64 + 32, y = a.pos.y * 64 + 54;
  return Math.hypot(Math.max(870 - x, 0, x - 1550), Math.max(740 - y, 0, y - 940)) <= 100;
}
