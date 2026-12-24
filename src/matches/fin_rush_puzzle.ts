/**
 * 直感の早解き勝負の問題（docs/fin.md）。4 種類とも、見えている形だけから答えが 1 つに決まる。
 * 問題のデータに「答え」は書かない。答え合わせも NPC も rushSolve（見えている形から解く）を使う。lv は 0（始め）〜3（終わりごろ）。
 */
import type { Rng } from '../core/rng';

export type RushKind = 'blocks' | 'stroke' | 'shard' | 'gear';
export const RUSH_KINDS: RushKind[] = ['blocks', 'stroke', 'shard', 'gear'];
export type Pt = [number, number];
/** 積み木：h[x][y] は柱の高さ（x は右手前・y は左手前へ増える）。box は箱の大きさ */
export interface Blocks { kind: 'blocks'; box: [number, number, number]; h: number[][]; choices: number[] }
/** 一筆：on は光る床（横 w × 縦 h のマスの番号）。start から始めて全部を 1 回ずつ通る */
export interface Stroke { kind: 'stroke'; w: number; h: number; on: number[]; start: number }
/** かけら：hole は欠けた所の形（紋章の 0〜1 の座標）。pieces は形と、向き（度）・置く絵が裏返しか */
export interface Shard { kind: 'shard'; crest: number; hole: Pt[]; pieces: { poly: Pt[]; rot: number; flip: boolean }[] }
/** 歯車：gears[0] が王冠を上げる歯車（右に回ると王冠が上がる）。links は噛み合わせ（mesh は逆回り、belt は同じ回り）。handles はハンドルの付いた歯車 */
export interface Gears { kind: 'gear'; gears: { x: number; y: number; n: number }[]; links: { a: number; b: number; k: 'mesh' | 'belt' }[]; handles: number[] }
export type Puzzle = Blocks | Stroke | Shard | Gears;
export type RushAnswer = number | number[];

const cell = (g: number[][], x: number, y: number) => g[x]?.[y] ?? -9;
/** 柱の一番上の面の、右半分・左半分が見えているか（正投影の斜め上から。手前の柱が高いと隠れる） */
export function topSeen(h: number[][], x: number, y: number): [boolean, boolean] {
  const z = h[x][y], n = Math.max(h.length, h[0].length);
  let right = true, left = true;
  for (let k = 0; k < n; k++) {
    if (k && cell(h, x + k, y + k) >= z + k) right = left = false;
    if (cell(h, x + k + 1, y + k) >= z + k + 1) right = false;
    if (cell(h, x + k, y + k + 1) >= z + k + 1) left = false;
  }
  return [right, left];
}
function genBlocks(rng: Rng, lv: number): Blocks {
  const box = ([[3, 3, 3], [4, 3, 3], [4, 4, 3], [4, 4, 4]] as [number, number, number][])[lv];
  const vol = box[0] * box[1] * box[2], range = [[4, 9], [6, 13], [8, 17], [11, 23]][lv];
  for (;;) {
    const h: number[][] = [];
    // 奥ほど高くなりやすい山にしてから、でこぼこを付ける
    for (let x = 0; x < box[0]; x++) { h.push([]); for (let y = 0; y < box[1]; y++) h[x].push(Math.max(0, Math.min(box[2], Math.round(box[2] * (1.12 - 0.62 * ((x + y) / (box[0] + box[1] - 2))) + rng.gauss(0, 0.9))))); }
    const seen = h.flatMap((c, x) => c.map((_, y) => topSeen(h, x, y)));
    if (!seen.every(([a, b]) => (lv < 2 ? a && b : a || b))) continue;
    const miss = vol - h.flat().reduce((a, b) => a + b, 0);
    if (miss < range[0] || miss > range[1] || new Set(h.flat()).size < 3) continue;
    // 正解が何番目に来るかは 4 か所で同じ割合にする（真ん中に寄ると、数えずに当てられる）。答えの前後は 1 個か 2 個違い
    const at = rng.int(0, 3), set = [miss];
    for (let i = 0; i < 3; i++) if (i < at) set.unshift(set[0] - (i ? rng.int(1, 2) : 1)); else set.push(set[set.length - 1] + (i === at ? 1 : rng.int(1, 2)));
    if (set[0] <= 0) continue;
    return { kind: 'blocks', box, h, choices: set };
  }
}

