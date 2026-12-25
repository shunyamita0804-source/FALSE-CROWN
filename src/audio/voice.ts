/**
 * 汎用ボイス（データ駆動）。全文の読み上げではなく、会話の内容や感情が一致する時だけ、短い音声を 1 つ鳴らす。
 * 対応表は data/voice.json。音源が置かれていないキャラクター、対応する分類が無い台詞は無音。
 * 同じ音声の連続は間引き、次の会話や画面の切り替えで止める。音量は設定の「ボイス」に従う。
 */
import { availableAssets } from '../assets/registry';
import table from '../data/voice.json';
import lineTable from '../data/voice_lines.json';
import hitokotoTable from '../data/hitokoto.json';
import hkPicks from '../data/hk_picks.json';
import { isFullVoice } from './voiceScope';
import { isTagHk } from './hkTag';
import { applyPicks, fitHitokoto, type HkAsk, type HkClip } from './hkFit';

export { isTagHk };
import { saysCurrentName } from '../data/characters';
import { hasHeroAlt, jaAlt } from '../npc/heroAlt';
import { getLang, jaOf } from '../i18n/i18n';
import { Sound } from './audio';
import type { ExtraVoice, VoiceCategory } from './voicemap';

export { categoryForLine, type ExtraVoice, type VoiceCategory } from './voicemap';

/** spokenName：音声の中で名乗っている名前（自己紹介など）。いまの表示名と違えば、改名後の古い音声なので鳴らさない */
interface Clip { file: string; text: string; gain: number; spokenName?: string }
interface CharVoice { dir: string; clips: Partial<Record<VoiceCategory, Clip>>; extra?: Partial<Record<ExtraVoice, Clip>> }

const CHARS = (table as unknown as { characters: Record<string, CharVoice> }).characters;
const files = new Set(availableAssets());
const BASE = import.meta.env.BASE_URL;

/** 同じキャラクターの同じ音声を続けて鳴らさない間隔（ミリ秒） */
const REPEAT_GAP = 9000;
/** どの音声でも、直前の音声からこれだけ空ける */
const MIN_GAP = 700;
const last = new Map<string, number>();
let lastAny = -1e9;

/** そのキャラクターのその分類の音源（置かれていなければ null） */
export function voiceClip(charId: string, cat: VoiceCategory | ExtraVoice): { url: string; gain: number; text: string } | null {
  const c = CHARS[charId];
  const clip = c?.clips[cat as VoiceCategory] ?? c?.extra?.[cat as ExtraVoice];
  if (!c || !clip) return null;
  if (clip.spokenName && !saysCurrentName(charId, clip.spokenName)) return null;
  // いまの主人公には別の言い方を出す文（男の主人公へのランスの「今日もかわいいじゃん」など）の声は鳴らさない（npc/heroAlt.ts）
  if (hasHeroAlt(clip.text)) return null;
  const path = `${c.dir}/${clip.file}`;
  if (!files.has(path)) return null;
  return { url: `${BASE}assets/${path}`, gain: clip.gain, text: clip.text };
}

export const hasVoice = (charId: string) => !!CHARS[charId] && Object.keys(CHARS[charId].clips).some((k) => voiceClip(charId, k as VoiceCategory));

/**
 * 間引きを越えて必ず鳴らすか。会話を開いた時の最初の一言（あいさつ・呼びかけ）は、続けて話しかけても毎回鳴らす
 *（2026-12-10 本人「マイクに続けて話しかけると、同じ字幕なのに声が出ない。最初の一言・あいさつは必ず出して」）。
 * 前の声は Sound.voice が止めてから鳴らすので、声どうしが重なることはない
 */
export interface PlayOpts {
  force?: boolean;
  /** 会話の入口と出口（あいさつ・呼びかけ・別れ際）：フルボイスの範囲（voiceScope）に関係なく、録音があれば鳴らす */
  any?: boolean;
}
const blocked = (k: string, now: number, o: PlayOpts) => !o.force && (now - (last.get(k) ?? -1e9) < REPEAT_GAP || now - lastAny < MIN_GAP);

/** 分類を指定して鳴らす。鳴らしたら true。一言集に同じ意味の声が録ってあれば、そちらから選ぶ（同じ言葉の連発を避ける） */
export function playVoice(charId: string, cat: VoiceCategory | ExtraVoice | null, now = performance.now(), o: PlayOpts = {}): boolean {
  if (!cat) return false;
  const hk = HK_OF_CAT[cat];
  if (hk && playHitokoto(charId, [hk], undefined, now, o)) return true;
  const clip = voiceClip(charId, cat);
  if (!clip) {
    // 勝ち・負け・裏切りの声を録っていない人（12-17 ワット・レックス・モニカ）は、一言集の同じ気持ちの声で鳴らす
    const fb = HK_FALLBACK[cat];
    return !!fb && !!playHitokoto(charId, fb, undefined, now, o);
  }
  const k = `${charId}:${cat}`;
  if (blocked(k, now, o)) return false;
  last.set(k, now);
  lastAny = now;
  nowLine = { url: clip.url, gain: clip.gain, src: clip.text };
  Sound.voice(clip.url, clip.gain);
  return true;
}

