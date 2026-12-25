/**
 * 主人公の性別で言い方を変える台詞（2026-12-11 本人「男にかわいいじゃんはまずい」）。
 * 表は data/hero_alt.json：元の文（日本語・差し込み前）→ その性別の主人公の時の文。
 * 台詞を選ぶ所ではなく、文を表示に回す共通の入口（i18n/data.ts の dataText・lineText、npc/lineCtx.ts の personaLine、
 * core/approachChat.ts の fillChat）で差し替えるので、どの場面から出ても漏れない。
 * 差し替えた文には録音が無い。元の文の声は、差し替えが無い性別の主人公の時だけ鳴らす（audio/voice.ts）。
 */
import table from '../data/hero_alt.json';
import twinTable from '../data/twin_alt.json';
import { heroGenderNow } from '../data/characters';
import { lineText } from '../i18n/data';

type Gender = 'm' | 'f';
const ALT = table as unknown as Record<Gender, Record<string, string>>;

/** 点検用：性別ごとの差し替えの表 */
export const HERO_ALT: Readonly<Record<Gender, Readonly<Record<string, string>>>> = { m: ALT.m, f: ALT.f };

/** いまの主人公には、この文の代わりに出す文があるか */
export const hasHeroAlt = (ja: string | undefined, g: Gender | undefined = heroGenderNow()): boolean => !!ja && !!g && ja in ALT[g];

/**
 * 双子（2 周目）の片方が近くにいない時に言い方を変える台詞（2026-12-24）。「お姉様、もう起きてた？」など、姉妹が隣にいる前提の文を、
 * 脱落した後（gone）・棟が分かれている間（away）は別の文にする。同じ共通の入口で差し替わる。表は data/twin_alt.json。
 */
export type TwinGap = 'away' | 'gone';
export const TWIN_ALT = twinTable as unknown as Readonly<Record<TwinGap, Readonly<Record<string, string>>>>;
let twinGapOf: () => TwinGap | null = () => null;
/** 双子が離れているかの出どころ（core/twins.ts の twinGap。app から一度だけ登録） */
export function setTwinGapSource(fn: () => TwinGap | null): void { twinGapOf = fn; }

/** 双子の今の離れ方に合わせた文（差し替えが無ければ元の文のまま） */
export function twinAlt(ja: string): string {
  const gap = twinGapOf();
  if (!gap) return ja;
  return (gap === 'gone' ? TWIN_ALT.gone[ja] : undefined) ?? TWIN_ALT.away[ja] ?? ja;
}

/** 画面に出す文にする：いまの主人公に合わせた文（jaAlt）を、日本語以外では訳にして返す。差し込みの前の文を渡す */
export const heroAlt = (ja: string): string => lineText(ja);

/** いまの主人公に合わせた日本語の文（差し替えが無ければ元の文のまま）。声を引く時にも使う */
export function jaAlt(ja: string, g: Gender | undefined = heroGenderNow()): string {
  const s = twinAlt(ja);
  return g ? ALT[g][s] ?? s : s;
}
