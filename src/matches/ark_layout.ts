/** One continuous facility. Geometry is shared by walking, sight, evidence and the tablet map. */
import type { ArkRoom } from "./ark_places";
export const ARK_FACILITY = "ark_concourse";
export const ARK_SIZE = { w: 40, h: 28 };
export type ArkPoint = { x: number; y: number };
export type ArkRect = [number, number, number, number];
export const ARK_AREAS: Record<
  ArkRoom,
  { rect: ArkRect; gate: ArkPoint; device: ArkPoint; rest: ArkPoint }
> = {
  monitor: {
    rect: [2, 2, 12, 10],
    gate: { x: 7, y: 11 },
    device: { x: 7, y: 4 },
    rest: { x: 5, y: 8 },
  },
  medical: {
    rect: [15, 2, 25, 10],
    gate: { x: 19, y: 11 },
    device: { x: 20, y: 4 },
    rest: { x: 17, y: 8 },
  },
  control: {
    rect: [28, 2, 37, 10],
    gate: { x: 32, y: 11 },
    device: { x: 32, y: 4 },
    rest: { x: 30, y: 8 },
  },
  shelter: {
    rect: [2, 17, 11, 25],
    gate: { x: 7, y: 16 },
    device: { x: 7, y: 19 },
    rest: { x: 5, y: 24 },
  },
  pod: {
    rect: [16, 17, 25, 25],
    gate: { x: 19, y: 16 },
    device: { x: 20, y: 19 },
    rest: { x: 16, y: 24 },
  },
  isolation: {
    rect: [28, 17, 37, 25],
    gate: { x: 32, y: 16 },
    device: { x: 32, y: 19 },
    rest: { x: 30, y: 24 },
  },
};
export const insideArk = (p: ArkPoint, r: ArkRect) =>
  p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3];
export const arkZone = (p: ArkPoint): ArkRoom | null =>
  (Object.keys(ARK_AREAS) as ArkRoom[]).find((k) =>
    insideArk(p, ARK_AREAS[k].rect),
  ) ?? null;
export const arkFacilityStart = (i: number): ArkPoint => ({
  x: 15 + (i % 6) * 2,
  y: 13 + Math.floor(i / 6),
});
export const arkFloor = (p: ArkPoint): boolean =>
  (p.y >= 12 && p.y <= 15 && p.x >= 2 && p.x <= 37) ||
  (p.x >= 13 && p.x <= 14 && p.y >= 16 && p.y <= 26) ||
  !!arkZone(p) ||
  Object.values(ARK_AREAS).some(
    (a) => p.y === a.gate.y && p.x >= a.gate.x && p.x <= a.gate.x + 1,
  );
const glass = (p: ArkPoint) =>
  (p.x === 13 || p.x === 14 || p.x === 26 || p.x === 27) &&
  ((p.y >= 5 && p.y <= 7) || (p.y >= 20 && p.y <= 22));
/** Windows transmit sight, never movement. A wall still blocks close people on opposite sides. */
export function arkLineOfSight(a: ArkPoint, b: ArkPoint, radius = 11): boolean {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  if (Math.hypot(dx, dy) > radius) return false;
  const n = Math.max(Math.abs(dx), Math.abs(dy)) * 4;
  for (let i = 1; i < n; i++) {
    const p = {
      x: Math.round(a.x + (dx * i) / n),
      y: Math.round(a.y + (dy * i) / n),
    };
    if (!arkFloor(p) && !glass(p)) return false;
  }
  return true;
}

/** A smooth visibility outline for rendering. Gameplay uses the same wall/window tests above. */
export function arkSightPolygon(a: ArkPoint): ArkPoint[] {
  const points: ArkPoint[] = [];
  for (let degree = 0; degree < 360; degree += 2) {
    const angle = (degree * Math.PI) / 180,
      dx = Math.cos(angle),
      dy = Math.sin(angle);
    let distance = 0.1;
    for (; distance < 11; distance += 0.15) {
      const p = {
        x: Math.floor(a.x + 0.5 + dx * distance),
        y: Math.floor(a.y + 0.5 + dy * distance),
      };
      if (!arkFloor(p) && !glass(p)) break;
    }
    points.push({ x: a.x + 0.5 + dx * distance, y: a.y + 0.5 + dy * distance });
  }
  return points;
}
