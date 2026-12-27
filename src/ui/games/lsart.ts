/**
 * ラスト・サバイバルの部屋の正式な絵（依頼ZIP「共用部屋」「小部屋3つの中」v1、public/assets/ui/ls/field/）。
 * 納品は 2 倍の PNG → webp。キャンバスにはゲーム内の大きさ（論理 px）で描く。
 */
import { t } from '../../i18n/i18n';
import { canvasImage } from '../worldcanvas';

export type LsFieldRoom = 'common' | 'water' | 'food' | 'bedroom' | 'supply';

/** 右下の丸い行動ボタンに出す行動 */
export interface LsFieldAct { act: string; prompt: string; icon?: string; run: () => void }
/** 小部屋・変電室・寝室の出口の行動（12-24 本人：移動の操作だけでは外へ出ない）。行き先の札が扉に付いている部屋は、下の説明の札を出さない（主人公の足に重なる） */
export const lsExitAct = (run: () => void, prompt = ''): LsFieldAct => ({ act: t('ls.door.out'), prompt, icon: 'cmd_back', run });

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

/**
 * 引き戸2枚を、壁の手前の鉄のレールに沿って左右へ動かして描く。開けた扉は壁の手前に残る
 * （2026-12-27 本人「引き戸で横にスライドして見えなくなるのもおかしい」。壁の中へは消さない）
 */
export function slideDoors(c: CanvasRenderingContext2D, lf: CanvasImageSource, rt: CanvasImageSource, d0: number, d1: number, y0: number, y1: number, open: number) {
  const half = (d1 - d0) / 2, o = Math.max(0, Math.min(1, open)) * half, h = y1 - y0;
  const x0 = d0 - half - 4, w = (d1 - d0) * 2 + 8;
  const at = [[lf, d0 - o], [rt, d0 + half + o]] as const;
  for (const [im, x] of at) {
    c.save();
    c.shadowColor = 'rgba(4, 9, 14, 0.75)';
    c.shadowBlur = 7;
    c.shadowOffsetY = 2;
    c.drawImage(im, x, y0, half, h);
    c.restore();
  }
  // レール（動く長さちょうど）。床に見えないよう、鴨居の高さ（壁の上の端の内側）に付ける
  c.fillStyle = '#12181d';
  c.fillRect(x0, y0 + 1, w, 7);
  c.fillStyle = '#7d8a94';
  c.fillRect(x0 + 1, y0 + 2, w - 2, 4);
  c.fillStyle = '#d5e0e7';
  c.fillRect(x0 + 1, y0 + 2, w - 2, 1);
  // 吊り金具（1枚に2つ）
  for (const [, x] of at) for (const k of [0.22, 0.78]) {
    const cx = Math.round(x + half * k);
    c.fillStyle = '#12181d';
    c.fillRect(cx - 5, y0, 10, 15);
    c.fillStyle = '#93a0aa';
    c.fillRect(cx - 4, y0 + 1, 8, 13);
    c.fillStyle = '#2b343b';
    c.fillRect(cx - 1, y0 + 4, 3, 3);
  }
}

/**
 * 手前の壁の出口（引き戸2枚）。12-14 本人：出口が小さくて分からない・部屋の出入りは扉を歩いて。
 * cx は扉の真ん中、y0〜y1 は手前の壁の帯（論理 px）。open 0〜1 で左右に開く。足元に敷き板、右に行き先の札
 */
export function frontDoor(c: CanvasRenderingContext2D, cx: number, y0: number, y1: number, open: number, label?: string) {
  const w = 168, d0 = cx - w / 2, d1 = cx + w / 2, half = w / 2;
  // 正式の絵（12-15 納品 ls_entry_doors_cold_v2：敷き板・奥の暗がり・左右の戸・枠）。読めていなければ下の仮の形
  const dk = lsArt('common', 'room_exit_dark'), lf = lsArt('common', 'room_exit_left'), rt = lsArt('common', 'room_exit_right'), fr = lsArt('common', 'room_exit_frame');
  if (dk && lf && rt && fr) {
    put(c, lsArt('common', 'room_exit_mat'), d0, y0 - 30, w, 30);
    c.drawImage(dk, d0, y0, w, y1 - y0);
    c.drawImage(fr, d0 - 16, y0 - 8, w + 32, y1 - y0 + 8);
    slideDoors(c, lf, rt, d0, d1, y0, y1, open);
    if (label) doorLabel(c, d1, y0, label);
    return;
  }
  // 足元の敷き板（部屋の床の上）
  c.fillStyle = 'rgba(12,16,20,0.42)';
  c.fillRect(d0 + 6, y0 - 30, w - 12, 30);
  c.fillStyle = 'rgba(190,205,215,0.22)';
  c.fillRect(d0 + 6, y0 - 30, w - 12, 3);
  // 開口部の奥
  const dark = c.createLinearGradient(0, y0, 0, y1);
  dark.addColorStop(0, '#1b2530');
  dark.addColorStop(1, '#030507');
  c.fillStyle = dark;
  c.fillRect(d0, y0, w, y1 - y0);
  const off = Math.max(0, Math.min(1, open)) * half;
  for (const [x, sgn] of [[d0 - off, -1], [d0 + half + off, 1]] as const) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#eef4f8');
    g.addColorStop(0.18, '#a6b3be');
    g.addColorStop(1, '#5a6671');
    c.fillStyle = g;
    c.fillRect(x, y0, half, y1 - y0);
    c.fillStyle = 'rgba(20,28,36,0.6)';
    c.fillRect(sgn < 0 ? x + half - 3 : x, y0, 3, y1 - y0);
    c.fillStyle = '#28313a';
    c.fillRect(sgn < 0 ? x + half - 18 : x + 14, y0 + 16, 5, 20);
  }
  // 枠（太め・上に鴨居）
  c.fillStyle = '#2c353d';
  c.fillRect(d0 - 10, y0 - 6, 10, y1 - y0 + 6);
  c.fillRect(d1, y0 - 6, 10, y1 - y0 + 6);
  c.fillRect(d0 - 10, y0 - 6, w + 20, 7);
  c.fillStyle = 'rgba(230,240,248,0.35)';
  c.fillRect(d0 - 10, y0 - 6, w + 20, 2);
  if (label) doorLabel(c, d1, y0, label);
}
/** 行き先の札（扉の右の壁。開いた扉がかぶらない所） */
function doorLabel(c: CanvasRenderingContext2D, d1: number, y0: number, label: string) {
  c.font = 'bold 18px sans-serif';
  const tw = c.measureText(label).width + 22;
  const px = d1 + 100, py = y0 + 12;
  c.fillStyle = '#e9dfc4';
  c.fillRect(px, py, tw, 30);
  c.strokeStyle = '#6d5a35';
  c.lineWidth = 2;
  c.strokeRect(px + 1, py + 1, tw - 2, 28);
  c.fillStyle = '#2a2116';
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillText(label, px + 11, py + 16);
  c.textBaseline = 'alphabetic';
}
