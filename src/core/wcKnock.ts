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
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { genderOf } from '../world/access';
import { ROOMS } from '../world/maps';
import { closedIn, cubicleUse } from '../world/toilet';
import { FRIEND, addFriend, distTier, friendOf } from './friendship';
import { addInfo, adjustRel, aliveNpcs, learn, rel, shortName, markTell } from './state';
import { ROMANCE } from './washEvents';
import type { GameState } from './types';

export type DoorPick = 'sorry' | 'excuse' | 'joke';
export type KnockPick = 'sorry' | 'talk' | 'joke';
type KnockSet = Record<'open' | 'open_s' | KnockPick, string>;
export type ToiletKind = 'worry' | 'secret';
export type WorryPick = 'ask' | 'pretend' | 'stay';
export type SecretPick = 'ask' | 'ally' | 'drop';
export type ToiletPick = WorryPick | SecretPick;
type ToiletSet = { hear: string; open: string } & Record<string, string>;
interface Person {
  door_t: string; door_s: string; re: Record<DoorPick, string>; knock0?: KnockSet; knock1: KnockSet; knock2: KnockSet;
  shower?: { knock0?: Record<KnockPick, string>; knock1: Record<KnockPick, string>; knock2: Record<KnockPick, string> };
  toilet?: { kind: ToiletKind; k0?: Partial<ToiletSet>; k1: ToiletSet; k2: ToiletSet };
}
export const KNOCK = data as unknown as { ui: Record<string, string>; people: Record<string, Person>; fresh: { ui: Record<string, string>; people: Record<string, Partial<Record<'knock0' | 'knock1' | 'knock2', Partial<KnockSet>>> & { toilet?: Partial<Record<'k0' | 'k1' | 'k2', Partial<ToiletSet>>> }> } };
/**
 * 前に鉢合わせ・扉ごしの声が無いままノックした時（prior=false）は、「さっき」に触れない言い方に差し替える（data/wc_knock.json の fresh。2026-12-06）。
 * ノックは扉の前の行動ボタンから始まるので、入っていきなり叩くこともある
 */
export const knockUi = (prior: boolean): Record<string, string> => (prior ? KNOCK.ui : { ...KNOCK.ui, ...KNOCK.fresh.ui });
/** その日その部屋で、その人ともう何かあったか（鉢合わせ・扉ごしの声） */
export const priorMeet = (s: GameState, room: string, n: NpcId): boolean => !!s.flags[`wcDoor:${dk(s, room, n)}`];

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
/**
 * 異性用の部屋で、主人公がノックできる個室の中の人（2026-12-06 本人：扉の前に立つと行動ボタンが「ノック」、押すと個室の出来事）。
 * ノックの台詞のある人が閉めて使用中で、その日その部屋でまだノックしていない時だけ
 */
