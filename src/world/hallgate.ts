/**
 * ゲームホールの鉄格子の門（奈落棟への出入口。ゲームホール完成素材 v1、docs/hall.md）。
 * - 開け閉めの決まり（暫定）：主人公が奈落棟へ入れる時（棟分けの前）は開き、入れない時（棟分けの後の生活棟、消灯）は閉じる。
 *   奈落棟と地上をまたいで歩く NPC がいる間も開ける（その人が門を抜けるまで）
 * - 納品の決まり：開け閉めの途中は全幅を通れない（開き切った時だけ通れる）。門の中（通路）に人がいる間は閉めない
 * - 当たり判定：開いている時は左右の扉の分（端 40px ずつ）、閉じている時は横断 400px。途中は両方
 * - 時間は simTime（会話や画面を開いている間は止まる）。状態は state.hallGate に持つ
 * DOM にも Phaser にも依存しない。
 */
import type { GameState } from '../core/types';
import { canEnter } from './access';
import { FURNITURE, type HallGateDef } from './furniture';
import { wallTiles, type Tile } from './furnitureGrid';
import { ROOMS } from './maps';

export const GATE_ROOM = 'main_arena';
export type GateMode = 'open' | 'closed' | 'opening' | 'closing';

export const hallGateDef = (): HallGateDef | undefined => FURNITURE[GATE_ROOM]?.gate;

/** 門の中（通路）のマス：門の画布の下半分の範囲（ここに人がいる間は閉めない） */
export function portalTiles(): Tile[] {
  const g = hallGateDef();
  if (!g) return [];
  const out: Tile[] = [];
  for (let y = Math.floor((g.y + 80) / 64); y <= Math.floor((g.y + g.h - 1) / 64); y++)
    for (let x = Math.floor(g.x / 64); x <= Math.floor((g.x + g.w - 1) / 64); x++) out.push({ x, y });
  return out;
}

/**
 * 奈落棟と地上をまたいで歩いている NPC がいるか（棟分けの後、奈落棟の人が会場から奈落棟へ下りる時など）。
 * 2026-12-21 の通し：主人公が生活棟だと門が閉じたままで、奈落棟の 4 人が会場に立ち尽くしていた
 */
function npcCrossing(s: GameState): boolean {
  const isPrison = (room?: string) => !!room && ROOMS[room]?.area === 'prison';
  return Object.values(s.actors).some((a) => {
    if (!a.alive || a.id === 'hero') return false;
    const here = isPrison(a.pos.room);
    const to = a.route[a.route.length - 1] ?? (a.goal?.kind === 'goto' ? a.goal.room : undefined);
    return !!to && to !== a.pos.room && isPrison(to) !== here && canEnter(s, a.id, to);
  });
}

/**
 * 門を通ろうとしている NPC がいるか（ゲームホールから奈落棟へ／奈落棟からゲームホールへ、次の部屋がその先の人）。
 * 2026-12-21 の通し：DAY3 の集合で奈落棟の 3 人が閉じた門の前で足踏みし、90 秒の期限まで会場に着かなかった
 * （生活棟の主人公は奈落棟に入れないので、主人公の側の決まりだけでは門が開かなかった）。主人公が入れるかどうかは扉の側（access.ts）で別に見る
 */
function npcPassing(s: GameState): boolean {
  return Object.values(s.actors).some((a) => a.alive && a.id !== 'hero' && (
    (a.pos.room === GATE_ROOM && a.route?.[0] === 'prison_cells') || (a.pos.room === 'prison_cells' && a.route?.[0] === GATE_ROOM)));
}

/** 門を開けておきたいか（主人公が奈落棟へ入れる時と、NPC が奈落棟と地上を行き来する間・門を通る時。#525 と #526 の両方の直し） */
export const gateWanted = (s: GameState): boolean => canEnter(s, 'hero', 'prison_cells') || npcCrossing(s) || npcPassing(s);

function occupied(s: GameState): boolean {
  const set = new Set(portalTiles().map((t) => `${t.x},${t.y}`));
  return Object.values(s.actors).some((a) => a.alive && a.pos.room === GATE_ROOM && (set.has(`${a.pos.x},${a.pos.y}`) || (!!a.step && set.has(`${a.step.x},${a.step.y}`))));
}

/** いまの門の状態（時刻と決まりに合わせて進めてから返す） */
export function hallGateMode(s: GameState): GateMode {
  const def = hallGateDef();
  if (!def) return 'open';
  const g = (s.hallGate ??= { mode: gateWanted(s) ? 'open' : 'closed', t: s.simTime });
  if ((g.mode === 'opening' || g.mode === 'closing') && s.simTime - g.t >= def.ms) g.mode = g.mode === 'opening' ? 'open' : 'closed';
  const want = gateWanted(s);
  if (want && g.mode === 'closed') { g.mode = 'opening'; g.t = s.simTime; }
  else if (!want && g.mode === 'open' && !occupied(s)) { g.mode = 'closing'; g.t = s.simTime; }
  return g.mode;
}

/** 開き具合（0 = 閉じた、1 = 開き切った） */
export function hallGateOpenness(s: GameState): number {
  const def = hallGateDef();
  const m = hallGateMode(s);
  if (!def || m === 'open') return 1;
  if (m === 'closed') return 0;
  const k = Math.min(1, Math.max(0, (s.simTime - s.hallGate!.t) / def.ms));
  return m === 'opening' ? k : 1 - k;
}

/** 門がふさぐマス（開いている時は扉の分、閉じている時と途中は横断） */
export function hallGateTiles(s: GameState): Tile[] {
  const def = hallGateDef();
  if (!def) return [];
  const m = hallGateMode(s);
  const polys = m === 'open' ? def.open.colliders : m === 'closed' ? def.closed.colliders : [...def.open.colliders, ...def.closed.colliders];
  return polys.flatMap((p) => wallTiles(p));
}

/** 2D に投影した扉の行列（納品 README：左 [cos, -0.35 sin, 0, 1, 0, 80]、右 [cos, 0.35 sin, 0, 1, 400 - 200 cos, 80 - 70 sin]） */
export function leafMatrix(side: 'left' | 'right', deg: number): [number, number, number, number, number, number] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  return side === 'left' ? [c, -0.35 * sn, 0, 1, 0, 80] : [c, 0.35 * sn, 0, 1, 400 - 200 * c, 80 - 70 * sn];
}
