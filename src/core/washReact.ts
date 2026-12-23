/**
 * 異性用のトイレ・シャワーの、まわりの人の反応（2026-12-23 本人の依頼と了承）。
 * - 前室のツッコミ（gate）：「それでも入る」を選ぶと、前室にいる人が頭の上の吹き出しで一言（最大 2 人が順に）。戻ってきた時も一言。
 *   同じ日の 2 回目からは言い方が変わる。誰もいなければ何も起きない。友好度は動かない。
 * - 中で鉢合わせた時に反応するのは 1 人だけ（reactorOf）：恋人（近い方）→ いちばん近い人。言い方と下がり方は、その人の友好度で変わる。
 * - その日もう見られている部屋に入り直した時は、近い人の一言だけで前室へ戻される（backLine）。
 * - 個室の前をふさがれた時の、中からの声（blockLine）。順番と動きは world/toilet.ts。
 * 台詞は data/wash_react.json（声なし）。ほかの部品に依存しないように、画面も部屋の情報もここでは見ない。
 */
import { noteAfter } from './afterline';
import data from '../data/wash_react.json';
import type { CharId, NpcId } from '../data/characters';
import { distTier } from './friendship';
import { partnersOf } from './dating';
import { loverOf } from './lover';
import type { GameState } from './types';

export type Said = [text: string, expr: string];
type Six = Record<'t' | 's' | 'again' | 'sorry' | 'excuse' | 'joke', Said>;
type GateKey = 't' | 's' | 'again' | 'out' | 'outAgain' | 'safe' | 'deny';
interface Inside {
  lo: Six; hi: Six;
  back: Record<'lo' | 'hi' | 'more', Said>;
  later: Record<'lo' | 'hi', Said>;
  lover?: Six & Record<'back' | 'alone_t' | 'alone_s' | 'later', Said>;
}
interface Person { gate: Record<GateKey, string> & { love?: string; loveOut?: string }; block: { ask: string; pass: string } }
export const REACT = data as unknown as { ui: Record<string, string>; people: Record<string, Person>; inside: Record<string, Inside> };

const isShower = (room: string): boolean => /shower/.test(room);
const num = (s: GameState, k: string): number => Number(s.flags[k] ?? 0);

/** 主人公の恋人・付き合っている人か */
export const heroPartner = (s: GameState, n: CharId): boolean => loverOf(s) === n || partnersOf(s, 'hero').includes(n);

/** 恋人が先、あとは主人公に近い順 */
function partnerThenNear(s: GameState, ids: NpcId[]): NpcId[] {
  const h = s.actors.hero.pos;
  const d = (n: NpcId) => Math.abs(s.actors[n].pos.x - h.x) + Math.abs(s.actors[n].pos.y - h.y);
  return [...ids].sort((a, b) => Number(heroPartner(s, b)) - Number(heroPartner(s, a)) || d(a) - d(b) || a.localeCompare(b));
}

// ---------------- 前室のツッコミ ----------------

/** 前室で一言言う人（最大 max 人）：恋人が先、あとは主人公に近い順 */
export function gateSpeakers(s: GameState, here: NpcId[], max = 2): NpcId[] {
  return partnerThenNear(s, here.filter((n) => REACT.people[n])).slice(0, max);
}
/** 入ろうとした時の一言（その人がその日に見るのが 2 回目からは again）。呼ぶと 1 回と数える */
export function gateLine(s: GameState, n: NpcId, room: string): string {
  const k = `wrGate:${s.day}:${n}`;
  const c = num(s, k);
  s.flags[k] = c + 1;
  const G = REACT.people[n].gate;
  if (c) return G.again;
  return heroPartner(s, n) && G.love ? G.love : isShower(room) ? G.s : G.t;
}
/** 戻ってきた時の一言。kicked は中で見つかって追い出された時 */
export function gateOutLine(s: GameState, n: NpcId, kicked: boolean): string {
  const G = REACT.people[n].gate;
  if (!kicked) return G.safe;
  const k = `wrOut:${s.day}:${n}`;
  const c = num(s, k);
  s.flags[k] = c + 1;
  if (c) return G.outAgain;
  return heroPartner(s, n) && G.loveOut ? G.loveOut : G.out;
}
/** 女性の主人公が男性用に入ろうとして断られた時：前室の人の一言（1 人 1 日 1 回） */
export function denyLine(s: GameState, here: NpcId[]): { npc: NpcId; text: string } | null {
  const n = gateSpeakers(s, here, 99).find((x) => !s.flags[`wrDeny:${s.day}:${x}`]);
  if (!n) return null;
  s.flags[`wrDeny:${s.day}:${n}`] = 1;
  return { npc: n, text: REACT.people[n].gate.deny };
}

