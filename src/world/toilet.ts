/**
 * 生活棟の男女トイレの内部（本人納品の完成素材 v1、2026-11-29、docs/toilet.md）。任意の生活行動で、必須の操作やゲージは無い。
 *
 * 個室 2 つ（奥の壁）と洗面台 2 台（右の壁）。個室の利用は納品の state_flow の順：
 *   予約（walk）→ 内開き（open1）→ 記録の経路で利用位置まで入る（in）→ 閉める（close1）→ 施錠・使用中（use）
 *   → 解錠・内開き（open2）→ 出る（out）→ 閉めて予約を外す（close2）
 * - 個室の中のマスは歩けるマスにしない（当たり判定では常にふさがる）。入る人は扉の前のマス（front）に立ったまま、
 *   絵の上でだけ納品の経路（route_in / route_out）を動く（toiletPose）。だから使用中の個室には、ほかの人は入れない。
 *   扉の前のマスも利用者が占めたままなので、扉の開閉の範囲に人が立ち止まることもない。
 * - 描き順（README の層）：背景 0 → 個室の中の人 100 → 扉 150 → 個室の前の壁 200 → 空き・使用中 220
 *   → 共用部の人と洗面台 300（足元 y と sort_y の順）→ 出口の壁 500。個室の中の層に入れるのは、
 *   その個室の利用者で、絵の上の足元が扉の線（y 286）より奥にいる時だけ（y が小さいだけでは入れない）。
 * DOM にも Phaser にも依存しない。
 */
import type { CharId } from '../data/characters';
import type { GameState, Actor } from '../core/types';
import { ROOMS } from './maps';
import { moveActor, occupiedSet, setPathTo, setRouteTo, speedOf } from './sim';

const T = 64;
export const TOILET_ROOMS = ['toilet_male', 'toilet_female'] as const;
export const isToiletRoom = (roomId: string): boolean => (TOILET_ROOMS as readonly string[]).includes(roomId);

export interface CubicleDef {
  id: string;
  /** 扉の前に立つマス（ここから上を向いて使う） */
  front: { x: number; y: number };
  /** 絵の上の経路（足元。納品の route_in の entry・inside・use。出る時は逆） */
  route: [number, number][];
  /** 入口の左右（絵の上。個室の中の層に入れる範囲） */
  aperture: [number, number];
  doorOpen: string;
  doorClosed: string;
  /** 空き・使用中の表示の左上（48×20） */
  indicator: [number, number];
}

export interface BasinDef { id: string; at: { x: number; y: number }; sortY: number }

export const CUBICLES: CubicleDef[] = [
  { id: 'cubicle_1', front: { x: 7, y: 4 }, route: [[490, 298], [490, 264], [486, 238]], aperture: [380, 554], doorOpen: 'props/toilet/cubicle_1_door_open', doorClosed: 'props/toilet/cubicle_1_door_closed', indicator: [443, 34] },
  { id: 'cubicle_2', front: { x: 13, y: 4 }, route: [[840, 298], [840, 264], [836, 238]], aperture: [730, 904], doorOpen: 'props/toilet/cubicle_2_door_open', doorClosed: 'props/toilet/cubicle_2_door_closed', indicator: [793, 34] },
];
export const BASINS: BasinDef[] = [
  { id: 'basin_1', at: { x: 16, y: 5 }, sortY: 411 },
  { id: 'basin_2', at: { x: 16, y: 7 }, sortY: 585 },
];
export const INDICATOR = { vacant: 'props/toilet/indicator_vacant', occupied: 'props/toilet/indicator_occupied', w: 48, h: 20 };
/** 扉の線（足元がこれより奥なら個室の中の層） */
export const DOOR_LINE_Y = 286;
/** 描き順（README の層） */
export const LAYER = { inside: 100, door: 150, wall: 200, indicator: 220, common: 300, exit: 500 };

export type CubiclePhase = 'walk' | 'open1' | 'in' | 'close1' | 'use' | 'open2' | 'out' | 'close2';
export interface CubicleUse { who: CharId; phase: CubiclePhase; t: number; useMs: number }
export interface ToiletVisit { stage: 'seek' | 'wait' | 'basin'; t: number; tries: number; basin?: string; washFrom?: number }

/** 使用中の個室を調べた時（ゲームの文。地の文はほかの調べる所と同じく日本語だけ） */
export const OCCUPIED_TEXT = '使用中だ。鍵がかかっている。';

