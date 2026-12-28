/**
 * 机の上に描く絵（フィールドの中に、家具と同じ奥行きで描く）。
 * worldscreen の setWorldPanel は DOM の板を画面のいちばん上に重ねるので、机の前に立った人の頭まで板が覆ってしまう。
 * こちらは Phaser の絵として机の天板の高さ（depth）に置くので、机の手前に立つ人は盤の上に、奥の人は盤の下に見える。
 * FieldScene が毎コマ syncWorldCanvases を呼び、key が変わった時だけ描き直す。
 */
export interface WorldCanvasContent {
  key: string;
  /** base の大きさ（論理 px）で描く。g はすでに解像度の倍率を掛けてある */
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void;
}
export interface WorldCanvasDef {
  room: string;
  /** ワールドの px。天板の、盤を敷く範囲 */
  rect: { x: number; y: number; w: number; h: number };
  /** 描く時の大きさ（論理 px）。rect へ縦横別に縮めて貼る（斜め上から見た天板の縮み） */
  base: { w: number; h: number };
  /** 机の絵の depth より少し大きく（天板の上・手前の人の下） */
  depth: number;
  /** 描き直しを確かめる間隔（ms、既定 200）。動いている間だけ 0 にする（扉の開け閉めなど） */
  interval?: number;
  /** 描く細かさを決めておく（base の何倍か）。無ければ、画面に出る大きさから決める */
  res?: number;
  get: () => WorldCanvasContent | null;
}

const defs = new Map<string, WorldCanvasDef>();
let defVer = 0;
export function setWorldCanvas(id: string, def: WorldCanvasDef | null): void {
  if (def) defs.set(id, def); else defs.delete(id);
  defVer++;
}
export const worldCanvasDefs = (): ReadonlyMap<string, WorldCanvasDef> => defs;
export const worldCanvasDefVer = () => defVer;

// 絵の読み込み（読み終わったら描き直す）
const imgs = new Map<string, HTMLImageElement>();
let imgVer = 0;
export const canvasImageVer = () => imgVer;
/**
 * まだ届いていない絵を使おうとした回数。描いている間にこれが増えた板だけ、絵が届いた時に描き直す（FieldScene の syncWorldCanvases）。
 * 前は、どれか1枚が届くたびに館内の板を全部描き直していた（アークに入った直後は 100 枚以上の板を何十回も。2026-12-28 友達の iPhone「アークで4回くらい落ちた」）
 */
let imgMisses = 0;
export const canvasImageMisses = () => imgMisses;
export function canvasImage(url: string | null): HTMLImageElement | null {
  if (!url) return null;
  let im = imgs.get(url);
  if (!im) {
    im = new Image();
    im.onload = () => { imgVer++; };
    im.src = url;
    imgs.set(url, im);
  }
  if (im.complete && im.naturalWidth > 0) return im;
  imgMisses++;
  return null;
}

/**
 * 読み込んだ絵を手放す（その競技の会場を出た後。持ったままだと、元の絵の分のメモリが大会の最後まで残る）。
 * 2026-12-14 本人の実機「ARK で落ちる」：ARK の家具・扉の絵は会場を出た後も全部残っていた
 */
export function releaseCanvasImages(test: (url: string) => boolean): void {
  for (const [url, im] of imgs) {
    if (!test(url)) continue;
    im.onload = null;
    im.removeAttribute('src');
    imgs.delete(url);
  }
}

/** 9 分割の枠を描く（slice は元画像の px、border は描く太さ） */
export function drawNineSlice(g: CanvasRenderingContext2D, im: HTMLImageElement, slice: number, x: number, y: number, w: number, h: number, border: number): void {
  const W = im.naturalWidth, H = im.naturalHeight, s = slice, b = border;
  const sx = [0, s, W - s, W], sy = [0, s, H - s, H];
  const dx = [x, x + b, x + w - b, x + w], dy = [y, y + b, y + h - b, y + h];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const sw = sx[i + 1] - sx[i], sh = sy[j + 1] - sy[j];
    const dw = dx[i + 1] - dx[i], dh = dy[j + 1] - dy[j];
    if (sw > 0 && sh > 0 && dw > 0 && dh > 0) g.drawImage(im, sx[i], sy[j], sw, sh, dx[i], dy[j], dw, dh);
  }
}
