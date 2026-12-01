/**
 * 建物改修の家具を、歩行のマス（1 マス 64 ピクセル）に直す。
 * 歩けないマス：
 * - 家具の接地範囲（furniture.json の colliders）が、マスや足元を大きくおおう
 * - 家具の絵が、足元を半分以上おおう（furniture_mask.json。scripts/furniture-mask.py が絵から作る）
 * 必ず歩けるマス：
 * - 席の前に立つマス（seats の a）。家具に囲まれている時は、家具のすき間を 1 本だけ通り道として空ける
 * - 房の中の立つ位置（房の内側、寝台の前、丸椅子の前）
 * 房の扉（props[].door）は、閉じている間だけ戸口のマスをふさぐ。
 * DOM にも Phaser にも依存しない。
 */
import maskTable from '../data/furniture_mask.json';
import { furnitureId, furnitureOf, furnitureVersion, hiddenRects, type RoomFurniture } from './furniture';

const T = 64;
/**
 * 家具の接地範囲が、人物の足（FEET）をこの割合（25%）以上おおうと歩けない（2026-11-30 本人の指示：当たり判定は物の絵ちょうどかギリギリに）。
 * 足の上の方（マスの上半分）に家具がかかるだけなら歩ける。人物は家具より奥に描かれ、家具の後ろに立って見える。
 */
export const COVER_FEET = 0.25;
/** 人の足が床に着く範囲（マスの左上からのピクセル）。足はマスの下から 10 ピクセル（y 54）に立ち、絵の足は横 22〜48 */
export const FEET = { x0: 18, y0: 48, x1: 46, y1: 58 };
/** 家具の絵から作った接地範囲（furniture_mask.json）が、足をおおう割合（%）がこれ以上なら歩けない */
export const COVER_MASK = 50;
/**
 * ソファ・肘掛け椅子は背が高く横に広いので、足元だけで見ると、人の体（足より横に広い）が端の肘掛けに重なって
 * 突き抜けて見えた（2026-11-30 本人の実機の録画、リビングの 2 つのソファの間）。体の幅（BODY）に接地範囲が
 * 少しでも（COVER_BODY 以上）かかるマスは歩けない。接地範囲は絵の脚の外形のままなので、絵の端ちょうどで止まる。
 */
export const SOFA = /sofa|armchair|couch|settee|reading_chair/;
export const BODY = { x0: 10, y0: 48, x1: 54, y1: 58 };
export const COVER_BODY = 0.15;
/** 門・隠し本棚など、扉の代わりにふさぐ物の判定（前の広い判定のまま。壁の代わりなので、すき間を作らない） */
const COVER_ALL = 0.34;
const FOOT_WIDE = { x0: 14, y0: 36, x1: 50, y1: 62 };
const MASK = (maskTable as unknown as { rooms: Record<string, Record<string, number>> }).rooms;

export interface Tile { x: number; y: number }
/** 房の扉が開いているか（房の ID で答える） */
export type GateFn = (cellId: string) => boolean;

const key = (x: number, y: number) => `${x},${y}`;
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const tileOf = (px: number, py: number): Tile => ({ x: Math.floor(px / T), y: Math.floor(py / T) });