const DOOR_MS = 300;
/** 絵の上の歩く速さ（ピクセル／秒） */
const POSE_SPEED = 150;
const HERO_USE_MS = 2200;
const NPC_WAIT_MS = 12_000;
const NPC_WALK_LIMIT = 15_000;
const BASIN_MS = 3500;
const MAX_WAITING = 2;

const key = (room: string, c: string) => `${room}:${c}`;
const footOf = (t: { x: number; y: number }): [number, number] => [t.x * T + T / 2, t.y * T + T - 10];
const cubicleDef = (id: string) => CUBICLES.find((c) => c.id === id)!;

function uses(state: GameState): Record<string, CubicleUse> {
  if (!state.toilets) state.toilets = {};
  return state.toilets;
}

/** 個室の利用（無ければ空き） */
export function cubicleUse(state: GameState, room: string, cubicle: string): CubicleUse | null {
  return state.toilets?.[key(room, cubicle)] ?? null;
}

/** その人が使っている（予約している）個室 */
export function cubicleOf(state: GameState, who: CharId): { room: string; def: CubicleDef; use: CubicleUse } | null {
  for (const [k, u] of Object.entries(state.toilets ?? {})) {
    if (u.who !== who) continue;
    const [room, c] = k.split(':');
    return { room, def: cubicleDef(c), use: u };
  }
  return null;
}

/** 扉が開いている（開いた絵を出す）か */
export function doorOpen(state: GameState, room: string, cubicle: string): boolean {
  const u = cubicleUse(state, room, cubicle);
  return !!u && (u.phase === 'open1' || u.phase === 'in' || u.phase === 'open2' || u.phase === 'out');
}

/** 施錠して使用中か（使用中の表示） */
export function cubicleLocked(state: GameState, room: string, cubicle: string): boolean {
  const u = cubicleUse(state, room, cubicle);
  return !!u && (u.phase === 'close1' || u.phase === 'use');
}

/** 主人公が個室の出入りの途中（操作を受け付けない） */
export function heroInToilet(state: GameState | null | undefined): boolean {
  if (!state) return false;
  const c = cubicleOf(state, 'hero');
  return !!c && c.use.phase !== 'walk';
}

/** 個室の出入り・使用中で、話しかけたり目印にしたりしない人 */
export function hiddenInCubicle(state: GameState, who: CharId): boolean {
  const c = cubicleOf(state, who);
  return !!c && c.use.phase !== 'walk';
}

function routeLen(pts: [number, number][]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return n;
}
function along(pts: [number, number][], d: number): [number, number] {
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= l) { const k = l ? d / l : 1; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]; }
    d -= l;
  }
  return pts[pts.length - 1];
}
const pathIn = (def: CubicleDef): [number, number][] => [footOf(def.front), ...def.route];

/**
 * 個室の出入りの途中・使用中の人の、絵の上の足元と向き（無ければ null：マスの位置で描く）。
 * inside は個室の中の層（扉と個室の前の壁より奥）に描くか。
 */
export function toiletPose(state: GameState, who: CharId): { x: number; y: number; dir: 'up' | 'down'; moving: boolean; inside: boolean } | null {
  const c = cubicleOf(state, who);
  if (!c || c.use.phase === 'walk' || c.use.phase === 'open1' || c.use.phase === 'close2') return null;
  const pts = pathIn(c.def);
  const len = routeLen(pts);
  const el = state.simTime - c.use.t;
  let p: [number, number];
  let dir: 'up' | 'down' = 'up';
  let moving = false;
  if (c.use.phase === 'in') { p = along(pts, Math.min(len, (el / 1000) * POSE_SPEED)); moving = true; }
  else if (c.use.phase === 'out') { p = along([...pts].reverse(), Math.min(len, (el / 1000) * POSE_SPEED)); dir = 'down'; moving = true; }
  else { p = pts[pts.length - 1]; dir = c.use.phase === 'open2' ? 'down' : 'up'; }
  const inside = p[1] <= DOOR_LINE_Y && p[0] >= c.def.aperture[0] && p[0] <= c.def.aperture[1];
  return { x: p[0], y: p[1], dir, moving, inside };
}