const nb = (w: number, h: number, c: number): number[] => {
  const x = c % w, y = (c / w) | 0, o: number[] = [];
  if (x) o.push(c - 1);
  if (x < w - 1) o.push(c + 1);
  if (y) o.push(c - w);
  if (y < h - 1) o.push(c + w);
  return o;
};
function genStroke(rng: Rng, lv: number): Stroke {
  const [w, h, n] = [[4, 3, 9], [4, 4, 12], [5, 4, 15], [5, 4, 18]][lv];
  for (;;) {
    const path = [rng.int(0, w * h - 1)];
    while (path.length < n) {
      const free = nb(w, h, path[path.length - 1]).filter((c) => !path.includes(c));
      if (!free.length) break;
      // 行き止まりになりやすい方へ寄せると、長い道が作れる
      free.sort((a, b) => nb(w, h, a).filter((c) => !path.includes(c)).length - nb(w, h, b).filter((c) => !path.includes(c)).length);
      path.push(rng.chance(0.65) ? free[0] : rng.pick(free));
    }
    if (path.length < n) continue;
    // まっすぐなぞるだけの問題は出さない：分かれ道（隣が 3 つ以上の床）の数
    const forks = path.filter((c) => nb(w, h, c).filter((d) => path.includes(d)).length > 2).length;
    if (forks < [3, 5, 7, 8][lv]) continue;
    return { kind: 'stroke', w, h, on: [...path].sort((a, b) => a - b), start: path[0] };
  }
}
export function strokeOk(p: Stroke, a: number[]): boolean {
  return a.length === p.on.length && a[0] === p.start && new Set(a).size === a.length && a.every((c, i) => p.on.includes(c) && (!i || nb(p.w, p.h, a[i - 1]).includes(c)));
}
function solveStroke(p: Stroke): number[] {
  const on = new Set(p.on), path = [p.start];
  const walk = (): boolean => {
    if (path.length === p.on.length) return true;
    const free = nb(p.w, p.h, path[path.length - 1]).filter((c) => on.has(c) && !path.includes(c)).map((c) => ({ c, n: nb(p.w, p.h, c).filter((d) => on.has(d) && !path.includes(d)).length })).sort((a, b) => a.n - b.n);
    for (const { c } of free) { path.push(c); if (walk()) return true; path.pop(); }
    return false;
  };
  walk();
  return path;
}