function inside(poly: number[][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** 四角 (x0,y0)-(x1,y1) のうち、多角形がおおう割合（2 ピクセルごとの点で数える） */
function cover(poly: number[][], x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  let hit = 0;
  for (let y = y0 + 1; y < y1; y += 2) for (let x = x0 + 1; x < x1; x += 2) { n++; if (inside(poly, x, y)) hit++; }
  return n ? hit / n : 0;
}

/** 家具の接地範囲の多角形が、そのマスに立つ人の足に当たるか */
export function polyBlocks(poly: number[][], tx: number, ty: number): boolean {
  const px = tx * T;
  const py = ty * T;
  return cover(poly, px + FEET.x0, py + FEET.y0, px + FEET.x1, py + FEET.y1) >= COVER_FEET;
}

/** ソファの接地範囲が、そのマスに立つ人の足か体の幅に当たるか */
export function sofaBlocks(poly: number[][], tx: number, ty: number): boolean {
  const px = tx * T;
  const py = ty * T;
  return polyBlocks(poly, tx, ty) || cover(poly, px + BODY.x0, py + BODY.y0, px + BODY.x1, py + BODY.y1) >= COVER_BODY;
}

/** 門・本棚など壁の代わりの多角形が、そのマスをふさぐか（マスを大きくおおうか、広めの足元を半分おおう） */
function wallBlocks(poly: number[][], tx: number, ty: number): boolean {
  const px = tx * T;
  const py = ty * T;
  return cover(poly, px, py, px + T, py + T) >= COVER_ALL || cover(poly, px + FOOT_WIDE.x0, py + FOOT_WIDE.y0, px + FOOT_WIDE.x1, py + FOOT_WIDE.y1) >= 0.5;
}

function tilesBy(poly: number[][], hit: (poly: number[][], tx: number, ty: number) => boolean): Tile[] {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const out: Tile[] = [];
  for (let ty = Math.floor(Math.min(...ys) / T); ty <= Math.floor(Math.max(...ys) / T); ty++)
    for (let tx = Math.floor(Math.min(...xs) / T); tx <= Math.floor(Math.max(...xs) / T); tx++) if (hit(poly, tx, ty)) out.push({ x: tx, y: ty });
  return out;
}

/** 家具の接地範囲の多角形がふさぐマスの一覧 */
export const polyTiles = (poly: number[][]): Tile[] => tilesBy(poly, polyBlocks);
/** 門・隠し本棚（壁の代わり）の多角形がふさぐマスの一覧 */
export const wallTiles = (poly: number[][]): Tile[] => tilesBy(poly, wallBlocks);

export interface GateTile extends Tile { cell: string; prop: string; initial: 'open' | 'closed' }
export interface FurnitureTiles {
  /** 家具でふさがるマス（下の「空けるマス」は除いてある） */
  blocked: Tile[];
  /** 席の前に立つマス（房の中の席は除く） */
  approach: Tile[];
  /** 家具にふさがれないマス：寝台や洗面台などの前に立つ位置 */
  keep: Tile[];
  /** 房の戸口のマス（扉が閉じている間はふさがる） */
  gates: GateTile[];
  /** 房の中で歩けるマス（内側の立つ位置、寝台の前、丸椅子の前） */
  cellFloor: Tile[];
}

const cache = new Map<string, FurnitureTiles>();
const EMPTY: FurnitureTiles = { blocked: [], approach: [], keep: [], gates: [], cellFloor: [] };
const uniq = (ts: Tile[]) => [...new Map(ts.map((t) => [key(t.x, t.y), t])).values()];

function build(roomId: string, f: RoomFurniture): FurnitureTiles {
  const approach = uniq(f.seats.filter((s) => !s.cell).map((s) => tileOf(s.a[0], s.a[1])));
  const keep = uniq(f.anchors.filter((a) => !a.cell).map((a) => tileOf(a.ax, a.ay)));
  const cellFloor = uniq([
    ...f.cells.map((c) => tileOf(c.inside[0], c.inside[1])),
    ...f.anchors.filter((a) => a.cell).map((a) => tileOf(a.ax, a.ay)),
    ...f.seats.filter((s) => s.cell).map((s) => tileOf(s.a[0], s.a[1])),
  ]);
  const gates: GateTile[] = [];
  for (const p of f.props) {
    if (!p.door?.closedPoly?.length) continue;
    if (p.door.tiles?.length) {
      for (const [x, y] of p.door.tiles) gates.push({ x, y, cell: p.door.cell ?? p.cell ?? p.id, prop: p.id, initial: p.door.initial });
      continue;
    }
    const cx = p.door.closedPoly.reduce((a, q) => a + q[0], 0) / p.door.closedPoly.length;
    const cy = p.door.closedPoly.reduce((a, q) => a + q[1], 0) / p.door.closedPoly.length;
    gates.push({ ...tileOf(cx, cy), cell: p.door.cell ?? p.cell ?? p.id, prop: p.id, initial: p.door.initial });
  }
  const free = new Set([...approach, ...keep, ...cellFloor, ...gates].map((t) => key(t.x, t.y)));
  const gateProps = new Set(gates.map((g) => g.prop));
  const byPoly = f.colliders.filter((c) => !c.when && !gateProps.has(c.id)).flatMap((c) => (SOFA.test(c.id) ? tilesBy(c.poly, sofaBlocks) : polyTiles(c.poly)));
  // 片付けた家具（競技の時だけ置く物）の下のマスは、絵のおおいを数えない
  const gone = hiddenRects(roomId);
  const under = (t: Tile) => gone.some(([x0, y0, x1, y1]) => t.x * T + T > x0 && t.x * T < x1 && t.y * T + T > y0 && t.y * T < y1);
  const byMask = Object.entries(MASK[furnitureId(roomId)] ?? {}).filter(([, pct]) => pct >= COVER_MASK).map(([k]) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) })).filter((t) => !under(t));
  const blocked = uniq([...byPoly, ...byMask]).filter((t) => !free.has(key(t.x, t.y)));
  return { blocked, approach, keep, gates, cellFloor };
}

