/**
 * 夜の抜け出し（歩く版。本人の決定 2026-12-02：「見回りに見つからないように行く遊びに作り直す。
 * 生活棟はルンバのようなカメラのロボットが見回っている」）。
 *
 * - 消灯後、廊下からリビングへ出て、暗いリビングを自分で歩く。床を走る見回りロボット（丸い掃除ロボットにカメラが付いた物）の
 *   カメラの扇形に映り続けると見つかる。家具の陰に入れば映らない（当たり判定のあるマスが視線をさえぎる）。
 * - 行き先は 3 つ：冷蔵庫（夜食）、書斎の入口（中の話し声）、玄関側の階段の上（誰かのひとりごと）。着くとその場で手に入る。
 *   1 つ取るたびにロボットが速くなる。欲張るほど危ない。いつ廊下へ引き返してもよい。
 * - 見つかるとピース LATE.sneakFine 枚の罰で、部屋へ戻される。廊下へ戻れば終わり（その夜はもう出られない）。
 * - 一緒に来る人：ロザリーは 1 回だけカメラの前でポーズを取ってロボットを足止めする。クロエは巡回の道筋を読む（床に道筋が出る）。
 *   ヘレナは巡回の周期を計って、ロボットの遅い時間を選ぶ（ロボットが遅くなる）。
 * - 主人公への補正は無い。道筋と向きは日で決まる。ここは決まりと計算だけ（画面は scenes/FieldScene.ts、流れは app/lifeLate.ts）。
 */
import type { NpcId } from '../data/characters';
import { Rng } from './rng';
import type { GameState } from './types';
import { findPath, type P } from '../world/path';
import { lifeOf } from './life';
import { SNEAK_PLACES, sneakBuddyLines, type SneakPlace } from './lifeLate';

export const SNEAK = {
  /** 抜け出して歩く部屋 */
  room: 'dining',
  /** ロボットの速さ（マス/秒）。見つけた数（0・1・2〜）で上がる。主人公は 4 */
  speed: [2.1, 2.8, 3.5],
  /** ヘレナが一緒の時の速さの倍率 */
  slow: 0.8,
  /** カメラの届く距離（マス）と、扇形の半分の角度（度） */
  range: 5.5,
  half: 34,
  /** すぐそばは、向きに関係なく気づかれる（マス） */
  near: 1.2,
  /** 映り続けて見つかるまで（ミリ秒。遠い時と、すぐそばの時）、映らなくなってから忘れるまで */
  fillFar: 900,
  fillNear: 350,
  drain: 1500,
  /** 向きを変える速さ（度/秒） */
  turn: 260,
  /** ロザリーのポーズで止まる時間（ミリ秒） */
  stun: 7000,
  /** 入ってすぐは見つからない時間（ミリ秒。入口で鉢合わせて何もできない、を防ぐ） */
  grace: 1500,
} as const;

/** 巡回の道筋（角のマス。日で 2 通りを入れ替える）。食卓の周りと、ソファの間を回る */
const LOOPS: P[][] = [
  [{ x: 8, y: 7 }, { x: 27, y: 7 }, { x: 27, y: 13 }, { x: 8, y: 13 }],
  [{ x: 8, y: 6 }, { x: 30, y: 6 }, { x: 30, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 13 }, { x: 8, y: 13 }],
];

/** 行き先のマス（そこに立つと手に入る） */
export const SNEAK_GOALS: Record<SneakPlace, { tiles: [number, number, number, number]; mark: P }> = {
  living: { tiles: [19, 6, 22, 6], mark: { x: 20.5, y: 6 } },
  study: { tiles: [19, 14, 20, 15], mark: { x: 19.5, y: 14.6 } },
  stairs: { tiles: [31, 14, 33, 15], mark: { x: 32, y: 14.6 } },
};

export interface SneakState {
  day: number;
  /** 道筋の上の位置（マスの数。小数） */
  u: number;
  /** カメラの向き（度。右が 0、下が 90） */
  a: number;
  /** 回る向き（1 か -1）と、道筋の番号 */
  dir: 1 | -1;
  loop: number;
  buddy: NpcId | null;
  found: SneakPlace[];
  /** 見つかりかけの度合い（0〜1） */
  meter: number;
  /** ロボットが止まっている残り（ミリ秒） */
  stun: number;
  /** ロザリーの足止めを使ったか */
  saved: boolean;
  /** リビングへ入ってからの時間（ミリ秒）。0 はまだ廊下 */
  t: number;
}

export const sneakOf = (s: GameState): SneakState | undefined => {
  const x = s.sneak;
  return x && x.day === s.day && s.phase === 'curfew' ? x : undefined;
};

const routeCache = new WeakMap<boolean[][], Map<number, P[]>>();
/** 巡回の道筋を、1 マスずつの輪にする（家具をよけて角から角へ。grid は部屋の当たり判定） */
export function sneakRoute(grid: boolean[][], loop: number): P[] {
  let m = routeCache.get(grid);
  if (!m) routeCache.set(grid, (m = new Map()));
  const hit = m.get(loop);
  if (hit) return hit;
  const pts = LOOPS[loop % LOOPS.length];
  const out: P[] = [];
  for (let i = 0; i < pts.length; i++) {
    const from = pts[i], to = pts[(i + 1) % pts.length];
    const path = findPath(grid, from, to) ?? [];
    out.push(from, ...path.slice(0, -1));
  }
  m.set(loop, out);
  return out;
}

