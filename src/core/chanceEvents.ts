/**
 * 日の範囲の中で、確率で起きる出来事（2026-12-28 本人「たとえばDAY〇〇～〇〇の間で確率で起きるイベントとかもいいかも」）。
 * ここは「どの日に・何が起きるか」を決めるだけ。中身は、組み込みの物は core/chance.ts・app/chance.ts、ほかの場所で作る物（水漏れの夜など）はそれぞれのファイル。
 *
 * 足し方：CHANCE に 1 行足す → 毎コマ `chanceIs(s, id)` が true の間に始める → 主人公が見たら `finishChance(s, id)`。
 *
 * 決まり（仮の決め）：
 * - 1 日に 1 つまで。時間帯（朝・午後・夜）の始めに 1 度だけ引く。起きるかどうかは大会の種で決まり、開き直しても変わらない
 * - 何も起きない大会を作らない：DAY4 の終わりまでに 1 つ、DAY6 までに 2 つ、DAY8 までに 3 つは起きるよう、足りない日は必ず引く
 * - 前の大会までに見ていない物を優先する（端末の図鑑の印 `chance:<id>`）
 * - big の出来事は、夜の大きな出来事の枠（core/nightEvents.ts の takeBig）を取る。もう埋まっている夜は選ばない
 */
import DATA from '../data/chance.json';
import type { NpcId } from '../data/characters';
import { aloneToday, mournOf } from './aftermath';
import { callOf, type LineT } from './callon';
import { clockMinutes } from './clock';
import { friendOf } from './friendship';
import { LIFE, lifeFriend, lifeOf } from './life';
import { leakPossible } from './leakNight';
import { heroWing, wingNpcs } from './lifeScenes';
import { bigTaken, takeBig } from './nightEvents';
import { lateReserved } from './lateNights';
import { Rng } from './rng';
import { rel } from './state';
import type { GameState } from './types';

export type ChanceId = 'bell' | 'dark' | 'lost' | 'letter' | 'lots' | 'search' | 'cold' | 'hat' | 'leak';
export type ChancePhase = 'morning' | 'house' | 'night';
export interface ChanceDef {
  id: ChanceId;
  /** 起きうる日（両端を含む） */
  from: number; to: number;
  phase: ChancePhase;
  wing: 'living' | 'prison' | 'any';
  /** 同じ棟にいる NPC がこの人数より少ないと起きない */
  min: number;
  /** 起きやすさ（ふつうは 1） */
  weight?: number;
  /** 夜の大きな出来事の枠を取る（告白部屋・誕生日会などと重ならない） */
  big?: boolean;
  /** 始められる時刻（分）。過ぎたらその日は流れる */
  at: [number, number];
  /** ほかの条件 */
  when?: (s: GameState) => boolean;
}
const h = (hour: number, min = 0): number => hour * 60 + min;

export const CHANCE: ChanceDef[] = [
  { id: 'lost', from: 2, to: 8, phase: 'morning', wing: 'living', min: 3, at: [h(9), h(10, 20)] },
  { id: 'hat', from: 2, to: 8, phase: 'morning', wing: 'prison', min: 2, weight: 1.5, at: [h(9), h(10, 20)] },
  { id: 'lots', from: 2, to: 6, phase: 'house', wing: 'living', min: 3, at: [h(14, 45), h(16, 20)] },
  { id: 'letter', from: 3, to: 8, phase: 'house', wing: 'any', min: 3, at: [h(14, 45), h(16, 20)] },
  { id: 'bell', from: 3, to: 7, phase: 'night', wing: 'living', min: 3, big: true, at: [h(21, 40), h(22, 50)] },
  { id: 'dark', from: 4, to: 7, phase: 'night', wing: 'living', min: 3, big: true, at: [h(21, 10), h(22, 50)] },
  { id: 'search', from: 2, to: 7, phase: 'night', wing: 'prison', min: 2, big: true, at: [h(20, 40), h(22, 40)] },
  { id: 'cold', from: 3, to: 7, phase: 'night', wing: 'prison', min: 2, big: true, at: [h(21), h(22, 50)] },
  // 水漏れの夜（app/leakNight.ts）：始まるのは消灯の時。ここでは、その夜に起きるかだけを決める（at は枠を取る時間帯で、始まりの判定には使わない）
  { id: 'leak', from: 3, to: 6, phase: 'night', wing: 'living', min: 1, weight: 1.5, big: true, at: [h(23), h(24)], when: (s) => leakPossible(s) },
];
export const chanceDef = (id: ChanceId): ChanceDef => CHANCE.find((x) => x.id === id)!;

/** 調整値（仮の決め） */
export const CHANCE_RATE = {
  /** 時間帯ごとに引く時の、起きる確率 */
  odds: { morning: 0.28, house: 0.28, night: 0.3 } as Record<ChancePhase, number>,
  /** [この日の夜までに, この数は起こす] */
  atLeast: [[4, 1], [6, 2], [8, 3]] as [number, number][],
  /** まだ見ていない出来事の選ばれやすさ（見た物は 1） */
  fresh: 8,
};

