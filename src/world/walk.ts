/**
 * 歩行アニメーションの共通処理（主人公と NPC で同じものを使う）。
 * 経過時間ではなく進んだ距離でコマを送るので、移動速度と足の動きが常に一致し、フレームレートにも依存しない。
 */

/** 止まってから待機画像に切り替えるまでの時間（ms）。マスの継ぎ目では切り替えない */
export const WALK_LINGER_MS = 70;
/** 歩行 1 コマあたりに進む距離（px）。4 コマで 2 マスぶん */
export const WALK_FRAME_PX = 32; // タイル 64px の半分。1 マス歩くと必ず 2 コマ進むので、止まる時の足の形が揃う

/**
 * 歩き出しの位置。足を上げたコマ（2 コマ目）から始め、半マス進んだ所で 1 歩目が床に着く。
 * 1・3 コマ目が「足が床に着いたコマ」で、足音はこの時に鳴らす（2026-12-26 本人「歩きと歩数に歩く SE も合わせて」）
 */
export const WALK_START_PX = WALK_FRAME_PX;

/** before から after まで進む間に、足が床に着いたか（1・3 コマ目に替わったか） */
export function footLanded(before: number, after: number, framePx = WALK_FRAME_PX): boolean {
  return Math.floor(after / (framePx * 2)) > Math.floor(before / (framePx * 2));
}

/** 進んだ距離から歩行のコマ番号（0〜3）を求める */
export function walkFrame(distPx: number): number {
  return Math.floor(Math.max(0, distPx) / WALK_FRAME_PX) % 4;
}
