/** Six directly connected rooms. No corridor, room admission, lock, or forced waiting. */
import type { RoomDef } from "../world/maps";
export type Ark2Point = { x: number; y: number };
export const ARK2_ROOM = "ark_exploration";
export const ARK2_SIZE = { w: 77, h: 49 };
export const ARK2_AREAS = [
  {
    id: "lounge",
    name: "ラウンジ",
    color: "#c7a775",
    rect: [1, 1, 22, 21],
    terminal: { x: 18, y: 17 },
  },
  {
    id: "storage",
    name: "保管室",
    color: "#dbb477",
    rect: [27, 1, 48, 18],
    terminal: { x: 44, y: 15 },
  },
  {
    id: "medical",
    name: "医務室",
    color: "#88c9ce",
    rect: [53, 1, 75, 21],
    terminal: { x: 70, y: 17 },
  },
  {
    id: "lab",
    name: "研究室",
    color: "#86a9e1",
    rect: [1, 27, 19, 47],
    terminal: { x: 15, y: 43 },
  },
  {
    id: "garden",
    name: "温室",
    color: "#8bbc91",
    rect: [27, 29, 48, 47],
    terminal: { x: 44, y: 43 },
  },
  {
    id: "power",
    name: "動力室",
    color: "#d6b85b",
    rect: [53, 27, 75, 47],
    terminal: { x: 72, y: 45 },
  },
] as const;
export const ARK2_HALLS = [
  {
    id: "central_hall",
    name: "中央廊下",
    color: "#a9b9c8",
    rect: [1, 23, 75, 25],
    terminal: { x: 44, y: 15 },
  },
  {
    id: "west_hall",
    name: "西廊下",
    color: "#a9b9c8",
    rect: [24, 1, 25, 47],
    terminal: { x: 44, y: 15 },
  },
  {
    id: "east_hall",
    name: "東廊下",
    color: "#a9b9c8",
    rect: [50, 1, 51, 47],
    terminal: { x: 70, y: 17 },
  },
] as const;
export const ARK2_ZONES = [...ARK2_AREAS, ...ARK2_HALLS];
export const ARK2_DEPOSITS = ARK2_AREAS.filter(
  (a) => a.id === "storage" || a.id === "medical",
);
export type Ark2Area = (typeof ARK2_ZONES)[number]["id"];
const inside = (p: Ark2Point, r: readonly number[]) =>
  p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3];
export const ark2Area = (p: Ark2Point): Ark2Area =>
  ARK2_ZONES.find((a) => inside(p, a.rect))?.id ??
  ARK2_HALLS.reduce((best, a) =>
    Math.hypot(
      Math.max(a.rect[0] - p.x, 0, p.x - a.rect[2]),
      Math.max(a.rect[1] - p.y, 0, p.y - a.rect[3]),
    ) <
    Math.hypot(
      Math.max(best.rect[0] - p.x, 0, p.x - best.rect[2]),
      Math.max(best.rect[1] - p.y, 0, p.y - best.rect[3]),
    )
      ? a
      : best,
  ).id;
export const ark2AreaDef = (id: Ark2Area) =>
  ARK2_ZONES.find((a) => a.id === id)!;
export const ARK2_BLOCKS: [number, number, number, number][] = [
  [6, 6, 13, 8],
  [5, 13, 8, 16], // lounge seating and table
  [30, 4, 33, 11],
  [38, 7, 41, 13], // staggered storage shelves
  [56, 5, 59, 7],
  [65, 10, 72, 12], // beds, examination island
  [4, 31, 11, 33],
  [10, 37, 12, 42], // laboratory benches
  [30, 33, 32, 41],
  [38, 35, 44, 37], // planting beds
  [56, 31, 63, 35],
  [67, 38, 70, 43], // generator, cable bank
];
export const ARK2_GATES: [number, number, number, number][] = [
  [23, 8, 23, 9],
  [26, 8, 26, 9],
  [49, 14, 49, 15],
  [52, 14, 52, 15],
  [9, 22, 10, 22],
  [36, 19, 37, 22],
  [64, 22, 65, 22],
  [11, 26, 12, 26],
  [37, 26, 38, 28],
  [64, 26, 65, 26],
  [20, 37, 23, 38],
  [26, 39, 26, 40],
  [49, 40, 49, 41],
  [52, 38, 52, 39],
];
export function ark2Floor(p: Ark2Point): boolean {
  return (
    (ARK2_ZONES.some((a) => inside(p, a.rect)) ||
      ARK2_GATES.some((r) => inside(p, r))) &&
    !ARK2_BLOCKS.some((r) => inside(p, r))
  );
}
export function ark2Sight(a: Ark2Point, b: Ark2Point, radius = 9): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d > radius) return false;
  for (let i = 1; i < d * 5; i++) {
    const f = i / (d * 5);
    if (
      !ark2Floor({
        x: Math.round(a.x + (b.x - a.x) * f),
        y: Math.round(a.y + (b.y - a.y) * f),
      })
    )
      return false;
  }
  return true;
}
export function ark2Path(a: Ark2Point, b: Ark2Point): Ark2Point[] {
  const start = { x: Math.round(a.x), y: Math.round(a.y) };
  const goal = `${Math.round(b.x)},${Math.round(b.y)}`;
  const q = [start],
    parents = new Map<string, Ark2Point | null>([
      [`${start.x},${start.y}`, null],
    ]);
  for (let i = 0; i < q.length; i++) {
    const p = q[i],
      k = `${p.x},${p.y}`;
    if (k === goal) {
      const out: Ark2Point[] = [];
      let cur: Ark2Point | null = p;
      while (cur) {
        out.unshift(cur);
        cur = parents.get(`${cur.x},${cur.y}`) ?? null;
      }
      return out.slice(1);
    }
    for (const n of [
      { x: p.x + 1, y: p.y },
      { x: p.x - 1, y: p.y },
      { x: p.x, y: p.y + 1 },
      { x: p.x, y: p.y - 1 },
    ]) {
      const key = `${n.x},${n.y}`;
      if (ark2Floor(n) && !parents.has(key)) {
        parents.set(key, p);
        q.push(n);
      }
    }
  }
  return [];
}
export const ark2Start = (i: number): Ark2Point => ({
  x: 31 + (i % 11),
  y: 24,
});
export const ARK2_MAP: Omit<RoomDef, "ambient"> = {
  id: ARK2_ROOM,
  name: "PANDEMIC ARK · 探索会場",
  floor: "1F",
  area: "ground",
  theme: "arena",
  w: ARK2_SIZE.w,
  h: ARK2_SIZE.h,
  image: "maps/1f/ark_exploration",
  ghost: true,
  belowHud: true,
  walk: Array.from({ length: ARK2_SIZE.h }, (_, y) =>
    Array.from({ length: ARK2_SIZE.w }, (_, x) => ({ x: x + 1, y: y + 1 })),
  )
    .flat()
    .filter(ark2Floor)
    .map((p) => [p.x, p.y, p.x, p.y]),
  block: ARK2_BLOCKS,
  props: [],
  inspects: [],
  spots: [ark2Start(0)],
  doors: [
    {
      id: "to_reception",
      dir: "down",
      tiles: [
        { x: 37, y: 47 },
        { x: 38, y: 47 },
      ],
      side: "bottom",
      at: 37,
      size: 2,
      to: "reception",
      toDoor: "to_ark2",
      kind: "iron",
      label: "受付室",
    },
  ],
};
