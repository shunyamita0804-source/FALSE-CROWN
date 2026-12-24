/**
 * 館内の大型スクリーン（DOM の板）は、ゲームの絵の上に重なっている。スクリーンの前に立つ人・名札・吹き出しは絵の側に描くので、
 * そのままだと板の文字やマスに上から隠れて、切れて見える（2026-12-24 本人：会議室の吹き出しが、奥の画面のマスでちょん切れている）。
 * 手前の物の形だけ板をくり抜いて、下の絵を見せる。描画から独立（FieldScene.syncScreen が使う。tests/screen_holes.test.ts）。
 */
export interface Hole { left: number; right: number; top: number; bottom: number }

/** 楕円を、横の帯を重ねた形にする（人の頭） */
export function ellipseHoles(cx: number, cy: number, rx: number, ry: number, rows = 8): Hole[] {
  return Array.from({ length: rows }, (_, i) => {
    const t = (2 * (i + 0.5)) / rows - 1;
    const w = rx * Math.sqrt(1 - t * t);
    return { left: cx - w, right: cx + w, top: cy - ry + (2 * ry * i) / rows, bottom: cy - ry + (2 * ry * (i + 1)) / rows };
  });
}

/**
 * 板の範囲から穴を除いた、見せる所の path（clip-path 用）。穴が無ければ ''。
 * 穴どうしが重なっていても正しく抜ける。つなぎ目に細い線が出ないよう、座標は整数にそろえる
 */
export function screenClip(board: Hole, holes: readonly Hole[]): string {
  const B = { left: Math.floor(board.left), right: Math.ceil(board.right), top: Math.floor(board.top), bottom: Math.ceil(board.bottom) };
  const hs = holes
    .map((q) => ({ left: Math.max(B.left, Math.round(q.left)), right: Math.min(B.right, Math.round(q.right)), top: Math.max(B.top, Math.round(q.top)), bottom: Math.min(B.bottom, Math.round(q.bottom)) }))
    .filter((q) => q.right > q.left && q.bottom > q.top);
  if (!hs.length) return '';
  const ys = [...new Set([B.top, B.bottom, ...hs.flatMap((q) => [q.top, q.bottom])])].sort((a, b) => a - b);
  let d = '';
  for (let i = 0; i < ys.length - 1; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    let x = B.left;
    for (const q of hs.filter((o) => o.top <= y0 && o.bottom >= y1).sort((a, b) => a.left - b.left)) {
      if (q.left > x) d += `M${x} ${y0}H${q.left}V${y1}H${x}Z`;
      x = Math.max(x, q.right);
    }
    if (x < B.right) d += `M${x} ${y0}H${B.right}V${y1}H${x}Z`;
  }
  // 全部が隠れる時も、path を空にしない（空の path は「切り抜かない」と同じになる）
  return d || `M${B.left} ${B.top}h0v0Z`;
}
