/**
 * フィールドの人の頭の上に一瞬出す演出（2026-12-11 PANDEMIC ARK の探索：拾った時の光と「+1」・納品の光）。
 * 描くのは FieldScene.syncFieldPops。出している間は毎コマ描き直しを頼む（省電力の間引きで止まって見えないように）。
 */
import type { CharId } from '../data/characters';
import { requestRender } from '../display/renderGate';

export interface FieldPop {
  id: number;
  actor: CharId;
  /** 光の絵（加算で重ねる） */
  img?: string;
  /** 絵の表示の大きさ（px、フィールドの論理 px） */
  size?: number;
  text?: string;
  color?: string;
  at: number;
  ms: number;
  /** 上へ漂う量（px） */
  rise?: number;
  /** 頭からの高さの調整（px、上が負） */
  dy?: number;
}
export const fieldPops: FieldPop[] = [];
let seq = 0;
export function addFieldPop(p: Omit<FieldPop, 'id' | 'at'>): void {
  fieldPops.push({ ...p, id: ++seq, at: performance.now() });
  requestRender();
}
/** 頭の上のスタンプ（吹き出しの中に絵）。FieldScene が actor.bubble の文字 '§stamp:<kind>' をこの絵に置き換える */
export const stampBubbleText = (kind: string) => `§stamp:${kind}`;
