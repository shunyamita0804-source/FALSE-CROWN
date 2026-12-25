/**
 * 食事に誘う（2026-11-30 本人の指摘：配膳台で「食べる」を選ぶと、食べた後に近くの人が勝手に集まっていた）。
 * - 配膳台を触ると、参加者の一覧が出る。いまリビングにいて誘える人は明るく、誘えない人は暗く名前だけ（ui/mealpick.ts）
 * - 選んだ人を誘う。受けるかどうかは相手と主人公の関係で決まる（主人公への補正なし。断られることもある）
 * - 受けた人と同じ卓の席に着いて食べる。誰も選ばなければ一人で食べる
 * - 食事中の人に話しかけて「食事に誘う」を選んでも、同じ流れになる（ui/talk.ts）
 * DOM には触れない（画面は呼び出し側）。
 */
import { adjustRel, aliveIds, rel, rngOf, shortName } from '../core/state';
import { clockMinutes } from '../core/clock';
import type { GameState } from '../core/types';
import type { CharId } from '../data/characters';
import { isMealSeat, mealRoomOf, mealStay, shareMeal } from '../npc/brain';
import { seatActor, seatOf, seatTile } from '../world/seats';
import type { Seat } from '../world/furniture';

/** 一緒に食べられる人数（主人公を除く） */
export const MEAL_MAX = 4;
/** 食事 1 回で進む時間（実時間 ms。自由時間の残りから引く） */
export const MEAL_COST = 15_000;

/** 食事の区切り（朝の部・夜の部で 1 回ずつ） */
export const mealKey = (s: GameState): string => `meal:${s.day}:${clockMinutes(s) < 15 * 60 ? 'am' : 'pm'}`;

/** いま配膳台で食事ができるか */
export function canHaveMeal(s: GameState): boolean {
  // 奈落棟の午後の配給を食べた後は、15時を過ぎても同じ午後にもう一度は食べない（14:46 に配給、15:18 にまた食事になった。12-25 通し）
  if (s.phase === 'house' && s.flags[`rationAte:${s.day}`]) return false;
  return s.actors.hero.pos.room === mealRoomOf(s, 'hero') && s.phase !== 'curfew' && !s.flags[mealKey(s)];
}

export type MealState = 'ok' | 'away' | 'busy';

/** その人を、いま食事に誘えるか（同じリビングにいて、ほかの用事の途中でない人だけ） */
export function mealState(s: GameState, id: CharId): MealState {
  const a = s.actors[id];
  if (!a?.alive || a.pos.room !== mealRoomOf(s, 'hero')) return 'away';
  // 主人公以外と 2 人で話している・誰かに付いて歩いている途中は誘えない
  if (a.goal?.kind === 'talk' || (a.goal?.kind === 'follow' && a.goal.target !== 'hero')) return 'busy';
  return 'ok';
}

/** 一覧に並べる参加者（主人公以外の生きている人。誘える人を先に） */
export function mealList(s: GameState): { id: CharId; state: MealState; eating: boolean }[] {
  const order: Record<MealState, number> = { ok: 0, busy: 1, away: 2 };
  return aliveIds(s)
    .filter((x) => x !== 'hero')
    .map((id) => ({ id, state: mealState(s, id), eating: (s.actors[id].bubble?.text === '🍽' && (s.actors[id].bubble?.until ?? 0) > s.simTime) }))
    .sort((p, q) => order[p.state] - order[q.state]);
}

/**
 * 誘いを受けるか。関係（好意・信頼・敵意・脅威）で決まる。食事中の人は、同じ卓に加わるだけなので少し受けやすい。
 * 毎回の結果はゲームの乱数で決まる（やり直しても同じ流れなら同じ）
 */
export function acceptsMeal(s: GameState, id: CharId): boolean {
  // その日の試合中に個別チャットで夕食を約束した相手は、必ず受ける（ui/games/cinpm.ts。2026-12-04 本人）
  if (s.flags[`mealPromise:${s.day}:${id}`]) return true;
  const r = rel(s, id, 'hero');
  const eating = s.actors[id].bubble?.text === '🍽';
  const p = 0.55 + r.like / 120 + (r.trust - 40) / 200 - r.hostility / 70 - Math.max(0, r.threat - 30) / 200 - Math.max(0, r.wary - 30) / 250 + (eating ? 0.1 : 0);
  return rngOf(s).chance(Math.max(0.1, Math.min(0.95, p)));
}

