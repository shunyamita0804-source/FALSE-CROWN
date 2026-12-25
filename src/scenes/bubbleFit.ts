/**
 * 頭の上の吹き出しの置き場所（2026-12-23。PR 546 の残り：吹き出しが近くの人の名前や体に重なって、誰の台詞か・そこに誰がいるかが読めない）。
 * - 長い文は 2 行に折る（横に長い 1 行は、隣の人の頭まで覆う）
 * - 話している人の頭の真上から、少しずつ上・左右へずらした所を見比べ、ほかの人の名札・顔・吹き出し・操作ボタンに掛からない所へ置く
 * 描画から独立（FieldScene.fitBubbles が使う。tests/bubble_fit.test.ts）。
 */

/** この字数までは 1 行のまま */
export const WRAP_AT = 11;

/** 行の頭に置けない字 */
const NO_HEAD = /[、。，．！？!?…」』）)ーぁぃぅぇぉっゃゅょァィゥェォッャュョ♡〜]/;
/** ここで切ると読みやすい（読点・区切り） */
const AFTER_MARK = /[、。！？!?…　 」]/;
const AFTER_PARTICLE = /[はがをにでともへのらて]/;
const KANA = /[ぁ-んー]/;

/** 長い一言を 2 行に折る（真ん中に近い、読みやすい所で） */
export function wrapBubble(text: string): string {
  if (text.length <= WRAP_AT || text.includes('\n') || text.startsWith('§')) return text;
  const mid = text.length / 2;
  let best = -1;
  let bv = Infinity;
  for (let i = 3; i <= text.length - 3; i++) {
    const p = text[i - 1];
    const n = text[i];
    if (NO_HEAD.test(n)) continue;
    // 英数字・カタカナの途中では切らない
    if (/[A-Za-z0-9ァ-ヶ]/.test(p) && /[A-Za-z0-9ァ-ヶ]/.test(n)) continue;
    // 読点で切るのが一番。次に「助詞＋漢字・カタカナ」の切れ目。それ以外は避ける
    const kind = AFTER_MARK.test(p) ? 0 : AFTER_PARTICLE.test(p) && !KANA.test(n) ? 2 : KANA.test(p) && !KANA.test(n) ? 4 : 12;
    const v = Math.abs(i - mid) + kind;
    if (v < bv) { bv = v; best = i; }
  }
  if (best < 0) return text;
  return `${text.slice(0, best).trimEnd()}\n${text.slice(best).trimStart()}`;
}

export interface Rect { left: number; right: number; top: number; bottom: number }
/** 避ける物。w＝重なった時の嫌さ（名札・顔 1、体 0.25、ほかの吹き出し・ボタン 6） */
export interface Avoid extends Rect { w: number }

const area = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const UP = [0, 14, 28, 44, 60, 78];
/** 左右は、話している人の頭の上から外れない所まで（吹き出しの幅の割合） */
const SIDE = [0, 0.15, -0.15, 0.3, -0.3, 0.42, -0.42];
/** 近い所がどこもほかの吹き出し・ボタンに掛かる時だけ使う、もう少し遠い所（混んだ集合場所で吹き出し 2 つが重なっていた。2026-12-25 通し） */
const FAR_UP = [...UP, 96, 116, 138];
const FAR_SIDE = [...SIDE, 0.55, -0.55, 0.7, -0.7];
const HARD = 6;

/**
 * 置き場所のずれ（dx, dy。dy は上が負）を決める。x が中心、y が下の辺。
 * @param prev 前のコマのずれ。ほぼ同じ良さなら動かさない（ちらつかない）
 */
export function placeBubble(x: number, y: number, w: number, h: number, avoid: readonly Avoid[], view: Rect, prev?: { dx: number; dy: number }): { dx: number; dy: number } {
  const score = (dx: number, dy: number): number => {
    const r = { left: x + dx - w / 2, right: x + dx + w / 2, bottom: y + dy, top: y + dy - h };
    let v = Math.abs(dx) * 4 + Math.abs(dy) * 6;
    for (const o of avoid) v += area(r, o) * o.w;
    // 見えている範囲からはみ出さない
    v += (Math.max(0, view.left - r.left) + Math.max(0, r.right - view.right)) * h * 8;
    v += Math.max(0, view.top - r.top) * w * 8;
    return v;
  };
  let best = { dx: 0, dy: 0 };
  let bv = score(0, 0);
  const seek = (ups: readonly number[], sides: readonly number[]): void => {
    for (const up of ups) for (const side of sides) {
      const dx = side * w;
      const v = score(dx, -up);
      if (v < bv - 1e-6) { bv = v; best = { dx, dy: -up }; }
    }
  };
  seek(UP, SIDE);
  const at = { left: x + best.dx - w / 2, right: x + best.dx + w / 2, bottom: y + best.dy, top: y + best.dy - h };
  if (avoid.some((o) => o.w >= HARD && area(at, o) > 0)) seek(FAR_UP, FAR_SIDE);
  if (prev && score(prev.dx, prev.dy) <= bv * 1.15 + 120) return prev;
  return best;
}
