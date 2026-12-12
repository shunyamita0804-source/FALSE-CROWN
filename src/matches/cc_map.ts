/** Match-local symmetric prototype: three equal spokes, an outer loop and paired shortcuts. */
export type CcPoint = { x: number; y: number };
export const CC_CENTER: CcPoint = { x: 30, y: 30 };
export const CC_BASES: CcPoint[] = Array.from({ length: 3 }, (_, i) => ({
  x: 30 + 25 * Math.cos(-Math.PI / 2 + (i * Math.PI * 2) / 3),
  y: 30 + 25 * Math.sin(-Math.PI / 2 + (i * Math.PI * 2) / 3),
}));
export const CC_COVERS = Array.from({ length: 3 }, (_, i) => {
  const angle = -Math.PI / 2 + (i * Math.PI * 2) / 3;
  return {
    x: 30 + 13 * Math.cos(angle),
    y: 30 + 13 * Math.sin(angle),
    angle,
    r: 1.4,
    half: 11,
  };
});
export const ccDistance = (a: CcPoint, b: CcPoint) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const CC_DEVICES = Array.from({ length: 3 }, (_, team) =>
  ["door", "heal", "disable"].map((kind, k) => {
    const angle = -Math.PI / 2 + (team * Math.PI * 2) / 3 + 0.48,
      rad = 12 + k * 4;
    const center = {
      x: 30 + rad * Math.cos(angle),
      y: 30 + rad * Math.sin(angle),
    };
    return {
      kind: kind as "door" | "heal" | "disable",
      team,
      center,
      pads: [
        {
          x: center.x - Math.cos(angle + 0.5),
          y: center.y - Math.sin(angle + 0.5),
        },
        {
          x: center.x + Math.cos(angle + 0.5),
          y: center.y + Math.sin(angle + 0.5),
        },
      ],
    };
  }),
).flat();
export const CC_ITEMS = Array.from({ length: 9 }, (_, i) => ({
  x: 30 + 19 * Math.cos((i * Math.PI * 2) / 9),
  y: 30 + 19 * Math.sin((i * Math.PI * 2) / 9),
  kind: ["heal", "speed", "bomb"][i % 3] as "heal" | "speed" | "bomb",
}));
export function ccWalk(p: CcPoint, open: number[] = []): boolean {
  return (
    ccDistance(p, CC_CENTER) < 28 &&
    !CC_COVERS.some((b, i) => {
      const dx = p.x - b.x,
        dy = p.y - b.y,
        along = Math.abs(dx * Math.cos(b.angle) + dy * Math.sin(b.angle)),
        across = Math.abs(-dx * Math.sin(b.angle) + dy * Math.cos(b.angle));
      return (
        along < b.r && across < b.half && (!open.includes(i) || across > 1.8)
      );
    })
  );
}
export function ccSight(a: CcPoint, b: CcPoint, open: number[] = []): boolean {
  const d = ccDistance(a, b);
  for (let i = 1; i < d * 4; i++) {
    const t = i / (d * 4);
    if (!ccWalk({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, open))
      return false;
  }
  return true;
}
/** Deterministic grid navigation for continuous combat movement; no shortcuts through cover. */
export function ccPath(a: CcPoint, b: CcPoint, open: number[] = []): CcPoint[] {
  const round = (p: CcPoint) => ({ x: Math.round(p.x), y: Math.round(p.y) }),
    start = round(a),
    goal = round(b),
    key = (p: CcPoint) => p.y * 61 + p.x;
  const parents = new Map<number, number>(),
    q = [start];
  parents.set(key(start), -1);
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    if (ccDistance(p, goal) < 1.1) {
      const out: CcPoint[] = [b];
      for (let n = key(p); n !== key(start) && n >= 0; n = parents.get(n) ?? -1)
        out.push({ x: n % 61, y: Math.floor(n / 61) });
      return out.reverse();
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (!parents.has(key(n)) && ccWalk(n, open)) {
        parents.set(key(n), key(p));
        q.push(n);
      }
    }
  }
  return [];
}

/** Closing a temporary gate must never trap an actor inside its solid strip. */
export function ccClearClosingGate(point: CcPoint, open: number[]): CcPoint {
  if (ccWalk(point, open)) return point;
  for (const [i, wall] of CC_COVERS.entries()) {
    if (open.includes(i)) continue;
    const dx = point.x - wall.x,
      dy = point.y - wall.y;
    const along = dx * Math.cos(wall.angle) + dy * Math.sin(wall.angle);
    const across = -dx * Math.sin(wall.angle) + dy * Math.cos(wall.angle);
    if (Math.abs(along) >= wall.r || Math.abs(across) > 1.8) continue;
    const distance = (along >= 0 ? 1 : -1) * (wall.r + 0.2) - along;
    const out = {
      x: point.x + distance * Math.cos(wall.angle),
      y: point.y + distance * Math.sin(wall.angle),
    };
    if (ccWalk(out, open)) return out;
  }
  return point;
}
