/** Six directly connected rooms. No corridor, room admission, lock, or forced waiting. */
import type { RoomDef } from "../world/maps";
export type Ark2Point = { x: number; y: number };
export const ARK2_ROOM = "ark_exploration";
export const ARK2_SIZE = { w: 43, h: 29 };
export const ARK2_AREAS = [
  {
    id: "lounge",
    name: "ラウンジ",
    color: "#c7a775",
    rect: [1, 1, 13, 13],
    terminal: { x: 11, y: 11 },
  },
  {
    id: "storage",
    name: "保管室",
    color: "#dbb477",
    rect: [15, 1, 27, 13],
    terminal: { x: 25, y: 11 },
  },
  {
    id: "medical",
    name: "医務室",
    color: "#88c9ce",
    rect: [29, 1, 41, 13],
    terminal: { x: 39, y: 11 },
  },
  {
    id: "lab",
    name: "研究室",
    color: "#86a9e1",
    rect: [1, 15, 13, 27],
    terminal: { x: 11, y: 25 },
  },
  {
    id: "garden",
    name: "温室",
    color: "#8bbc91",
    rect: [15, 15, 27, 27],
    terminal: { x: 25, y: 25 },
  },
  {
    id: "power",
    name: "動力室",
    color: "#d6b85b",
    rect: [29, 15, 41, 27],
    terminal: { x: 39, y: 25 },
  },
] as const;
export type Ark2Area = (typeof ARK2_AREAS)[number]["id"];
export const ark2Area = (p: Ark2Point): Ark2Area =>
  ARK2_AREAS.find(
    (a) =>
      p.x >= a.rect[0] &&
      p.x <= a.rect[2] &&
      p.y >= a.rect[1] &&
      p.y <= a.rect[3],
  )?.id ??
  ARK2_AREAS.reduce((best, a) =>
    Math.hypot(a.terminal.x - p.x, a.terminal.y - p.y) <
    Math.hypot(best.terminal.x - p.x, best.terminal.y - p.y)
      ? a
      : best,
  ).id;
export const ark2AreaDef = (id: Ark2Area) =>
  ARK2_AREAS.find((a) => a.id === id)!;
export const ARK2_BLOCKS: [number, number, number, number][] =
  ARK2_AREAS.flatMap((a) => {
    const [x, y] = a.rect;
    return [
      [x + 3, y + 4, x + 5, y + 5],
      [x + 8, y + 7, x + 9, y + 9],
    ] as [number, number, number, number][];
  });
export function ark2Floor(p: Ark2Point): boolean {
  if (p.x < 1 || p.x > 41 || p.y < 1 || p.y > 27) return false;
  if (
    (p.x === 14 || p.x === 28) &&
    ![6, 7, 10, 11, 20, 21, 24, 25].includes(p.y)
  )
    return false;
  if (p.y === 14 && ![6, 7, 20, 21, 34, 35].includes(p.x)) return false;
  return !ARK2_BLOCKS.some(
    ([x, y, X, Y]) => p.x >= x && p.x <= X && p.y >= y && p.y <= Y,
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
  x: 17 + (i % 6),
  y: 26 - Math.floor(i / 6),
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
  walk: Array.from({ length: 27 }, (_, y) =>
    Array.from({ length: 41 }, (_, x) => ({ x: x + 1, y: y + 1 })),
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
        { x: 20, y: 27 },
        { x: 21, y: 27 },
      ],
      side: "bottom",
      at: 20,
      size: 2,
      to: "reception",
      toDoor: "to_ark2",
      kind: "iron",
      label: "受付室",
    },
  ],
};
