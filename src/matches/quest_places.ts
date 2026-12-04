/**
 * クラウン・クエストの会場の場所（マス）。地図（world/maps.ts）と、競技の CPU の移動時間の見積もり（画面の無い自動対戦）の両方が使う。
 * 部屋の絵は正式素材が届くまでの仮（広場＝地下迷宮の入口、A＝秘密の書斎、B＝旧競技場、C＝研究室の絵を借りる。docs/quest.md）。
 */
import QC from '../data/quest.json';

export const Q_PLAZA = 'quest_plaza';
export const Q_ROOM = { A: 'quest_a', B: 'quest_b', C: 'quest_c' } as const;
export type QKey = keyof typeof Q_ROOM;
export const Q_KEYS: QKey[] = ['A', 'B', 'C'];
export const Q_ROOMS = [Q_PLAZA, Q_ROOM.A, Q_ROOM.B, Q_ROOM.C];
export const isQuestRoom = (r: string) => Q_ROOMS.includes(r);
export const keyOfRoom = (r: string): QKey | null => (r === Q_ROOM.A ? 'A' : r === Q_ROOM.B ? 'B' : r === Q_ROOM.C ? 'C' : null);

export interface Loc { room: string; x: number; y: number }
/** 調べる所：立つマスと、家具の範囲（左上 x,y と右下 x,y） */
export interface QSpot { x: number; y: number; area: [number, number, number, number] }

/** 広場（24×18）の出入口の手前のマス。R は受付室へ */
export const PLAZA_DOOR = { A: { x: 1, y: 7 }, B: { x: 11, y: 3 }, C: { x: 22, y: 7 }, R: { x: 11, y: 17 } };
/** 各室の、広場へ戻る出入口の手前のマス */
export const ROOM_DOOR: Record<QKey, { x: number; y: number }> = { A: { x: 9, y: 12 }, B: { x: 15, y: 21 }, C: { x: 14, y: 19 } };

/** 競技の始まりの立ち位置（広場の迷路の紋の前に 2 列） */
export const PLAZA_START: { x: number; y: number }[] = [
  [7, 10], [9, 10], [11, 10], [13, 10], [15, 10], [17, 10],
  [8, 12], [10, 12], [12, 12], [14, 12], [16, 12], [18, 12],
].map(([x, y]) => ({ x, y }));

/** A：探索点 18（秘密の書斎の家具。立つマスは床、area は調べる家具） */
export const A_POINTS: QSpot[] = [
  { x: 5, y: 4, area: [4, 1, 5, 3] },
  { x: 7, y: 4, area: [6, 1, 7, 3] },
  { x: 12, y: 4, area: [12, 1, 13, 3] },
  { x: 14, y: 4, area: [14, 1, 15, 3] },
  { x: 2, y: 4, area: [1, 3, 3, 3] },
  { x: 17, y: 4, area: [16, 3, 18, 3] },
  { x: 6, y: 7, area: [7, 6, 8, 7] },
  { x: 13, y: 7, area: [11, 6, 12, 7] },
  { x: 8, y: 4, area: [8, 5, 9, 6] },
  { x: 10, y: 9, area: [9, 7, 10, 8] },
  { x: 4, y: 6, area: [2, 5, 3, 6] },
  { x: 4, y: 7, area: [1, 7, 3, 7] },
  { x: 4, y: 9, area: [2, 8, 3, 9] },
  { x: 15, y: 6, area: [16, 5, 18, 6] },
  { x: 15, y: 8, area: [16, 7, 18, 9] },
  { x: 2, y: 10, area: [1, 11, 2, 11] },
  { x: 4, y: 10, area: [3, 11, 4, 11] },
  { x: 17, y: 10, area: [15, 11, 18, 11] },
];
/** A の回答装置（奥の壁の金庫。仮） */
export const A_DEVICE: QSpot = { x: 10, y: 4, area: [9, 1, 10, 3] };

/**
 * B：床の左上のマスと大きさ（6×4。2026-12-04 に 8×6 の小さいマスから、1 マス＝2×2 歩の大きいマスにした）。
 * 入口・出口は床の下の柵の切れ目（1 マス分の幅＝2 歩）。startCol・goalCol は問題の側（quest_gen）と同じ
 */
