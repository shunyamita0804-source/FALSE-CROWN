/**
 * 汎用ボイス（データ駆動）。全文の読み上げではなく、会話の内容や感情が一致する時だけ、短い音声を 1 つ鳴らす。
 * 対応表は data/voice.json。音源が置かれていないキャラクター、対応する分類が無い台詞は無音。
 * 同じ音声の連続は間引き、次の会話や画面の切り替えで止める。音量は設定の「ボイス」に従う。
 */
import { availableAssets } from '../assets/registry';
import table from '../data/voice.json';
import lineTable from '../data/voice_lines.json';
import { saysCurrentName } from '../data/characters';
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
export interface PlayOpts { force?: boolean }
const blocked = (k: string, now: number, o: PlayOpts) => !o.force && (now - (last.get(k) ?? -1e9) < REPEAT_GAP || now - lastAny < MIN_GAP);

/** 分類を指定して鳴らす。鳴らしたら true */
export function playVoice(charId: string, cat: VoiceCategory | ExtraVoice | null, now = performance.now(), o: PlayOpts = {}): boolean {
  if (!cat) return false;
  const clip = voiceClip(charId, cat);
  if (!clip) return false;
  const k = `${charId}:${cat}`;
  if (blocked(k, now, o)) return false;
  last.set(k, now);
  lastAny = now;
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
interface CharLines { dir: string; lines?: Record<string, LineClip>; expr?: Record<string, LineClip> }
const LINE_CHARS = (lineTable as unknown as { characters: Record<string, CharLines> }).characters;

/** 表示した文 → 元の文（日本語、差し込み前）。台詞の声を、訳や名前の差し込みの後でも引けるように */
const sources = new Map<string, string>();
export function noteSource(shown: string, src: string): void {
  if (sources.size > 400) sources.clear();
  sources.set(shown, src);
}
export const sourceOf = (shown: string): string | undefined => sources.get(shown);

const clipUrl = (c: CharLines, clip: LineClip | undefined) => {
  if (!clip) return null;
  const path = `${c.dir}/${clip.file}`;
  return files.has(path) ? { url: `${BASE}assets/${path}`, gain: clip.gain } : null;
};

/** その人のその台詞（元の文）の声。無ければ null */
export function lineClip(charId: string, src: string | undefined): { url: string; gain: number } | null {
  const c = LINE_CHARS[charId];
  if (!c || !src || !c.lines) return null;
  const hit = c.lines[src];
  if (hit) return clipUrl(c, hit);
  // 名前や品物が差し込まれた後の文でも引けるように、差し込み口のある台詞は型で照らす
  for (const [re, clip] of templates(charId, c)) if (re.test(src)) return clipUrl(c, clip);
  return null;
}

const tplCache = new Map<string, [RegExp, LineClip][]>();
function templates(charId: string, c: CharLines): [RegExp, LineClip][] {
  let t = tplCache.get(charId);
  if (!t) {
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = Object.entries(c.lines ?? {}).filter(([k]) => k.includes('{')).map(([k, clip]) => [new RegExp(`^${k.split(/\{[^}]*\}/).map(esc).join('.*?')}$`), clip] as [RegExp, LineClip]);
    tplCache.set(charId, t);
  }
  return t;
}

/** 台詞に声が無い時に、表情に合わせて頭に鳴らす短い声。同じ人の同じ声は続けない */
export function playExprVoice(charId: string, expr: string | undefined, now = performance.now()): boolean {
  const c = LINE_CHARS[charId];
  if (!c) return false;
  const clip = clipUrl(c, c.expr?.[expr ?? 'normal'] ?? c.expr?.normal);
  if (!clip) return false;
  const k = `${charId}:expr:${expr}`;
  if (now - (last.get(k) ?? -1e9) < REPEAT_GAP || now - lastAny < MIN_GAP) return false;
  last.set(k, now);
  lastAny = now;
  Sound.voice(clip.url, clip.gain, { duck: true });
  return true;
}

/** 台詞ごとの声を、その文で鳴らす（会話のあいさつなど）。鳴らしたら true。同じ文は続けない */
export function playLineVoice(charId: string, src: string | undefined, now = performance.now(), o: PlayOpts = {}): boolean {
  const clip = lineClip(charId, src);
  if (!clip) return false;
  const k = `${charId}:line:${src}`;
  if (blocked(k, now, o)) return false;
  last.set(k, now);
  lastAny = now;
  Sound.voice(clip.url, clip.gain);
  return true;
}
