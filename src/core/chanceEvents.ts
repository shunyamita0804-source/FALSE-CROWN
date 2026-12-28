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
import { clockMinutes } from './clock';
import { leakPossible } from './leakNight';
import { lifeOf } from './life';
import { heroWing, wingNpcs } from './lifeScenes';
import { bigTaken, takeBig } from './nightEvents';
import { Rng } from './rng';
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
  { id: 'dark', from: 4, to: 8, phase: 'night', wing: 'living', min: 3, big: true, at: [h(21, 10), h(22, 50)] },
  { id: 'search', from: 2, to: 7, phase: 'night', wing: 'prison', min: 2, big: true, at: [h(20, 40), h(22, 40)] },
  { id: 'cold', from: 3, to: 8, phase: 'night', wing: 'prison', min: 2, big: true, at: [h(21), h(22, 50)] },
  // 水漏れの夜（app/leakNight.ts）：始まるのは消灯の時。ここでは、その夜に起きるかだけを決める
  { id: 'leak', from: 3, to: 6, phase: 'night', wing: 'living', min: 1, weight: 1.5, big: true, at: [h(23, 45), h(24)], when: (s) => leakPossible(s) },
];
export const chanceDef = (id: ChanceId): ChanceDef => CHANCE.find((x) => x.id === id)!;

/** 調整値（仮の決め） */
export const CHANCE_RATE = {
  /** 時間帯ごとに引く時の、起きる確率 */
  odds: { morning: 0.28, house: 0.28, night: 0.3 } as Record<ChancePhase, number>,
  /** [この日の夜までに, この数は起こす] */
  atLeast: [[4, 1], [6, 2], [8, 3]] as [number, number][],
  /** まだ見ていない出来事の選ばれやすさ（見た物は 1） */
  fresh: 4,
};

export interface ChanceState {
  /** その日に決まった出来事 */
  today?: { day: number; id: ChanceId; done?: boolean };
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
  return wingNpcs(s).length >= d.min && (!d.when || d.when(s));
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
