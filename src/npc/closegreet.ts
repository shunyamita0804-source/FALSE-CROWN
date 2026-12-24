/**
 * 仲良し段のあいさつ（本人の提案と決定 2026-12-03）。友好度が 40 に届いた相手は、会話の入口と出口の言い方が変わる
 * （ココ「おはようございます！」→「おはよー！」など）。30 を下回ったら元に戻る（core/friendship.ts の isClose）。
 * 台詞は data/greet_close.json。声は台詞ごとの声（voice_lines.json）に日本語の文で入れれば鳴る。録音前は字幕だけ。
 */
import data from '../data/greet_close.json';
import { isClose } from '../core/friendship';
import { getLang } from '../i18n/i18n';
import { hasHeroAlt } from './heroAlt';
import { hkTier } from './hitokotoTier';
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';

export type CloseSlot = 'morning' | 'hello' | 'callout' | 'again' | 'exit';
type Text = { ja: string; en: string };
const CHARS = (data as unknown as { characters: Record<string, Partial<Record<CloseSlot, Text>>> }).characters;

/** 仲良し段の台詞（表示する文と、声を引く日本語の元の文）。仲良し段でない・台詞が無ければ null */
export function closeLine(s: GameState, npc: CharId, slot: CloseSlot): { text: string; src: string } | null {
  const e = CHARS[npc]?.[slot];
  // 主人公の性別に合わない言い方（男の主人公へのランスの「俺のこと、好きでしょ」など）は使わず、
  // ふつうのあいさつと一言集（性別で出し分けた録音）に任せる（2026-12-11、npc/heroAlt.ts）
  if (!e || !isClose(s, npc) || hasHeroAlt(e.ja, s.hero?.gender)) return null;
  return { text: getLang() === 'en' ? e.en || e.ja : e.ja, src: e.ja };
}

/**
 * この入口の一言を、仲良し段の決まった 1 文ではなく、一言集（data/hitokoto.json の仲良し・恋人の段）から選ぶか（2026-12-24）。
 * 仲良し段の文は場面ごとに 1 つだけなので、よく話す相手ほど「また会えたね」を日に何度も聞いていた。
 * - 恋人・表の付き合い：いつも一言集（恋人の段は録ってあるのに、仲良し段の文が先に出て一度も使われていなかった）
 * - 仲良し：朝・最初のあいさつは 1 日おき、同じ日の 2 回目からは 1 回おき（nth＝その日の何回目の再会か、0 から）
 */
export function varyGreet(s: GameState, npc: CharId, slot: CloseSlot, nth = 0): boolean {
  if (slot !== 'morning' && slot !== 'hello' && slot !== 'again') return false;
  if (hkTier(s, npc) === 'l') return true;
  return slot === 'again' ? nth % 2 === 1 : s.day % 2 === 0;
}

/** 検証用：仲良し段の台詞がある人 */
export const closeIds = (): string[] => Object.keys(CHARS);