export function knockWhoAt(s: GameState, room: string, cubicle: string): NpcId | null {
  const def = ROOMS[room];
  if (!def?.gender || def.gender === genderOf(s, 'hero') || s.actors.hero.pos.room !== room) return null;
  const n = cubicleUse(s, room, cubicle)?.who;
  if (!n || n === 'hero' || !(n in NPC_BY_ID) || !closedIn(s, n) || NPC_BY_ID[n as NpcId].gender !== def.gender) return null;
  return hasKnockLines(n as NpcId) && !s.flags[`wcKnocked:${dk(s, room, n as NpcId)}`] ? (n as NpcId) : null;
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

/**
 * ノックの台詞は距離感の段で分ける（2026-12-06）：他人（友好度 20 未満）＝knock0、顔見知り＝knock1、打ち解けた段から＝knock2。
 * 前は「その人に初めてか 2 回目からか」だった（初対面に近い DAY1 でも 2 回目なら親しい台詞が出た）。
 */
const knockKey = (s: GameState, n: NpcId): 'knock0' | 'knock1' | 'knock2' => {
  const d = distTier(s, n);
  return d === 0 && KNOCK.people[n]?.knock0 ? 'knock0' : d >= 2 ? 'knock2' : 'knock1';
};
export function knockLines(s: GameState, n: NpcId, shower = false, prior = true): KnockSet {
  const P = KNOCK.people[n];
  const k = knockKey(s, n);
  const base = prior ? P[k] : { ...P[k], ...KNOCK.fresh.people[n]?.[k] };
  // シャワーの返事は別（色恋の度合いに合わせて少し艶っぽく。2026-12-05 本人）
  const sh = P.shower?.[k];
  return (shower && sh ? { ...base, ...sh } : base) as KnockSet;
}
/** ロザリーのシャワーの軽口：「開けてみなさい♡」と返され、主人公は度胸がなく自動で出ていく（2026-12-05 本人） */
export const dareOut = (s: GameState, n: NpcId, shower: boolean, pick: KnockPick): boolean => shower && pick === 'joke' && n === 'npc_11_kisaragi' && knockKey(s, n) !== 'knock0';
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

// ---------------- トイレのノック（2026-12-05 本人「人によって分ける」） ----------------
// worry＝繊細な人：泣き声や具合の悪さが聞こえて、心配してノックする。本音（落ちる怖さ）を聞いて関係が深まる。
// secret＝芯の強い人：人目のない扉一枚の場所で、内密の話をしにノックする。警戒・信用している相手を聞くと手帳の情報に残る（翌日から使える）。

export const toiletKind = (n: NpcId): ToiletKind | null => KNOCK.people[n]?.toilet?.kind ?? null;
/** 内密の話で「誰なら信用できる？」を聞く段か（打ち解けた段から。それより前は「誰を警戒している？」） */
export const trustAsk = (s: GameState, n: NpcId): boolean => distTier(s, n) >= 2;
/** トイレのノックの台詞：他人＝k0（聞こえる音は k1 のまま）、顔見知り＝k1、打ち解けた段から＝k2（2026-12-06） */
export function toiletLines(s: GameState, n: NpcId, prior = true): ToiletSet | null {
  const T = KNOCK.people[n]?.toilet;
  if (!T) return null;
  const F = prior ? undefined : KNOCK.fresh.people[n]?.toilet;
  const d = distTier(s, n);
  if (d === 0 && T.k0) return { ...T.k1, ...F?.k1, ...T.k0, ...F?.k0 } as ToiletSet;
  return (d >= 2 ? { ...T.k2, ...F?.k2 } : { ...T.k1, ...F?.k1 }) as ToiletSet;
}
/** 内密の話で名前が出る相手：初めて＝いちばん警戒している人、2 回目から＝いちばん信用している人（主人公は除く。今の関係そのまま） */
export function secretTarget(s: GameState, n: NpcId, second: boolean): NpcId | null {
  const pool = aliveNpcs(s).filter((x) => x !== n);
  if (!pool.length) return null;
  const key = second ? 'trust' : 'threat';
  return [...pool].sort((x, y) => rel(s, n, y)[key] - rel(s, n, x)[key] || x.localeCompare(y))[0];
}
/** 内密の話に乗ってくれる度合い（ヘレナは厳しめ） */
const opens = (s: GameState, n: NpcId, ally: boolean): boolean => {
  const f = friendOf(s, n);
  // 他人の段（20 未満）は誰も話さない。聞くのは顔見知りから、組むのは打ち解けた段から（2026-12-06 の距離感）
  if (distTier(s, n) === 0) return false;
  const need = (ally ? FRIEND.tier.open : FRIEND.tier.known) + (n === 'npc_15_helena' ? 15 : 0) - (ROMANCE[n] ?? 0) * 3;
  return f >= need;
};
export interface ToiletResult { d: number; key: string; t?: NpcId; noted?: boolean }
/** トイレのノックへの答え。返す key は台詞の名前（askNo・allyNo を含む） */
export function resolveToilet(s: GameState, room: string, n: NpcId, pick: ToiletPick): ToiletResult {
  s.flags[`wcKnocked:${dk(s, room, n)}`] = 1;
  const second = trustAsk(s, n);
  s.flags[`knockN:${n}`] = knockCount(s, n) + 1;
  const fk = `wcKnock:${dk(s, room, n)}`;
  if (toiletKind(n) === 'worry') {
    const d = pick === 'pretend' ? 2 : 3 + (second ? 1 : 0);
    if (pick !== 'pretend') adjustRel(s, n, 'hero', { trust: 2 });
    return { d: addFriend(s, 'hero', n, d, fk), key: pick };
  }
  if (pick === 'drop') return { d: 0, key: 'drop' };
  if (pick === 'ally') {
    if (!opens(s, n, true)) return { d: addFriend(s, 'hero', n, 0, fk), key: 'allyNo' };
    adjustRel(s, n, 'hero', { trust: 3 });
    s.flags[`knockPact:${n}`] = s.day;
    return { d: addFriend(s, 'hero', n, 3, fk), key: 'ally' };
  }
  const t = secretTarget(s, n, second);
  if (!t || !opens(s, n, false)) return { d: 0, key: 'askNo' };
  const U = KNOCK.ui;
  const text = (second ? U.s_info2 : U.s_info).replace('{a}', shortName(s, n)).replace('{t}', shortName(s, t));
  const info = addInfo(s, { kind: 'profile', text, truth: true, about: [n, t], source: n, value: 2, tags: ['wash', 'knock', second ? 'trust' : 'rival'] });
  learn(s, 'hero', info.id, n, 1);
  markTell(s, n, 'hero', info.id, { secret: true });
  return { d: addFriend(s, 'hero', n, n === 'npc_15_helena' ? 0 : 1, fk), key: 'ask', t, noted: true };
}
