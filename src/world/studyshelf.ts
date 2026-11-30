/**
 * 書斎の隠し本棚（左の壁の可動棚。談話室・書斎 完成素材 v1、docs/talk_study.md）。生活棟の裏ゲーム（賢者の金庫）の入口。
 * - 開ける時：手帳で並べ方が分かっていて（解放済み）、主人公が本棚の金具を押すと決めた時だけ（ui/backgames.ts の lockInspect）。
 *   入室しただけ、一度調べただけでは開かない。開けたことの記録は backGames.living.openedDay
 * - 開いている間：主人公が書斎にいる間だけ。主人公が書斎を出ると閉じる（通路に人がいる間は閉めない）。次に来た時は、本棚の金具を押せばまた開く
 * - 通れる時：開き切った時だけ。開け閉めの途中と閉じている時は、通路（横 1〜2・縦 5〜7）を全部ふさぐ
 * - 時間は simTime。状態は state.studyShelf。flags.study_shelf_open は「開き切っている」の写し（通路の奥の調べる所を出し分ける）
 * DOM にも Phaser にも依存しない。
 */
import type { GameState } from '../core/types';
import { FURNITURE, type StudyShelfDef } from './furniture';
import { wallTiles, type Tile } from './furnitureGrid';

export const SHELF_ROOM = 'study';
/** 隠し本棚の奥の部屋（隠し金庫室）。主人公がここにいる間は、書斎にいるのと同じに扱い、本棚を開けたままにする */
export const VAULT_ROOM = 'secret_vault';
const inShelfRooms = (s: GameState): boolean => s.actors.hero.pos.room === SHELF_ROOM || s.actors.hero.pos.room === VAULT_ROOM;
export type ShelfMode = 'open' | 'closed' | 'opening' | 'closing';
export const OPEN_FLAG = 'study_shelf_open';

export const studyShelfDef = (): StudyShelfDef | undefined => FURNITURE[SHELF_ROOM]?.shelf;

/** 通路のマス（納品の clear_floor_range。足元がこの中のマス） */
export function passageTiles(): Tile[] {
  const d = studyShelfDef();
  if (!d) return [];
  const xs = d.floor.map((p) => p[0]);
  const ys = d.floor.map((p) => p[1]);
  const out: Tile[] = [];
  for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) {
    const fx = x * 64 + 32;
    const fy = y * 64 + 54;
    if (fx >= Math.min(...xs) && fx <= Math.max(...xs) && fy >= Math.min(...ys) && fy <= Math.max(...ys)) out.push({ x, y });
  }
  return out;
}

function occupied(s: GameState): boolean {
  const set = new Set(passageTiles().map((t) => `${t.x},${t.y}`));
  return Object.values(s.actors).some((a) => a.alive && a.pos.room === SHELF_ROOM && (set.has(`${a.pos.x},${a.pos.y}`) || (!!a.step && set.has(`${a.step.x},${a.step.y}`))));
}

/** 本棚を開けたいか：主人公が書斎の中で金具を押し、まだ書斎にいる */
const wanted = (s: GameState): boolean => !!s.studyShelf?.want && inShelfRooms(s);

/** いまの本棚の状態（時刻と決まりに合わせて進めてから返す） */
export function studyShelfMode(s: GameState): ShelfMode {
  const def = studyShelfDef();
  if (!def) return 'closed';
  const g = (s.studyShelf ??= { mode: 'closed', t: s.simTime, want: false });
  if (g.want && !inShelfRooms(s)) g.want = false;
  if ((g.mode === 'opening' || g.mode === 'closing') && s.simTime - g.t >= def.ms) g.mode = g.mode === 'opening' ? 'open' : 'closed';
  const want = wanted(s);
  if (want && g.mode === 'closed') { g.mode = 'opening'; g.t = s.simTime; }
  else if (!want && g.mode === 'open' && !occupied(s)) { g.mode = 'closing'; g.t = s.simTime; }
  const flag = g.mode === 'open';
  if (!!s.flags[OPEN_FLAG] !== flag) { if (flag) s.flags[OPEN_FLAG] = true; else delete s.flags[OPEN_FLAG]; }
  return g.mode;
}

/** 金具を押した：本棚を開け始める（解放済みかどうかは呼ぶ側で確かめる） */
export function requestShelfOpen(s: GameState): void {
  studyShelfMode(s);
  s.studyShelf!.want = true;
  studyShelfMode(s);
}

/** 主人公が書斎を出た（world/sim.ts の enterDoor）：閉める（奥の隠し金庫室へ進んだ時は呼ばない） */
export function heroLeftStudy(s: GameState): void {
  if (s.studyShelf) s.studyShelf.want = false;
}

/** 開き具合（0 = 閉じた、1 = 開き切った） */
export function studyShelfOpenness(s: GameState): number {
  const def = studyShelfDef();
  const m = studyShelfMode(s);
  if (!def || m === 'closed') return 0;
  if (m === 'open') return 1;
  const k = Math.min(1, Math.max(0, (s.simTime - s.studyShelf!.t) / def.ms));
  return m === 'opening' ? k : 1 - k;
}

/** 本棚がふさぐマス：開き切っている時は無し。閉じている時と途中は、通路のマス全部（納品の閉じた当たり判定も重ねる） */
export function studyShelfTiles(s: GameState): Tile[] {
  const def = studyShelfDef();
  if (!def) return [];
  if (studyShelfMode(s) === 'open') return [];
  return [...passageTiles(), ...def.closedColliders.flatMap((p) => wallTiles(p))];
}
