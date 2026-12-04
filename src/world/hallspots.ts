/**
 * ゲームホールで NPC が立つ所・座る所（本人の試遊の指摘 2026-12-03）。
 *
 * - 指摘：NPC がホールの 1 か所に団子で固まる。座る所・立ち話をする所が欲しい。
 *   ただし団子にはせず、1 人で戦いたい性格の人は少し離れて立つ。数人はスクリーンの前に立ってもいい。
 * - ホール v4（建物 1203_5、横 35 マス）：左＝スクリーンと広場、真ん中＝ラウンジ（2 人掛けソファーの組 2 つ）、
 *   右＝扉の集まる所と立ち話のハイテーブル。
 * - 決め方：
 *   - 一匹狼（自立志向が高く、人に付いて行かない人）は「離れた所」（受付と会議室 A の間の観葉植物の横、左下・右下の角など）に 1 人ずつ
 *   - 残りの人から 2 人はスクリーンの前（広場の左右。スクリーンを調べる所は空ける）
 *   - ほかはラウンジ。ソファーの組（furniture.json の hall_lounge_*）ごとに、座る 4 人と、そばに立つ人。
 *     チームのある競技（インサイト）では同じチームの人を同じ組に集める（協力の話をする人は近くにいる）
 * - 主人公に話がある人が近づくのは、競技ごとの部品が決める（ui/games/cinhall.ts は同時に 1 人まで）。
 * - 同じ大会・同じ場面（key）なら、何度呼んでも同じ割り当て。
 *
 * 描画から独立（tests/hallspots.test.ts）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { hashString } from '../core/rng';
import type { Actor, Dir, GameState } from '../core/types';
import { hallLoungeOn, seatsOf } from './furniture';
import { releaseSeat, reserveSeat, seatDir, seatOf, seatTile, sitDown } from './seats';
import { collisionOf, dirTo, moveActor, setPathTo, setRouteTo } from './sim';

export const HALL_ROOM = 'main_arena';

export interface HallSpot { x: number; y: number; dir: Dir; seat?: string; kind: HallKind }
export type HallKind = 'lone' | 'screen' | 'lounge';

type T = [number, number];
/** 一匹狼の立つ所（壁際・角。出入口の前と通り道は避ける）。前から順に使う */
export const LONE_SPOTS: T[] = [[24, 8], [31, 13], [3, 13], [14, 6], [2, 8], [12, 13]];
/** スクリーンの前（広場の左右。スクリーンを調べる所＝横 6〜9 は空ける） */
/** ホールの大型スクリーン（マス。カメラの注目は x×64。v4 のホールでは左の広場の壁、board x182〜842 の真ん中。12-04 本人：前の配置の値 18.5 のままで、インサイトのお題の時にみんな受付の前に集まっていた） */
export const HALL_SCREEN = { x: 8, y: 4 };
/** インサイトのお題の発表で並ぶ所：主人公は真ん中の一番前、NPC は後ろの 2 列（歩ける床。tests/cin_gather.test.ts） */
export const GATHER_HERO = { x: 8, y: 6 };
export const GATHER_ROWS: readonly (readonly [number, number])[] = [[3, 7], [5, 7], [7, 7], [9, 7], [11, 7], [13, 7], [2, 9], [4, 9], [6, 9], [8, 9], [10, 9], [12, 9]];
export const SCREEN_SPOTS: T[] = [[4, 7], [11, 7], [3, 9], [12, 9]];
/**
 * ラウンジの組（奥と手前の 2 人掛けソファー、真ん中にローテーブル）。stand はそばに立つ所、c は組の中心（立つ人はここを向く）。
 * 組の数と並びは furniture.json の hall_lounge_1・2 に合わせる（tests/hallspots.test.ts）
 */
export const LOUNGE_NOOKS: { seats: string[]; stand: T[]; c: T }[] = [
  // 左の組（横 14〜17）。立つ所はテーブルの左の端と、広場側
  { seats: ['hall_lounge_1_s1', 'hall_lounge_1_s2', 'hall_lounge_1_n1', 'hall_lounge_1_n2'], stand: [[14, 11], [13, 10], [13, 12]], c: [15, 11] },
  // 右の組（横 18〜21）。右は監獄棟の門への通り道（横 22〜26）、上は受付室の扉の前の通り道（横 17〜20）なので、テーブルの右の端と右上・下の真ん中に立つ
  { seats: ['hall_lounge_2_s1', 'hall_lounge_2_s2', 'hall_lounge_2_n1', 'hall_lounge_2_n2'], stand: [[21, 11], [21, 9], [17, 13]], c: [19, 11] },
];
/** ラウンジが埋まった時・片付けてある時（競技の卓がある日）に立つ所。門の右の 2 つのハイテーブル（横 28、縦 10・12）のまわりから（会議室 A・C の扉の前は空ける） */
export const SPARE_SPOTS: T[] = [[27, 11], [29, 13], [27, 12], [14, 8], [16, 8], [28, 13], [11, 12], [2, 10], [15, 7]];