/** 描き順（トイレの内部の部屋だけ。ほかの部屋は今までどおり足元 y） */
export function toiletDepth(state: GameState, who: CharId, footY: number): number {
  const pose = toiletPose(state, who);
  if (pose?.inside) return LAYER.inside + pose.y / 1000;
  return LAYER.common + (pose ? pose.y : footY) / 1000;
}

/**
 * 個室を使い始める（予約する）。空いていて、その人がほかの個室を取っていない時だけ。
 * atFront：もう扉の前に立っている（主人公）。NPC は扉の前まで歩いてから（walk）
 */
export function reserveCubicle(state: GameState, who: CharId, room: string, cubicle: string, atFront: boolean): boolean {
  if (!isToiletRoom(room) || cubicleUse(state, room, cubicle) || cubicleOf(state, who)) return false;
  const a = state.actors[who];
  const def = cubicleDef(cubicle);
  if (!def || a.pos.room !== room) return false;
  if (atFront && (a.pos.x !== def.front.x || a.pos.y !== def.front.y)) return false;
  const useMs = who === 'hero' ? HERO_USE_MS : 6000 + (hashOf(`${who}:${state.simTime}`) % 8000);
  uses(state)[key(room, cubicle)] = { who, phase: atFront ? 'open1' : 'walk', t: state.simTime, useMs };
  if (atFront) { a.path = []; a.step = undefined; a.pos.dir = 'up'; }
  return true;
}

function release(state: GameState, k: string): void {
  if (state.toilets) delete state.toilets[k];
}

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 個室の利用を進める（毎コマ。主人公も NPC も） */
function tickCubicles(state: GameState): void {
  for (const [k, u] of Object.entries(state.toilets ?? {})) {
    const [room, c] = k.split(':');
    const def = cubicleDef(c);
    const a = state.actors[u.who];
    // 部屋を移された・脱落した・扉の前から動かされた（古いセーブの読み込みなど）：予約を外す
    if (!a || !a.alive || a.pos.room !== room || !def) { release(state, k); continue; }
    if (u.phase === 'walk') {
      if (!a.step && !a.path.length && a.pos.x === def.front.x && a.pos.y === def.front.y) { a.pos.dir = 'up'; u.phase = 'open1'; u.t = state.simTime; }
      else if (state.simTime - u.t > NPC_WALK_LIMIT) release(state, k);
      continue;
    }
    if (a.pos.x !== def.front.x || a.pos.y !== def.front.y || a.step) { release(state, k); continue; }
    const el = state.simTime - u.t;
    const travel = (routeLen(pathIn(def)) / POSE_SPEED) * 1000;
    const next = (p: CubiclePhase) => { u.phase = p; u.t = state.simTime; };
    if (u.phase === 'open1' && el >= DOOR_MS) next('in');
    else if (u.phase === 'in' && el >= travel) next('close1');
    else if (u.phase === 'close1' && el >= DOOR_MS) next('use');
    else if (u.phase === 'use' && el >= u.useMs) next('open2');
    else if (u.phase === 'open2' && el >= DOOR_MS) next('out');
    else if (u.phase === 'out' && el >= travel) { a.pos.dir = 'down'; next('close2'); }
    else if (u.phase === 'close2' && el >= DOOR_MS) {
      release(state, k);
      if (u.who !== 'hero') visitAfterCubicle(state, u.who);
    }
  }
}

/** NPC：トイレへ行く用事（brain.ts の生活の予定から任意に選ぶ）。着いたらここが動かす */
export function toiletRoomFor(state: GameState, who: CharId, gender: 'm' | 'f'): string {
  void state; void who;
  return gender === 'f' ? 'toilet_female' : 'toilet_male';
}

function visits(state: GameState): Partial<Record<CharId, ToiletVisit>> {
  if (!state.toiletVisits) state.toiletVisits = {};
  return state.toiletVisits;
}

/** 用事を終えて、ふだんの行動へ戻す */
function leave(state: GameState, who: CharId): void {
  const a = state.actors[who];
  if (state.toiletVisits) delete state.toiletVisits[who];
  for (const [k, u] of Object.entries(state.toilets ?? {})) if (u.who === who && u.phase === 'walk') release(state, k);
  a.busyUntil = 0;
  a.path = [];
  a.goal = undefined;
  // 出口から前室へ出て、そこで次の行動を決める（トイレの中では過ごさない。洗面台や個室の前に立ち止まらない）
  const out = ROOMS.toilet_vestibule;
  if (isToiletRoom(a.pos.room) && out) {
    const spot = out.spots[hashOf(`${who}:${state.simTime}`) % out.spots.length];
    a.goal = { kind: 'wander', room: out.id, spot, until: state.simTime + 20_000, seat: '-' };
    setRouteTo(state, a, out.id);
  }
  a.nextThink = state.simTime;
}

