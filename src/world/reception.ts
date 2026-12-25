/**
 * 受付室（ゲームホールの上の扉の先。会議室・受付室の完成素材 v1、docs/meeting.md）。
 *
 * - 左の待機 3 枠、中央の受付位置、右側の退出の道（受付位置 → 右 → 右下 → 入口の前 → ホール）。
 * - 待機枠は入室の前に予約する。3 枠が埋まっていれば 4 番目は作らない（その人は来ない。入口や退出の道に並ばせない）。
 * - 営業中（open）／対応中（busy：受付位置で誰かが受付中）／休止中（closed）。休止中は受付の操作と待機枠の新しい予約を止める。
 *   営業の時間は**暫定**で 9:00〜21:00 の自由時間だけ（集合・競技・奈落マッチの 18:00〜19:00・消灯の間は休止）。
 * - 受付係（reception_clerk）は受付台の奥に立つ係員。参加者でも進行役でもない別の役（絵は受付係の専用の待機の絵 characters/reception_clerk、2026-11-30。
 *   FieldScene が furniture.json の staff から描く。歩かない・当たり判定を持たない）。
 * - 受付でできることは、いまある機能だけ（大会の掲示を見る）。未設計のお題選択・交換のルールは足さない（docs/meeting.md）。
 * - 競技の会場の時間に、その競技が窓口を使う時（ui/hall.ts の HallHooks.desk）は「管理人の窓口」として開く（setDeskSession。
 *   本人の決定 2026-12-01：メダルは管理人に払ってヒント・少しの有利を受ける。core/desk.ts）。営業の時間の外でも開き、受付係は管理人として応じる。
 * DOM にも Phaser にも依存しない。
 */
import type { CharId } from '../data/characters';
import type { Actor, GameState } from '../core/types';
import { clockMinutes, CLOCK } from '../core/clock';
import { furnitureOf, receptionCounterOn } from './furniture';
import { footTile, HALL } from './meeting';
import { collisionOf, moveActor, placeIn, setPathTo, setRouteTo, speedOf } from './sim';
import { ROOMS } from './maps';
import { nearestFree } from './path';

export const RECEPTION = 'reception';
export type ReceptionStatus = 'open' | 'busy' | 'closed';

export interface ReceptionState {
  /** 待機枠（上から q1・q2・q3）。null は空き */
  queue: (CharId | null)[];
  /** 受付位置で受付中の人 */
  serving: CharId | null;
  /** 受付が終わる時刻（シミュレーション時間。主人公は画面を閉じるまで） */
  until: number;
  /** 受付を終えて、右側の退出の道を歩いている人（何番目の点まで来たか） */
  leaving: Partial<Record<CharId, number>>;
}

const F = furnitureOf(RECEPTION);
/** 待機 3 枠のマス（納品の (250,350)・(250,440)・(250,530) の足元に一番近いマス） */
export const QUEUE_TILES = (F?.queues?.[0]?.points ?? []).map(([x, y]) => footTile(x, y));
export const QUEUE_CAPACITY = F?.queues?.[0]?.capacity ?? 3;
/** 受付位置のマス（納品の (640,435)） */
export const SERVICE_TILE = F?.service ? footTile(F.service.at[0], F.service.at[1]) : { x: 10, y: 6 };
/** 退出の道（納品の exit_via：右 (1010,435) → 右下 (1010,550) → 入口の前 (640,575)） */
export const EXIT_TILES = (F?.service?.exitVia ?? []).map(([x, y]) => footTile(x, y));
/** 1 人の受付にかかる時間（NPC。ミリ秒、シミュレーション時間） */
export const SERVICE_MS = 6000;
/** 順番が来た主人公が受付台へ来るまで待つ時間 */
export const HERO_TURN_MS = 20_000;
/** 営業の時間（暫定）：自由時間のうち 9:00〜20:30（入浴の始まりまで）。奈落マッチの間（watch）は休止 */
const OPEN_PHASES = new Set(['morning', 'house', 'night']);
export const OPEN_FROM = CLOCK.free;
export const OPEN_TO = CLOCK.bath;

export function recState(state: GameState): ReceptionState {
  if (!state.reception) state.reception = { queue: Array(QUEUE_CAPACITY).fill(null), serving: null, until: 0, leaving: {} };
  const r = state.reception;
  while (r.queue.length < QUEUE_CAPACITY) r.queue.push(null);
  r.leaving ??= {};
  return r;
}

/** 営業の時間か（休止中でなければ true） */
/** 競技の会場の時間に、管理人の窓口として開いているか（保存しない。会場の時間が始まる度に画面側が入れる） */
let deskSession = false;
export function setDeskSession(on: boolean): void { deskSession = on; }
export const deskSessionOn = (): boolean => deskSession;

