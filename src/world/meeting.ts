/**
 * 会議室 A・B・C（ゲームホールの左右の壁の先。会議室・受付室の完成素材 v1、docs/meeting.md）。
 *
 * - 作戦時間・会場の時間の相談は、この部屋の中で行う（相談室 A/B/C ＝ src/data/match_talk.json の rooms の id）。
 * - 入った人は円卓の 4 席に座る。席が埋まっていれば、立ち位置 2 つ（納品の standing_positions）に立つ。定員 6。
 * - 席は予約してから接近位置へ歩き、着いたら座る（座った人は通路をふさがない：furniture.json の seatedOffPath）。
 *   立つ時は離席の位置（exit）を通ってから歩き出す。
 * - 入口の前（apron）・椅子の後ろの通路・奥の通路は待つ場所にしない（立ち位置以外では止まらない）。
 * DOM にも Phaser にも依存しない。
 */
import type { CharId } from '../data/characters';
import type { Actor, GameState } from '../core/types';
import { furnitureOf } from './furniture';
import { ROOMS } from './maps';
import { seatOf, reserveSeat, seatTile, sitDown, releaseSeat } from './seats';
import { actorsIn, collisionOf, moveActor, placeIn, seatUsable, setPathTo, setRouteTo, speedOf } from './sim';
import { nearestFree } from './path';

const T = 64;
/** 歩く速さ（渡さなければ、その人のふだんの速さ） */
type Speed = (a: Actor, dt: number) => number;
const normalSpeed: Speed = (a) => speedOf(a.id);
/** 相談室の id（A/B/C）と部屋の id */
export const MEETING_MAPS: Record<string, string> = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' };
export const MEETING_ROOM_IDS = Object.values(MEETING_MAPS);
/** 会議室の部屋か */
export const isMeetingRoom = (room: string | undefined | null): boolean => !!room && MEETING_ROOM_IDS.includes(room);
/** 部屋 id → 相談室の id（A/B/C）。会議室でなければ null */
export const meetingLetter = (room: string | undefined | null): string | null => Object.keys(MEETING_MAPS).find((k) => MEETING_MAPS[k] === room) ?? null;
/** 会議室の定員（4 席＋立ち位置 2。納品の capacity.total） */
export const MEETING_CAPACITY = furnitureOf('meeting_a')?.capacity?.total ?? 6;
/** ゲームホールの、会議室への扉 */
export const HALL = 'main_arena';
export const hallDoorOf = (letter: string) => ROOMS[HALL].doors.find((d) => d.to === MEETING_MAPS[letter]);

/** 足元のピクセル → マス（足元はマスの上から 54px。縦は一番近いマス） */
export const footTile = (px: number, py: number) => ({ x: Math.floor(px / T), y: Math.max(0, Math.round((py - 54) / T)) });

/** 立ち位置のマス（納品の standing_positions） */
export function standingTiles(room: string): { x: number; y: number; id: string }[] {
  return (furnitureOf(room)?.standing ?? []).map((p) => ({ ...footTile(p.at[0], p.at[1]), id: p.id }));
}

/** 立ち位置の予約（保存しない。作戦時間・会場の時間の間だけ使う） */
const standClaims = new Map<string, CharId>();
const claimKey = (room: string, id: string) => `${room}:${id}`;

/** その人が予約している立ち位置 */
function myStanding(room: string, who: CharId): { x: number; y: number; id: string } | null {
  return standingTiles(room).find((t) => standClaims.get(claimKey(room, t.id)) === who) ?? null;
}

/** 立ち位置の予約を放す */
export function releaseStanding(who: CharId): void {
  for (const [k, v] of standClaims) if (v === who) standClaims.delete(k);
}

/** 部屋にいない人・脱落した人の立ち位置の予約を消す */
function sweepStanding(state: GameState): void {
  for (const [k, v] of standClaims) {
    const room = k.slice(0, k.indexOf(':'));
    const a = state.actors[v];
    if (!a?.alive || a.pos.room !== room) standClaims.delete(k);
  }
}

/** 会議室にいる人の数（座っている人と立っている人。入りかけの人も数える） */
export const occupantsOf = (state: GameState, room: string): CharId[] => actorsIn(state, room).map((a) => a.id);

/** 会議室に入れるか（定員 6） */
export const hasRoom = (state: GameState, room: string, who: CharId): boolean => {
  const inside = occupantsOf(state, room);
  return inside.includes(who) || inside.length < MEETING_CAPACITY;
};

/** その人が会議室の中で落ち着いているか（席に座っているか、立ち位置に立っている） */
export function settled(state: GameState, who: CharId, letter: string): boolean {
  const a = state.actors[who];
  const room = MEETING_MAPS[letter];
  if (!a || a.pos.room !== room || a.step) return false;
  if (a.seat?.room === room) return true;
  const st = myStanding(room, who);
  return !!st && a.pos.x === st.x && a.pos.y === st.y;
}

