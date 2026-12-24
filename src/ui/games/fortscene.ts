/**
 * クラウン・フォートの絵：俯瞰の盤（砦・蓋・馬車）と、砦へ寄った「蓋が上がる」場面。どちらも 1688×780 の canvas。
 * 絵は Blender で書き出した物（docs/fort.md「絵の作り方」）。盤の座標は data/fort_map.json。
 */
import MAP from '../../data/fort_map.json';
import { assetUrl } from '../../assets/registry';

export const FW = 1688, FH = 780;
/** 馬車と兵の色：you＝金（手前・主人公）、leo＝緑（左）、ros＝紫（右） */
export type Seat = 'you' | 'leo' | 'ros';
export const SEATS: Seat[] = ['leo', 'you', 'ros'];
const DW = 844, DH = 390;
export const FORT_MAP = MAP;

const cache = new Map<string, Promise<HTMLImageElement | null>>();
/** 絵を 1 枚読む（読めない時は null。進行は止めない） */
export function fortImg(name: string): Promise<HTMLImageElement | null> {
  let p = cache.get(name);
  if (!p) {
    p = new Promise((resolve) => {
      const url = assetUrl(`ui/fort/${name}`);
      if (!url) { resolve(null); return; }
      const im = new Image();
      im.onload = () => { (im.decode ? im.decode() : Promise.resolve()).then(() => resolve(im), () => resolve(im)); };
      im.onerror = () => { cache.delete(name); resolve(null); };
      im.src = url;
    });
    cache.set(name, p);
  }
  return p;
}
/** 競技が終わったら、盤・馬車・兵の絵を全部手放す */
export const releaseFortArt = (): void => cache.clear();
/** 寄りの連番は重いので、開け終わった砦の分は手放す */
function dropOpenFrames(k: number): void { for (const n of [...cache.keys()]) if (n.startsWith(`open${k + 1}_`) || n === `open${k + 1}`) cache.delete(n); }
export const OPEN_FRAMES = 30;
const openNames = (k: number): string[] => [`open${k + 1}`, `open${k + 1}_depth`, ...Array.from({ length: OPEN_FRAMES }, (_, i) => `open${k + 1}_${String(i).padStart(2, '0')}`)];
/** 次に開ける砦の連番を先に受け取っておく（広げるのは開ける時。30 枚を広げたまま 2 砦分持つと iPhone では重い） */
export const preloadOpen = (k: number): Promise<unknown> => Promise.all(openNames(k).map((n) => { const u = assetUrl(`ui/fort/${n}`); return u ? fetch(u).then((r) => r.blob()).catch(() => null) : null; }));
export const preloadBoard = (): Promise<unknown> => Promise.all(['board_closed', 'board_park', 'console', 'console_lamps', 'depth_park', 'depth_gate', 'car_you', 'car_leo', 'car_ros', 'man_you', 'man_leo', 'man_ros', 'fort_glow', ...[1, 2, 3, 4, 5, 6].map((i) => `fort_${i}`)].map(fortImg));

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: w < 400 })!]; };
function depthOf(im: HTMLImageElement | null): Uint8Array | null {
  if (!im) return null;
  const [, x] = canvas(DW, DH); x.drawImage(im, 0, 0, DW, DH);
  const d = x.getImageData(0, 0, DW, DH).data, o = new Uint8Array(DW * DH);
  for (let i = 0; i < o.length; i++) o[i] = d[i * 4];
  return o;
}
const [tmp, tx] = typeof document === 'undefined' ? [null!, null!] : canvas(260, 330);
const [mask, mx] = typeof document === 'undefined' ? [null!, null!] : canvas(130, 165);
/** 絵 im の一部を、手前にある物（木・壁・柱）に隠れる所を抜いて置く。d は絵の奥行き（奥行き図の値 0〜255） */
function drawBehind(c: CanvasRenderingContext2D, im: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, x: number, y: number, w: number, h: number, depth: Uint8Array | null, d: number, alpha = 1): void {
  if (!depth) { c.globalAlpha = alpha; c.drawImage(im, sx, sy, sw, sh, x, y, w, h); c.globalAlpha = 1; return; }
  const x0 = Math.floor(x / 2), y0 = Math.floor(y / 2), mw = Math.min(130, Math.ceil(w / 2) + 2), mh = Math.min(165, Math.ceil(h / 2) + 2);
  const id = mx.createImageData(mw, mh);
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const px = x0 + i, py = y0 + j;
    if (px < 0 || py < 0 || px >= DW || py >= DH || depth[py * DW + px] >= d) id.data[(j * mw + i) * 4 + 3] = 255;
  }
  mx.clearRect(0, 0, 130, 165); mx.putImageData(id, 0, 0);
  tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, 260, 330);
  tx.drawImage(im, sx, sy, sw, sh, x - x0 * 2, y - y0 * 2, w, h);
  tx.globalCompositeOperation = 'destination-in'; tx.drawImage(mask, 0, 0, mw, mh, 0, 0, mw * 2, mh * 2);
  c.globalAlpha = alpha; c.drawImage(tmp, 0, 0, mw * 2, mh * 2, x0 * 2, y0 * 2, mw * 2, mh * 2); c.globalAlpha = 1;
}

