import {  } from '../../../i18n/i18n';
import { FX, WD, art, img } from './ctx';

/** 社長の犬の姿：垂れ耳の被り物・首輪・しっぽ。どの人の絵にも重ねられるよう、頭の位置を絵から測る */
export function initDog(): void {
  const M: any = {};
  // 1コマごとの頭のてっぺんと左右の端（絵の点）
  const box = (w: any, row: any, fr: any) => {
    const k = w + row + '_' + fr;
    if (M[k] !== undefined) return M[k];
    const im = img('w_' + w);
    if (!im.width || !im.complete) return null;
    const c = document.createElement('canvas');
    c.width = 144;
    c.height = 192;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(im, fr * 144, row * 192, 144, 192, 0, 0, 144, 192);
    let d: any;
    try {
      d = x.getImageData(0, 0, 144, 192).data;
    } catch (e: any) {
      return (M[k] = { t: 14, l: 44, r: 100 });
    }
    let t = -1;
    for (let y = 0; y < 100 && t < 0; y++) {
      let n = 0;
      for (let i = 0; i < 144; i++) if (d[(y * 144 + i) * 4 + 3] > 120) n++;
      if (n > 9) t = y;
    }
    let l = 144,
      r = 0;
    for (let y = t + 14; y < t + 34; y++)
      for (let i = 0; i < 144; i++)
        if (d[(y * 144 + i) * 4 + 3] > 120) {
          if (i < l) l = i;
          if (i > r) r = i;
        }
    return (M[k] = { t, l, r });
  };
  const put = (c: any, n: string, x: number, y: number, w: number, flip = false) => {
    const i = img(n);
    if (!i.width) return;
    const h = (w * i.height) / i.width;
    c.save();
    c.translate(x, y);
    if (flip) c.scale(-1, 1);
    c.drawImage(i, -w / 2, 0, w, h);
    c.restore();
  };
  ['d_ear', 'd_earb', 'd_ears', 'd_col', 'd_colb', 'd_cols', 'd_tail', 'd_tailb'].forEach(img);
  // 台の座標は (x, y-38) が原点。絵は (-54,-96) から 0.75 倍で描かれている
  FX.DOG = (c: any, w: any, row: any, fr: any, a: any) => {
    const b = box(w, row, fr);
    if (!b) return;
    const top = b.t * 0.75 - 96,
      m = ((b.l + b.r) / 2) * 0.75 - 54,
      wd = Math.max(68, Math.min(88, (b.r - b.l) * 0.75 * 1.42)),
      dir = row === 4 ? fr : row,
      fl = Math.sin((WD.t || 0) * 9 + a.x) * (a.mv > 0 ? 1.6 : 0.4);
    if (dir < 2) {
      put(c, dir ? 'd_colb' : 'd_col', 0, -42, 33);
      put(c, dir ? 'd_earb' : 'd_ear', m, top - 5 + fl, wd);
    } else {
      put(c, 'd_cols', dir === 2 ? -1 : 1, -42, 30, dir === 3);
      put(c, 'd_ears', m + (dir === 2 ? 3 : -3), top - 4 + fl, 32, dir === 3);
    }
  };
  // しっぽ：後ろを向いている時だけ体の手前に来る（後で呼ぶ）
  FX.TAIL = (c: any, x: any, y: any, a: any) => {
    const back = a.dir === 1,
      s = a.dir === 3 ? -1 : 1,
      q = Math.sin((WD.t || 0) * (a.wag ? 24 : 7)) * (a.wag ? 0.45 : 0.14),
      i = img(back ? 'd_tailb' : 'd_tail');
    if (!i.width) return;
    const h = back ? 40 : 44,
      w = (h * i.width) / i.height;
    c.save();
    c.translate(x + (back ? 0 : s * (a.dir > 1 ? 10 : 7)), y - 30);
    c.scale(back ? 1 : s, 1);
    c.rotate(q);
    c.drawImage(i, back ? -w / 2 : -w * 0.1, -h * 0.94, w, h);
    c.restore();
  };
  // 顔や立ち絵に重ねる耳
  FX.EARS = `<img class="ears" src="${art('d_ear')}" alt="">`;
}
