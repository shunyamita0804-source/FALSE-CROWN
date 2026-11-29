/**
 * 競技会場の立ち位置の列（本人の指示 2026-11-29：集合・ルール説明中は全員が立つ。旧参加者卓と 12 席への自動着席は外した）。
 * 審判台（上）の方を向いて、前の列 7 人・後ろの列 6 人の互い違いに並ぶ。並びは参加者の決まった順（ALL_IDS）。
 * 人数が減っても前の列から詰める。列の無い部屋は null（呼び出し側が部屋の待機地点を使う）。
 */
import { ALL_IDS, type CharId } from '../data/characters';

export interface Tile { x: number; y: number }

/** 部屋ごとの立ち位置（前の列から順に） */
export const LINEUP: Record<string, Tile[]> = {
  // ゲームホール：審判台は (16,7)。中央の絨毯（x 8〜23、y 8〜14）の上
  main_arena: [
    ...[10, 12, 14, 16, 18, 20, 22].map((x) => ({ x, y: 10 })),
    ...[11, 13, 15, 17, 19, 21].map((x) => ({ x, y: 12 })),
  ],
};

/** その人の立ち位置。ids は会場に並ぶ人（主人公を含むことがある） */
export function lineSpot(room: string, ids: CharId[], who: CharId): Tile | null {
  const line = LINEUP[room];
  if (!line) return null;
  const order = [...new Set([...ids, who])].sort((p, q) => ALL_IDS.indexOf(p) - ALL_IDS.indexOf(q));
  const i = order.indexOf(who);
  return line[i % line.length] ?? null;
}