function visitAfterCubicle(state: GameState, who: CharId): void {
  const v = visits(state)[who];
  if (!v) return;
  // 出たら空いている洗面台で手を洗う（ふさがっていればそのまま出る）
  const occ = occupiedSet(state, state.actors[who].pos.room, who);
  const b = BASINS.find((x) => !occ.has(`${x.at.x},${x.at.y}`) && !Object.values(visits(state)).some((o) => o && o !== v && o.basin === x.id));
  if (!b || !setPathTo(state, state.actors[who], b.at.x, b.at.y)) { leave(state, who); return; }
  v.stage = 'basin';
  v.basin = b.id;
  v.t = state.simTime;
}

function tickVisits(state: GameState, dt: number): void {
  for (const id of Object.keys(state.actors) as CharId[]) {
    if (id === 'hero') continue;
    const a = state.actors[id];
    if (!a.alive) continue;
    let v = visits(state)[id];
    if (!v) {
      // トイレの用事で部屋に入った NPC を引き受ける（ふだんの頭は休ませる）
      if (a.goal?.note !== 'toilet' || !isToiletRoom(a.pos.room) || a.step) continue;
      v = visits(state)[id] = { stage: 'seek', t: state.simTime, tries: 0 };
      a.path = [];
      a.route = [];
    }
    if (!isToiletRoom(a.pos.room)) { leave(state, id); continue; }
    a.busyUntil = state.simTime + 60_000;
    const mine = cubicleOf(state, id);
    if (!mine && v.stage === 'seek') {
      const occ = occupiedSet(state, a.pos.room, id);
      const free = CUBICLES.find((c) => !cubicleUse(state, a.pos.room, c.id) && !occ.has(`${c.front.x},${c.front.y}`));
      if (free && setPathTo(state, a, free.front.x, free.front.y) && reserveCubicle(state, id, a.pos.room, free.id, false)) {
        // 扉の前のマスまで歩く（walk）
      } else {
        // 空いていない：待つのは 2 人まで（列を延ばさない）。何度か待っても空かなければ出ていく
        const waiting = Object.values(visits(state)).filter((o) => o?.stage === 'wait').length;
        if (waiting >= MAX_WAITING || v.tries >= 2) { leave(state, id); continue; }
        const spot = ROOMS[a.pos.room].spots.find((p) => !occ.has(`${p.x},${p.y}`));
        if (!spot) { leave(state, id); continue; }
        setPathTo(state, a, spot.x, spot.y);
        v.stage = 'wait';
        v.t = state.simTime;
        v.tries++;
      }
    } else if (v.stage === 'wait' && state.simTime - v.t > NPC_WAIT_MS) {
      v.stage = 'seek';
    } else if (v.stage === 'basin') {
      const b = BASINS.find((x) => x.id === v!.basin)!;
      if (!a.step && !a.path.length && a.pos.x === b.at.x && a.pos.y === b.at.y) {
        a.pos.dir = 'right';
        if (v.washFrom === undefined) v.washFrom = state.simTime;
        if (state.simTime - v.washFrom >= BASIN_MS) { leave(state, id); continue; }
      } else if (!a.step && !a.path.length && state.simTime - v.t > 10_000) { leave(state, id); continue; }
    }
    // 歩く（個室の出入りの途中・使用中は動かない）
    if (!hiddenInCubicle(state, id)) moveActor(state, a, dt, speedOf(id));
  }
}

/** トイレの時間を進める（自由時間の毎コマ。app/game.ts の tick から） */
export function tickToilets(state: GameState, dt: number): void {
  if (!state.toilets && !state.toiletVisits && !Object.values(state.actors).some((a: Actor) => a.goal?.note === 'toilet')) return;
  tickVisits(state, dt);
  tickCubicles(state);
}

/** 洗面台の前（使う位置）のマスか */
export const basinAt = (x: number, y: number): BasinDef | undefined => BASINS.find((b) => b.at.x === x && b.at.y === y);