/**
 * NPC を会議室へ歩かせ、席（空いていなければ立ち位置）に着かせる。毎フレーム呼ぶ。
 * 部屋の外にいる間は部屋への道を歩く。部屋に入ったら席を予約して接近位置へ、着いたら座る。
 */
export function walkToMeeting(state: GameState, a: Actor, letter: string, dt: number, speed: Speed = normalSpeed): void {
  const room = MEETING_MAPS[letter];
  if (!room) return;
  sweepStanding(state);
  if (a.pos.room !== room) {
    releaseStanding(a.id);
    if (!a.step && !a.path.length && !a.route.length) setRouteTo(state, a, room);
    moveActor(state, a, dt, speed(a, dt));
    return;
  }
  if (a.seat?.room === room) return;
  if (a.step) { moveActor(state, a, dt, speed(a, dt)); return; }
  const mine = seatOf(state, a.id);
  let goal: { x: number; y: number } | null = null;
  if (mine && mine.room === room) goal = seatTile(mine.seat);
  else {
    const st = myStanding(room, a.id);
    if (!st) {
      // 空いた席を予約する（入口に近い席から）。席が無ければ、空いている立ち位置
      const seat = reserveSeat(state, a.id, room, { near: { x: a.pos.x, y: a.pos.y }, usable: seatUsable(state, a.id, room) });
      if (seat) goal = seatTile(seat);
      else {
        const free = standingTiles(room).find((t) => !standClaims.has(claimKey(room, t.id)));
        if (free) { standClaims.set(claimKey(room, free.id), a.id); goal = free; }
      }
    } else goal = st;
  }
  if (!goal) return;
  if (a.pos.x === goal.x && a.pos.y === goal.y) {
    a.path = [];
    if (mine && mine.room === room) sitDown(state, a.id);
    else a.pos.dir = 'down';
    return;
  }
  if (!a.path.length) setPathTo(state, a, goal.x, goal.y);
  moveActor(state, a, dt, speed(a, dt));
}

/**
 * 会議室から出てホールへ戻る（相談が終わった人・解散した人）。毎フレーム呼ぶ。
 * 座っていれば立って離席の位置を通り、入口からホールへ出る。ホールに出たら spot へ。戻り値：ホールに着いて歩き終えたら true
 */
export function walkOutOfMeeting(state: GameState, a: Actor, dt: number, spot?: { x: number; y: number }, speed: Speed = normalSpeed): boolean {
  if (!isMeetingRoom(a.pos.room)) return true;
  releaseStanding(a.id);
  if (a.seat || seatOf(state, a.id)) {
    const mine = seatOf(state, a.id);
    releaseSeat(state, a.id);
    // 離席の位置（exit）へ一歩出てから歩く
    const ex = mine?.seat.exit;
    if (ex) { const t = footTile(ex[0], ex[1]); setPathTo(state, a, t.x, t.y); }
  }
  if (!a.step && !a.path.length && !a.route.length) setRouteTo(state, a, HALL, spot);
  moveActor(state, a, dt, speed(a, dt));
  return false;
}

/**
 * 場面の終わり（作戦時間・会場の時間が終わった）に、会議室に残っている人をホールの入口の前へ移す（歩かせない）。
 */
export function clearMeetingRooms(state: GameState): void {
  for (const room of MEETING_ROOM_IDS) {
    for (const a of actorsIn(state, room)) {
      const door = ROOMS[HALL].doors.find((d) => d.to === room);
      const g = collisionOf(state, HALL);
      // 入口の前（左右の壁の扉は横へ 2 マス、上の壁の扉は下へ 2 マス）
      const near = door ? nearestFree(g, door.dir === 'up' ? { x: door.tiles[1]?.x ?? door.tiles[0].x, y: door.tiles[0].y + 2 } : { x: door.tiles[0].x + (door.dir === 'left' ? 2 : -2), y: door.tiles[0].y + 1 }) : undefined;
      placeIn(state, a.id, HALL, near);
    }
  }
  standClaims.clear();
}

/** ホールの中で、会議室の入口までの近さ（マス。部屋の中にいれば 0、別の会議室にいれば遠い） */
export function distToMeeting(state: GameState, who: CharId, letter: string): number {
  const p = state.actors[who].pos;
  if (p.room === MEETING_MAPS[letter]) return 0;
  const door = hallDoorOf(letter);
  if (!door) return 999;
  if (isMeetingRoom(p.room)) {
    const other = hallDoorOf(meetingLetter(p.room)!);
    return other ? 10 + Math.abs(other.tiles[0].x - door.tiles[0].x) + Math.abs(other.tiles[0].y - door.tiles[0].y) : 999;
  }
  if (p.room !== HALL) return 999;
  return Math.min(...door.tiles.map((t) => Math.abs(t.x - p.x) + Math.abs(t.y - p.y)));
}
