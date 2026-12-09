/**
 * 手帳「館内図」の升目（描画は ui/floorplan.ts）。2026-12-04 本人「配置が違う。建物通りに」で、実際の扉の位置（world/maps.ts の doors）に合わせて作り直した。
 * - 部屋の位置は図面用の升目（16 × 5。実際の大きさではない）。扉がある壁の側に、扉の並び順のとおりに隣の部屋を置く。
 *   例：リビングは左の壁に廊下、上の壁の左端にゲームホールへの階段、下の壁に左から談話室・書斎・玄関ホール・遊戯室、右の壁にトイレ（上）とシャワー室（下）。
 * - 扉の印は maps.ts の扉から作るので、図と実際がずれない（tests/floorplan.test.ts が並び順と壁の側も確かめる）。
 * - 個室は廊下の奥（301〜306）と手前（307〜312）の 2 つにまとめる。
 */
import { ROOMS } from './maps';
import { LIVING_ROOMS } from './rooms';

export type Floor = '3F' | '1F' | 'B1';
export const FLOORS: Floor[] = ['3F', '1F', 'B1'];
/** 図面の升目：x, y, 幅, 高さ */
export type Cell = [number, number, number, number];
export const COLS = 16;
export const ROWS = 5;
/** 部屋どうしの隙間（升目の単位。両側で 2 倍） */
export const GAP = 0.07;

export interface PlanRoom { id: string; at: Cell; kind?: 'stairs' | 'pending' | 'private' }

export const PLAN: Record<Floor, PlanRoom[]> = {
  '3F': [
    // 廊下の奥の個室（301〜306）・廊下・手前の個室（307〜312）。廊下はリビングの左の壁の扉の先
    { id: 'private_back', at: [0, 0.5, 3, 1], kind: 'private' },
    { id: 'living_hallway', at: [0, 1.5, 3, 2] },
    { id: 'private_front', at: [0, 3.5, 3, 1], kind: 'private' },
    // リビングの上の壁の左端の両開き扉 → 1F ゲームホール
    { id: 'down:1F', at: [3, 0, 3.5, 1], kind: 'stairs' },
    { id: 'dining', at: [3, 1, 9, 3] },
    // リビングの下の壁：左から談話室・書斎・玄関ホール・遊戯室（どれも部屋の上の壁に入口）
    { id: 'talk_room', at: [3, 4, 2.25, 1] },
    { id: 'study', at: [5.25, 4, 2.25, 1] },
    { id: 'entrance_side', at: [7.5, 4, 2.25, 1] },
    { id: 'game_room', at: [9.75, 4, 2.25, 1] },
    // リビングの右の壁：上がトイレ、下がシャワー室。男女の部屋は前室の上の壁の扉の先
    { id: 'toilet_male', at: [12, 0, 2, 1] },
    { id: 'toilet_female', at: [14, 0, 2, 1] },
    { id: 'toilet_vestibule', at: [12, 1, 4, 1] },
    { id: 'shower_male', at: [12, 2, 2, 1] },
    { id: 'shower_female', at: [14, 2, 2, 1] },
    { id: 'shower_vestibule', at: [12, 3, 4, 1] },
  ],
  '1F': [
    // ゲームホール：上の壁に受付室（中央）と会議室 A（右寄り）、右の壁に会議室 B（上）と C（下）、
    // 下の壁の左にリビング（3F）への扉、右寄りに奈落棟（B1）への門
    { id: 'reception', at: [5.5, 0, 3.5, 1] },
    { id: 'meeting_a', at: [9, 0, 3.5, 1] },
    { id: 'main_arena', at: [1, 1, 12, 3] },
    { id: 'meeting_b', at: [13, 1, 3, 1.5] },
    { id: 'meeting_c', at: [13, 2.5, 3, 1.5] },
    { id: 'up:3F', at: [2, 4, 3.5, 1], kind: 'stairs' },
    { id: 'down:B1', at: [7.5, 4, 3.5, 1], kind: 'stairs' },
  ],
  B1: [
    // 共同牢：出入口はどれも下の壁。左からトイレ・ゲームホール（1F）への階段・奈落マッチ会場・第零牢（隠し）・シャワー室
    { id: 'prison_cells', at: [0, 0, 16, 2] },
    { id: 'prison_toilet', at: [0, 2, 3.5, 1.5] },
    { id: 'prison_toilet_male', at: [0, 3.5, 1.75, 1.5] },
    { id: 'prison_toilet_female', at: [1.75, 3.5, 1.75, 1.5] },
    { id: 'up:1F', at: [3.6, 2, 3.3, 1.5], kind: 'stairs' },
    { id: 'prison_arena', at: [7.05, 2, 3.45, 3] },
    { id: 'cell_zero', at: [10.75, 2, 2, 1.5] },
    { id: 'prison_shower', at: [12.75, 2, 3.25, 1.5] },
    { id: 'prison_shower_male', at: [12.75, 3.5, 1.625, 1.5] },
    { id: 'prison_shower_female', at: [14.375, 3.5, 1.625, 1.5] },
  ],
};