export function receptionOpen(state: GameState): boolean {
  // 受付台を片付けている競技の間（world/furniture.ts の setReceptionCounter）は、窓口も無い
  if (!receptionCounterOn()) return false;
  if (deskSession) return true;
  if (!OPEN_PHASES.has(state.phase)) return false;
  const m = clockMinutes(state);
  return m >= OPEN_FROM && m < OPEN_TO;
}

export function receptionStatus(state: GameState): ReceptionStatus {
  if (!receptionOpen(state)) return 'closed';
  return recState(state).serving ? 'busy' : 'open';
}

/** 待機枠の何番目にいるか（いなければ -1） */
export const queueIndex = (state: GameState, who: CharId): number => recState(state).queue.indexOf(who);
/** 空いている待機枠があるか（休止中は false） */
export const canQueue = (state: GameState): boolean => receptionOpen(state) && recState(state).queue.some((q) => q === null);

/**
 * 待機枠を予約する（入室の前）。取れた枠の番号、すでに持っていればその番号。
 * 休止中は 'closed'、3 枠とも埋まっていれば 'full'（4 番目は作らない）
 */
export function reserveQueue(state: GameState, who: CharId): number | 'closed' | 'full' {
  const r = recState(state);
  const i = r.queue.indexOf(who);
  if (i >= 0) return i;
  if (r.serving === who) return 0;
  if (!receptionOpen(state)) return 'closed';
  const free = r.queue.indexOf(null);
  if (free < 0) return 'full';
  r.queue[free] = who;
  compact(r);
  return r.queue.indexOf(who);
}

/** 待機枠を詰める（前が空いたら、後ろの人が前の枠へ進む） */
function compact(r: ReceptionState): void {
  const q = r.queue.filter((x): x is CharId => !!x);
  r.queue = [...q, ...Array(QUEUE_CAPACITY - q.length).fill(null)];
}

/** 受付から外す（待機枠・受付中・退出中のどれでも） */
export function releaseReception(state: GameState, who: CharId): void {
  const r = recState(state);
  r.queue = r.queue.map((x) => (x === who ? null : x));
  compact(r);
  if (r.serving === who) { r.serving = null; r.until = 0; }
  delete r.leaving[who];
}

/** 主人公の受付が済んだ（画面を閉じた） */
export function finishHeroService(state: GameState): void {
  const r = recState(state);
  if (r.serving === 'hero') { r.serving = null; r.until = 0; }
}

/** 主人公を受付位置で受け付ける（誰も待っていない・受付中でない時）。受け付けたら true */
export function serveHeroNow(state: GameState): boolean {
  const r = recState(state);
  if (!receptionOpen(state)) return false;
  if (r.serving === 'hero') return true;
  if (r.serving) return false;
  // 先に待っている人：受付室の中に着いている人だけ数える（ホールから向かっている途中の人は、着いたら後ろに並ぶ）
  const ahead = r.queue.filter((x) => x && x !== 'hero' && state.actors[x]?.pos.room === RECEPTION);
  if (ahead.length) return false;
  releaseReception(state, 'hero');
  r.serving = 'hero';
  r.until = Number.POSITIVE_INFINITY;
  return true;
}

/** NPC が受付に向かう用事か */
export const goingToReception = (a: Actor): boolean => a.goal?.note === 'reception';

/** 主人公への知らせ（画面側で出す。保存しない） */
export type ReceptionEvent = { type: 'heroTurn' } | { type: 'heroMissed' } | { type: 'heroClosed' };
const events: ReceptionEvent[] = [];
export function drainReceptionEvents(): ReceptionEvent[] {
  return events.splice(0);
}

const at = (a: Actor, t: { x: number; y: number }) => a.pos.x === t.x && a.pos.y === t.y && !a.step;

/** その人を、受付を終えた（受けられなかった）ものとしてホールへ出す */
function sendOut(state: GameState, a: Actor): void {
  releaseReception(state, a.id);
  if (a.id === 'hero') return;
  a.goal = { kind: 'goto', room: HALL, note: 'reception_done', until: state.simTime + 60_000 };
  a.path = [];
  setRouteTo(state, a, HALL);
}

/**
 * 受付の進行（毎フレーム。npc/brain.ts の tickNpcs の最初に呼ぶ）。
 * - 部屋にいない人・用事が変わった人の予約を消す。休止になったら待っている人を帰す
 * - 受付位置が空いたら、待機枠の先頭の人を受付位置へ。後ろの人は前の枠へ進む
 * - 受付室の中にいる、受付の用事の NPC を歩かせる（brain の普通の動きはこの人たちを動かさない）
 */
