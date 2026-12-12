/**
 * 主人公の性別で言い方を変える台詞（2026-12-11 本人「男にかわいいじゃんはまずい」）。
 * 表は data/hero_alt.json：元の文（日本語・差し込み前）→ その性別の主人公の時の文。
 * 台詞を選ぶ所ではなく、文を表示に回す共通の入口（i18n/data.ts の dataText・lineText、npc/lineCtx.ts の personaLine、
 * core/approachChat.ts の fillChat）で差し替えるので、どの場面から出ても漏れない。
 * 差し替えた文には録音が無い。元の文の声は、差し替えが無い性別の主人公の時だけ鳴らす（audio/voice.ts）。
 */
import table from '../data/hero_alt.json';
import { heroGenderNow } from '../data/characters';

type Gender = 'm' | 'f';
const ALT = table as unknown as Record<Gender, Record<string, string>>;

/** 点検用：性別ごとの差し替えの表 */
export const HERO_ALT: Readonly<Record<Gender, Readonly<Record<string, string>>>> = { m: ALT.m, f: ALT.f };

/** いまの主人公には、この文の代わりに出す文があるか */
export const hasHeroAlt = (ja: string | undefined, g: Gender | undefined = heroGenderNow()): boolean => !!ja && !!g && ja in ALT[g];

/** いまの主人公に出す文（差し替えが無ければ元の文のまま） */
export function heroAlt(ja: string, g: Gender | undefined = heroGenderNow()): string {
  return g ? ALT[g][ja] ?? ja : ja;
}