/** その部屋の家具のマス（家具の無い部屋は空） */
export function furnitureTiles(roomId: string): FurnitureTiles {
  const f = furnitureOf(roomId);
  if (!f) return EMPTY;
  const ck = `${roomId}@${furnitureVersion()}`;
  let c = cache.get(ck);
  if (!c) cache.set(ck, (c = build(roomId, f)));
  return c;
}

/** 扉の開閉を 1 行にまとめた鍵（当たり判定の表を作り直すかどうかの比較に使う） */
export function gateKey(roomId: string, open?: GateFn): string {
  return furnitureTiles(roomId).gates.map((g) => ((open ? open(g.cell) : g.initial === 'open') ? 'o' : 'c')).join('');
}

export interface FurnitureFix {
  /** 席の前へ行くために空けた、家具のすき間のマス */
  links: Tile[];
  /** 家具に三方を囲まれた行き止まりで、ふさいだマス */
  pockets: Tile[];
}
const fixCache = new Map<string, FurnitureFix>();

/** 部屋の決まり（world/maps.ts）のうち、ここで使う分 */
export interface RoomHint {
  id: string;
  /** 出入口のマス（ここから歩いて行ける範囲を調べる） */
  starts: Tile[];
  /** ふさいではいけないマス（出入口、調べる地点、たまり場） */
  protect: Tile[];
}

function reachFrom(g: boolean[][], starts: Tile[]): Set<string> {
  const seen = new Set<string>();
  const q: Tile[] = [];
  for (const s of starts) if (g[s.y]?.[s.x] === false && !seen.has(key(s.x, s.y))) { seen.add(key(s.x, s.y)); q.push(s); }
  while (q.length) {
    const p = q.shift()!;
    for (const [dx, dy] of NEAR) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (g[y]?.[x] !== false || seen.has(key(x, y))) continue;
      seen.add(key(x, y));
      q.push({ x, y });
    }
  }
  return seen;
}