export interface ChanceState {
  /** その日に決まった出来事 */
  today?: { day: number; id: ChanceId; done?: boolean; told?: boolean; until?: number };
  /** 持ち主・差出人を聞いて回っている途中（app/chance.ts） */
  ask?: { id: 'lost' | 'letter'; owner: NpcId; tried: NpcId[]; day: number };
  /** 引き終わった時間帯（`日:時間帯`） */
  drawn: string[];
  /** 起きた出来事と日 */
  log: { id: ChanceId; day: number }[];
}
export function chanceOf(s: GameState): ChanceState {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { chance?: ChanceState };
  return (l.chance ??= { drawn: [], log: [] });
}

/** 端末の図鑑で見たか（画面側が入れる。無ければ全部まだ） */
let seenBefore: (id: ChanceId) => boolean = () => false;
export const setChanceSeen = (f: (id: ChanceId) => boolean): void => { seenBefore = f; };

/** 決まった山場の日と重ねない：DAY8 の夜からは「後半の日」の出来事がある */
const QUIET_FROM = 9;
function fits(s: GameState, d: ChanceDef): boolean {
  if (s.day < d.from || s.day > d.to || d.phase !== s.phase || clockMinutes(s) >= d.at[1]) return false;
  if (d.wing !== 'any' && d.wing !== heroWing(s)) return false;
  if (chanceOf(s).log.some((x) => x.id === d.id) || (d.big && bigTaken(s))) return false;
  return chancePeople(s, d.id, 99).length >= d.min && (!d.when || d.when(s));
}
/** この日の残りの時間帯で、数を保証するために必ず起こすか */
function owed(s: GameState, n: number): boolean {
  const need = CHANCE_RATE.atLeast.find(([day]) => s.day <= day);
  // 期限の 1 日前から（棟や人数の都合で、その日に起こせない事があるため）
  return !!need && n < need[1] && s.day >= need[0] - 1;
}

/** その時間帯に起きる出来事（毎コマ呼んでよい。時間帯の始めに 1 度だけ引く） */
export function chanceToday(s: GameState): ChanceState['today'] | undefined {
  const c = chanceOf(s);
  if (c.today && c.today.day !== s.day) c.today = undefined;
  if (c.today) return c.today;
  const phase = s.phase as ChancePhase;
  if (!(phase in CHANCE_RATE.odds) || s.day < 2 || s.day >= QUIET_FROM || !s.actors.hero.alive) return undefined;
  const key = `${s.day}:${phase}`;
  if (c.drawn.includes(key)) return undefined;
  const pool = CHANCE.filter((d) => fits(s, d));
  c.drawn.push(key);
  if (!pool.length) return undefined;
  const rng = Rng.derive(s.seed, `chance:${key}`);
  if (!owed(s, c.log.length) && !rng.chance(CHANCE_RATE.odds[phase])) return undefined;
  // まだ見ていない物と、起きうる日が残り少ない物を優先する
  const w = pool.map((d) => (d.weight ?? 1) * (seenBefore(d.id) ? 1 : CHANCE_RATE.fresh) * (d.to - s.day <= 1 ? 1.5 : 1));
  let r = rng.next() * w.reduce((a, b) => a + b, 0);
  const d = pool[Math.max(0, w.findIndex((x) => (r -= x) <= 0))];
  c.today = { day: s.day, id: d.id };
  if (d.big) takeBig(s, `chance:${d.id}`);
  return c.today;
}

/** 今、その出来事を始めてよいか（時刻の窓の中で、まだ済んでいない） */
export function chanceIs(s: GameState, id: ChanceId): boolean {
  const x = chanceToday(s);
  if (!x || x.id !== id || x.done) return false;
  const d = chanceDef(id), m = clockMinutes(s);
  if (lateReserved(s, m)) return false;
  return s.phase === d.phase && (d.wing === 'any' || d.wing === heroWing(s)) && m >= d.at[0] && m < d.at[1];
}
/** 主人公が見た（数に入る。同じ大会では二度と起きない） */
export function finishChance(s: GameState, id: ChanceId): void {
  const c = chanceOf(s);
  if (c.today?.id === id) c.today.done = true;
  if (!c.log.some((x) => x.id === id)) c.log.push({ id, day: s.day });
}
/** 夜の出来事の枠を取っている間は、小さな誘いもその直前は避ける */
export function chanceSoon(s: GameState): boolean {
  const x = chanceToday(s);
  if (!x || x.done) return false;
  const d = chanceDef(x.id), m = clockMinutes(s);
  return s.phase === d.phase && !!d.big && m >= d.at[0] - 15 && m < d.at[1];
}

// ---------------- 組み込みの 8 つの中身（流れは app/chance.ts、台詞は data/chance.json・元は tools/chance/） ----------------

type PersonKey = 'bell' | 'bell2' | 'bellA' | 'dark' | 'dark2' | 'darkA' | 'lost' | 'own' | 'notmine' | 'ownA' | 'letter' | 'wrote' | 'notme' | 'letterA'
  | 'lotlose' | 'lotgot' | 'lotA' | 'search' | 'searchok' | 'searchA' | 'cold1' | 'cold2' | 'cold3' | 'blanket' | 'coldA' | 'hat' | 'hat2' | 'hatA';
