/**
 * 初めて自分の棟に入った時の館内の案内：データと、出す時かの判定（画面を持たない部分。画面は app/wingTour.ts）。
 * 台詞と映す位置は data/wing_tour.json。
 */
import type { GameState } from './types';
import data from '../data/wing_tour.json';

export type Wing = 'living' | 'prison';
export type At = [number, number];
/** mark＝右下の館内図で赤い四角で囲む升目（world/floorplan_layout.ts の id。省くと room の升目） */
export interface TourStep { room: string; at: At | 'cell'; pan?: At; label?: string; bust?: boolean; mark?: string[]; lines: { s: string; t: string; e?: string }[] }
export interface TourCard { title: string; rows: { icon: string; head: string; text: string }[]; foot: string }
export const TOUR = data as unknown as Record<Wing, { hub: string; steps: TourStep[] }> & { card: Record<Wing, TourCard> };

/** 案内で映す棟の部屋（ここに入ったら案内を出す） */
export const tourRooms = (w: Wing): Set<string> => new Set([TOUR[w].hub, ...TOUR[w].steps.map((x) => x.room)]);
/** 案内を見た印（大会ごと。棟ごとに一度） */
export const tourKey = (w: Wing): string => `tour:${w}`;
/** 案内を出す時なら、その棟（純粋な判定。自由時間 14:30〜18:00 に、自分の棟の入口の部屋に初めて入った時だけ） */
export function tourDue(s: GameState): Wing | null {
  if (s.phase !== 'house') return null;
  const hero = s.actors.hero;
  if (!hero.alive || !hero.house) return null;
  const w: Wing = hero.house === 'prison' ? 'prison' : 'living';
  if (s.flags[tourKey(w)]) return null;
  // 12-16 本人：棟に戻ったら必ず流す（初回の1日目）。入口の部屋に限らず、案内で映す棟の部屋のどれかに入った時に
  if (!tourRooms(w).has(hero.pos.room) || hero.seat) return null;
  return w;
}

