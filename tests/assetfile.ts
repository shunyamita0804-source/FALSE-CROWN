/**
 * テスト用：素材の有無と絵の大きさを、拡張子を決め打ちせずに見る（2026-12-10 に PNG の多くを無劣化 WebP に置き換えたため。scripts/to-webp.py）。
 * rel は public/assets/ からの拡張子なしのパス。
 */
import { existsSync, readFileSync } from 'node:fs';

/** その素材のファイル（png → webp → jpg の順。ゲームの assets/registry.ts の assetFile と同じ） */
export function assetPath(rel: string): string | null {
  for (const ext of ['png', 'webp', 'jpg']) {
    const p = `public/assets/${rel}.${ext}`;
    if (existsSync(p)) return p;
  }
  return null;
}
export const hasAsset = (rel: string): boolean => assetPath(rel) !== null;

/** 絵の大きさ [幅, 高さ]（PNG と WebP の頭だけを読む） */
export function imageSize(rel: string): [number, number] {
  const p = assetPath(rel);
  if (!p) throw new Error(`素材がない: ${rel}`);
  const b = readFileSync(p);
  if (b.toString('ascii', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
    }
    if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  throw new Error(`読めない形式: ${p}`);
}
/** ファイルの大きさ（バイト） */
export const assetBytes = (rel: string): number => readFileSync(assetPath(rel)!).length;
