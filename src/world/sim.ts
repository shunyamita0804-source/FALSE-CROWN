/**
 * フィールド上の移動シミュレーション（描画 FPS と無関係に、シミュレーション時間で進む）。
 * 1 タイルずつの移動。NPC の経路は 4 方向。主人公はスティックとキーボードで斜めにも 1 マス進める
 * （斜めの 1 歩は √2 倍の距離を同じ速さで歩くので、斜めだけ速くはならない）。
 */
import { fieldStepAllowed } from './fieldrules';
import { ALL_IDS, type CharId } from '../data/characters';
import { CONFIG } from '../data/config';
import type { Actor, Dir, GameState } from '../core/types';
import { canEnter, passFn } from './access';
import { hallWaiting, WAIT_ROOM } from '../core/hallwait';
import { RETIRED_ROOMS, ROOMS, buildCollision, isRetired, doorApproach, doorAt, doorDir, findDoor, type DoorDef } from './maps';
import { findPath, nearestFree, roomRoute } from './path';
import { cellOf, cellSpots, gateOpen, seatAllowed, type CellRef } from './cells';
import { gateKey } from './furnitureGrid';
import { GATE_ROOM, hallGateMode, hallGateTiles } from './hallgate';
import { SHELF_ROOM, VAULT_ROOM, heroLeftStudy, studyShelfMode, studyShelfTiles } from './studyshelf';
import { furnitureOf, furnitureVersion, type Seat } from './furniture';
import { homeOf } from './rooms';
import { releaseSeat, seatTargetAt, seatTile } from './seats';
import { face4, octant, type Vec } from '../input/stick';
import { avoidsLowSeat } from '../core/lifeScenes';

const gridCache = new Map<string, { key: string; grid: boolean[][] }>();

/** 部屋の形（walk・block）を作り直した時に、覚えている当たり判定を捨てる（ラスト・サバイバルの小部屋は毎ステージ形が変わる） */
export function forgetCollision(roomId: string): void {
  gridCache.delete(roomId);
}

export function collisionOf(state: GameState, roomId: string): boolean[][] {
  const room = ROOMS[roomId];
  // 房の格子の扉（消灯の間、人が入っている房は閉まる）
  const open = (cellId: string) => gateOpen(state, roomId, cellId);
  // ゲームホールの鉄格子の門（開け閉めの途中は全幅をふさぐ。world/hallgate.ts）
  const hall = roomId === GATE_ROOM ? hallGateMode(state) : '';
  // 書斎の隠し本棚（開き切った時だけ通路を通れる。world/studyshelf.ts）
  const shelf = roomId === SHELF_ROOM ? studyShelfMode(state) : '';
  const key = room.props.map((p) => (p.showIf ? (state.flags[p.showIf] ? 1 : 0) : p.hideIf ? (state.flags[p.hideIf] ? 1 : 0) : '')).join('') + '|' + gateKey(roomId, open) + '|' + furnitureVersion() + '|' + hall + '|' + shelf;
  const c = gridCache.get(roomId);
  if (c && c.key === key) return c.grid;
  const grid = buildCollision(room, state.flags, open);
  if (hall) for (const t of hallGateTiles(state)) if (grid[t.y]?.[t.x] === false) grid[t.y][t.x] = true;
  if (shelf) for (const t of studyShelfTiles(state)) if (grid[t.y]?.[t.x] === false) grid[t.y][t.x] = true;
  gridCache.set(roomId, { key, grid });
  return grid;
}

export function actorsIn(state: GameState, roomId: string): Actor[] {
  return ALL_IDS.map((id) => state.actors[id]).filter((a) => a.alive && a.pos.room === roomId);
}

