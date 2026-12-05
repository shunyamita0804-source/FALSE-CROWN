/**
 * 異性の前室の続き：個室の扉ごしの声と、ノック（2026-12-05 本人の依頼と了承）。
 * - 1 回目に入った時：相手が前室（男女の内部）にいれば今までの鉢合わせ（core/life.ts の mishap）、個室の中にいれば扉ごしの声だけ。どちらも外に出される。
 *   その後、相手は個室に一定時間こもる（前室で鉢合わせた人は気まずくて個室に逃げ込む。world/toilet.ts の fleeToCubicle・lingerInCubicle）。
 *   戻ってくるまで待たせ続けはしない（ほかの出来事が止まるため。本人）。
 * - 2 回目に入った時：相手がまだ個室の中にいれば、扉をノックできる（実際には開かない）。出てしまっていれば何も起きない。
 * ノックの返事は、その人に初めて（knock1）か 2 回目から（knock2）かで違い、色恋の度合い（core/washEvents.ts の ROMANCE）と友好度で、友好度の動きが変わる。
 * 台詞は data/wc_knock.json（声なし）。
 */
import data from '../data/wc_knock.json';
import type { NpcId } from '../data/characters';
import { addFriend, friendOf } from './friendship';
import { ROMANCE } from './washEvents';
import type { GameState } from './types';

export type DoorPick = 'sorry' | 'excuse' | 'joke';
export type KnockPick = 'sorry' | 'talk' | 'joke';
type KnockSet = Record<'open' | 'open_s' | KnockPick, string>;
interface Person { door_t: string; door_s: string; re: Record<DoorPick, string>; knock1: KnockSet; knock2: KnockSet; shower?: { knock1: Record<KnockPick, string>; knock2: Record<KnockPick, string> } }
export const KNOCK = data as unknown as { ui: Record<string, string>; people: Record<string, Person> };

/** 1 段目の後に、相手が個室にこもる長さ（simTime の ms。前室から戻ってノックできるだけの長さ） */
export const LINGER_MS = 30_000;

const dk = (s: GameState, room: string, n: NpcId) => `${s.day}:${room}:${n}`;
export const hasKnockLines = (n: NpcId): boolean => !!KNOCK.people[n];
/** 扉ごしの声（1 段目）はまだか（その日・その部屋・その人で 1 回） */
export const doorDue = (s: GameState, room: string, n: NpcId): boolean => hasKnockLines(n) && !s.flags[`wcDoor:${dk(s, room, n)}`];
/** 1 段目が済んでいて、まだノックしていない */
export const knockable = (s: GameState, room: string, n: NpcId): boolean => hasKnockLines(n) && !!s.flags[`wcKnockable:${dk(s, room, n)}`] && !s.flags[`wcKnocked:${dk(s, room, n)}`];
export function markStageOne(s: GameState, room: string, n: NpcId): void {
  s.flags[`wcDoor:${dk(s, room, n)}`] = 1;
  s.flags[`wcKnockable:${dk(s, room, n)}`] = 1;
}
export const knockCount = (s: GameState, n: NpcId): number => Number(s.flags[`knockN:${n}`] ?? 0);

/** 扉ごしの声への答え。入ってしまったことには変わりないので、少し下がる（すぐ謝ると小さく） */
export function resolveDoor(s: GameState, room: string, n: NpcId, pick: DoorPick): number {
  markStageOne(s, room, n);
  const r = ROMANCE[n] ?? 0;
  const d = n === 'npc_15_helena' ? (pick === 'sorry' ? -2 : -4)
    : pick === 'sorry' ? -1 : pick === 'excuse' ? -2 : r >= 2 || n === 'npc_09_asahina' ? -1 : -3;
  return addFriend(s, 'hero', n, d, `wcDoor:${dk(s, room, n)}`);
}

/** ノックの台詞（その人に初めてか、2 回目からか） */
export function knockLines(s: GameState, n: NpcId, shower = false): KnockSet {
  const P = KNOCK.people[n];
  const k = knockCount(s, n) >= 1 ? 'knock2' : 'knock1';
  // シャワーの返事は別（色恋の度合いに合わせて少し艶っぽく。2026-12-05 本人）
  return shower && P.shower ? { ...P[k], ...P.shower[k] } : P[k];
}
/** ロザリーのシャワーの軽口：「開けてみなさい♡」と返され、主人公は度胸がなく自動で出ていく（2026-12-05 本人） */
export const dareOut = (n: NpcId, shower: boolean, pick: KnockPick): boolean => shower && pick === 'joke' && n === 'npc_11_kisaragi';
/** ノックへの答え。謝るのはだれにでも効く。話す・軽口は色恋の度合いと友好度しだい。ヘレナは軽口を嫌う */
export function resolveKnock(s: GameState, room: string, n: NpcId, pick: KnockPick): number {
  s.flags[`wcKnocked:${dk(s, room, n)}`] = 1;
  const again = knockCount(s, n) >= 1;
  s.flags[`knockN:${n}`] = knockCount(s, n) + 1;
  const r = ROMANCE[n] ?? 0;
  const f = friendOf(s, n);
  const helena = n === 'npc_15_helena';
  let d: number;
  if (pick === 'sorry') d = helena ? 1 : 2;
  else if (pick === 'talk') d = helena ? -1 : r >= 2 ? 3 : f >= 30 ? 2 : 1;
  else d = helena ? -3 : n === 'npc_09_asahina' ? 2 : r >= 3 ? 3 : r === 2 ? 2 : f >= 30 ? 1 : -1;
  if (again && !helena && d > 0) d += 1;
  return addFriend(s, 'hero', n, d, `wcKnock:${dk(s, room, n)}`);
}