export const B_CELL = QC.approved.b.cellTiles;
export const B_COLS = QC.approved.b.cols;
export const B_ROWS = QC.approved.b.rows;
export const B_ORIGIN = { x: 10, y: 8 };
/** 床のまわりの柵（入口・出口の切れ目を除く）。地図の当たり判定に使う */
export function bFence(startCol: number, goalCol: number): [number, number, number, number][] {
  const x0 = B_ORIGIN.x - 1;
  const x1 = B_ORIGIN.x + B_COLS * B_CELL;
  const y0 = B_ORIGIN.y - 1;
  const y1 = B_ORIGIN.y + B_ROWS * B_CELL;
  const out: [number, number, number, number][] = [[x0, y0, x1, y0], [x0, y0, x0, y1], [x1, y0, x1, y1]];
  const gaps = [startCol, goalCol].sort((a, b) => a - b).map((c) => B_ORIGIN.x + c * B_CELL);
  let x = B_ORIGIN.x;
  for (const g of gaps) { if (g > x) out.push([x, y1, g - 1, y1]); x = g + B_CELL; }
  if (x <= x1 - 1) out.push([x, y1, x1 - 1, y1]);
  return out;
}
/** 入口・出口の列（地図は固定、問題も同じ列を使う。quest_gen の startCol・goalCol と同じ） */
export const B_START_COL = 1;
export const B_GOAL_COL = B_COLS - 2;
/** 床のマスの、人が立つ歩のマス（下の 2 歩の左右。k で左右を変えて、同じマスの人が重なりにくくする） */
export const bTileOf = (cell: number, k = 0) => ({ x: B_ORIGIN.x + (cell % B_COLS) * B_CELL + (k & 1), y: B_ORIGIN.y + Math.floor(cell / B_COLS) * B_CELL + B_CELL - 1 });
/** 入口・出口の切れ目の歩のマス（左側） */
export const B_START = { x: B_ORIGIN.x + B_START_COL * B_CELL, y: B_ORIGIN.y + B_ROWS * B_CELL };
export const B_GOAL = { x: B_ORIGIN.x + B_GOAL_COL * B_CELL, y: B_ORIGIN.y + B_ROWS * B_CELL };
/** 歩のマス（部屋の座標）が床のどこか：0〜23 は床、-1 は入口、-2 は出口、-9 は床の外 */
export function bCellAt(x: number, y: number): number {
  if (y === B_START.y && x >= B_START.x && x < B_START.x + B_CELL) return -1;
  if (y === B_GOAL.y && x >= B_GOAL.x && x < B_GOAL.x + B_CELL) return -2;
  const cx = Math.floor((x - B_ORIGIN.x) / B_CELL);
  const cy = Math.floor((y - B_ORIGIN.y) / B_CELL);
  if (x < B_ORIGIN.x || y < B_ORIGIN.y || cx >= B_COLS || cy >= B_ROWS) return -9;
  return cy * B_COLS + cx;
}
/** B の見物の場所（柵の外） */
export const B_WATCH: { x: number; y: number }[] = [[7, 9], [7, 12], [7, 15], [24, 9], [24, 12], [24, 15], [10, 18], [15, 18], [21, 18], [8, 7], [23, 7]].map(([x, y]) => ({ x, y }));

/** C：天秤の台 12（研究室の小さな机。誰が使っても占有しない） */
export const C_STATIONS: QSpot[] = [
  { x: 3, y: 7, area: [2, 5, 4, 6] }, { x: 5, y: 7, area: [5, 5, 6, 6] }, { x: 8, y: 7, area: [7, 5, 9, 6] },
  { x: 21, y: 7, area: [20, 5, 22, 6] }, { x: 24, y: 7, area: [23, 5, 24, 6] }, { x: 26, y: 7, area: [25, 5, 27, 6] },
  { x: 3, y: 12, area: [2, 13, 4, 14] }, { x: 5, y: 12, area: [5, 13, 6, 14] }, { x: 7, y: 12, area: [7, 13, 9, 14] },
  { x: 21, y: 12, area: [21, 13, 22, 14] }, { x: 24, y: 12, area: [23, 13, 24, 14] }, { x: 26, y: 12, area: [25, 13, 27, 14] },
];
/** C の回答装置（中央のガラスの台。仮） */
export const C_DEVICE: QSpot = { x: 14, y: 11, area: [13, 9, 16, 10] };

/** 部屋の中の広場側の出入口 */
const doorIn = (room: string): { x: number; y: number } => {
  if (room === Q_ROOM.A) return ROOM_DOOR.A;
  if (room === Q_ROOM.B) return ROOM_DOOR.B;
  if (room === Q_ROOM.C) return ROOM_DOOR.C;
  return PLAZA_DOOR.R;
};
const plazaDoorOf = (room: string): { x: number; y: number } => (room === Q_ROOM.A ? PLAZA_DOOR.A : room === Q_ROOM.B ? PLAZA_DOOR.B : room === Q_ROOM.C ? PLAZA_DOOR.C : PLAZA_DOOR.R);
const md = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** 歩くマスの数の見積もり（画面の無い自動対戦の移動時間。家具を回り込む分を 1.25 倍で足す） */
export function walkTiles(from: Loc, to: Loc): number {
  if (from.room === to.room) return Math.round(md(from, to) * 1.25);
  const legs: number[] = [];
  if (from.room !== Q_PLAZA) legs.push(md(from, doorIn(from.room)) + 1);
  const pa = from.room === Q_PLAZA ? from : plazaDoorOf(from.room);
  const pb = to.room === Q_PLAZA ? to : plazaDoorOf(to.room);
  legs.push(md(pa, pb));
  if (to.room !== Q_PLAZA) legs.push(md(doorIn(to.room), to) + 1);
  return Math.round(legs.reduce((x, y) => x + y, 0) * 1.25);
}