export function occupiedSet(state: GameState, roomId: string, except?: CharId): Set<string> {
  const set = new Set<string>();
  // 人どうしがぶつからない部屋（クラウン・クエストの B 室。順番待ちを起こさない）
  if (ROOMS[roomId]?.ghost) return set;
  // 座っている人を通り道の邪魔にしない部屋（リビング完成素材：着席は家具の上への移動で、立つ位置＝通路のマスを空ける）
  const seatedOff = !!furnitureOf(roomId)?.seatedOffPath;
  // 個室の扉を閉めて中にこもっている人は、帳簿上は扉の前のマスにいるが、そのマスをふさがない。
  // ふさぐと、中に人がいる個室の前に立てず、扉をノックできなかった（2026-12-06 本人「個室のドアを叩くコマンド」）
  const shut = new Set(Object.values(state.toilets ?? {}).filter((u) => u.phase === 'close1' || u.phase === 'use').map((u) => u.who));
  for (const a of actorsIn(state, roomId)) {
    if (a.id === except) continue;
    if (seatedOff && a.seat && !a.step) continue;
    if (shut.has(a.id)) continue;
    set.add(`${a.pos.x},${a.pos.y}`);
    if (a.step) set.add(`${a.step.x},${a.step.y}`);
  }
  return set;
}