export function tickReception(state: GameState, dt: number): void {
  const r = recState(state);
  const open = receptionOpen(state);
  // 予約の点検
  const keep = (id: CharId | null): boolean => {
    if (!id) return false;
    const a = state.actors[id];
    if (!a?.alive) return false;
    if (id === 'hero') return a.pos.room === RECEPTION;
    // まだ部屋の外：受付へ向かっている間だけ（ホールから来る）
    return goingToReception(a);
  };
  for (const id of [...r.queue, r.serving]) if (id && !keep(id)) releaseReception(state, id);
  for (const id of Object.keys(r.leaving) as CharId[]) if (state.actors[id]?.pos.room !== RECEPTION) delete r.leaving[id];
  if (!open) {
    // 休止：待っている人・受付中の人を帰す（主人公には知らせる）
    for (const id of [...r.queue, r.serving]) {
      if (!id) continue;
      if (id === 'hero') { releaseReception(state, 'hero'); events.push({ type: 'heroClosed' }); continue; }
      const a = state.actors[id];
      if (a.pos.room === RECEPTION) { releaseReception(state, id); r.leaving[id] = EXIT_TILES.length - 1; }
      else sendOut(state, a);
    }
  }
  // 受付位置が空いた：先頭の人を呼ぶ（その人が待機枠の先頭に着いていれば）
  if (open && !r.serving && r.queue[0]) {
    const id = r.queue[0];
    const a = state.actors[id];
    if (a.pos.room === RECEPTION && (id === 'hero' || at(a, QUEUE_TILES[0]))) {
      r.serving = id;
      r.queue[0] = null;
      compact(r);
      if (id === 'hero') {
        r.until = state.simTime + HERO_TURN_MS;
        setPathTo(state, a, SERVICE_TILE.x, SERVICE_TILE.y);
        events.push({ type: 'heroTurn' });
      } else r.until = Number.POSITIVE_INFINITY;
    }
  }
  // 順番が来たのに受付台へ来ない主人公は、順番を外す
  if (r.serving === 'hero' && r.until !== Number.POSITIVE_INFINITY && state.simTime > r.until && !at(state.actors.hero, SERVICE_TILE)) {
    releaseReception(state, 'hero');
    events.push({ type: 'heroMissed' });
  }
  // NPC を歩かせる
  for (const a of Object.values(state.actors)) {
    if (!a.alive || a.id === 'hero' || a.pos.room !== RECEPTION) continue;
    const leaving = r.leaving[a.id];
    if (leaving !== undefined) {
      // 退出の道：右 → 右下 → 入口の前の順に歩き、最後に扉からホールへ
      if (a.step || a.path.length) { moveActor(state, a, dt, speedOf(a.id)); continue; }
      const next = EXIT_TILES[leaving];
      if (!next || at(a, EXIT_TILES[EXIT_TILES.length - 1])) { delete r.leaving[a.id]; sendOut(state, a); moveActor(state, a, dt, speedOf(a.id)); continue; }
      if (at(a, next)) { r.leaving[a.id] = leaving + 1; continue; }
      if (!setPathTo(state, a, next.x, next.y)) r.leaving[a.id] = leaving + 1;
      moveActor(state, a, dt, speedOf(a.id));
      continue;
    }
    if (!goingToReception(a)) continue;
    let goal: { x: number; y: number } | null = null;
    if (r.serving === a.id) {
      goal = SERVICE_TILE;
      if (at(a, SERVICE_TILE)) {
        a.pos.dir = 'up';
        if (r.until === Number.POSITIVE_INFINITY) r.until = state.simTime + SERVICE_MS;
        else if (state.simTime >= r.until) {
          // 受付が済んだ：右側の退出の道へ
          r.serving = null;
          r.until = 0;
          r.leaving[a.id] = 0;
          state.flags[`rcp:${state.day}:${a.id}`] = true;
        }
        continue;
      }
    } else {
      const i = r.queue.indexOf(a.id);
      if (i < 0) { sendOut(state, a); moveActor(state, a, dt, speedOf(a.id)); continue; }
      goal = QUEUE_TILES[i];
      if (at(a, goal)) { a.pos.dir = 'up'; a.path = []; continue; }
    }
    if (!a.step && (!a.path.length || a.path[a.path.length - 1].x !== goal.x || a.path[a.path.length - 1].y !== goal.y)) setPathTo(state, a, goal.x, goal.y);
    moveActor(state, a, dt, speedOf(a.id));
  }
}

/**
 * 窓口の時間の終わり：受付室にいる人をホールの入口の前へ出し、待機枠・受付中・用事を消す（会場の時間の後に、受付室に取り残さない）
 */
export function clearReception(state: GameState): void {
  const r = recState(state);
  r.queue = Array(QUEUE_CAPACITY).fill(null);
  r.serving = null;
  r.until = 0;
  r.leaving = {};
  const door = ROOMS[HALL].doors.find((d) => d.to === RECEPTION);
  const g = collisionOf(state, HALL);
  for (const a of Object.values(state.actors)) {
    if (!a.alive) continue;
    const note = a.goal?.note;
    if (note === 'reception' || note === 'reception_done') { a.goal = undefined; a.path = []; a.route = []; }
    if (a.pos.room !== RECEPTION) continue;
    const near = door ? nearestFree(g, { x: door.tiles[0].x, y: door.tiles[0].y + 2 }) : undefined;
    placeIn(state, a.id, HALL, near);
  }
}