interface Route { L: number; p: number[] }
interface Car { seat: Seat; route: Route; rev: boolean; to: number; q: number; delay: number; done?: () => void; inFort: boolean; }
export type FortLook = 'park' | 'closed' | 'opened' | 'gate';
const SPEED = 2.5;

/** 操作盤の灯り：off＝まだ開けていない、now＝いま開ける砦、none＝勝者なし、ほか＝勝った人の色 */
export type Lamp = Seat | 'off' | 'now' | 'none';
/** 灯りの絵（console_lamps）の段の順 */
const LAMP_ROWS: Lamp[] = ['you', 'leo', 'ros', 'now', 'none'];
/** 操作盤の絵の置き場所と、灯り 1 つの枠（盤の上の座標。灯りの中心は 755.8 から 58.1 おき） */
const CON = { x: 620, y: 570, lx: 726.7, ly: 639, lw: 58.1, lh: 64 };

/** 俯瞰の盤 */
export class FortBoard {
  readonly el: HTMLCanvasElement;
  private readonly c: CanvasRenderingContext2D;
  /** 砦ごとの見た目。park は蓋が上がり門が開いた形（parked のビットで停まった馬車） */
  readonly look: FortLook[] = Array<FortLook>(6).fill('park');
  readonly parked = [0, 0, 0, 0, 0, 0];
  private cars: Car[] = [];
  private base: Record<'park' | 'closed', HTMLImageElement | null> = { park: null, closed: null };
  private sheets: (HTMLImageElement | null)[] = [];
  private carArt: Partial<Record<Seat, HTMLImageElement | null>> = {};
  private depth: { park: Uint8Array | null; gate: Uint8Array | null } = { park: null, gate: null };
  private shut = -1;
  private con: { off: HTMLImageElement | null; lit: HTMLImageElement | null } = { off: null, lit: null };
  /** 操作盤の 6 つの灯り（砦の順） */
  private lamps: Lamp[] = Array<Lamp>(6).fill('off');
  /** 「いま開ける砦」の灯りの明るさ（0〜1） */
  private glow = 1;
  private raf = 0;
  private last = 0;
  ready: Promise<void>;
  constructor() {
    [this.el, this.c] = canvas(FW, FH);
    this.el.className = 'fort-canvas';
    this.ready = this.load();
  }
  private async load(): Promise<void> {
    await preloadBoard();
    this.base = { park: await fortImg('board_park'), closed: await fortImg('board_closed') };
    this.sheets = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => fortImg(`fort_${i}`)));
    for (const s of SEATS) this.carArt[s] = await fortImg(`car_${s}`);
    this.con = { off: await fortImg('console'), lit: await fortImg('console_lamps') };
    this.depth = { park: depthOf(await fortImg('depth_park')), gate: depthOf(await fortImg('depth_gate')) };
    this.draw();
  }
  get busy(): boolean { return this.cars.length > 0; }
  /** 馬車を走らせる。from が座席なら手元から、砦の番号なら砦から */
  drive(seat: Seat, from: 'camp' | number, to: number, delay = 0): Promise<void> {
    const R = MAP.routes as Record<string, Route>;
    const key = from === 'camp' ? `${seat}${to + 1}` : from < to ? `${from + 1}${to + 1}` : `${to + 1}${from + 1}`;
    return new Promise((done) => {
      this.cars.push({ seat, route: R[key], rev: from !== 'camp' && from > to, to, q: 0, delay, done, inFort: false });
      if (from !== 'camp') { this.look[from] = 'gate'; }
      this.wake();
    });
  }
  /** 走っている馬車をすぐ着かせる */
  finishCars(): void { for (const c of this.cars) { c.delay = 0; c.q = c.route.L; } this.wake(); }
  /** 蓋が閉まる絵のコマ（0〜10。-1 でふつうの絵） */
  setShut(k: number): void { this.shut = k; this.draw(); }
  /** 操作盤の灯りを替える（同じなら描き直さない） */
  setLamps(lamps: Lamp[], glow = 1): void {
    if (glow === this.glow && lamps.every((l, k) => l === this.lamps[k])) return;
    this.lamps = lamps; this.glow = glow;
    if (!this.raf) this.draw();
  }
  wake(): void { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.step); } }
  private readonly step = (now: number): void => {
    this.raf = 0;
    const dt = Math.max(0, Math.min(0.08, (now - this.last) / 1000)); this.last = now;
    for (const c of this.cars) {
      if (c.delay > 0) { c.delay -= dt * 1000; continue; }
      // 出だしと、門へ入る所はゆっくり
      const near = Math.min(1, 0.35 + c.q / 0.9, 0.45 + (c.route.L - c.q) / 1.4);
      c.q = Math.min(c.route.L, c.q + dt * SPEED * near);
      if (this.look[c.to] === 'closed' && c.route.L - c.q < 2.6) this.look[c.to] = 'gate';
    }
    const end = this.cars.filter((c) => c.delay <= 0 && c.q >= c.route.L);
    if (end.length) {
      this.cars = this.cars.filter((c) => !end.includes(c));
      for (const c of end) {
        if (this.look[c.to] === 'park') this.parked[c.to] |= 1 << SEATS.indexOf(c.seat);
        c.done?.();
      }
      if (!this.cars.length) for (let k = 0; k < 6; k++) if (this.look[k] === 'gate') this.look[k] = 'closed';
    }
    this.draw();
    if (this.cars.length) this.raf = requestAnimationFrame(this.step);
  };
  private cell(k: number): number {
    if (this.shut >= 0) return 9 + this.shut;
    const l = this.look[k];
    return l === 'gate' ? 0 : l === 'opened' ? 1 : l === 'park' && this.parked[k] ? 1 + this.parked[k] : -1;
  }
  draw(): void {
    const c = this.c, closed = this.look.some((l) => l !== 'park') && this.shut < 0;
    const b = closed ? this.base.closed : this.base.park;
    if (b) c.drawImage(b, 0, 0, FW, FH); else { c.fillStyle = '#1b2436'; c.fillRect(0, 0, FW, FH); }
    this.drawConsole();
    // 奥の砦から順に
    for (const k of [5, 4, 1, 2, 3, 0]) {
      const i = this.cell(k), s = this.sheets[k];
      if (i < 0 || !s) continue;
      const [x, y, w, h] = MAP.rects[k];
      c.drawImage(s, (i % 5) * w, Math.floor(i / 5) * h, w, h, x, y, w, h);
    }
    const D = closed ? this.depth.gate : this.depth.park;
    const live = this.cars.filter((k) => k.delay <= 0).map((k) => ({ k, p: this.pose(k) })).sort((a, z) => z.p.d - a.p.d);
    for (const { k, p } of live) {
      const art = this.carArt[k.seat];
      if (!art) continue;
      const size = (1.95 * 1711 * p.s) / p.d, dir = ((Math.round(p.r / 15) % 24) + 24) % 24, st = Math.floor(k.q * 3.2) % 2;
      const bob = Math.floor(k.q * 6.4) % 2 ? 1 : 0;
      drawBehind(c, art, (dir % 12) * 192, (st * 2 + Math.floor(dir / 12)) * 192, 192, 192, p.x - size / 2, p.y - size / 2 - bob, size, size, D, Math.round(((p.d - 0.34 - 14) / 14) * 255));
    }
  }
  /** 盤の手前の操作盤（盤の絵の上に重ねる） */
  private drawConsole(): void {
    const c = this.c, { off, lit } = this.con;
    if (!off) return;
    c.drawImage(off, CON.x, CON.y);
    if (!lit) return;
    this.lamps.forEach((l, k) => {
      const row = LAMP_ROWS.indexOf(l), x = CON.lx + k * CON.lw;
      if (row < 0) return;
      if (l === 'now') c.globalAlpha = this.glow;
      c.drawImage(lit, x - 726, row * CON.lh, CON.lw, CON.lh, x, CON.ly, CON.lw, CON.lh);
      c.globalAlpha = 1;
    });
  }
  private pose(c: Car): { x: number; y: number; d: number; r: number; s: number } {
    const P = c.route.p, n = P.length / 4, q = c.rev ? c.route.L - c.q : c.q, f = (q / c.route.L) * (n - 1), i = Math.max(0, Math.min(n - 2, Math.floor(f))), t = f - i;
    const at = (j: number) => P[i * 4 + j] * (1 - t) + P[(i + 1) * 4 + j] * t;
    const a = P[i * 4 + 3], turn = ((P[(i + 1) * 4 + 3] - a + 540) % 360) - 180;
    // 砦の中では小さく停まる（書き出した停車の絵と同じ大きさ）
    const left = Math.min(c.route.L - c.q, this.look[c.to] === 'park' ? 99 : c.q);
    return { x: at(0), y: at(1), d: at(2) / 100, r: a + turn * t + (c.rev ? 180 : 0), s: left < 1.2 ? Math.max(0.76, 1 - (1.2 - left) * 0.3) : 1 };
  }
  stop(): void { cancelAnimationFrame(this.raf); this.raf = 0; }
}

