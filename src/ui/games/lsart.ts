/**
 * クラウン・サバイバルの部屋の正式な絵（依頼ZIP「共用部屋」「小部屋3つの中」v1、public/assets/ui/ls/field/）。
 * 納品は 2 倍の PNG → webp。キャンバスにはゲーム内の大きさ（論理 px）で描く。
 */
import { canvasImage } from '../worldcanvas';

export type LsFieldRoom = 'common' | 'water' | 'food' | 'bedroom' | 'supply';

/** 部屋の部品の絵（読み終わるまでは null。読み終わると worldcanvas が描き直す） */
export function lsArt(room: LsFieldRoom, name: string): HTMLImageElement | null {
  return canvasImage(`${import.meta.env.BASE_URL}assets/ui/ls/field/${room}/${name}.webp`);
}

/** 絵を置く（左上と大きさは論理 px）。まだ読めていなければ false */
export function put(c: CanvasRenderingContext2D, im: HTMLImageElement | null, x: number, y: number, w: number, h: number, flip = false): boolean {
  if (!im) return false;
  if (!flip) { c.drawImage(im, x, y, w, h); return true; }
  c.save();
  c.translate(x + w, y);
  c.scale(-1, 1);
  c.drawImage(im, 0, 0, w, h);
  c.restore();
  return true;
}

/** 横だけ伸ばす札（左右の端 edge は元絵の px、描く時は edge/2） */
export function hslice(c: CanvasRenderingContext2D, im: HTMLImageElement | null, edge: number, x: number, y: number, w: number, h: number): boolean {
  if (!im) return false;
  const W = im.naturalWidth, H = im.naturalHeight, e = edge / 2;
  c.drawImage(im, 0, 0, edge, H, x, y, e, h);
  c.drawImage(im, edge, 0, W - edge * 2, H, x + e, y, w - e * 2, h);
  c.drawImage(im, W - edge, 0, edge, H, x + w - e, y, e, h);
  return true;
}

const tints = new Map<string, HTMLCanvasElement>();
/** 白いにじみの絵を色付きにする（ランプの光） */
export function tinted(im: HTMLImageElement | null, color: string): HTMLCanvasElement | null {
  if (!im) return null;
  const key = `${im.src}|${color}`;
  let cv = tints.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = im.naturalWidth;
    cv.height = im.naturalHeight;
    const g = cv.getContext('2d')!;
    g.drawImage(im, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, cv.width, cv.height);
    tints.set(key, cv);
  }
  return cv;
}