const area = (p: Pt[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
/** 回しても変わらない形の印：辺の長さと曲がる角を、順に並べた物 */
function shape(p: Pt[]): number[] {
  const n = p.length, e = p.map((a, i): Pt => [p[(i + 1) % n][0] - a[0], p[(i + 1) % n][1] - a[1]]);
  return e.flatMap((a, i) => { const b = e[(i + 1) % n]; return [Math.hypot(...a), Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 0.12]; });
}
export function sameShape(a: Pt[], b: Pt[], tol = 1e-3): boolean { return shapeGap(a, b) < tol; }
/** 2 つの形の違い（0＝回すと重なる） */
export function shapeGap(a: Pt[], b: Pt[]): number {
  if (a.length !== b.length) return 1;
  const u = shape(a), v = shape(b);
  let best = Infinity;
  for (let k = 0; k < a.length; k++) best = Math.min(best, Math.sqrt(u.reduce((s, x, i) => s + (x - v[(i + k * 2) % v.length]) ** 2, 0)));
  return best;
}
const convexish = (p: Pt[]) => p.every((b, i) => { const a = p[(i + p.length - 1) % p.length], c = p[(i + 1) % p.length]; const u = Math.atan2(a[1] - b[1], a[0] - b[0]), v = Math.atan2(c[1] - b[1], c[0] - b[0]); const d = Math.abs(Math.atan2(Math.sin(u - v), Math.cos(u - v))); return d > 0.6 && d < 2.85; });
function genShard(rng: Rng, lv: number): Shard {
  const n = [5, 5, 6, 6][lv], bump = [0.075, 0.062, 0.055, 0.048][lv];
  for (;;) {
    const cx = 0.5 + rng.gauss(0, 0.07), cy = 0.5 + rng.gauss(0, 0.07), a0 = rng.next() * 7;
    const hole = Array.from({ length: n }, (_, i): Pt => { const a = a0 + ((i + rng.gauss(0, 0.16)) / n) * Math.PI * 2, r = 0.2 + rng.gauss(0, 0.045); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
    if (!convexish(hole) || hole.some(([x, y]) => x < 0.14 || y < 0.14 || x > 0.86 || y > 0.86) || Math.abs(area(hole)) < 0.07) continue;
    const mirror = [...hole].reverse().map(([x, y]): Pt => [2 * cx - x, y]);
    if (shapeGap(mirror, hole) < bump * 0.8) continue;
    const pieces: Shard['pieces'] = [{ poly: hole, rot: 0, flip: false }];
    if (lv > 0) pieces.push({ poly: mirror, rot: 0, flip: true });
    for (let g = 0; g < 80 && pieces.length < 4; g++) {
      const k = rng.int(0, n - 1), a = rng.next() * 7, m = bump * (1 + rng.next() * 0.5);
      const poly = hole.map((p, i): Pt => (i === k ? [p[0] + Math.cos(a) * m, p[1] + Math.sin(a) * m] : p));
      if (convexish(poly) && Math.abs(Math.abs(area(poly)) - Math.abs(area(hole))) < 0.02 && pieces.every((q) => shapeGap(q.poly, poly) > bump * 0.75)) pieces.push({ poly, rot: 0, flip: false });
    }
    if (pieces.length < 4) continue;
    // 向き：元の向きのままに近い物は出さない
    for (const p of pieces) p.rot = rng.int(3, 21) * 15;
    return { kind: 'shard', crest: rng.int(1, 6), hole, pieces: rng.shuffle(pieces) };
  }
}

/** 歯車の半径（歯の数 n に比例。同じ大きさの歯どうしが噛み合う） */
export const gearR = (n: number) => n * 4.6;
const GEAR_W = 1000, GEAR_H = 440;
/** ハンドルを右（時計回り）に回した時、王冠の歯車がどちらへ回るか（1＝右） */
export function gearSpin(p: Gears, from: number): number[] {
  const spin = p.gears.map(() => 0), todo = [from];
  spin[from] = 1;
  while (todo.length) {
    const a = todo.pop()!;
    for (const l of p.links) { const b = l.a === a ? l.b : l.b === a ? l.a : -1; if (b >= 0 && !spin[b]) { spin[b] = l.k === 'mesh' ? -spin[a] : spin[a]; todo.push(b); } }
  }
  return spin;
}
function genGears(rng: Rng, lv: number): Gears {
  const long = [[1, 3], [1, 3], [1, 4], [2, 4]][lv], belts = [0, 0, 1, 2][lv], sizes = lv < 2 ? [9, 11, 14, 16] : [8, 9, 11, 13];
  for (;;) {
    const p: Gears = { kind: 'gear', gears: [{ x: GEAR_W / 2, y: GEAR_H / 2, n: 18 }], links: [], handles: [] };
    // ちょうど 1 つのハンドルだけ、右に回すと王冠が上がる（噛み合わせが偶数）
    const good = rng.int(0, 3), beltAt = rng.shuffle([0, 1, 2, 3]).slice(0, belts);
    let ok = true;
    for (let k = 0; k < 4 && ok; k++) {
      const sx = k % 2 ? 1 : -1, sy = k < 2 ? -1 : 1, belt = beltAt.includes(k);
      let mesh = rng.int(long[0], long[1]);
      if ((mesh % 2 === 0) !== (k === good)) mesh += mesh < long[1] || mesh === 1 ? 1 : -1;
      const kinds: ('mesh' | 'belt')[] = Array(mesh).fill('mesh');
      if (belt) kinds.splice(rng.int(0, kinds.length), 0, 'belt');
      let prev = 0;
      // 1 本ずつ、置けなければその 1 本だけやり直す
      const keep = [p.gears.length, p.links.length];
      for (let again = 0; again < 24; again++) {
        p.gears.length = keep[0]; p.links.length = keep[1]; prev = 0; ok = true;
        for (let i = 0; i < kinds.length && ok; i++) {
          const a = p.gears[prev], end = i === kinds.length - 1;
          let put = false;
          for (let g = 0; g < 40 && !put; g++) {
            const n = end ? 12 : rng.pick(sizes), r = gearR(n);
            const d = kinds[i] === 'mesh' ? gearR(a.n) + r : gearR(a.n) + r + 34 + rng.next() * 60;
            const ang = Math.atan2(sy * (0.15 + rng.next() * 1.1), sx * (0.25 + rng.next())), x = Math.round(a.x + Math.cos(ang) * d), y = Math.round(a.y + Math.sin(ang) * d);
            if (x < r + 16 || y < r + 14 || x > GEAR_W - r - 16 || y > GEAR_H - r - 14) continue;
            if (p.gears.some((q, j) => j !== prev && Math.hypot(q.x - x, q.y - y) < gearR(q.n) + r + 20)) continue;
            // ベルトがほかの歯車の上を通らない
            const cross = (u: { x: number; y: number }, v: { x: number; y: number }, skip: number[], pad: number) => p.gears.some((q, j) => { if (skip.includes(j)) return false; const L = Math.hypot(v.x - u.x, v.y - u.y), s = Math.max(0, Math.min(1, ((q.x - u.x) * (v.x - u.x) + (q.y - u.y) * (v.y - u.y)) / (L * L))); return Math.hypot(u.x + (v.x - u.x) * s - q.x, u.y + (v.y - u.y) * s - q.y) < gearR(q.n) + pad; });
            if (kinds[i] === 'belt' && cross(a, { x, y }, [prev], 34)) continue;
            if (p.links.some((l) => l.k === 'belt' && ![l.a, l.b].includes(prev) && (() => { const u = p.gears[l.a], v = p.gears[l.b], L = Math.hypot(v.x - u.x, v.y - u.y), s = Math.max(0, Math.min(1, ((x - u.x) * (v.x - u.x) + (y - u.y) * (v.y - u.y)) / (L * L))); return Math.hypot(u.x + (v.x - u.x) * s - x, u.y + (v.y - u.y) * s - y) < r + 34; })())) continue;
            p.gears.push({ x, y, n }); p.links.push({ a: prev, b: p.gears.length - 1, k: kinds[i] }); prev = p.gears.length - 1; put = true;
          }
          ok = put;
        }
        if (ok) break;
      }
      p.handles.push(prev);
    }
    if (!ok) continue;
    // 選ぶ札（左上から）と位置を合わせる
    p.handles.sort((a, b) => p.gears[a].x - p.gears[b].x);
    if (p.handles.filter((x) => gearSpin(p, x)[0] === 1).length === 1) return p;
  }
}
export const GEAR_BOX = { w: GEAR_W, h: GEAR_H };

export function genPuzzle(kind: RushKind, rng: Rng, lv: number): Puzzle {
  return kind === 'blocks' ? genBlocks(rng, lv) : kind === 'stroke' ? genStroke(rng, lv) : kind === 'shard' ? genShard(rng, lv) : genGears(rng, lv);
}
/** 見えている形だけから解いた答え */
export function rushSolve(p: Puzzle): RushAnswer {
  if (p.kind === 'blocks') return p.choices.indexOf(p.box[0] * p.box[1] * p.box[2] - p.h.flat().reduce((a, b) => a + b, 0));
  if (p.kind === 'stroke') return solveStroke(p);
  if (p.kind === 'shard') { const g = p.pieces.map((q) => shapeGap(q.poly, p.hole)); return g.indexOf(Math.min(...g)); }
  return p.handles.findIndex((h) => gearSpin(p, h)[0] === 1);
}
export const rushRight = (p: Puzzle, a: RushAnswer): boolean => (p.kind === 'stroke' ? Array.isArray(a) && strokeOk(p, a) : a === rushSolve(p));
/** ありがちな間違い：積み木は 1 個違い、かけらは形の近い 1 片、歯車は噛み合わせの数が近いハンドル */
export function rushMiss(p: Puzzle, rng: Rng): number {
  const ok = rushSolve(p) as number;
  if (p.kind === 'blocks') { const c = [ok - 1, ok + 1].filter((i) => p.choices[i] !== undefined && Math.abs(p.choices[i] - p.choices[ok]) === 1); return c.length ? rng.pick(c) : ok ? ok - 1 : 1; }
  const rest = [0, 1, 2, 3].filter((i) => i !== ok);
  if (p.kind === 'shard') return rest.sort((a, b) => shapeGap(p.pieces[a].poly, p.hole) - shapeGap(p.pieces[b].poly, p.hole))[rng.chance(0.7) ? 0 : 1];
  return rng.pick(rest);
}