/** 兵 1 人の立ち位置（寄りの画面、0〜1）と大きさ */
function spots(k: number, lane: number, n: number): { x: number; y: number; h: number; d: number }[] {
  const L = MAP.lanes[k], [bl, br, fl, fr] = L.l[lane], cols = n <= 8 ? 2 : n <= 15 ? 3 : 4, rows = Math.max(n <= 2 ? 1 : 3, Math.ceil(n / cols));
  const size = cols === 2 ? 0.36 : cols === 3 ? 0.275 : 0.225;
  const o: { x: number; y: number; h: number; d: number }[] = [];
  // 前の列の足元が、下の人数の札に隠れない所まで
  const vmax = Math.min(0.96, (0.785 - bl[1]) / (fl[1] - bl[1]));
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), c = i % cols;
    const v = n <= 2 ? Math.min(0.45, vmax) : 0.1 + ((vmax - 0.1) * r) / Math.max(1, rows - 1), u = inRow === 1 ? 0.5 : cols === 2 ? 0.17 + 0.66 * c : (c + (cols - inRow) / 2) / (cols - 1);
    const lx = bl[0] + (fl[0] - bl[0]) * v, rx = br[0] + (fr[0] - br[0]) * v, y = bl[1] + (fl[1] - bl[1]) * v, d = bl[2] + (fl[2] - bl[2]) * v;
    o.push({ x: lx + (rx - lx) * u, y, h: (size * L.u * 4.73) / d, d });
  }
  return o;
}
export interface Lane { seat: Seat; n: number; up: number; gray: number; glow: number }

