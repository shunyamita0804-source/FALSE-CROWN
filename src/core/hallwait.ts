/**
 * DAY1 のクラウン・マッチ前の待機（本人の決定 2026-12-03）。
 *
 * 自己紹介 → アセンブルパズル → 順位の発表の後、場面を切り替えて全員がゲームホールにいる所から始める。
 * 時計は 11:30。12:00 のクラウン・マッチまでの 30 分（ゲーム内）は、ゲームホールから出られず、会議室も使えない。
 *
 * - 理由（本人の試遊の結果）：パズルの後に生活棟へ行っても何をすればいいか分からない・まだ人物像が分からないので
 *   わざわざ話しかけない。全員が 1 部屋にいれば、歩いて行かなくても話せて、人の輪の様子も見える。
 * - 決まりは全員同じ（NPC も部屋を出ない）。時計は会話・調べる・手帳を開いている間は止まる（いつもの自由時間と同じ）。
 * - 生活棟（リビング・個室など）を最初に見るのは、クラウン・マッチの後の棟分けから。
 * - 旧セーブ（新しい DAY1 でない大会）は今までどおり、パズルの後に館内の自由時間。
 *
 * 描画から独立。進行は app/game.ts の morning、画面の札は app/hallwait.ts。
 */
import type { CharId, NpcId } from '../data/characters';
import { CLOCK } from './clock';
import { hallSpots } from '../world/hallspots';
import { aliveIds } from './state';
import type { GameState } from './types';

/** 待機の部屋（ゲームホール） */
export const WAIT_ROOM = 'main_arena';
/** 待機の長さ（ゲーム内の分）。12:00 のクラウン・マッチまで */
export const HALL_WAIT_MIN = 30;
/** 待機の始まりの時刻（分） */
export const HALL_WAIT_FROM = CLOCK.main - HALL_WAIT_MIN;

/** 待機の時間か（DAY1 の朝、パズルの後からクラウン・マッチの集合まで） */
export const hallWaiting = (s: Pick<GameState, 'phase' | 'day' | 'flags'>): boolean => s.phase === 'morning' && s.flags.hallWait === s.day;

/** 主人公はスクリーンの前の広場とラウンジの間で、右（ラウンジの方）を向いて始まる */
export const WAIT_HERO = { x: 11, y: 10 };

/**
 * 待機の時の立ち位置（ゲームホールのマス）。world/hallspots.ts の決め方（本人の試遊の指摘 2026-12-03）：
 * 真ん中のラウンジのソファーに座る人とそばに立つ人、スクリーンの前に 2 人、一匹狼は壁際。主人公は輪に入れない（自分から話しかけに行く）。
 * 同じ大会なら何度読み直しても同じ。seat がある人はその席に座らせる（app/hallwait.ts）。
 */
export function waitPlacement(s: GameState): { id: CharId; x: number; y: number; dir: 'up' | 'down' | 'left' | 'right'; seat?: string }[] {
  const npcs = aliveIds(s).filter((id) => id !== 'hero') as NpcId[];
  const spots = hallSpots(s, npcs, `wait:${s.day}`, { taken: [WAIT_HERO] });
  const out: { id: CharId; x: number; y: number; dir: 'up' | 'down' | 'left' | 'right'; seat?: string }[] = [];
  for (const id of npcs) {
    const p = spots.get(id);
    if (p) out.push({ id, x: p.x, y: p.y, dir: p.dir, ...(p.seat ? { seat: p.seat } : {}) });
  }
  out.push({ id: 'hero', ...WAIT_HERO, dir: 'right' });
  return out;
}
