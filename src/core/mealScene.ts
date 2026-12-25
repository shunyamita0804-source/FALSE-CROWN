/**
 * 食事の出来事（2026-12-23 本人「食事に誘うでご飯を食べても、何も起こらない」）。
 * 一緒に食べると、毎回 1 つ短い出来事が起きる（空いた席・約束破りなど、その日の出来事の話が先にある時はそちら。app/aftermath.ts の mealAftermath）。
 *
 * - 人ごとの場面（data/meal_scenes.json。1 人 3 本、大会で 1 回ずつ）：返事を選ぶと友好度が 0〜+2。
 * - 場面を使い切った人・場面の無い人：おかずを分ける・静かに食べる・その日の結果の一言（選択なし、+1 まで。同じ台詞は大会で 1 回）。
 * - 2 人以上なら、同じ卓の 2 人目がひとこと加わる。
 * - ひとりの食事は、短い地の文を 1 つ。
 * - 次の食事を終えた後、その人に最初に話しかけた時に、前の食事の話を一言（core/afterline.ts）。
 * 画面は app/mealScene.ts。台本の元は tools/meal/。
 */
import DATA from '../data/meal_scenes.json';
import type { NpcId } from '../data/characters';
import { noteAfter } from './afterline';
import { clockMinutes, lifeSlot } from './clock';
import { friendOf } from './friendship';
import { lifeFriend, lifeOf } from './life';
import { Rng } from './rng';
import { rel } from './state';
import type { GameState } from './types';

export type MealLine = [text: string, expr?: string];
export interface MealOption { label: string; f: number; react: MealLine[]; after: MealLine }
export interface MealScene { id: string; wing?: 'living' | 'prison'; time?: 'am' | 'pm'; minDay?: number; /** この人が脱落しておらず、同じ食卓にいない時だけ（双子の「お姉様の席」「妹の分」） */ absent?: NpcId; pre: MealLine[]; options: MealOption[] }
export type MealWord = 'share' | 'quiet' | 'good' | 'bad' | 'warm' | 'cold';
interface MealPerson { scenes: MealScene[]; lines: Record<MealWord, MealLine[]> }
const D = DATA as unknown as { people: Partial<Record<NpcId, MealPerson>>; solo: { wing: 'living' | 'prison' | 'any'; text: string; time?: 'am' | 'pm' }[] };
export const MEAL_PEOPLE = D.people;
export const MEAL_SOLO = D.solo;

interface MealMem { used: string[]; after: { npc: NpcId; id: string; line: MealLine; key: string; day: number }[] }
function memOf(s: GameState): MealMem {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { mealMem?: MealMem };
  return (l.mealMem ??= { used: [], after: [] });
}
const wingOf = (s: GameState): 'living' | 'prison' => (s.actors.hero.house === 'prison' ? 'prison' : 'living');
const timeOf = (s: GameState): 'am' | 'pm' => (clockMinutes(s) < 15 * 60 ? 'am' : 'pm');
/** 食事の区切り（日と朝・夜） */
const slotKey = (s: GameState): string => `${s.day}:${timeOf(s)}`;

export interface MealBeat {
  npc: NpcId;
  /** 人ごとの場面（返事を選ぶ） */
  scene?: MealScene;
  /** 場面が無い時の短い出来事 */
  small?: { kind: MealWord | 'plain'; line?: MealLine };
  /** 同じ卓の 2 人目の一言 */
  chime?: { npc: NpcId; line: MealLine };
}

/** その日のクラウン・マッチの結果（上位 3 割＝good、奈落棟へ行った＝bad）。まだなら null */
function resultWord(s: GameState, npc: NpcId): 'good' | 'bad' | null {
  const rk = s.today.mainRanking;
  if (!rk?.length || timeOf(s) === 'am') return null;
  const i = rk.indexOf(npc);
  if (i < 0) return null;
  if (s.actors[npc].house === 'prison') return 'bad';
  return i < Math.max(1, Math.round(rk.length * 0.3)) ? 'good' : null;
}

