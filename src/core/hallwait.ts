/**
 * DAY1 のメインマッチ前の待機（本人の決定 2026-12-03）。
 *
 * 自己紹介 → アセンブルパズル → 順位の発表の後、場面を切り替えて全員がゲームホールにいる所から始める。
 * 時計は 11:30。12:00 のメインマッチまでの 30 分（ゲーム内）は、ゲームホールから出られず、会議室も使えない。
 *
 * - 理由（本人の試遊の結果）：パズルの後に生活棟へ行っても何をすればいいか分からない・まだ人物像が分からないので
 *   わざわざ話しかけない。全員が 1 部屋にいれば、歩いて行かなくても話せて、人の輪の様子も見える。
 * - 決まりは全員同じ（NPC も部屋を出ない）。時計は会話・調べる・手帳を開いている間は止まる（いつもの自由時間と同じ）。
 * - 生活棟（リビング・個室など）を最初に見るのは、メインマッチの後の棟分けから。
 * - 旧セーブ（新しい DAY1 でない大会）は今までどおり、パズルの後に館内の自由時間。
 *
 * 描画から独立。進行は app/game.ts の morning、画面の札は app/hallwait.ts。
 */
import type { CharId, NpcId } from '../data/characters';
import { CLOCK } from './clock';
import { hashString } from './rng';
import { aliveIds } from './state';
import type { GameState } from './types';

/** 待機の部屋（ゲームホール） */
export const WAIT_ROOM = 'main_arena';
/** 待機の長さ（ゲーム内の分）。12:00 のメインマッチまで */
export const HALL_WAIT_MIN = 30;
/** 待機の始まりの時刻（分） */
export const HALL_WAIT_FROM = CLOCK.main - HALL_WAIT_MIN;

/** 待機の時間か（DAY1 の朝、パズルの後からメインマッチの集合まで） */
export const hallWaiting = (s: Pick<GameState, 'phase' | 'day' | 'flags'>): boolean => s.phase === 'morning' && s.flags.hallWait === s.day;

/**
 * 待機の時の立ち位置（ゲームホールのマス）。2〜3 人ずつの輪を 4 つ。
 * 壇・審判台・出入口の前（apron）・鉄格子の前を避け、輪の間を通り抜けられる間隔にしている（tests/hallwait.test.ts）。
 */
export const WAIT_GROUPS: { x: number; y: number }[][] = [
  // 左（鉢植えの前）
  [{ x: 6, y: 9 }, { x: 8, y: 9 }, { x: 7, y: 11 }],
  // 王冠の絨毯の左
  [{ x: 13, y: 8 }, { x: 15, y: 8 }],
  // 王冠の絨毯の右
  [{ x: 22, y: 11 }, { x: 24, y: 11 }, { x: 23, y: 9 }],
  // 右の床（受付室の扉と鉄格子の間）
  [{ x: 32, y: 9 }, { x: 34, y: 9 }, { x: 33, y: 11 }],
];
/** 主人公は中央（王冠の下）で、上を向いて始まる */
export const WAIT_HERO = { x: 18, y: 12 };

/** 向き：輪の中心を向く */
function faceTo(p: { x: number; y: number }, c: { x: number; y: number }): 'up' | 'down' | 'left' | 'right' {
  const dx = c.x - p.x;
  const dy = c.y - p.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

/**
 * 誰がどの輪に立つか（大会の種で決まる。同じ大会なら何度読み直しても同じ）。
 * 主人公は輪に入れない（自分から話しかけに行く）。人数が輪の数より多ければ、空いた所から順に。
 */
export function waitPlacement(s: GameState): { id: CharId; x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' }[] {
  const npcs = aliveIds(s).filter((id) => id !== 'hero') as NpcId[];
  const order = [...npcs].sort((a, b) => hashString(`hallwait:${s.seed}:${s.day}:${a}`) - hashString(`hallwait:${s.seed}:${s.day}:${b}`));
  // 輪を順に 1 人ずつ埋める（どの輪にも人がいるように）
  const slots: { x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' }[] = [];
  const depth = Math.max(...WAIT_GROUPS.map((g) => g.length));
  for (let k = 0; k < depth; k++) {
    for (const g of WAIT_GROUPS) {
      const p = g[k];
      if (!p) continue;
      const c = { x: g.reduce((n, q) => n + q.x, 0) / g.length, y: g.reduce((n, q) => n + q.y, 0) / g.length };
      slots.push({ ...p, dir: faceTo(p, c) });
    }
  }
  const out: { id: CharId; x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' }[] = order.map((id, i) => ({ id, ...(slots[i] ?? slots[i % slots.length]) }));
  out.push({ id: 'hero', ...WAIT_HERO, dir: 'up' });
  return out;
}