/** 一匹狼か（自立志向が高く、追従しない人） */
export function hallKind(id: CharId): HallKind {
  if (id === 'hero') return 'lounge';
  const p = NPC_BY_ID[id as NpcId]?.personality;
  return p && p.independence >= 80 && p.followership <= 50 ? 'lone' : 'lounge';
}

const h = (s: GameState, key: string, id: string) => hashString(`hallspot:${s.seed}:${s.day}:${key}:${id}`);

/**
 * 場面ごとの立ち位置を全員分まとめて決める（同じマスに 2 人が来ないように）。
 * @param key 場面の名前（同じ key なら同じ割り当て。問題ごとに変えると、休憩のたびに少し入れ替わる）
 * @param teamOf チームのある競技なら、その人のチーム（同じチームは同じ組へ）
 * @param taken すでに人がいる・空けておくマス（主人公の位置など）
 */
export function hallSpots(s: GameState, ids: CharId[], key: string, opt: { teamOf?: (id: CharId) => string | undefined; taken?: { x: number; y: number }[] } = {}): Map<CharId, HallSpot> {
  const grid = collisionOf(s, HALL_ROOM);
  const used = new Set<string>((opt.taken ?? []).map((p) => `${p.x},${p.y}`));
  const free = (p: T) => grid[p[1]]?.[p[0]] === false && !used.has(`${p[0]},${p[1]}`);
  const take = (p: T) => used.add(`${p[0]},${p[1]}`);
  const out = new Map<CharId, HallSpot>();
  const order = ids.filter((id) => id !== 'hero').sort((a, b) => h(s, key, a) - h(s, key, b));
  const lounge = hallLoungeOn();
  const seatIds = new Set(seatsOf(HALL_ROOM).map((q) => q.id));
  const seats = LOUNGE_NOOKS.map((n) => n.seats.filter((id) => lounge && seatIds.has(id)));

  const spare = (id: CharId, kind: HallKind) => {
    const p = SPARE_SPOTS.find(free) ?? anyFree(grid, used);
    if (!p) return;
    take(p);
    out.set(id, { x: p[0], y: p[1], dir: dirTo(p[0], p[1], 18, 9), kind });
  };
  // 一匹狼
  const lone = order.filter((id) => hallKind(id) === 'lone');
  const rest = order.filter((id) => hallKind(id) !== 'lone');
  for (const id of lone) {
    const p = LONE_SPOTS.find(free);
    if (!p) { spare(id, 'lone'); continue; }
    take(p);
    // 壁際の人は部屋の中（ラウンジの方）を向く
    out.set(id, { x: p[0], y: p[1], dir: dirTo(p[0], p[1], 18, 10), kind: 'lone' });
  }
  // スクリーンの前に 2 人（人が少なければ 1 人）
  const nScreen = rest.length >= 6 ? 2 : rest.length >= 3 ? 1 : 0;
  const screen = rest.slice(0, nScreen);
  for (const id of screen) {
    const p = SCREEN_SPOTS.find(free);
    if (!p) { spare(id, 'screen'); continue; }
    take(p);
    out.set(id, { x: p[0], y: p[1], dir: 'up', kind: 'screen' });
  }
  // ラウンジ：チームごとに組を決める（チームが無ければ順に）
  const lounging = rest.slice(nScreen);
  const teams = [...new Set(lounging.map((id) => opt.teamOf?.(id)).filter((x): x is string => !!x))].sort();
  const nookOf = (id: CharId, i: number) => {
    const tm = opt.teamOf?.(id);
    return tm ? teams.indexOf(tm) % LOUNGE_NOOKS.length : i % LOUNGE_NOOKS.length;
  };
  const left: CharId[] = [];
  lounging.forEach((id, i) => {
    const k = nookOf(id, i);
    if (!lounge) { left.push(id); return; }
    const n = LOUNGE_NOOKS[k];
    const seat = seats[k].shift();
    if (seat) {
      const q = seatsOf(HALL_ROOM).find((x) => x.id === seat)!;
      const t = seatTile(q);
      take([t.x, t.y]);
      out.set(id, { x: t.x, y: t.y, dir: seatDir(q.facing), seat, kind: 'lounge' });
      return;
    }
    const p = n.stand.find(free);
    if (!p) { left.push(id); return; }
    take(p);
    out.set(id, { x: p[0], y: p[1], dir: dirTo(p[0], p[1], n.c[0], n.c[1]), kind: 'lounge' });
  });
  // 組からあふれた人：ほかの組のそば → 予備
  for (const id of left) {
    let done = false;
    if (lounge) {
      for (const n of LOUNGE_NOOKS) {
        const p = n.stand.find(free);
        if (!p) continue;
        take(p);
        out.set(id, { x: p[0], y: p[1], dir: dirTo(p[0], p[1], n.c[0], n.c[1]), kind: 'lounge' });
        done = true;
        break;
      }
    }
    if (!done) spare(id, 'lounge');
  }
  return out;
}

