/**
 * 初めて自分の棟に入った時の館内の案内：データと、出す時かの判定（画面を持たない部分。画面は app/wingTour.ts）。
 * 台詞と映す位置は data/wing_tour.json。
 */
import type { GameState } from './types';
import data from '../data/wing_tour.json';
import { ROOMS } from '../world/maps';

export type Wing = 'living' | 'prison';
export type At = [number, number];
/** mark＝右下の館内図で赤い四角で囲む升目（world/floorplan_layout.ts の id。省くと room の升目） */
export interface TourStep { room: string; at: At | 'cell'; pan?: At; label?: string; bust?: boolean; mark?: string[]; lines: { s: string; t: string; e?: string }[] }
export interface TourCard { title: string; rows: { icon: string; head: string; text: string }[]; foot: string }
export const TOUR = data as unknown as Record<Wing, { hub: string; steps: TourStep[] }> & { card: Record<Wing, TourCard> };

/** 案内を見た印（大会ごと。棟ごとに一度） */
export const tourKey = (w: Wing): string => `tour:${w}`;
/**
 * 案内を出す時なら、その棟（純粋な判定。自由時間 14:30〜18:00 に、自分の棟に初めて入った時）。
 * 前は「入口の部屋で立ち止まった時」だけで、歩いたまま通り抜けると出ず、あとで別の時に急に始まっていた。
 * メインマッチから帰ってきたら必ず流す（2026-12-16 本人）ので、自分の棟のどの部屋に入っても、歩いていても座っていても出す
 */
export function tourDue(s: GameState): Wing | null {
  if (s.phase !== 'house') return null;
  const hero = s.actors.hero;
  if (!hero.alive || !hero.house) return null;
  const w: Wing = hero.house === 'prison' ? 'prison' : 'living';
  if (s.flags[tourKey(w)]) return null;
  const room = hero.pos.room;
  if (room !== TOUR[w].hub && ROOMS[room]?.area !== w) return null;
  return w;
}

