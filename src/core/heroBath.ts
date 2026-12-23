/**
 * 主人公の入浴と着替え（2026-12-23 本人の依頼）：個室へ戻る → クローゼットで着替えを取る → シャワーを浴びて出ると部屋着。
 * 着替えを忘れて浴びても止まらない（自分の個室のクローゼットで着替えられる）。浴びなければ、今までどおり消灯で部屋着になる。奈落棟は昼の服のまま。
 */
import { homeOf } from '../world/rooms';
import { CLOCK, clockMinutes } from './clock';
import type { GameState } from './types';

const clothesKey = (s: GameState): string => `heroNw:${s.day}`;
/** 今夜の着替えを持っている（もう着ている） */
export const heroHasNightwear = (s: GameState): boolean => !!s.flags[clothesKey(s)];
export const heroBathed = (s: GameState): boolean => !!s.flags[`bathed:${s.day}:hero`];
/** 消灯前の部屋着：シャワーを浴びて、着替えもある */
export const heroChanged = (s: GameState): boolean => heroBathed(s) && heroHasNightwear(s);

/** 自分の個室のクローゼットを調べた。take＝着替えを取り出した、change＝浴びた後なのでここで着替えた、have＝もう持っている、worn＝もう部屋着、day＝まだ昼 */
export type ClosetResult = 'take' | 'change' | 'have' | 'worn' | 'day';
export function openOwnCloset(s: GameState): ClosetResult {
  if (s.phase === 'curfew') return 'worn';
  if (s.phase !== 'night') return 'day';
  if (heroHasNightwear(s)) return heroBathed(s) ? 'worn' : 'have';
  s.flags[clothesKey(s)] = 1;
  return heroBathed(s) ? 'change' : 'take';
}

export type BathStep = 'room' | 'closet' | 'shower' | 'changeRoom' | 'changeCloset';
/** 次にすること。案内を出さない時（入浴の時間の前・奈落棟・もう着替えた）は null */
export function bathStep(s: GameState): BathStep | null {
  const a = s.actors.hero;
  if (!a?.alive || a.house === 'prison' || s.phase !== 'night' || clockMinutes(s) < CLOCK.bath || heroChanged(s)) return null;
  const inRoom = a.pos.room === homeOf(s, 'hero');
  if (heroBathed(s)) return inRoom ? 'changeCloset' : 'changeRoom';
  if (heroHasNightwear(s)) return 'shower';
  return inRoom ? 'closet' : 'room';
}

/** くわしい案内を出す夜か（初めて案内を見た夜だけ。次の夜からは 1 行） */
export function bathGuideLong(s: GameState): boolean {
  s.flags.bathGuide ??= s.day;
  return s.flags.bathGuide === s.day;
}