/** 抜け出しを始める（廊下で。まだリビングへは入っていない） */
export function startSneak(s: GameState, buddy: NpcId | null): SneakState {
  const rng = Rng.derive(s.seed, `sneakRobot:${s.day}`);
  const loop = s.day % LOOPS.length;
  const dir = rng.pick([1, -1] as const);
  const st: SneakState = { day: s.day, u: -1, a: 0, dir, loop, buddy, found: [], meter: 0, stun: 0, saved: false, t: 0 };
  s.sneak = st;
  return st;
}

/** 抜け出しを終える（その夜はもう出られない。夜の訪問もできない） */
export function endSneak(s: GameState): void {
  delete s.sneak;
  lifeOf(s).nightDay = s.day;
  s.flags[`sneak:${s.day}`] = true;
}

export const robotSpeed = (st: SneakState): number => SNEAK.speed[Math.min(st.found.length, SNEAK.speed.length - 1)] * (st.buddy && sneakBuddyLines(st.buddy)?.slow ? SNEAK.slow : 1);

/** ロボットの位置（マスの中心を整数とする小数の座標）と、進んでいる向き（度） */
export function robotAt(st: SneakState, route: P[]): { x: number; y: number; heading: number } {
  const n = route.length;
  const u = ((st.u % n) + n) % n;
  const i = Math.floor(u), f = u - i;
  const p = route[i], q = route[(i + 1) % n];
  // 逆回りの時は、道筋を後ろ向きにたどる（位置は同じ式、向きだけ逆）
  const dx = (q.x - p.x) * st.dir, dy = (q.y - p.y) * st.dir;
  return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, heading: (Math.atan2(dy, dx) * 180) / Math.PI };
}

const angDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

/** その位置が、いまカメラに映っているか（距離・扇形・家具の陰） */
export function seenBy(st: SneakState, route: P[], grid: boolean[][], hero: P): boolean {
  const r = robotAt(st, route);
  const dx = hero.x - r.x, dy = hero.y - r.y;
  const d = Math.hypot(dx, dy);
  if (d > SNEAK.range) return false;
  if (d > SNEAK.near && Math.abs(angDiff((Math.atan2(dy, dx) * 180) / Math.PI, st.a)) > SNEAK.half) return false;
  // 家具・壁が間にあれば映らない（主人公の立つマスの手前まで調べる）
  const steps = Math.ceil(d / 0.2);
  for (let i = 1; i < steps; i++) {
    const x = Math.round(r.x + (dx * i) / steps), y = Math.round(r.y + (dy * i) / steps);
    if (x === Math.round(hero.x) && y === Math.round(hero.y)) break;
    if (grid[y]?.[x]) return false;
  }
  return true;
}

export type SneakEvent = { kind: 'caught' } | { kind: 'saved' } | { kind: 'found'; place: SneakPlace };

/** 行き先のマスの上にいるか（まだ取っていない行き先） */
export function goalAt(st: SneakState, hero: P): SneakPlace | null {
  const x = Math.round(hero.x), y = Math.round(hero.y);
  for (const p of SNEAK_PLACES) {
    const [x0, y0, x1, y1] = SNEAK_GOALS[p].tiles;
    if (!st.found.includes(p) && x >= x0 && x <= x1 && y >= y0 && y <= y1) return p;
  }
  return null;
}

/**
 * 1 コマ進める（主人公がリビングにいる間だけ呼ぶ）。hero は主人公の位置（歩いている途中は小数）、still は立ち止まっているか。
 * 起きたことを 1 つ返す（見つかった・足止めした・行き先に着いた）。
 */
export function sneakStep(s: GameState, dt: number, grid: boolean[][], hero: P, still: boolean): SneakEvent | null {
  const st = sneakOf(s);
  if (!st) return null;
  const route = sneakRoute(grid, st.loop);
  if (!route.length) return null;
  if (st.u < 0) {
    // 初めて入った時：入口（左の壁）から遠い所から回り始める
    let best = 0, bd = -1;
    route.forEach((p, i) => { const d = Math.hypot(p.x - hero.x, p.y - hero.y); if (d > bd) { bd = d; best = i; } });
    st.u = best;
    st.a = robotAt(st, route).heading;
  }
  st.t += dt;
  if (st.stun > 0) st.stun = Math.max(0, st.stun - dt);
  else {
    st.u += (dt / 1000) * robotSpeed(st) * st.dir;
    const want = robotAt(st, route).heading;
    const diff = angDiff(want, st.a);
    const max = (SNEAK.turn * dt) / 1000;
    st.a += Math.abs(diff) <= max ? diff : Math.sign(diff) * max;
  }
  const seen = st.stun <= 0 && st.t > SNEAK.grace && seenBy(st, route, grid, hero);
  if (seen) {
    const r = robotAt(st, route);
    const k = Math.min(1, Math.max(0, (Math.hypot(hero.x - r.x, hero.y - r.y) - SNEAK.near) / (SNEAK.range - SNEAK.near)));
    st.meter += dt / (SNEAK.fillNear + (SNEAK.fillFar - SNEAK.fillNear) * k);
  } else st.meter = Math.max(0, st.meter - dt / SNEAK.drain);
  if (st.meter >= 1) {
    // ロザリーは 1 回だけ、カメラの前に出て足止めする
    if (st.buddy && sneakBuddyLines(st.buddy)?.act && !st.saved) { st.saved = true; st.stun = SNEAK.stun; st.meter = 0; return { kind: 'saved' }; }
    st.meter = 1;
    return { kind: 'caught' };
  }
  if (still) {
    const place = goalAt(st, hero);
    if (place) { st.found.push(place); return { kind: 'found', place }; }
  }
  return null;
}
