/** 頭の大きさをそろえた立ち絵を出す（表は data/headfit.ts、D-3295） */
import { charFolder } from '../assets/registry';
import { HEAD } from '../data/headfit';
import { heroGenderOf, portraitUrl } from './art';
import { h } from './dom';

export interface HeadFit { scale: number; eye: number; cx: number }
/** 表に無い人（絵を足した直後など）は、主人公と同じ大きさのまま出す */
export function headFit(id: string): HeadFit {
  const [scale, eye, cx] = HEAD[charFolder(id, heroGenderOf())] ?? HEAD.hero_m;
  return { scale, eye: eye / 1024, cx: cx / 768 };
}
/** 頭をそろえるための CSS の変数（文字で組む画面用） */
export function headVars(id: string): string {
  const f = headFit(id);
  return `--hs:${f.scale};--hy:${f.eye.toFixed(3)};--hx:${f.cx.toFixed(3)}`;
}
/** 頭の大きさをそろえた立ち絵。使う側の CSS は --hs（倍率）・--hy（目の高さ 0〜1）・--hx（頭の中心 0〜1）で置く */
export function headImg(id: string, expr: string, attrs: Record<string, string | boolean> = {}): HTMLImageElement {
  return h('img', { src: portraitUrl(id, expr), alt: '', draggable: false, ...attrs, style: headVars(id) }) as HTMLImageElement;
}
