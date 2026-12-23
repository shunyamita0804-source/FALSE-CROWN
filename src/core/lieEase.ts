/** 親しさによる嘘の減り方（生活の会話 core/lies.ts と競技で同じ物を使う）。2026-12-23 本人「友好度高いとか同盟とか組んでいると真実を伝えてくれるように」 */

/** 友好度 0・40・80 の時の倍率。間はまっすぐつなぐ */
export const LIE_EASE = [1, 0.5, 0.2] as const;

/** 友好度（0〜100）による、嘘の割合の倍率。0 にはしない（性格によっては、親しくてもたまに嘘をつく） */
export function lieEase(friend: number): number {
  const [a, b, c] = LIE_EASE;
  const f = Math.max(0, Math.min(80, friend));
  return f <= 40 ? a + ((b - a) * f) / 40 : b + ((c - b) * (f - 40)) / 40;
}
