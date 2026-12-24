/**
 * 一言集（data/hitokoto.json）のどの段・どの時間帯の言い方を使うか（2026-12-11）。
 * 段：l＝恋人（恋人・表の付き合い）、c＝仲良し（closegreet と同じ境目）、w＝警戒（talk.ts のあいさつと同じ境目）、n＝ふつう。
 * 返すのは鍵の頭の優先順（上の段の言い方が録っていなければ、一つ下の段に落とす）。
 */
import { clockMinutes } from '../core/clock';
import { isClose } from '../core/friendship';
import { isLover } from '../core/lover';
import { isDating } from '../core/dating';
import { rel } from '../core/state';
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';

export type HkTier = 'l' | 'c' | 'n' | 'w';

export function hkTier(s: GameState, npc: CharId): HkTier {
  // この大会に出ていない人（番組・回想などで話す人）には関係の値が無い
  if (!s.actors[npc]) return 'n';
  if (isLover(s, npc) || isDating(s, 'hero', npc)) return 'l';
  if (isClose(s, npc)) return 'c';
  const r = rel(s, npc, 'hero');
  if (r && (r.wary > 60 || r.hostility > 40)) return 'w';
  return 'n';
}

const down = (t: HkTier): HkTier[] => (t === 'l' ? ['l', 'c', 'n'] : t === 'c' ? ['c', 'n'] : t === 'w' ? ['w', 'n'] : ['n']);

/** 時間帯（あいさつ用）：〜10時 朝、〜18時 昼、〜22時 夜、それ以降 寝る前 */
export function hkTime(s: GameState): 'morning' | 'day' | 'night' | 'sleep' {
  const m = clockMinutes(s);
  return m < 600 ? 'morning' : m < 1080 ? 'day' : m < 1320 ? 'night' : 'sleep';
}

/** あいさつ（会話を開いた時） */
export const hkGreet = (s: GameState, npc: CharId): string[] => hkGreetKeys(hkTier(s, npc), hkTime(s));

/** 段と時間帯から、あいさつの鍵の頭の優先順（寝る前は夜の言い方にも落とす）。点検のテストからも使う */
export function hkGreetKeys(t: HkTier, time: 'morning' | 'day' | 'night' | 'sleep'): string[] {
  if (t === 'w') return ['greet_wary'];
  const times = time === 'sleep' ? ['sleep', 'night'] : [time];
  return down(t).flatMap((x) => times.map((tm) => `greet_${tm}_${x}`));
}

/** こちらから話しかけた時の第一声（2 回目以降）・向こうからの呼びかけ・出来事の言い出し・別れ際 */
export const hkSlot = (s: GameState, npc: CharId, slot: HkSlot): string[] => hkSlotKeys(hkTier(s, npc), slot);
export type HkSlot = 'open' | 'call' | 'start' | 'bye';
export const hkSlotKeys = (t: HkTier, slot: HkSlot): string[] => down(t).filter((x) => slot === 'open' || x !== 'w').map((x) => `${slot}_${x}`);

/** 気持ちの声（表情ごと）。表情に無い物は「ふつう」 */
const EMO = new Set(['normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk']);
export const hkEmo = (expr: string | undefined): string[] => [`emo_${expr && EMO.has(expr) ? expr : 'normal'}`];