function anyFree(grid: boolean[][], used: Set<string>): T | null {
  // ラウンジのまわりと右の床から（スクリーンの前の広場、上の扉の前の縦 6〜8、監獄棟の門への通り道＝横 22〜26、
  // 会議室 C の扉の前＝横 29〜31 は避ける）
  const cols = [13, 14, 15, 16, 17, 18, 19, 20, 21, 27, 28];
  for (let y = 9; y <= 13; y++) for (const x of cols) if (grid[y]?.[x] === false && !used.has(`${x},${y}`)) return [x, y];
  return null;
}

/**
 * 決めた立ち位置へ歩き、着いたら座る・向きを合わせる。毎フレーム呼ぶ（moveActor もここで呼ぶ）。
 * ホールの外にいればホールへ。席が人に取られていたら、席の立つ位置に立つ。戻り値：着いて落ち着いたら true
 */
export function goHallSpot(s: GameState, a: Actor, sp: HallSpot, dt: number, speed: number): boolean {
  if (a.pos.room !== HALL_ROOM) {
    if (!a.step && !a.path.length && !a.route.length) setRouteTo(s, a, HALL_ROOM, { x: sp.x, y: sp.y });
    moveActor(s, a, dt, speed);
    return false;
  }
  if (sp.seat && a.seat?.room === HALL_ROOM && a.seat.id === sp.seat) return true;
  if (a.seat && a.seat.id !== sp.seat) releaseSeat(s, a.id);
  if (a.step || a.path.length || a.route.length) { moveActor(s, a, dt, speed); return false; }
  if (a.pos.x !== sp.x || a.pos.y !== sp.y) {
    if (!setPathTo(s, a, sp.x, sp.y)) { a.pos.dir = sp.dir; return true; }
    moveActor(s, a, dt, speed);
    return false;
  }
  if (sp.seat) {
    const mine = seatOf(s, a.id);
    if ((mine?.seat.id === sp.seat || reserveSeat(s, a.id, HALL_ROOM, sp.seat)) && sitDown(s, a.id)) return true;
  }
  a.pos.dir = sp.dir;
  return true;
}

/** 館内の自由時間（脳の「その場で過ごす」）にホールで行く所。一匹狼は壁際、ほかはラウンジのそばとスクリーンの前 */
export function hallWanderSpots(id: CharId): { x: number; y: number }[] {
  const list: T[] = hallKind(id) === 'lone' ? LONE_SPOTS : [...LOUNGE_NOOKS.flatMap((n) => n.stand), ...SCREEN_SPOTS.slice(0, 2)];
  return list.map(([x, y]) => ({ x, y }));
}

/**
 * 待機・自由時間にホールで次に立つ所（脳が使う。本人の指摘 2026-12-03「団子にならないよう散らす」）。
 * 自分の種類の立ち位置（一匹狼は壁際、ほかはラウンジのそば・スクリーンの前・予備）のうち、
 * 人が立っていない・ほかの人が向かっていないマスから、周り（2 マス以内）が空いている所を選ぶ。
 */
export function hallPickSpot(s: GameState, id: CharId, pick: <X>(xs: X[]) => X): { x: number; y: number } {
  const base = hallWanderSpots(id);
  const list = hallKind(id) === 'lone' ? base : [...base, ...SPARE_SPOTS.map(([x, y]) => ({ x, y }))];
  const others = Object.values(s.actors).filter((o) => o.id !== id && o.alive && o.pos.room === HALL_ROOM);
  const marks = others.map((o) => (o.goal?.room === HALL_ROOM && o.goal.spot ? o.goal.spot : o.pos));
  const near = (p: { x: number; y: number }, d: number) => marks.filter((m) => Math.abs(m.x - p.x) + Math.abs(m.y - p.y) <= d).length;
  const me = s.actors[id]?.pos;
  const free = list.filter((p) => near(p, 0) === 0);
  if (!free.length) return pick(list);
  // 周りの込み具合（重い）と、遠さ（軽い）で並べ、上位 3 つから選ぶ
  const score = (p: { x: number; y: number }) => near(p, 2) * 10 + (me ? (Math.abs(p.x - me.x) + Math.abs(p.y - me.y)) / 4 : 0);
  return pick(free.sort((p, q) => score(p) - score(q)).slice(0, 3));
}