export const stopVoice = () => Sound.stopVoice();

/** 検証用：間引きの記録を消す */
export function resetVoiceHistory(): void {
  last.clear();
  lastAny = -1e9;
}

// ---------------- 台詞ごとの声（イベント・自己紹介の反応） ----------------

interface LineClip { file: string; gain: number }
interface CharLines { dir: string; lines?: Record<string, LineClip>; expr?: Record<string, LineClip>; hitokoto?: Record<string, LineClip> }
const LINE_CHARS = (lineTable as unknown as { characters: Record<string, CharLines> }).characters;

/** 表示した文 → 元の文（日本語、差し込み前）。台詞の声を、訳や名前の差し込みの後でも引けるように */
const sources = new Map<string, string>();
export function noteSource(shown: string, src: string): void {
  if (sources.size > 400) sources.clear();
  sources.set(shown, src);
}
export const sourceOf = (shown: string): string | undefined => sources.get(shown);
const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
/** 画面の台詞の、日本語の原文。声は日本語のままなので、英語の時も原文で声を選ぶ。英語で原文が分からない時は null */
export function voiceSource(shown: string): string | null {
  const src = sources.get(shown) ?? shown;
  if (getLang() === 'ja' || JP.test(src)) return src;
  return jaOf(src) ?? jaOf(shown) ?? null;
}

const clipUrl = (c: CharLines, clip: LineClip | undefined) => {
  if (!clip) return null;
  const path = `${c.dir}/${clip.file}`;
  return files.has(path) ? { url: `${BASE}assets/${path}`, gain: clip.gain } : null;
};

/**
 * その人のその台詞（元の文）の声。無ければ null。
 * フルボイスの場面（audio/voiceScope.ts）の台詞だけ。小さな出来事の台詞は録音があっても鳴らさず、一言集の声に任せる（2026-12-11 本人）。
 * any＝会話の入口と出口（あいさつ・呼びかけ・別れ際）：範囲に関係なく引く
 */
export function lineClip(charId: string, src: string | undefined, any = false): { url: string; gain: number } | null {
  const c = LINE_CHARS[charId];
  if (!c || !src || !c.lines) return null;
  // いまの主人公には別の言い方に差し替えた文：元の文の声は鳴らさず、差し替えた文の声を録ってあればそれを鳴らす（npc/heroAlt.ts）。
  // 範囲は元の文で決める（差し替えた文は voiceScope の表に載らないため。12-17 個室の夜のランス・セリーヌ）
  if (hasHeroAlt(src)) {
    const alt = c.lines[jaAlt(src)];
    return alt && (any || isFullVoice(src)) ? clipUrl(c, alt) : null;
  }
  const hit = c.lines[src];
  if (hit) return any || isFullVoice(src) ? clipUrl(c, hit) : null;
  // 名前や品物が差し込まれた後の文でも引けるように、差し込み口のある台詞は型で照らす
  for (const [re, clip, key] of templates(charId, c)) if (re.test(src)) return any || isFullVoice(key) ? clipUrl(c, clip) : null;
  return null;
}

const tplCache = new Map<string, [RegExp, LineClip, string][]>();
function templates(charId: string, c: CharLines): [RegExp, LineClip, string][] {
  let t = tplCache.get(charId);
  if (!t) {
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = Object.entries(c.lines ?? {}).filter(([k]) => k.includes('{')).map(([k, clip]) => [new RegExp(`^${k.split(/\{[^}]*\}/).map(esc).join('.*?')}$`), clip, k] as [RegExp, LineClip, string]);
    tplCache.set(charId, t);
  }
  return t;
}

/** 台詞ごとの声を、その文で鳴らす（会話のあいさつなど）。鳴らしたら true。同じ文は続けない */
export function playLineVoice(charId: string, src: string | undefined, now = performance.now(), o: PlayOpts = {}): boolean {
  const clip = lineClip(charId, src, o.any);
  if (!clip) return false;
  const k = `${charId}:line:${src}`;
  if (blocked(k, now, o)) return false;
  last.set(k, now);
  lastAny = now;
  nowLine = { ...clip, src: src! };
  Sound.voice(clip.url, clip.gain);
  return true;
}
/** 会話で最後に鳴らした、台詞の全文の声（押して次の文へ進めた時に、その文の声から鳴らすのに使う。ui/voiceParts.ts） */
let nowLine: { url: string; gain: number; src: string } | null = null;
export const speakingLine = () => (nowLine && Sound.lastVoice === nowLine.url ? nowLine : null);

