/**
 * ワード・ファントム（docs/wp.md）の演台：ゲームホールのスクリーンの前に、5 台を輪に置く（data/match_furniture.json の wp_podium_1〜5）。
 * 出題の順（state.order）の 1 番目が上の台、そこから時計回り。立つマスと向き（輪の真ん中を向く）。
 */
import type { CharId } from '../data/characters';
import type { Dir } from '../core/types';

export interface WpStand { x: number; y: number; dir: Dir }
/** 演台の後ろの立つマス（上・右上・右下・左下・左上の順＝時計回り）。下の2人は、スクリーンを見る時の画面に足まで入る 11 段目（12 段目だと頭しか映らない） */
export const WP_STANDS: readonly WpStand[] = [
  { x: 8, y: 8, dir: 'down' },
  { x: 12, y: 9, dir: 'left' },
  { x: 10, y: 11, dir: 'up' },
  { x: 6, y: 11, dir: 'up' },
  { x: 4, y: 9, dir: 'right' },
];
/** その人の演台（出題の順の何番目か）。6 人目以降は台が無い（5 人の競技） */
export function wpStandOf(order: readonly CharId[], who: CharId): WpStand | null {
  const i = order.indexOf(who);
  return i >= 0 ? WP_STANDS[i] ?? null : null;
}
/** 自分の演台の前にいるか（立つマスか、その隣） */
export function wpAtStand(order: readonly CharId[], who: CharId, pos: { x: number; y: number; room: string }): boolean {
  const sp = wpStandOf(order, who);
  return !!sp && pos.room === 'main_arena' && Math.abs(pos.x - sp.x) + Math.abs(pos.y - sp.y) <= 1;
}
