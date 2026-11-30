/**
 * 試合の前のゲームマスターの紹介の組み立て（画面は ui/matchintro.ts）。
 * 部品は data/match_intro.json：集合（gathered）＋何日目（day）＋何の試合（kind）。
 * 競技を別の日へ動かしても、日の部品と試合の部品を組み替えるだけで言い分けられる。
 */
import table from '../data/match_intro.json';
import { FINAL_DAY } from '../data/config';

export type IntroKind = 'main' | 'prison' | 'final';
export type IntroSlot = 'gathered' | 'day' | 'kind';
export interface IntroPart { file: string; text: string; gain: number }
export const MATCH_INTRO = table as unknown as { speaker: string; gathered: IntroPart; day: Record<string, IntroPart>; kind: Record<IntroKind, IntroPart> };

/** 日の部品のキー（決勝の日は final） */
export const dayKey = (day: number): string => (day >= FINAL_DAY ? 'final' : String(day));

/** 紹介の部品を順番どおりに。表に無い日は、字幕だけの文を作る（file は空） */
export function introPlan(day: number, kind: IntroKind): { slot: IntroSlot; key: string; part: IntroPart }[] {
  const dk = dayKey(day);
  const M = MATCH_INTRO;
  return [
    { slot: 'gathered', key: 'gathered', part: M.gathered },
    { slot: 'day', key: dk, part: M.day[dk] ?? { file: '', text: `本日は、大会${day}日目です。`, gain: 1 } },
    { slot: 'kind', key: kind, part: M.kind[kind] },
  ];
}