/** 扉を全部閉じた状態の表 g から、行き止まりのふさぎと、席への通り道を決める */
function fixes(g0: boolean[][], room: RoomHint, ft: FurnitureTiles): FurnitureFix {
  const g = g0.map((r) => [...r]);
  const furn = new Set(ft.blocked.map((t) => key(t.x, t.y)));
  // 家具のとなりの行き止まり（椅子と椅子の間など）は、前はふさいでいたが、2026-11-30 本人の指示で歩けるままにする
  // （物に当たっていないのに通れない所を無くす）。pockets は、家具に囲まれて出入口から行けない床だけ（下の最後で決める）
  const pockets: Tile[] = [];
  // 出入口から行けない「席の前」へ、家具のおおいが少ないマスを通って道を空ける
  const mask = MASK[furnitureId(room.id)] ?? {};
  const links: Tile[] = [];
  for (const a of ft.approach) {
    if (g[a.y]?.[a.x] !== false) continue; // 床の外（絵の壁の中）の席は、ここでは扱わない
    const reach = reachFrom(g, room.starts);
    if (reach.has(key(a.x, a.y))) continue;
    const dist = new Map<string, number>([[key(a.x, a.y), 0]]);
    const from = new Map<string, string>();
    const open: Tile[] = [a];
    let goal: string | null = null;
    while (open.length) {
      open.sort((p, q) => dist.get(key(p.x, p.y))! - dist.get(key(q.x, q.y))!);
      const p = open.shift()!;
      const pk = key(p.x, p.y);
      if (reach.has(pk)) { goal = pk; break; }
      for (const [dx, dy] of NEAR) {
        const n = { x: p.x + dx, y: p.y + dy };
        const nk = key(n.x, n.y);
        const walk = g[n.y]?.[n.x] === false;
        if (!walk && !furn.has(nk)) continue; // 壁や固定の設備は通さない
        const d = dist.get(pk)! + 1 + (walk ? 0 : (mask[nk] ?? 100));
        if (d < (dist.get(nk) ?? Infinity)) { dist.set(nk, d); from.set(nk, pk); open.push(n); }
      }
    }
    for (let k = goal ? from.get(goal) : undefined; k; k = from.get(k)) {
      const [x, y] = k.split(',').map(Number);
      if (g[y][x]) { g[y][x] = false; links.push({ x, y }); }
    }
  }
  // 家具に囲まれて、出入口から行けない床はふさぐ（房の中・席の前など、空けておくマスは除く）
  const keepFree = new Set([...room.protect, ...ft.approach, ...ft.keep, ...ft.cellFloor, ...ft.gates].map((t) => key(t.x, t.y)));
  const reach = reachFrom(g, room.starts);
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[0].length; x++) {
    if (g[y][x] || reach.has(key(x, y)) || keepFree.has(key(x, y))) continue;
    if (!NEAR.some(([dx, dy]) => furn.has(key(x + dx, y + dy)))) continue;
    pockets.push({ x, y });
  }
  return { links, pockets };
}

/** その部屋で、家具のすき間に空けた通り道と、ふさいだ行き止まり（buildCollision を 1 回呼んだ後に決まる） */
export function furnitureFix(roomId: string): FurnitureFix {
  return fixCache.get(`${roomId}@${furnitureVersion()}`) ?? { links: [], pockets: [] };
}

/**
 * 衝突の表（true = 歩けない）に、家具を反映する。
 * open を渡さない時は、扉は最初の状態（initial）で決める。
 */
export function applyFurniture(g: boolean[][], room: RoomHint, open?: GateFn): void {
  const ft = furnitureTiles(room.id);
  if (ft === EMPTY) return;
  const set = (t: Tile, v: boolean) => { if (g[t.y]?.[t.x] !== undefined) g[t.y][t.x] = v; };
  for (const t of ft.cellFloor) set(t, false);
  for (const t of ft.blocked) set(t, true);
  for (const gt of ft.gates) set(gt, true);
  const fk = `${room.id}@${furnitureVersion()}`;
  let fix = fixCache.get(fk);
  if (!fix) fixCache.set(fk, (fix = fixes(g, room, ft)));
  for (const t of fix.pockets) set(t, true);
  for (const t of fix.links) set(t, false);
  for (const gt of ft.gates) set(gt, !(open ? open(gt.cell) : true));
}

/**
 * ピクセルの位置（席や寝台の「立つ位置」）に、いちばん近い歩けるマス。
 * その位置のマスが歩けるなら、そのマス。壁や家具の中なら、足元がいちばん近いマス。
 */
export function standTile(g: boolean[][], px: number, py: number): Tile | null {
  const t = tileOf(px, py);
  if (g[t.y]?.[t.x] === false) return t;
  let best: Tile | null = null;
  let bd = Infinity;
  for (let y = Math.max(0, t.y - 3); y <= Math.min(g.length - 1, t.y + 3); y++) for (let x = Math.max(0, t.x - 3); x <= Math.min(g[0].length - 1, t.x + 3); x++) {
    if (g[y][x]) continue;
    const d = Math.hypot(x * T + T / 2 - px, y * T + T - 10 - py);
    if (d < bd) { bd = d; best = { x, y }; }
  }
  return best;
}