// ---------------- 一言集（2026-12-11） ----------------
// 会話の入口・出口と小さな出来事の台詞の頭に鳴らす、内容に寄らない短い声（data/hitokoto.json）。
// 鍵の頭（例 greet_morning_c・emo_smile）を優先順に渡すと、録ってある中から直前と違う物を 1 つ選ぶ。録音が無ければ鳴らさない。

/** off：録音はあるが使わない行（主人公の服に触れるなど、今の絵に合わない物） */
interface HkEntry { t: string; g?: 'm' | 'f'; off?: boolean }
const HK = (hitokotoTable as unknown as { characters: Record<string, Record<string, HkEntry>> }).characters;

/** voice.json の分類 → 一言集の鍵の頭（同じ意味の短い声） */
const HK_OF_CAT: Partial<Record<VoiceCategory | ExtraVoice, string>> = {
  accept: 'ans_accept', refuse: 'ans_refuse', thanks: 'ans_thanks', understand: 'ans_learn',
  happy: 'ans_glad', disappointed: 'ans_down', surprise: 'emo_surprise', thinking: 'emo_think',
};
/** 汎用の追加ボイスを持っていない時に代わりに使う一言集の鍵の頭（優先順）。順位発表の 1 位・最下位、裏切りに気づいた時 */
const HK_FALLBACK: Partial<Record<VoiceCategory | ExtraVoice, string[]>> = {
  victory: ['crowd_cheer', 'ans_glad'], defeat: ['ans_down', 'emo_sad'], betrayal: ['emo_anger'],
};
const lastHk = new Map<string, string>();
/** 一言集の音源は audio/voice/<人>/hitokoto/<鍵>.mp3（voice_lines.json の hitokoto の file は audio/voice/<人>/ からの道のり） */
const hkUrl = (charId: string, clip: LineClip | undefined): { url: string; gain: number } | null => {
  if (!clip) return null;
  const path = `audio/voice/${charId}/${clip.file}`;
  return files.has(path) ? { url: `${BASE}assets/${path}`, gain: clip.gain } : null;
};
/** 主人公の性別（ランス・セリーヌの出し分け）。会話と台詞の場面を開く時に入れる。分からない間は出し分けの無い行だけ */
let heroGender: 'm' | 'f' | undefined;
export const setVoiceHero = (g: 'm' | 'f' | undefined): void => { heroGender = g; };
const hkRe = new Map<string, RegExp>();
/** 今の場面に合う言い方か（「今日もいい試合だったな」を初日や競技の前に言わない。npc/hkTimely.ts）。会話を開く時に入れ、閉じたら外す */
let timely: ((text: string) => boolean) | null = null;
export const setVoiceTimely = (fn: ((text: string) => boolean) | null): void => { timely = fn; };


/** 録ってある一言の候補（鍵の頭ごと。主人公の性別で出し分ける行は gender で絞る） */
export function hitokotoCandidates(charId: string, prefix: string, gender?: 'm' | 'f', recorded = true, tagOnly = false): { code: string; text: string }[] {
  const all = HK[charId];
  if (!all) return [];
  let re = hkRe.get(prefix);
  if (!re) { re = new RegExp(`^${prefix}\\d*$`); hkRe.set(prefix, re); }
  const c = LINE_CHARS[charId];
  return Object.entries(all)
    .filter(([k, e]) => re!.test(k) && !e.off && (!e.g || e.g === (gender ?? heroGender)) && (!tagOnly || isTagHk(e.t)) && (!timely || timely(e.t)) && (!recorded || !!hkUrl(charId, c?.hitokoto?.[k])))
    .map(([k, e]) => ({ code: k, text: e.t }));
}

/** 鍵の頭を優先順に見て、録ってある一言を 1 つ選ぶ（直前と同じ物は避ける）。無ければ null */
export function pickHitokoto(charId: string, prefixes: string[], gender?: 'm' | 'f', rand: () => number = Math.random, tagOnly = false): { code: string; text: string; url: string; gain: number } | null {
  const c = LINE_CHARS[charId];
  if (!c?.hitokoto) return null;
  for (const pre of prefixes) {
    const cands = hitokotoCandidates(charId, pre, gender, true, tagOnly);
    if (!cands.length) continue;
    const prev = lastHk.get(`${charId}:${pre}`);
    const pool = cands.length > 1 ? cands.filter((x) => x.code !== prev) : cands;
    const pick = pool[Math.floor(rand() * pool.length) % pool.length];
    lastHk.set(`${charId}:${pre}`, pick.code);
    const u = hkUrl(charId, c.hitokoto[pick.code])!;
    return { ...pick, ...u };
  }
  return null;
}