// ---------------- 中で鉢合わせた時 ----------------

export type ReactTier = 'lo' | 'mid' | 'hi' | 'lover';
/** 反応の段：恋人／友好度 20 未満＝本気で怒る／50 以上＝やわらぐ／間は data/life.json の mishap */
export function reactTier(s: GameState, n: NpcId): ReactTier {
  if (heroPartner(s, n) && REACT.inside[n]?.lover) return 'lover';
  const d = distTier(s, n);
  return d === 0 ? 'lo' : d >= 2 ? 'hi' : 'mid';
}
/** 下がり方の倍率（恋人は下がらない。言い訳した時だけ 1 下がる。core/life.ts の mishapAnswer） */
export const TIER_RATE: Record<ReactTier, number> = { lo: 1.5, mid: 1, hi: 0.5, lover: 0 };

/** 反応する 1 人：主人公の恋人（離れていても。2 人以上いれば近い方）→ いちばん近い人 */
export function reactorOf(s: GameState, cands: NpcId[]): NpcId | null {
  return partnerThenNear(s, cands)[0] ?? null;
}

/** 鉢合わせの最初の一言（mid は null＝life.json の文のまま）。scene は t1・t2・s1・s2 */
export function insideOpen(n: NpcId, tier: ReactTier, scene: string): Said | null {
  if (tier === 'mid') return null;
  const S = REACT.inside[n]?.[tier] as Six | undefined;
  if (!S) return null;
  return scene.endsWith('2') ? S.again : scene.startsWith('s') ? S.s : S.t;
}
/** 3 択への返事（mid は null） */
export function insideReply(n: NpcId, tier: ReactTier, pick: 'sorry' | 'excuse' | 'joke'): Said | null {
  return tier === 'mid' ? null : (REACT.inside[n]?.[tier] as Six | undefined)?.[pick] ?? null;
}
/** 恋人しかいなかった時の一言（怒らずに外で待たせる） */
export const aloneLine = (n: NpcId, room: string): Said | null => REACT.inside[n]?.lover?.[isShower(room) ? 'alone_s' : 'alone_t'] ?? null;

/**
 * その日もう見られた人の前へ入り直した：一言だけで前室へ戻す。
 * times はその日の入り直しの回数（1 回目＝その日 2 度目の入室だけ友好度が少し下がる）
 */
export function backLine(s: GameState, n: NpcId): { said: Said; times: number } {
  const k = `wrBack:${s.day}`;
  const times = num(s, k) + 1;
  s.flags[k] = times;
  const I = REACT.inside[n];
  const tier = reactTier(s, n);
  const said = times >= 3 ? I.back.more : tier === 'lover' ? I.lover!.back : tier === 'hi' ? I.back.hi : I.back.lo;
  // 友好度 20〜49 は、怒った言い方のまま
  return { said, times };
}

// ---------------- 後で話しかけた時の最初の一言 ----------------

export const noteLater = (s: GameState, n: NpcId): void => { if (REACT.inside[n]) s.flags[`wrLater:${n}`] = s.day; };
/** 「さっきのこと」に触れるか（その日のうちに、別の所で話しかけた時の最初の 1 回） */
export const laterDue = (s: GameState, n: NpcId): boolean => s.flags[`wrLater:${n}`] === s.day && !!REACT.inside[n];
/** 扉ごしに謝って済んだ：後で蒸し返さない */
export const forgetLater = (s: GameState, n: NpcId): void => { delete s.flags[`wrLater:${n}`]; };
export function laterLine(s: GameState, n: NpcId): Said {
  forgetLater(s, n);
  const I = REACT.inside[n];
  const tier = reactTier(s, n);
  return tier === 'lover' ? I.lover!.later : tier === 'hi' ? I.later.hi : I.later.lo;
}
/**
 * 「出来事の後の最初の一言」（core/afterline.ts）として渡す：次の会話が、あいさつの代わりにこの一言で始まる。
 * 鉢合わせの共通の一言（core/afterEvents.ts の mishap）とは入れ替えるので、同じ話を2度しない。face は部屋着の時の顔の寄せ方
 */
export function queueLater(s: GameState, n: NpcId, face: (e: string) => string = (e) => e): void {
  const [text, expr] = laterLine(s, n);
  noteAfter(s, n, { id: `mishap:${s.day}`, tone: 'light', lines: [[text, face(expr)]] });
}

// ---------------- 個室の前をふさがれた時 ----------------

export const blockLine = (n: CharId, k: 'ask' | 'pass'): string => REACT.people[n]?.block[k] ?? '';