/** 生活棟の個室の部屋 → 図面の升目（廊下の奥の 6 室か、手前の 6 室か。maps.ts の廊下の room0〜5 が奥） */
export const privateCellOf = (roomId: string): 'private_back' | 'private_front' | null => {
  const i = LIVING_ROOMS.findIndex((r) => r.room === roomId);
  return i < 0 ? null : i < 6 ? 'private_back' : 'private_front';
};

/** 実際の部屋 → その階の図面の升目の id（別の階の部屋は、その階への階段の升目） */
export function planIdOf(floor: Floor, roomId: string): string | null {
  const p = privateCellOf(roomId);
  if (p) return floor === '3F' ? p : null;
  const f = ROOMS[roomId]?.floor as Floor | undefined;
  if (!f || !FLOORS.includes(f)) return null;
  if (f !== floor) return `${FLOORS.indexOf(f) > FLOORS.indexOf(floor) ? 'down' : 'up'}:${f}`;
  return PLAN[floor].some((p) => p.id === roomId) ? roomId : null;
}

/** 図面の升目どうしをつなぐ扉（maps.ts の扉から作る）。[升目 a, 升目 b, 扉の鍵（あれば）] */
export function planLinks(floor: Floor): { a: string; b: string; room: string; to: string }[] {
  const out: { a: string; b: string; room: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const p of PLAN[floor]) {
    if (p.kind === 'stairs') continue;
    const rooms = p.kind === 'private' ? LIVING_ROOMS.map((r) => r.room).filter((r) => privateCellOf(r) === p.id) : [p.id];
    for (const rid of rooms) for (const d of ROOMS[rid]?.doors ?? []) {
      const b = planIdOf(floor, d.to);
      if (!b || b === p.id) continue;
      const key = [p.id, b].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ a: p.id, b, room: rid, to: d.to });
    }
  }
  return out;
}

/** 2 つの升目の接する辺（扉の印を置く所）。接していなければ null */
export function sharedEdge(a: Cell, b: Cell): { x: number; y: number; vertical: boolean; len: number } | null {
  const e = 1e-6;
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  const oy = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  const ox = Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
  if (oy > e && (Math.abs(ax + aw - bx) < e || Math.abs(bx + bw - ax) < e)) {
    return { x: Math.abs(ax + aw - bx) < e ? bx : ax, y: Math.max(ay, by) + oy / 2, vertical: true, len: oy };
  }
  if (ox > e && (Math.abs(ay + ah - by) < e || Math.abs(by + bh - ay) < e)) {
    return { x: Math.max(ax, bx) + ox / 2, y: Math.abs(ay + ah - by) < e ? by : ay, vertical: false, len: ox };
  }
  return null;
}