/** 一言を鳴らす。鳴らした一言の文（字幕をそろえる時に使う）を返す。鳴らさなければ null */
export function playHitokoto(charId: string, prefixes: string[], gender?: 'm' | 'f', now = performance.now(), o: PlayOpts & { duck?: boolean; tagOnly?: boolean } = {}): string | null {
  const k = `${charId}:hk:${prefixes[0]}`;
  if (blocked(k, now, o)) return null;
  const p = pickHitokoto(charId, prefixes, gender, Math.random, !!o.tagOnly);
  if (!p) return null;
  last.set(k, now);
  lastAny = now;
  Sound.voice(p.url, p.gain, { duck: !!o.duck });
  return p.text;
}

// ---------------- 台詞の文に合う一言（2026-12-24） ----------------

/** voice.json の汎用の声を、一言集と同じ並びの鍵で候補に混ぜる（同じ人の同じ意味の声） */
const CAT_AS: Partial<Record<VoiceCategory | ExtraVoice, string>> = {
  accept: 'ans_accept', refuse: 'ans_refuse', thanks: 'ans_thanks', understand: 'ans_learn', happy: 'ans_glad', disappointed: 'ans_down',
  surprise: 'emo_surprise', thinking: 'emo_think', callout: 'call_n',
};
/** 段に合わない言い方（恋人だけの言い方・仲良しだけの言い方）を外す */
const tierOk = (code: string, tier: HkAsk['tier']): boolean => (/_l\d*$/.test(code) ? tier === 'l' : /_c\d*$/.test(code) ? tier === 'l' || tier === 'c' : true);
/** その人の、台詞の頭に使える録音済みの声（一言集と汎用の声） */
export function fitClips(charId: string, tier: HkAsk['tier'] = 'n', gender?: 'm' | 'f'): (HkClip & { url: string; gain: number })[] {
  const c = LINE_CHARS[charId];
  const out: (HkClip & { url: string; gain: number })[] = [];
  for (const [code, e] of Object.entries(HK[charId] ?? {})) {
    if (e.off || (timely && !timely(e.t)) || (e.g && e.g !== (gender ?? heroGender)) || !tierOk(code, tier)) continue;
    const u = hkUrl(charId, c?.hitokoto?.[code]);
    if (u) out.push({ code, text: e.t, ...u });
  }
  for (const [cat, pre] of Object.entries(CAT_AS)) {
    const v = voiceClip(charId, cat as VoiceCategory);
    if (v) out.push({ code: `${pre}9${cat}`, text: v.text, url: v.url, gain: v.gain });
  }
  return out;
}

/**
 * 画面の台詞に合う一言だけを選んで、台詞の頭に鳴らす（選び方は audio/hkFit.ts）。鳴らした声の文を返す。合う声が無ければ鳴らさず null。
 * text は差し込み前の元の文（sourceOf）でも、表示した文でもよい
 */
export function playFit(charId: string, ask: HkAsk & { gender?: 'm' | 'f' }, o: PlayOpts = {}, now = performance.now()): string | null {
  if (!o.force && now - lastAny < MIN_GAP) return null;
  const src = voiceSource(ask.text);
  if (src === null) return null;
  ask = { ...ask, text: src };
  const clips = fitClips(charId, ask.tier, ask.gender);
  const fit0 = fitHitokoto(ask, clips);
  const fit = fit0 && applyPicks(charId, ask, fit0, clips, hkPicks.picks);
  if (!fit) return null;
  // 同じ声の連発を避ける（ほかに合う声があれば、そちらへ）
  const age = (code: string) => now - (last.get(`${charId}:fit:${code}`) ?? -1e9);
  const fresh = fit.codes.filter((x) => age(x) >= REPEAT_GAP);
  if (!fresh.length && !o.force) return null;
  const from = fresh.length ? fresh : fit.codes;
  const prev = lastHk.get(`${charId}:fit`);
  const pool = from.length > 1 ? from.filter((x) => x !== prev) : from;
  const code = pool[Math.floor(Math.random() * pool.length) % pool.length];
  const clip = clips.find((x) => x.code === code)!;
  last.set(`${charId}:fit:${code}`, now);
  lastHk.set(`${charId}:fit`, code);
  lastAny = now;
  Sound.voice(clip.url, clip.gain, { duck: true });
  return clip.text;
}
/** 一言集の、その鍵の文（無ければ空） */
export const clipText = (charId: string, code: string): string => HK[charId]?.[code]?.t ?? '';
