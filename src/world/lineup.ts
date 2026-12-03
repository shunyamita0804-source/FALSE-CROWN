/**
 * 競技会場の立ち位置の列（本人の指示 2026-11-29：集合・ルール説明中は全員が立つ。旧参加者卓と 12 席への自動着席は外した）。
 * スクリーン（上）の方を向いて、4 人ずつ 3 列に並ぶ。並びは参加者の決まった順（ALL_IDS）。
 * 人数が減っても前の列から詰める。列の無い部屋は null（呼び出し側が部屋の待機地点を使う）。
 */
import { ALL_IDS, type CharId } from '../data/characters';

export interface Tile { x: number; y: number }

/** 部屋ごとの立ち位置（前の列から順に） */
export const LINEUP: Record<string, Tile[]> = {
  // ゲームホール v4（建物 1203_5、横 35 マス）：スクリーン（中心 x 512）の前の広場に 4 人ずつ 3 列。縦は 1 マスおき。
  // 横は 2・3・2 マスおき（真ん中に通路）で中心をスクリーンに合わせる。納品の案（横 3・6・9・12）では、
  // 左の列の後ろの人が左下の観葉植物の葉に隠れたので、左の列を 1 マス内へ寄せた（2026-12-03 画面で確認）
  main_arena: [7, 9, 11].flatMap((y) => [4, 6, 9, 11].map((x) => ({ x, y }))),
};

/** その人の立ち位置。ids は会場に並ぶ人（主人公を含むことがある） */
export function lineSpot(room: string, ids: CharId[], who: CharId): Tile | null {
  const line = LINEUP[room];
  if (!line) return null;
  const order = [...new Set([...ids, who])].sort((p, q) => ALL_IDS.indexOf(p) - ALL_IDS.indexOf(q));
  const i = order.indexOf(who);
  return line[i % line.length] ?? null;
}