/** 奈落棟の配給（薄いスープと固いパン）に無い物が出てくる場面は、生活棟だけ（2026-12-25 通し） */
const RICH_FOOD = /苺|サラダ|おかわり/;
/** 食卓を囲んだ人から、この食事の出来事を 1 つ決める（決めた物は使ったことにする） */
export function mealBeat(s: GameState, at: readonly NpcId[]): MealBeat | null {
  if (!at.length) return null;
  const m = memOf(s);
  const rng = Rng.derive(s.seed, `mealScene:${slotKey(s)}:${[...at].sort().join('+')}`);
  const wing = wingOf(s);
  const fits = (n: NpcId): MealScene[] => (D.people[n]?.scenes ?? []).filter((c) =>
    !m.used.includes(`${n}:${c.id}`) && (!c.wing || c.wing === wing) && (!c.time || c.time === timeOf(s)) && (c.minDay ?? 1) <= s.day
    && (wing === 'living' || !RICH_FOOD.test(JSON.stringify(c)))
    && (!c.absent || (!!s.actors[c.absent]?.alive && !at.includes(c.absent))));
  const withScene = at.filter((n) => fits(n).length);
  const npc = rng.pick(withScene.length ? withScene : [...at]);
  const beat: MealBeat = { npc };
  if (withScene.length) {
    // 棟に合わせた場面を先に（そこでしか見られないので）
    const all = fits(npc);
    const own = all.filter((c) => c.wing);
    beat.scene = rng.pick(own.length && rng.chance(0.6) ? own : all);
    m.used.push(`${npc}:${beat.scene.id}`);
  } else beat.small = smallBeat(s, npc, rng);
  const second = at.filter((n) => n !== npc && D.people[n]);
  if (second.length) {
    const n = rng.pick(second);
    const r = rel(s, n, npc);
    beat.chime = { npc: n, line: D.people[n]!.lines[friendOf(s, n) >= 20 || r.like + r.trust >= 50 ? 'warm' : 'cold'][0] };
  }
  return beat;
}

function smallBeat(s: GameState, npc: NpcId, rng: Rng): NonNullable<MealBeat['small']> {
  const m = memOf(s);
  const words = D.people[npc]?.lines;
  if (!words) return { kind: 'plain' };
  const res = resultWord(s, npc);
  const pool: { kind: MealWord; i: number }[] = [];
  for (const kind of [...(res ? [res] : []), 'share', 'quiet'] as const) words[kind].forEach((_, i) => pool.push({ kind, i }));
  const left = pool.filter((x) => !m.used.includes(`${npc}:${x.kind}${x.i}`));
  // その日の結果の一言があれば、それを先に
  const first = left.filter((x) => x.kind === res);
  if (!left.length) return { kind: 'plain' };
  const c = first[0] ?? rng.pick(left);
  m.used.push(`${npc}:${c.kind}${c.i}`);
  return { kind: c.kind, line: words[c.kind][c.i] };
}

/** 出来事の結果（友好度と、次の食事の後の最初の一言）。動いた友好度を返す */
export function settleMeal(s: GameState, beat: MealBeat, pick: number | null): number {
  const key = `meal:${slotKey(s)}`;
  if (beat.scene && pick !== null) {
    const o = beat.scene.options[pick];
    const m = memOf(s);
    m.after = m.after.filter((x) => x.npc !== beat.npc);
    m.after.push({ npc: beat.npc, id: `meal:${beat.scene.id}`, line: o.after, key: slotKey(s), day: s.day });
    return lifeFriend(s, beat.npc, o.f, key);
  }
  return lifeFriend(s, beat.npc, beat.small?.kind === 'share' || beat.small?.kind === 'good' ? 1 : 0, key);
}

/**
 * 次の食事を終えた人の「最初の一言」を用意する（毎コマ。「今日は二口食べられた」のような話を、食べた直後に言わせない）。
 * 2 日たっても次の食事を取らなければ、その話はしない。
 */
export function tickMealAfter(s: GameState): void {
  const m = (s.life as (NonNullable<GameState['life']> & { mealMem?: MealMem }) | undefined)?.mealMem;
  if (!m?.after.length) return;
  const slot = lifeSlot(clockMinutes(s));
  m.after = m.after.filter((x) => {
    if (s.day > x.day + 1 || !s.actors[x.npc]?.alive) return false;
    if (x.key === slotKey(s)) return true;
    // 今の区切りの食事を、もう食べ終えてから（食べている最中には出さない）
    const now = timeOf(s) === 'am' ? 'breakfast' : 'dinner';
    const ate = s.flags[`ate:${s.day}:${now}:${x.npc}`] && slot !== now;
    if (!ate) return true;
    noteAfter(s, x.npc, { id: x.id, tone: 'light', lines: [x.line as [string, string?]] });
    return false;
  });
}

/** ひとりの食事の短い地の文（同じ物は大会で 1 回。使い切ったら null） */
export function soloMeal(s: GameState): string | null {
  const m = memOf(s);
  const pool = D.solo.map((x, i) => ({ ...x, i })).filter((x) => !m.used.includes(`solo${x.i}`) && (x.wing === 'any' || x.wing === wingOf(s)) && (!x.time || x.time === timeOf(s)));
  if (!pool.length) return null;
  const c = Rng.derive(s.seed, `mealSolo:${slotKey(s)}`).pick(pool);
  m.used.push(`solo${c.i}`);
  return c.text;
}