export const CHANCE_DATA = DATA as unknown as { ui: Record<string, string>; story: Record<string, ['N' | 'O' | 'G', string][]>; people: Partial<Record<NpcId, Record<PersonKey, LineT>>> };
export const chanceLine = (n: NpcId, k: PersonKey): LineT => CHANCE_DATA.people[n]![k];

/** 仲の変わり方（仮の決め） */
export const CHANCE_FRIEND = { bell: 3, dark: 4, lots: 4, lotsWinner: 2, lotsShare: 3, search: 6, searchBad: 3, cold: 5, hat: 4 } as const;
/** 聞いて回る時：何人目で当てたか → 友好度。これだけ外したらあきらめる */
export const ASK_FRIEND = [7, 5, 3], ASK_MAX = 3;
/** 預かった物が見つかる確率 */
export const SEARCH_FOUND = 0.3;

const rngOf = (s: GameState, k: string): Rng => Rng.derive(s.seed, `chance:${s.day}:${k}`);
/** 出られる人（同じ棟・ひとりでいたい人や主人公を避けている人を除く）を、日ごとに違う並びで */
export function chancePeople(s: GameState, id: ChanceId, n: number, ok: (x: NpcId) => boolean = () => true): NpcId[] {
  const pool = wingNpcs(s).filter((x) => CHANCE_DATA.people[x] && aloneToday(s) !== x && mournOf(s)?.npc !== x && ok(x));
  return rngOf(s, `cast:${id}`).shuffle(pool).slice(0, n);
}
/** 落とし物の持ち主・手紙の差出人。手紙は、主人公を悪く思っていない人の中で、仲の良い人ほど選ばれやすい */
export function chanceOwner(s: GameState, id: 'lost' | 'letter'): NpcId | null {
  const ids = chancePeople(s, id, 99, (x) => id === 'lost' || (friendOf(s, x) >= 0 && rel(s, x, 'hero').hostility < 30));
  if (!ids.length) return null;
  if (id === 'lost') return ids[0];
  return ids.slice(0, 5).sort((a, b) => friendOf(s, b) - friendOf(s, a))[Math.min(ids.length - 1, rngOf(s, 'letter').int(0, 1))];
}
/** 聞いた結果。hit＝当たり、miss＝違う（まだ聞ける）、end＝違う（もうあきらめる） */
export function askOwner(s: GameState, npc: NpcId): 'hit' | 'miss' | 'end' {
  const c = chanceOf(s), q = c.ask!;
  if (npc === q.owner) {
    lifeFriend(s, npc, ASK_FRIEND[Math.min(q.tried.length, ASK_FRIEND.length - 1)], `chance:${q.id}`);
    chanceAfter(s, npc, chanceLine(npc, q.id === 'lost' ? 'ownA' : 'letterA'));
    c.ask = undefined;
    return 'hit';
  }
  q.tried.push(npc);
  if (q.tried.length < ASK_MAX) return 'miss';
  c.ask = undefined;
  return 'end';
}
/** 聞いて回るのを続けられるか（日が替わった・持ち主がいなくなった・棟が分かれたら、静かに終わる） */
export function asking(s: GameState): ChanceState['ask'] | undefined {
  const c = chanceOf(s), q = c.ask;
  if (q && (q.day !== s.day || !wingNpcs(s).includes(q.owner))) c.ask = undefined;
  return c.ask;
}
/** くじの当たりを引く人（主人公も 1 人分。だれも特別扱いしない） */
export const lotWinner = (s: GameState, cast: NpcId[]): NpcId | 'hero' => rngOf(s, 'lot').pick<NpcId | 'hero'>(['hero', ...cast]);
/** 預かった物が見つかったか */
export const searchFound = (s: GameState, npc: NpcId): boolean => rngOf(s, `search:${npc}`).chance(SEARCH_FOUND);
/** 看守の缶コーヒー。持ち物がいっぱいなら false */
export function hatCoffee(s: GameState): boolean {
  const bag = lifeOf(s).bag;
  if (bag.length >= LIFE.bagMax) return false;
  bag.push({ id: 'coffee', day: s.day });
  return true;
}
export const chanceFriend = (s: GameState, npc: NpcId, id: ChanceId, n: number): void => { lifeFriend(s, npc, n, `chance:${id}`); };
/** 時間がたってから、次に話しかけた時の一言（誘いの場面と同じ仕組み。棟が替わったら言わない） */
export function chanceAfter(s: GameState, npc: NpcId, line: LineT): void {
  const c = callOf(s);
  c.after = c.after.filter((x) => x.npc !== npc);
  c.after.push({ npc, day: s.day, at: s.simTime, wing: heroWing(s), line });
}
/** 台詞の最初の 1 文（暗闇で聞こえる声） */
export function firstWords(text: string): string {
  const parts = text.match(/[^。！？]*[。！？]+[」』]?/g)?.map((x) => x.trim()) ?? [text];
  let out = parts.shift() ?? text;
  while (out.replace(/[…。！？\s]/g, '').length < 6 && parts.length) out += parts.shift();
  return out.replace(/^……/, '').trim();
}
