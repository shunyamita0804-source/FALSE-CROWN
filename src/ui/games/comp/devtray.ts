/** 開発部「試作品づくり」の部品箱の並べ方。座標は仕事の盤（.jbd、600×350）の中 */
export interface TrayBox { x: number; y: number; w: number; h: number }
/** 部品はここより下へ置かない。画面の下端は iPhone のホームへ戻る操作の場所で、指を置くと別の画面へ移る（2026-12-30 本人の実機） */
export const TRAY_LOW = 332;
/** 部品 n 個（最大 16）の置き場所。基板の右に 4 段（12 個までは 2 列、多い時は 3 列）、残りの 4 個は基板のすぐ下。low＝基板の下の端 */
export function trayBoxes(n: number, low: number): TrayBox[] {
  const cols = n > 12 ? 3 : 2, pw = 228 / cols, L: TrayBox[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < cols; c++) L.push({ x: 371 + c * pw, y: 28 + r * 77, w: pw - 5, h: 72 });
  const y = low + 14;
  for (let c = 0; c < 4; c++) L.push({ x: 14 + c * 85, y, w: 80, h: Math.min(72, TRAY_LOW - y) });
  return L.slice(0, n);
}
