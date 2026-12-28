/**
 * 大会を通した「本当にあった動き」の記憶（2026-12-28 本人「この回のゲームであった本当の動きとかを伝えられることができたら理想」。D-3281、docs/late_volume.md）。
 * 競技の記録（slot.state）は終わると捨てる。前日の感想用の記憶（core/matchFacts.ts）も1日分だけなので、終盤の振り返りと決勝の朝のために、
 * 競技ごとに「誰と誰が同じ側だったか」だけを小さく残す。順位は s.history にある。
 */
import type { CharId } from '../data/characters';
import { arkcBlack, isArkChase, type ArkcState } from '../matches/ark_chase';
import type { CinState } from '../matches/cin';
import type { LsState } from '../matches/ls';
import type { TbState } from '../matches/tb';
import { lifeOf } from './life';
import type { GameState, MatchSlot } from './types';

/** g＝人ごとの側（1文字が1ゲーム分。同じ文字なら同じ側）。無い競技は、全員が敵どうし */
export interface MatchSides { day: number; m: string; g?: Partial<Record<CharId, string>> }
/** 味方だった（+）・敵だった（-）・主人公が一位だった（1） */
export type MomentKind = '+' | '-' | '1';
export interface Moment { m: string; day: number; kind: MomentKind }

const row = (players: CharId[], of: (p: CharId) => string): MatchSides['g'] => Object.fromEntries(players.map((p) => [p, of(p)]));
const SIDES: Record<string, (s: never, players: CharId[]) => MatchSides['g'] | undefined> = {
  cin: ((s: CinState, ps) => row(ps, (p) => String(s.teams.findIndex((x) => x.id === s.team[p])))) as (s: never, p: CharId[]) => MatchSides['g'],
  ark: ((s: ArkcState, ps) => (isArkChase(s) ? row(ps, (p) => (s.past ?? []).map((g) => (g.roles[p] ? (arkcBlack(g.roles[p]!.role) ? 'b' : 'w') : '?')).join('')) : undefined)) as (s: never, p: CharId[]) => MatchSides['g'],
  ls: ((s: LsState, ps) => row(ps, (p) => String(s.teams.findIndex((x) => x.ids.includes(p))))) as (s: never, p: CharId[]) => MatchSides['g'],
  comp: ((_s, ps) => row(ps, () => 'c')) as (s: never, p: CharId[]) => MatchSides['g'],
  tb: ((s: TbState, ps) => row(ps, (p) => s.results.map((r) => (r.roles[p] === 'saboteur' ? 's' : 'e')).join(''))) as (s: never, p: CharId[]) => MatchSides['g'],
};

type Mem = { sides?: MatchSides[]; told?: Partial<Record<CharId, string[]>> };
const memOf = (s: GameState): Mem => { const l = lifeOf(s) as ReturnType<typeof lifeOf> & { moments?: Mem }; return (l.moments ??= {}); };

/** クラウン・マッチが終わった時に1回（matchFacts.ts の noteMatchFacts から） */
export function noteMoments(s: GameState, slot: MatchSlot): void {
  if (slot.kind !== 'main') return;
  const mem = memOf(s);
  let g: MatchSides['g'];
  try { g = SIDES[slot.id]?.(slot.state as never, slot.players); } catch (e) { console.warn('moments', slot.id, e); }
  mem.sides = [...(mem.sides ?? []).filter((x) => x.day !== s.day), { day: s.day, m: slot.id, ...(g ? { g } : {}) }];
}

/** その日の競技で、2人が同じ側だった事・違う側だった事があるか（途中で側が替わる競技は、両方ある） */
export function sideOf(s: GameState, day: number, a: CharId, b: CharId): { ally: boolean; foe: boolean } | null {
  const r = memOf(s).sides?.find((x) => x.day === day);
  if (!r) return null;
  if (!r.g) return { ally: false, foe: true };
  const x = r.g[a], y = r.g[b];
  if (!x || !y || x === '-1' || y === '-1') return null;
  const pair = [...x].map((c, i) => [c, y[i]]).filter(([c, d]) => c !== '?' && d && d !== '?');
  return pair.length ? { ally: pair.some(([c, d]) => c === d), foe: pair.some(([c, d]) => c !== d) } : null;
}

/** 主人公とその人が、2人とも出たクラウン・マッチの思い出（日の順。1つの競技に、言える事が2つ以上ある時は全部） */
export function momentsWith(s: GameState, npc: CharId): Moment[] {
  const out: Moment[] = [];
  for (const h of s.history) {
    if (!h.main || !h.mainRanking.includes('hero') || !h.mainRanking.includes(npc)) continue;
    const side = sideOf(s, h.day, 'hero', npc);
    if (h.mainRanking[0] === 'hero') out.push({ m: h.main, day: h.day, kind: '1' });
    if (side?.ally) out.push({ m: h.main, day: h.day, kind: '+' });
    if (side?.foe) out.push({ m: h.main, day: h.day, kind: '-' });
  }
  return out;
}
/** 一位を取ったクラウン・マッチ（日の順） */
export const winsOf = (s: GameState, id: CharId): string[] => s.history.filter((h) => h.main && h.mainRanking[0] === id).map((h) => h.main!);
export const placeAt = (s: GameState, day: number, id: CharId): number => (s.history.find((h) => h.day === day)?.mainRanking.indexOf(id) ?? -1) + 1;

/** もう話した思い出（振り返り・二人の勝負・決勝の朝で、同じ話を2度しない） */
export const told = (s: GameState, npc: CharId, m: string): boolean => !!memOf(s).told?.[npc]?.includes(m);
export function tell(s: GameState, npc: CharId, m: string): void {
  const t = (memOf(s).told ??= {});
  if (!t[npc]?.includes(m)) t[npc] = [...(t[npc] ?? []), m];
}