/**
 * 食事をする：主人公と、誘いを受けた人を、配膳台の近くの食卓の席に着かせ、同じ卓を囲んだ扱いにする。
 * 受けた人・断った人を返す（文は呼び出し側）。agreed は、話しかけて誘い、もう受けてもらった時
 */
export function haveMeal(s: GameState, invited: CharId[], agreed = false): { with: CharId[]; declined: CharId[] } {
  const hero = s.actors.hero;
  s.flags[mealKey(s)] = true;
  if (s.phase === 'house') s.flags[`mealHouse:${s.day}`] = true; // 食事の回は 15:00 で切り替わる。競技の後すぐ食べた分も、午後の配給の前には「食べた」と数える（2026-12-25 通し：14:56 に食べて 15:02 にまた盆を囲んだ）
  const yes: CharId[] = [];
  const no: CharId[] = [];
  for (const id of invited.slice(0, MEAL_MAX)) {
    if (mealState(s, id) !== 'ok') continue;
    (agreed || acceptsMeal(s, id) ? yes : no).push(id);
  }
  // 席：受けた人がもう食卓に着いていれば、その隣に。いなければ主人公のいる所から近い席
  const room = mealRoomOf(s, 'hero');
  const seated = yes.map((id) => seatOf(s, id)).find((x) => x && x.room === room && isMealSeat(room, x.seat));
  const near = seated ? seatTile(seated.seat) : { x: hero.pos.x, y: hero.pos.y };
  const meal = (q: Seat) => isMealSeat(room, q);
  seatActor(s, 'hero', room, { near, usable: meal });
  const at = seatOf(s, 'hero');
  const center = at ? seatTile(at.seat) : near;
  for (const id of yes) {
    const a = s.actors[id];
    const mine = seatOf(s, id);
    if (!(mine && mine.room === room && isMealSeat(room, mine.seat) && a.seat)) seatActor(s, id, room, { near: center, usable: meal });
    a.goal = undefined;
    a.path = [];
    a.route = [];
    a.busyUntil = s.simTime + mealStay(s, 20);
    a.bubble = { text: '🍽', until: a.busyUntil };
    adjustRel(s, id, 'hero', { like: 3, trust: 1 });
    adjustRel(s, 'hero', id, { like: 3, trust: 1 });
  }
  // 食べた印（同じ時間に食卓で食べている人とは、少し打ち解ける。NPC 同士と同じ決まり）
  shareMeal(s, 'hero');
  hero.bubble = { text: '🍽', until: s.simTime + 4000 };
  s.phaseLeft = Math.max(5000, s.phaseLeft - MEAL_COST);
  return { with: yes, declined: no };
}

/** 主人公と mates を、食卓の近い席に着かせる（盆を囲む出来事の前に、暗転の間に呼ぶ）。食べた扱いにはしない */
export function seatAtMeal(s: GameState, mates: CharId[]): void {
  const room = mealRoomOf(s, 'hero');
  const meal = (q: Seat) => isMealSeat(room, q);
  const hero = s.actors.hero;
  seatActor(s, 'hero', room, { near: { x: hero.pos.x, y: hero.pos.y }, usable: meal });
  const at = seatOf(s, 'hero');
  const center = at ? seatTile(at.seat) : { x: hero.pos.x, y: hero.pos.y };
  for (const id of mates) {
    const a = s.actors[id];
    const mine = seatOf(s, id);
    if (!(mine && mine.room === room && isMealSeat(room, mine.seat) && a.seat)) seatActor(s, id, room, { near: center, usable: meal });
    a.goal = undefined;
    a.path = [];
    a.route = [];
    a.busyUntil = s.simTime + mealStay(s, 20);
    a.bubble = { text: '🍽', until: a.busyUntil };
  }
}

/** 名前を「、」で並べる */
export const names = (s: GameState, ids: CharId[]): string => ids.map((x) => shortName(s, x)).join('、');