export const DIRS: Record<Dir, { dx: number; dy: number }> = {
  down: { dx: 0, dy: 1 },
  up: { dx: 0, dy: -1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export function dirTo(fx: number, fy: number, tx: number, ty: number): Dir {
  const dx = tx - fx;
  const dy = ty - fy;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

/** 扉の通過の記録（画面側が開閉の演出と音に使う。保存はしない） */
export interface DoorPass { room: string; door: string; who: CharId; arrive: boolean }
const passes: DoorPass[] = [];
export function drainDoorPasses(): DoorPass[] {
  return passes.splice(0);
}

/** 人を動かさずに、扉の開く演出だけを出す（オープニングの到着で、主人公が扉の前に着いた所で暗転する時） */
export function showDoorPass(room: string, door: string, who: CharId): void {
  if (passes.length > 64) passes.splice(0, 32);
  passes.push({ room, door, who, arrive: false });
}

/** 扉を通って隣の部屋へ移動する */
export function enterDoor(state: GameState, a: Actor, door: DoorDef): boolean {
  if (!canEnter(state, a.id, door.to, door.lock)) return false;
  const target = ROOMS[door.to];
  const td = findDoor(target, door.toDoor);
  if (!target || !td) return false;
  const tiles = doorApproach(target, td);
  const occ = occupiedSet(state, target.id, a.id);
  const grid = collisionOf(state, target.id);
  let spot = tiles.find((t) => !occ.has(`${t.x},${t.y}`) && !grid[t.y][t.x]);
  if (!spot) spot = nearestFree(grid, tiles[0], occ);
  const d = doorDir(td);
  const facing: Dir = d === 'up' ? 'down' : d === 'down' ? 'up' : d === 'left' ? 'right' : 'left';
  if (passes.length > 64) passes.splice(0, 32);
  passes.push({ room: a.pos.room, door: door.id, who: a.id, arrive: false }, { room: target.id, door: td.id, who: a.id, arrive: true });
  releaseSeat(state, a.id);
  if (a.id === 'hero' && a.pos.room === SHELF_ROOM && target.id !== VAULT_ROOM) heroLeftStudy(state);
  enteredAt.set(a.id, state.simTime);
  a.pos = { room: target.id, x: spot.x, y: spot.y, dir: facing };
  a.step = undefined;
  a.path = [];
  return true;
}

/** 1 歩踏み出す。成功したら true */
export function tryStep(state: GameState, a: Actor, dir: Dir): boolean {
  if (a.step) return false;
  // 座っている人は、歩き出す前に立つ（席を空ける）
  if (a.seat) releaseSeat(state, a.id);
  a.pos.dir = dir;
  const { dx, dy } = DIRS[dir];
  const nx = a.pos.x + dx;
  const ny = a.pos.y + dy;
  const grid = collisionOf(state, a.pos.room);
  if (ny < 0 || nx < 0 || ny >= grid.length || nx >= grid[0].length || grid[ny][nx]) return false;
  if (occupiedSet(state, a.pos.room, a.id).has(`${nx},${ny}`)) return false;
  if (!fieldStepAllowed(a.id, a.pos, { x: nx, y: ny })) return false;
  a.step = { x: nx, y: ny, p: 0 };
  return true;
}

function dirOf(dx: number, dy: number): Dir {
  return dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up';
}

/** 壁（部屋の外を含む） */
function wallAt(grid: boolean[][], x: number, y: number): boolean {
  return y < 0 || x < 0 || y >= grid.length || x >= grid[0].length || grid[y][x];
}

/** 斜めに 1 歩。角は削らない（縦横どちらかの隣が壁なら通れない）。両隣が人でふさがっている時も通らない */
export function tryDiagonal(state: GameState, a: Actor, dx: number, dy: number, face: Dir): boolean {
  if (a.step) return false;
  const nx = a.pos.x + dx;
  const ny = a.pos.y + dy;
  const grid = collisionOf(state, a.pos.room);
  if (wallAt(grid, nx, ny) || wallAt(grid, nx, a.pos.y) || wallAt(grid, a.pos.x, ny)) return false;
  const occ = occupiedSet(state, a.pos.room, a.id);
  if (occ.has(`${nx},${ny}`)) return false;
  if (occ.has(`${nx},${a.pos.y}`) && occ.has(`${a.pos.x},${ny}`)) return false;
  if (a.seat) releaseSeat(state, a.id);
  a.pos.dir = face;
  if (!fieldStepAllowed(a.id, a.pos, { x: nx, y: ny })) return false;
  a.step = { x: nx, y: ny, p: 0 };
  return true;
}

/** 前の 1 歩の向き（境目で 8 方向がちらつかないようにする。保存しない） */
const lastStep = new Map<string, { dx: number; dy: number }>();

/**
 * 入力の向き（スティックかキーボード）へ 1 歩。斜めに進めない時は、近い方の縦横へ壁沿いに進む。
 * 向きは近い 4 方向で表す。成功したら true
 */
export function stepToward(state: GameState, a: Actor, v: Vec): boolean {
  if (a.step) return false;
  let o = octant(v, lastStep.get(a.id));
  // 斜めに歩けない部屋（B 室の床）：強い方の縦横だけ
  if (o.dx && o.dy && ROOMS[a.pos.room]?.grid4) o = Math.abs(v.x) >= Math.abs(v.y) ? { dx: o.dx, dy: 0 } : { dx: 0, dy: o.dy };
  let face = face4(v, a.pos.dir);
  let ok = false;
  if (o.dx && o.dy) {
    // 向きは斜めの成分のどちらかにする
    if (face !== dirOf(o.dx, 0) && face !== dirOf(0, o.dy)) face = Math.abs(v.x) >= Math.abs(v.y) ? dirOf(o.dx, 0) : dirOf(0, o.dy);
    ok = tryDiagonal(state, a, o.dx, o.dy, face);
    if (!ok) {
      const axes: [number, number][] = Math.abs(v.x) >= Math.abs(v.y) ? [[o.dx, 0], [0, o.dy]] : [[0, o.dy], [o.dx, 0]];
      for (const [x, y] of axes) if ((ok = tryStep(state, a, dirOf(x, y)))) break;
      if (!ok) a.pos.dir = face;
    }
  } else ok = tryStep(state, a, dirOf(o.dx, o.dy));
  const st = (a as Actor).step as Actor['step'];
  if (ok && st) lastStep.set(a.id, { dx: st.x - a.pos.x, dy: st.y - a.pos.y });
  return ok;
}

/** 目的地（同じ部屋のタイル）までの経路を設定 */
export function setPathTo(state: GameState, a: Actor, x: number, y: number): boolean {
  const grid = collisionOf(state, a.pos.room);
  const from = a.step ? { x: a.step.x, y: a.step.y } : { x: a.pos.x, y: a.pos.y };
  let goal = { x, y };
  if (grid[y]?.[x] !== false) goal = nearestFree(grid, goal);
  const path = findPath(grid, from, goal, occupiedSet(state, a.pos.room, a.id));
  if (!path) return false;
  a.path = path;
  return true;
}

/** 別の部屋を含む目的地を設定（route は部屋列） */
export function setRouteTo(state: GameState, a: Actor, roomId: string, spot?: { x: number; y: number }): boolean {
  if (a.pos.room === roomId) {
    a.route = [];
    if (spot) return setPathTo(state, a, spot.x, spot.y);
    return true;
  }
  const route = roomRoute(a.pos.room, roomId, passFn(state, a.id));
  if (!route) return false;
  a.route = route;
  a.path = [];
  return true;
}

function nextDoor(a: Actor): DoorDef | undefined {
  const next = a.route[0];
  if (!next) return undefined;
  return ROOMS[a.pos.room].doors.find((d) => d.to === next);
}

/**
 * 主人公と話している相手（会話の窓が開いている間）。どの場面の動かし方でも、いま踏み出している 1 マスで立ち止まる
 * （2026-12-04 本人の実機：ゲームホールで話しかけているのに、ロザリーが歩いて行ってしまった。ほかの NPC も同じ）
 */
const talkHeld = new Set<string>();
export function holdForTalk(id: string, on: boolean): void { if (on) talkHeld.add(id); else talkHeld.delete(id); }
/**
 * 話す2人が向き合う。座っている人・歩いている途中の人・離れている人（3マスより先）は、そのままにする
 * （夜に招かれた部屋で、相手が背中を向けたまま話していた。クラウン・パークで相手から話しかけてきた時も、2人とも画面の方を向いていた。12-25 通し）
 */
export function faceForTalk(s: GameState, id: CharId, other: CharId = 'hero', near = 3): void {
  const a = s.actors[id];
  const b = s.actors[other];
  if (!a || !b || a.pos.room !== b.pos.room) return;
  const dx = b.pos.x - a.pos.x;
  const dy = b.pos.y - a.pos.y;
  if ((!dx && !dy) || Math.max(Math.abs(dx), Math.abs(dy)) > near) return;
  // 斜めの時は横を向く（背中より、横顔が見えるほうがよい）
  const side = Math.abs(dx) >= Math.abs(dy);
  if (!a.seat && !a.step) a.pos.dir = side ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  if (!b.seat && !b.step) b.pos.dir = side ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'up' : 'down';
}
export const heldForTalk = (id: string): boolean => talkHeld.has(id) || (castHeld.get(id) ?? 0) > 0;
/**
 * 出来事に出ている人（world/presence.ts の freezeCast）。会話の足止めとは別に数える（会話が閉じても、出来事の間は留めたまま。2026-12-18）
 */
const castHeld = new Map<string, number>();
export function holdForCast(id: string, on: boolean): void {
  const n = (castHeld.get(id) ?? 0) + (on ? 1 : -1);
  if (n > 0) castHeld.set(id, n); else castHeld.delete(id);
}

/** 部屋に入った時刻（simTime。扉を通った時も、移された時も。保存しない。world/presence.ts） */
const enteredAt = new Map<string, number>();
export const enteredTime = (id: string): number | undefined => enteredAt.get(id);

/** 最後に歩かせた時刻（simTime。保存しない） */
const movedAt = new Map<string, number>();
/**
 * 留められている人（busyUntil）の、踏み出したままの 1 マスを歩き切らせる（npc/brain.ts の tickNpcs）。
 * 出来事の側が自分で歩かせている間（直前に moveActor を呼んでいる間）は、二重に動かさない。
 * 前は、歩いている途中に話し込みへ留められると、足を上げたまま永久に止まり、「！」が出ているのに場面も始まらなかった
 * （2026-12-30 本人の実機：DAY4 のリビングのロザリーとアレン）
 */
export function finishStep(state: GameState, a: Actor, dt: number, speed: number): void {
  if (!a.step) return;
  const at = movedAt.get(a.id);
  if (at !== undefined && at <= state.simTime && state.simTime - at < 250) return;
  moveActor(state, a, dt, speed, true);
  movedAt.delete(a.id);
}
/** ふだんの行動（npc/brain.ts）で歩かせた分は、数えない（留められた瞬間から、間を置かずに歩き切る） */
export const ownStep = (id: string): void => { movedAt.delete(id); };

/** アクターの移動を dt ミリ秒進める */
export function moveActor(state: GameState, a: Actor, dt: number, speed: number, halt = false): void {
  movedAt.set(a.id, state.simTime);
  if (heldForTalk(a.id)) halt = true;
  // 座っている人が動く時は、先に立つ（席を空ける）
  if (a.seat && (a.step || a.path.length || a.route.length)) releaseSeat(state, a.id);
  let budget = (dt / 1000) * speed;
  let guard = 0;
  while (budget > 0 && guard++ < 8) {
    // halt：いま踏み出している 1 マスだけ歩き切って、その場で立ち止まる（経路は残す）
    if (halt && !a.step) break;
    if (a.step) {
      // 斜めの 1 歩は √2 倍の距離。進み具合（p）を距離で割って、速さを縦横と同じにする
      const len = a.step.x !== a.pos.x && a.step.y !== a.pos.y ? Math.SQRT2 : 1;
      const need = (1 - a.step.p) * len;
      if (budget >= need) {
        budget -= need;
        a.pos.x = a.step.x;
        a.pos.y = a.step.y;
        a.step = undefined;
        // 方向キーを押し続けている間は、余った時間を捨てずにそのまま次の 1 マスへ進む（速度を一定に保つ）
        if (a.intentV && !a.path.length && !a.route.length && !stepToward(state, a, a.intentV)) break;
      } else {
        a.step.p += budget / len;
        budget = 0;
      }
      continue;
    }
    // 経路がなく、部屋間ルートがあれば扉へ向かう
    if (!a.path.length && a.route.length) {
      const door = nextDoor(a);
      if (!door) {
        a.route = [];
        break;
      }
      const room = ROOMS[a.pos.room];
      const tiles = doorApproach(room, door);
      const at = tiles.find((t) => t.x === a.pos.x && t.y === a.pos.y);
      // 扉の前のマスがすべて人で埋まっている時は、その隣からでも通れる（入口で列になって詰まらないようにする）
      const occNow = occupiedSet(state, a.pos.room, a.id);
      const squeeze = !at && tiles.every((t) => occNow.has(`${t.x},${t.y}`)) && tiles.some((t) => Math.abs(t.x - a.pos.x) + Math.abs(t.y - a.pos.y) === 1);
      if (at || squeeze) {
        a.pos.dir = doorDir(door);
        if (enterDoor(state, a, door)) a.route.shift();
        else a.route = [];
        break;
      }
      const grid = collisionOf(state, a.pos.room);
      const occ = occupiedSet(state, a.pos.room, a.id);
      let best: { x: number; y: number }[] | null = null;
      // 人が立っている扉の前のマスは避ける（空いているマスが無い時だけ、そこを目指して隣で待つ）
      const freeTiles = tiles.filter((t) => !occ.has(`${t.x},${t.y}`));
      for (const t of freeTiles.length ? freeTiles : tiles) {
        const p = findPath(grid, a.pos, t, occ);
        if (p && (!best || p.length < best.length)) best = p;
      }
      // 人で道がふさがって回り道も無い時（幅 1 マスの通路で向かい合った時など）は、人を無視した道を進み、
      // 前の人とは下の「行き詰まり」の処理で入れ替わる
      if (!best && a.id !== 'hero') {
        for (const t of tiles) {
          const p = findPath(grid, a.pos, t, new Set());
          if (p && (!best || p.length < best.length)) best = p;
        }
      }
      if (!best) {
        a.route = [];
        break;
      }
      a.path = best;
    }
    if (!a.path.length) break;
    const nxt = a.path[0];
    const dir = dirTo(a.pos.x, a.pos.y, nxt.x, nxt.y);
    if (Math.abs(nxt.x - a.pos.x) + Math.abs(nxt.y - a.pos.y) !== 1) {
      a.path = [];
      break;
    }
    if (tryStep(state, a, dir)) {
      a.path.shift();
      a.blockedAt = undefined;
    } else if (a.id !== 'hero' && swapIfDeadlocked(state, a, nxt)) {
      a.path.shift();
    } else {
      // 前のマスにいる人・入ろうとしている人がいる時（NPC どうし）：
      // - その人がもう別のマスへ歩き出しているなら、すぐ空くので回り道を探さずに待つ
      // - ID の大きい方は少し（0.8 秒）待ってから回り道を探す。2 人が同時に同じ側へよけて、また同時に戻る行き来を防ぐ
      if (a.id !== 'hero') {
        const blocker = Object.values(state.actors).find((o) => o.alive && o.id !== a.id && o.id !== 'hero' && o.pos.room === a.pos.room && ((o.pos.x === nxt.x && o.pos.y === nxt.y) || (o.step?.x === nxt.x && o.step?.y === nxt.y)));
        if (blocker) {
          const leaving = blocker.pos.x === nxt.x && blocker.pos.y === nxt.y && blocker.step && !(blocker.step.x === a.pos.x && blocker.step.y === a.pos.y);
          if (leaving) break;
          if (a.id > blocker.id && state.simTime - (a.blockedAt ?? state.simTime) < 800) break;
        }
      }
      // 塞がれている：少し待って再探索
      const goal = a.path[a.path.length - 1];
      a.path = [];
      if (a.id !== 'hero' && goal) {
        const grid = collisionOf(state, a.pos.room);
        const p = findPath(grid, a.pos, goal, occupiedSet(state, a.pos.room, a.id));
        if (p && p.length && !occupiedSet(state, a.pos.room, a.id).has(`${p[0].x},${p[0].y}`)) a.path = p;
      }
      break;
    }
  }
  a.moving = !!a.step || a.path.length > 0 || a.route.length > 0;
}

/**
 * 行き詰まりの解消：前のマスに立っている NPC と、しばらく（2.5 秒）動けなければ入れ替わる。
 * 幅 1 マスの通路や扉の前で向かい合い、どちらも下がれずに止まり続けるのを防ぐ。主人公とは入れ替わらない。
 */
const DEADLOCK_MS = 2500;
function swapIfDeadlocked(state: GameState, a: Actor, nxt: { x: number; y: number }): boolean {
  if (a.blockedAt === undefined) { a.blockedAt = state.simTime; return false; }
  if (state.simTime - a.blockedAt < DEADLOCK_MS) return false;
  const b = Object.values(state.actors).find((o) => o.alive && o.id !== a.id && o.pos.room === a.pos.room && o.pos.x === nxt.x && o.pos.y === nxt.y);
  if (!b || b.id === 'hero' || b.step || a.step) return false;
  if (b.seat) releaseSeat(state, b.id);
  if (a.seat) releaseSeat(state, a.id);
  const from = { x: a.pos.x, y: a.pos.y };
  a.pos.dir = dirTo(a.pos.x, a.pos.y, nxt.x, nxt.y);
  b.pos.dir = dirTo(b.pos.x, b.pos.y, from.x, from.y);
  a.step = { x: nxt.x, y: nxt.y, p: 0 };
  b.step = { x: from.x, y: from.y, p: 0 };
  b.path = [];
  a.blockedAt = undefined;
  b.blockedAt = undefined;
  return true;
}

export function speedOf(id: CharId): number {
  return id === 'hero' ? CONFIG.npc.heroWalkSpeed : CONFIG.npc.walkSpeed;
}

export function distance(a: Actor, b: Actor): number {
  if (a.pos.room !== b.pos.room) return 999;
  return Math.abs(a.pos.x - b.pos.x) + Math.abs(a.pos.y - b.pos.y);
}

/** a の正面のタイル */
export function facingTile(a: Actor): { x: number; y: number } {
  const d = DIRS[a.pos.dir];
  return { x: a.pos.x + d.dx, y: a.pos.y + d.dy };
}

/** プレイヤーが進もうとした先が扉なら、その扉 */
export function heroDoor(state: GameState, dir: Dir): DoorDef | undefined {
  const a = state.actors.hero;
  return doorAt(ROOMS[a.pos.room], a.pos.x, a.pos.y, dir);
}

/** アクターを部屋の空いている地点に配置 */
export function placeIn(state: GameState, id: CharId, roomId: string, near?: { x: number; y: number }): void {
  const a = state.actors[id];
  const room = ROOMS[roomId];
  const grid = collisionOf(state, roomId);
  const occ = occupiedSet(state, roomId, id);
  const base = near ?? room.spots[0] ?? { x: Math.floor(room.w / 2), y: Math.floor(room.h / 2) };
  const p = nearestFree(grid, base, occ);
  releaseSeat(state, id);
  if (a.pos?.room !== roomId) enteredAt.set(id, state.simTime);
  a.pos = { room: roomId, x: p.x, y: p.y, dir: 'down' };
  a.step = undefined;
  a.path = [];
  a.route = [];
  a.moving = false;
}

/** その部屋で、その人が使える席かどうかの判定（立つ位置へ歩いて行ける席で、房の中の椅子は本人の房だけ） */
/** 低い席（ソファ・長椅子）。腰を痛めている間は座らない（core/lifeScenes.ts avoidsLowSeat） */
const LOW_SEAT = /sofa|bench|couch/;

export function seatUsable(state: GameState, who: CharId, roomId: string): (seat: Seat) => boolean {
  const grid = collisionOf(state, roomId);
  return (seat) => {
    const t = seatTile(seat);
    return grid[t.y]?.[t.x] === false && seatAllowed(state, who, roomId, seat) && !(LOW_SEAT.test(seat.prop) && avoidsLowSeat(state, who));
  };
}

/** 房の中で寝起きするマス（寝台の脇。そこへ歩いて行けない時は、房の中か、いちばん近い通れるマス） */
export function cellSleepTile(state: GameState, c: CellRef): { x: number; y: number } {
  const grid = collisionOf(state, c.room);
  const spots = cellSpots(c);
  return spots.find((t) => grid[t.y]?.[t.x] === false) ?? nearestFree(grid, spots[spots.length - 1]);
}

/** 寝起きする場所（部屋とマス）。生活棟は自分の個室、奈落棟は自分の房の寝台の脇 */
export function homeSpot(state: GameState, who: CharId): { room: string; spot?: { x: number; y: number } } {
  const room = homeOf(state, who);
  const c = cellOf(state, who);
  return { room, spot: c ? cellSleepTile(state, c) : ROOMS[room]?.spots[0] };
}

/** 寝起きする場所へ置く（消灯、起床、棟分けの直後） */
export function placeHome(state: GameState, who: CharId): void {
  const h = homeSpot(state, who);
  placeIn(state, who, h.room, cellOf(state, who) ? h.spot : undefined);
}

/**
 * 無くなった部屋、使わなくなった部屋（以前の房の部屋 cell_p01〜）にいる人を、寝起きする場所へ移す。
 * 古いセーブを読んだ時と、場面の切り替えで呼ぶ。動かした人がいれば true。
 */
export function relocateStranded(state: GameState): boolean {
  let moved = false;
  for (const id of ALL_IDS) {
    const a = state.actors[id];
    if (!a?.alive) continue;
    // 新しい館の構成で外した部屋（RETIRED_ROOMS）にいる人は、決めた移し先へ。入れない時は寝起きする場所へ
    if (ROOMS[a.pos.room] && isRetired(a.pos.room)) {
      const dest = RETIRED_ROOMS[a.pos.room];
      if (canEnter(state, id, dest)) placeIn(state, id, dest); else placeHome(state, id);
      a.goal = undefined;
      moved = true;
      continue;
    }
    // 行き先が外した部屋になっている予定は取り消す（外した部屋へは歩いて行けない）
    const goalRoom = (a.goal as { room?: string } | undefined)?.room;
    if (goalRoom && isRetired(goalRoom)) { a.goal = undefined; a.path = []; a.route = []; }
    if (a.route?.some((r) => isRetired(r))) { a.path = []; a.route = []; }
    if (ROOMS[a.pos.room] && !/^cell_p\d+$/.test(a.pos.room)) {
      // 部屋の形が変わった（リビングの差し替えなど）：立っている所が壁や家具の中なら、そばの歩ける所へ。古い道順と目当ては取り消す
      const grid = collisionOf(state, a.pos.room);
      const blocked = (p: { x: number; y: number }) => grid[p.y]?.[p.x] !== false;
      // 座っていた席が無くなった（談話室・書斎の差し替えなど）人は立たせてから
      if (a.seat && !furnitureOf(a.seat.room)?.seats.some((q) => q.id === a.seat!.id)) { releaseSeat(state, id); a.seat = undefined; }
      if (!a.seat && blocked(a.pos)) {
        const room = ROOMS[a.pos.room];
        placeIn(state, id, a.pos.room, { x: Math.min(room.w - 1, Math.max(0, a.pos.x)), y: Math.min(room.h - 1, Math.max(0, a.pos.y)) });
        moved = true;
      }
      if (a.path?.some(blocked)) { a.path = []; a.step = undefined; }
      const spot = (a.goal as { room?: string; spot?: { x: number; y: number } } | undefined);
      if (spot?.spot && spot.room && ROOMS[spot.room] && (collisionOf(state, spot.room)[spot.spot.y]?.[spot.spot.x] !== false)) { a.goal = undefined; a.path = []; a.route = []; }
      // 自分の寝起きする場所へ歩いて戻れない所（入れない部屋に囲まれた所）に残っている人も、寝起きする場所へ移す
      // DAY1 の待機の間は、全員がホールから出られないのが正しい（個室へ移すと、そこから出られなくなる。2026-12-23）
      if (hallWaiting(state)) { if (a.pos.room !== WAIT_ROOM) { placeIn(state, id, WAIT_ROOM); a.goal = undefined; moved = true; } continue; }
      const home = homeOf(state, id);
      if (a.pos.room !== home && ROOMS[home] && roomRoute(a.pos.room, home, passFn(state, id)) === null) { placeHome(state, id); a.goal = undefined; moved = true; }
      continue;
    }
    placeHome(state, id);
    moved = true;
  }
  return moved;
}

/**
 * 閉じ込めの救済（2026-11-29 実機の「たまに動けなくなって詰む」）：今いるマスの上下左右がどれも歩けない（壁・家具・閉じた扉。人は数えない）時、
 * 一番近い「上下左右のどれかへ歩ける床」のマスへ移す。動かしたら true。人に囲まれた時は、押し続けると入れ替わる（FieldScene）
 */
export function rescueTrapped(state: GameState, id: CharId): boolean {
  const a = state.actors[id];
  if (!a?.alive || a.step || a.seat) return false;
  const grid = collisionOf(state, a.pos.room);
  const free = (x: number, y: number) => grid[y]?.[x] === false;
  const open = (x: number, y: number) => free(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => free(x + dx, y + dy));
  if (open(a.pos.x, a.pos.y)) return false;
  const occ = occupiedSet(state, a.pos.room, id);
  const seen = new Set([`${a.pos.x},${a.pos.y}`]);
  const q = [{ x: a.pos.x, y: a.pos.y }];
  while (q.length) {
    const p = q.shift()!;
    if (open(p.x, p.y) && !occ.has(`${p.x},${p.y}`)) {
      a.pos = { ...a.pos, x: p.x, y: p.y };
      a.path = [];
      a.route = [];
      return true;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = p.x + dx, y = p.y + dy;
      if (y < 0 || x < 0 || y >= grid.length || x >= grid[0].length || seen.has(`${x},${y}`)) continue;
      seen.add(`${x},${y}`);
      q.push({ x, y });
    }
  }
  return false;
}

export type NearbyAction = { kind: 'stand' } | { kind: 'sit'; seat: Seat } | { kind: 'bed' };

/**
 * 話す相手も調べる物もない時に、その場でできること（主人公の行動ボタン）。
 * 座っていれば「立つ」、自分の房の寝台の脇なら「寝台」、空いている椅子のそばなら「座る」。
 */
export function nearbyAction(state: GameState, who: CharId = 'hero'): NearbyAction | null {
  const a = state.actors[who];
  if (!a?.alive || a.step) return null;
  if (a.seat) return { kind: 'stand' };
  const c = cellOf(state, who);
  if (c && c.room === a.pos.room) {
    const t = cellSleepTile(state, c);
    if (Math.abs(t.x - a.pos.x) + Math.abs(t.y - a.pos.y) <= 1) return { kind: 'bed' };
  }
  const occ = occupiedSet(state, a.pos.room, who);
  const usable = seatUsable(state, who, a.pos.room);
  // 立つ位置に他の人がいる椅子には座れない
  const seat = seatTargetAt(state, a.pos.room, { x: a.pos.x, y: a.pos.y }, a.pos.dir, (s) => { const t = seatTile(s); return usable(s) && !occ.has(`${t.x},${t.y}`); });
  return seat ? { kind: 'sit', seat } : null;
}