/** 砦へ寄った場面：蓋が上がる連番 → 開いた床に、兵が 1 人ずつせり上がる */
export class FortClose {
  readonly el: HTMLCanvasElement;
  private readonly c: CanvasRenderingContext2D;
  private frames: (HTMLImageElement | null)[] = [];
  private still: HTMLImageElement | null = null;
  private depth: Uint8Array | null = null;
  private men: Partial<Record<Seat, HTMLImageElement | null>> = {};
  private gray: Partial<Record<Seat, HTMLCanvasElement>> = {};
  k = 0;
  /** 左・中央・右の列。up は出てきた兵の数（小数はせり上がりの途中） */
  lanes: Lane[] = [];
  constructor() { [this.el, this.c] = canvas(FW, FH); this.el.className = 'fort-canvas'; }
  async load(k: number): Promise<void> {
    this.k = k; await Promise.all(openNames(k).map(fortImg));
    this.frames = await Promise.all(Array.from({ length: OPEN_FRAMES }, (_, i) => fortImg(`open${k + 1}_${String(i).padStart(2, '0')}`)));
    this.still = await fortImg(`open${k + 1}`); this.depth = depthOf(await fortImg(`open${k + 1}_depth`));
    for (const s of SEATS) {
      const im = (this.men[s] = await fortImg(`man_${s}`));
      if (im && !this.gray[s]) { const [g, x] = canvas(im.naturalWidth, im.naturalHeight); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, g.width, g.height); for (let i = 0; i < d.data.length; i += 4) { const y = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) * 0.62; d.data[i] = y; d.data[i + 1] = y; d.data[i + 2] = y * 1.15; } x.putImageData(d, 0, 0); this.gray[s] = g; }
    }
  }
  /** 見せ終わった連番を手放す */
  drop(): void { this.frames = []; dropOpenFrames(this.k); }
  /** 蓋の動き（0〜1）。コマとコマの間は重ねてなめらかに */
  lid(t: number): void {
    const c = this.c, f = Math.max(0, Math.min(1, t)) * (OPEN_FRAMES - 1), i = Math.floor(f), a = this.frames[i], b = this.frames[Math.min(OPEN_FRAMES - 1, i + 1)];
    if (a) c.drawImage(a, 0, 0, FW, FH); else { c.fillStyle = '#1b2436'; c.fillRect(0, 0, FW, FH); }
    if (b && f > i) { c.globalAlpha = f - i; c.drawImage(b, 0, 0, FW, FH); c.globalAlpha = 1; }
    if (t > 0.97 && this.still) { c.globalAlpha = Math.min(1, (t - 0.97) / 0.03); c.drawImage(this.still, 0, 0, FW, FH); c.globalAlpha = 1; }
  }
  draw(): void {
    const c = this.c, im = this.still ?? this.frames[OPEN_FRAMES - 1];
    if (im) c.drawImage(im, 0, 0, FW, FH); else { c.fillStyle = '#1b2436'; c.fillRect(0, 0, FW, FH); }
    this.lanes.forEach((l, j) => {
      if (l.glow > 0) {
        const [bl, br, fl, fr] = MAP.lanes[this.k].l[j]; c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 * l.glow;
        const g = c.createLinearGradient(0, bl[1] * FH - 60, 0, fl[1] * FH); g.addColorStop(0, 'rgba(255,214,120,0)'); g.addColorStop(1, 'rgba(255,196,90,0.75)');
        c.fillStyle = g; c.beginPath(); c.moveTo(bl[0] * FW - 8, bl[1] * FH - 20); c.lineTo(br[0] * FW + 8, br[1] * FH - 20); c.lineTo(fr[0] * FW + 8, fr[1] * FH); c.lineTo(fl[0] * FW - 8, fl[1] * FH); c.closePath(); c.fill(); c.restore();
      }
    });
    // 奥の兵から順に描く
    const all = this.lanes.flatMap((l, j) => spots(this.k, j, l.n).map((s, i) => ({ s, l, i }))).filter((x) => x.i < l0(x.l.up)).sort((a, b) => b.s.d - a.s.d);
    for (const { s, l, i } of all) {
      const man = this.men[l.seat];
      if (!man) continue;
      const t = Math.min(1, l.up - i), e = 1 - (1 - t) * (1 - t), hh = (s.h * FH) / 0.676, w = (hh * man.naturalWidth) / man.naturalHeight, y = s.y * FH - hh * 0.846 + (1 - e) * hh * 0.45;
      const dd = Math.round(((s.d - 0.1 - 2) / 6) * 255), g = this.gray[l.seat];
      drawBehind(c, man, 0, 0, man.naturalWidth, man.naturalHeight, s.x * FW - w / 2, y, w, hh, this.depth, dd, e);
      if (l.gray > 0 && g) drawBehind(c, g, 0, 0, man.naturalWidth, man.naturalHeight, s.x * FW - w / 2, y, w, hh, this.depth, dd, l.gray);
    }
  }
}
const l0 = (up: number) => Math.ceil(up - 1e-6);
