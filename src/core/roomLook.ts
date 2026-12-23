/**
 * 個室の私物とクローゼットを調べる（2026-12-23 本人の依頼）。
 * - 物ごとに主人公の一言（初めて／2回目から）があり、部屋の主はその場で返す。留守の部屋には入れない（world/access.ts の canEnter）ので、いつも主の前で調べる。
 * - 同じ訪問で 1 つ目は軽く、2 つ目で止められ、3 つ目で話を切り上げて会話へ。友好度が高い人は、物の話をしてくれる。
 * - 人ごとに 1 つは事情の分かる物があり、見ると手帳の情報に残る。
 * 文は data/room_look.json（声なし）。画面の流れは app/roomLook.ts。
 */
import data from '../data/room_look.json';
import { fillNames, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { friendOf } from './friendship';
import { lifeFriend } from './life';
import { addInfo, learn } from './state';
import type { GameState } from './types';

export type LookItem = 'bag' | 'd1' | 'd2' | 'd3' | 'bed' | 'closet';
export const LOOK_ITEMS: readonly LookItem[] = ['bag', 'd1', 'd2', 'd3', 'bed', 'closet'];
export const DESK_ITEMS: readonly LookItem[] = ['d1', 'd2', 'd3'];
interface ItemLines { name: string; a: string; b: string; r: string; w: string }
interface Person { items: Record<LookItem, ItemLines>; say: { stop: string; stopCloset: string; end: string; endWarm: string }; info: { item: LookItem; text: string } }
export const LOOK = data as unknown as { people: Partial<Record<NpcId, Person>> };
export const lookPerson = (npc: NpcId): Person | undefined => LOOK.people[npc];

/** ここから上の友好度なら、怒らずに物の話をしてくれる（仮） */
export const LOOK_WARM = 50;
/** 2 つ目を調べた時・クローゼットを開けた時に下がる友好度（1 回の訪問で合わせて LOOK_DROP_MAX まで。仮） */
export const LOOK_DROP = 1;
export const LOOK_DROP_MAX = 2;

export const lookWarm = (s: GameState, npc: NpcId): boolean => friendOf(s, npc) >= LOOK_WARM;

/** 訪問ごとの数え方：同じ日でも、消灯前と消灯後は別の訪問 */
const visitKey = (s: GameState, npc: NpcId): string => `${s.day}${s.phase === 'curfew' ? 'c' : ''}:${npc}`;
export const lookCount = (s: GameState, npc: NpcId): number => Number(s.flags[`rlN:${visitKey(s, npc)}`] ?? 0);

/** 主人公の一言。見た印を付ける */
export function heroLook(s: GameState, npc: NpcId, item: LookItem): string {
  const x = lookPerson(npc)!.items[item];
  const k = `rl:${npc}:${item}`;
  const again = !!s.flags[k];
  s.flags[k] = 1;
  return again ? x.b : x.a;
}

/** 事情の分かる物を初めて見た：手帳の情報に残す（話題は core/topics.ts がここから拾う）。残したら true */
export function lookLearn(s: GameState, npc: NpcId, item: LookItem): boolean {
  const i = lookPerson(npc)?.info;
  if (!i || i.item !== item) return false;
  const id = `roomLook:${npc}`;
  if (!s.infos[id]) addInfo(s, { id, kind: 'fact', text: fillNames(lineText(i.text)), truth: true, about: [npc], source: 'hero', value: 2, tags: ['secret', 'room'] });
  return learn(s, 'hero', id, 'self', 1);
}

export type LookStep = 'light' | 'stop' | 'end';
export interface LookReply { step: LookStep; warm: boolean; /** 主の台詞。null は、もう聞いた話なので黙って見ている */ text: string | null; expr: string; moved: number }

/** 部屋の主の反応。数を 1 つ進め、友好度を動かす */
export function lookReply(s: GameState, npc: NpcId, item: LookItem): LookReply {
  const p = lookPerson(npc)!;
  const vk = visitKey(s, npc);
  const n = lookCount(s, npc) + 1;
  s.flags[`rlN:${vk}`] = n;
  const warm = lookWarm(s, npc);
  if (n >= 3) return { step: 'end', warm, text: warm ? p.say.endWarm : p.say.end, expr: warm ? 'smile' : 'normal', moved: 0 };
  const step: LookStep = n === 1 ? 'light' : 'stop';
  if (warm) {
    const hk = `rlW:${npc}:${item}`;
    const heard = !!s.flags[hk];
    s.flags[hk] = 1;
    return { step, warm, text: heard ? null : p.items[item].w, expr: 'smile', moved: 0 };
  }
  const text = step === 'light' ? p.items[item].r : item === 'closet' ? p.say.stopCloset : p.say.stop;
  // 止められたのに続けた時と、クローゼットを開けた時だけ下がる
  const dropKey = `rlD:${vk}`;
  const dropped = Number(s.flags[dropKey] ?? 0);
  const want = Math.min(LOOK_DROP_MAX - dropped, (step === 'stop' ? LOOK_DROP : 0) + (item === 'closet' ? LOOK_DROP : 0));
  let moved = 0;
  if (want > 0) {
    moved = lifeFriend(s, npc, -want, `roomLook:${vk}`);
    s.flags[dropKey] = dropped + want;
  }
  return { step, warm, text, expr: step === 'stop' ? 'wary' : item === 'closet' ? 'surprise' : 'normal', moved };
}

// ---------------- 夜の訪問（部屋の中を歩ける時間） ----------------

/** 消灯後に入れてもらった部屋の主。話しかけるか、3 つ目を調べると夜の話が始まる（セーブに残る） */
export function nightGuestOf(s: GameState | null | undefined): NpcId | null {
  if (!s || s.phase !== 'curfew' || typeof s.flags.nightIn !== 'string') return null;
  const [day, npc] = s.flags.nightIn.split(':');
  return Number(day) === s.day && s.actors[npc as NpcId]?.alive ? (npc as NpcId) : null;
}
/** 入れてもらった時に、扉の前で始まった夜の話の id（無ければ空） */
export const nightGuestStory = (s: GameState): string => (nightGuestOf(s) ? String(s.flags.nightIn).split(':').slice(2).join(':') : '');
export const setNightGuest = (s: GameState, npc: NpcId | null, story = ''): void => {
  if (npc) s.flags.nightIn = `${s.day}:${npc}:${story}`;
  else delete s.flags.nightIn;
};
