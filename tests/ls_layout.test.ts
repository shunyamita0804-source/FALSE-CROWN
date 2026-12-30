/** サバイバルの小部屋の並び（12-30：毎回変わる）：どの種でも、9か所・タンク3基の前まで歩け、物どうしが重ならない */
import { describe, expect, it } from 'vitest';
import { LAYOUTS, LS_EXIT, LS_SMALL, lsClutter, lsLayoutSeed, lsRoomPlan, type LsRoomPlan, type Spot } from '../src/ui/games/lslayout';

const inRect = (q: number[], x: number, y: number) => x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3];
function reach(p: LsRoomPlan): Set<string> {
  const ok = (x: number, y: number) => p.walk.some((q) => inRect(q, x, y)) && !p.block.some((q) => inRect(q, x, y));
  const seen = new Set<string>([`${LS_EXIT.x},${LS_EXIT.y}`]);
  const todo = [[LS_EXIT.x, LS_EXIT.y]];
  while (todo.length) {
    const [x, y] = todo.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${y + dy}`; if (!seen.has(k) && ok(x + dx, y + dy)) { seen.add(k); todo.push([x + dx, y + dy]); } }
  }
  return seen;
}
const SIZE: Record<string, [number, number]> = { shelf: [128, 120], locker: [64, 120], rack: [64, 176], crate: [96, 80], slocker: [128, 176], cloth: [64, 128], case: [64, 112] };
const box = (q: Spot) => {
  const [w, h] = SIZE[q.kind]; const left = q.px ?? q.x * 64; const b = q.by ?? (q.y + 1) * 64;
  const l = q.kind === 'shelf' || q.kind === 'crate' ? left + 32 - w / 2 : left;
  return { l, r: l + w, t: b - h, b };
};

describe('サバイバルの小部屋の並び', () => {
  it('どの種でも全部の所へ歩いて行け、物が重ならず、奥の棚が最後', () => {
    const looks = new Set<string>();
    for (const room of LS_SMALL) for (const lay of LAYOUTS) for (let i = 0; i < 400; i++) {
      const p = lsRoomPlan(room, lsLayoutSeed(['a', String(i)], (i % 12) + 1, room), lay);
      looks.add(JSON.stringify([room, p.spots, p.taps]));
      const r = reach(p);
      const at = `${room} ${lay} ${i}`;
      if (room === 'water') {
        expect(p.taps, at).toHaveLength(3);
        for (const q of p.taps) expect(r.has(`${q.x},${q.y}`), at).toBe(true);
        const edges = [...p.taps.map((q) => [q.x * 64 - 48, q.x * 64 + 112]), [p.rackX, p.rackX + 150]].sort((a, b) => a[0] - b[0]);
        for (let k = 1; k < edges.length; k++) expect(edges[k][0], at).toBeGreaterThanOrEqual(edges[k - 1][1]);
        expect(edges[0][0], at).toBeGreaterThanOrEqual(64);
        expect(edges[3][1], at).toBeLessThanOrEqual(1216);
        continue;
      }
      expect(p.spots, at).toHaveLength(9);
      expect(p.spots[8].y, at).toBe(2);
      for (const q of p.spots) { expect(r.has(`${q.stand.x},${q.stand.y}`), `${at} ${q.kind}`).toBe(true); if (q.stand2) expect(r.has(`${q.stand2.x},${q.stand2.y}`), at).toBe(true); }
      // 立つ所が同じ物は無い（どれを調べるのか迷わない）
      expect(new Set(p.spots.map((q) => `${q.stand.x},${q.stand.y}`)).size, at).toBe(9);
      // 奥の壁ぎわの物どうし、床の物と左右の物は重ならない（左右の物は手前ほど上に重なる絵なので、同じ列の縦の重なりは半分まで）
      for (const a of p.spots) for (const b of p.spots) {
        if (a === b || a.y > b.y) continue;
        const A = box(a), B = box(b);
        const w = Math.min(A.r, B.r) - Math.max(A.l, B.l), h = Math.min(A.b, B.b) - Math.max(A.t, B.t);
        if (w > 0 && h > 0) expect(h, `${at} ${a.kind}${a.x},${a.y} ${b.kind}${b.x},${b.y}`).toBeLessThanOrEqual((A.b - A.t) * 0.5);
      }
    }
    expect(looks.size).toBeGreaterThan(1500);
  });
  it('同じ種なら同じ並び、ステージが変われば並びも変わる', () => {
    const ps = ['hero', 'x', 'y'];
    const at = (st: number) => JSON.stringify(lsRoomPlan('food', lsLayoutSeed(ps, st, 'food')));
    expect(at(3)).toBe(at(3));
    expect(new Set(Array.from({ length: 12 }, (_, i) => at(i + 1))).size).toBe(12);
  });
  it('棚の中のがらくたはいつも5つ、ロッカーの上段は掛ける物だけ', () => {
    for (let i = 1; i < 200; i++) for (const k of ['shelf', 'rack', 'locker', 'crate', 'slocker', 'cloth', 'case']) {
      const j = lsClutter(k, i * 7919);
      expect(new Set(j).size).toBe(5);
      if (k === 'slocker') expect(j.slice(0, 3).some((x) => ['boots', 'helmet', 'bag', 'toolbox'].includes(x))).toBe(false);
    }
  });
});
