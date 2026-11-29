/**
 * 競技会場の立ち位置の列（本人の指示 2026-11-29：集合・ルール説明中は全員が立つ。旧参加者卓と 12 席への自動着席は外した）。
 * スクリーン（上）の方を向いて、前の列 6 人・後ろの列 6 人に並ぶ。並びは参加者の決まった順（ALL_IDS）。
 * 人数が減っても前の列から詰める。列の無い部屋は null（呼び出し側が部屋の待機地点を使う）。
 */
import { ALL_IDS, type CharId } from '../data/characters';

export interface Tile { x: number; y: number }

/** 部屋ごとの立ち位置（前の列から順に） */
export const LINEUP: Record<string, Tile[]> = {
  // ゲームホール（完成素材 v1）：納品の集合位置 12（x 780〜1580 を 160px おき、y 640 と 820）。マスは 64px なので 160px おき（2.5 マス）にできない。
  // 一番近いマスにすると 2 人ずつ組になって見えるので、3 マス（192px）おきにそろえ、中心を王冠（x 1152）に合わせた。縦は一番近いマス
  main_arena: [
    ...[10, 13, 16, 19, 22, 25].map((x) => ({ x, y: 9 })),
    ...[10, 13, 16, 19, 22, 25].map((x) => ({ x, y: 12 })),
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
