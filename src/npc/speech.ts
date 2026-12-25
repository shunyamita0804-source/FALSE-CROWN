/**
 * NPC の口調の型（録音済みの声 voice.json を基準にした話し方）。
 * 会話の共通の返事（ui.json の「」の台詞）は、型ごとの言い回し `キー@型` を持てる。無い型は元の文。
 * - polite：です・ます（レオン、ココ、クロエ）
 * - casual：くだけた話し方（マイク、ダニー、エミリー）
 * - stern：硬く短い男性の話し方（リチャード、ヴィクター、フェリックス）
 * - lady：〜わ・〜よ（ロザリー、ヘレナ）
 * - elder：落ち着いた年長者の話し方（アルバート）
 */
import { getLang, hasKey, t, tStyled } from '../i18n/i18n';
import { callS, fixCalls, personaLine } from './lineCtx';

export type SpeechStyle = 'polite' | 'casual' | 'stern' | 'lady' | 'elder';

export const SPEECH_STYLE: Record<string, SpeechStyle> = {
  npc_02_kanzaki: 'polite',
  npc_03_kurose: 'polite',
  npc_04_mido: 'stern',
  npc_05_shiraishi: 'polite',
  npc_06_kiryu: 'casual',
  npc_07_tachibana: 'casual',
  npc_08_dojima: 'stern',
  npc_09_asahina: 'casual',
  npc_10_kujo: 'stern',
  npc_11_kisaragi: 'lady',
  npc_12_kuze: 'elder',
  npc_15_helena: 'lady',
  npc_16_yulia: 'casual',
  npc_17_allen: 'casual',
  npc_18_lance: 'casual',
  npc_19_celine: 'casual',
  npc_20_marlene: 'lady',
  npc_24_watt: 'polite',
  npc_25_rex: 'casual',
  npc_26_monica: 'casual',
  npc_21_noir: 'lady',
  npc_22_niveal: 'lady',
  npc_02_julius: 'stern',
  npc_23_sebastian: 'stern',
};

/** 相手（主人公）の呼び方。台詞（dialogue.json）での使い方に合わせた */
const YOU_JA: Record<string, string> = {
  npc_02_kanzaki: 'あなた',
  npc_03_kurose: 'あなた',
  npc_04_mido: '君',
  npc_05_shiraishi: 'あなた',
  npc_06_kiryu: 'お前',
  npc_07_tachibana: 'あんた',
  npc_08_dojima: '君',
  npc_09_asahina: 'あなた',
  npc_10_kujo: 'お前',
  npc_11_kisaragi: 'あなた',
  npc_12_kuze: '君',
  npc_15_helena: 'あなた',
  npc_16_yulia: 'あなた',
  npc_17_allen: 'お前',
  npc_18_lance: 'キミ',
  npc_19_celine: 'あなた',
  npc_20_marlene: 'あなた',
  npc_24_watt: 'あなた',
  npc_25_rex: 'お前',
  npc_26_monica: 'キミ',
  npc_21_noir: 'あなた',
  npc_22_niveal: 'あなた',
  npc_02_julius: '君',
  npc_23_sebastian: 'お前',
};
/** 今の言語での、相手（主人公）の呼び方 */
export const YOU: Readonly<Record<string, string | undefined>> = new Proxy(YOU_JA, { get: (o, k: string) => (k in o && getLang() !== 'ja' ? t('cin.me') : o[k]) });

/** 一人称（口調の型の行の {I}。12-14 本人：アレン＝俺、ココ＝私。「こっちは」は違和感。セリーヌは 12-09 の決めと録音済みの声に合わせて「わたし」（2026-12-18）） */
const ORE = new Set<string>(['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian']);
// ワット（2026-12-17）＝僕
export const ME = (npc: string): string => (getLang() !== 'ja' ? 'I' : ORE.has(npc) ? '俺' : npc === 'npc_19_celine' ? 'わたし' : npc === 'npc_24_watt' ? '僕' : npc === 'npc_26_monica' ? 'モニカ' : '私');

/** 英語：差し込んだ「You」が文の途中に来た時は小文字にする */
const midYou = (x: string): string => (getLang() === 'en' ? x.replace(/([a-z0-9,;:] )You\b/g, '$1you') : x);

/** 話し手 npc の口調で文言を引く */
export function tn(key: string, npc: string, vars?: Record<string, string | number>): string {
  const all: Record<string, string | number> = { you: YOU[npc] ?? 'あなた', I: ME(npc), ...vars };
  // 相手が主人公の時の「あなた」は、その人の呼び方（お前・キミ など）にする
  const me = getLang() === 'ja' ? String(YOU[npc] ?? t('cin.me')) : t('cin.me');
  for (const k of ['name', 'with', 'x']) if (all[k] === t('cin.me')) all[k] = me;
  // 人ごとの言い回し（npc_lines.json、lineCtx.ts）があればそれを。無ければ口調の型か元の文
  { const p = personaLine(key, npc, all, me); if (p !== null) return midYou(p); }
  // 相手の性別などで分けた鍵（`tb.key.doubt#subjM`）に専用の文が無い時は、分ける前の鍵へ戻す。戻さないと鍵の文字がそのまま画面に出る
  const cut = key.indexOf('#');
  if (cut > 0 && !hasKey(key)) return tn(key.slice(0, cut), npc, vars);
  // 口調の型の文でも {nameS}（相手の名前＋さん。主人公なら「あなた」のまま）を使えるように
  const name = all.name === undefined ? undefined : String(all.name);
  const line = tStyled(key, SPEECH_STYLE[npc], { ...all, nameS: name === undefined ? '' : getLang() !== 'ja' ? name : callS(npc, name, me) });
  return getLang() === 'ja' ? fixCalls(npc, line) : midYou(line);
}

/**
 * 会話の入口（あいさつ）の顔。笑顔の絵が目を閉じて口を大きく開けた大笑いの人（ココ・ダニー）は、話しかけた最初からそれだと不自然なので
 * ふつうの顔にする（2026-12-05 本人の実機指摘）。ほかの人の笑顔は控えめなので、そのまま笑顔
 */
const LAUGH_SMILE = new Set<string>(['npc_03_kurose', 'npc_07_tachibana']);
export const greetFace = (npc: string): string => (LAUGH_SMILE.has(npc) ? 'normal' : 'smile');
