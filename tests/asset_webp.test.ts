/**
 * 公開データの容量の見張り（2026-12-10）。GitHub Pages の 1GB 上限と、端末が落とす量を抑えるため、
 * 大きな PNG は見た目の変わらない無劣化 WebP にしておく（python3 -I scripts/to-webp.py。全画素が同じ時だけ置き換える）。
 * 新しい絵を PNG のまま足すとここで止まる：上のスクリプトを走らせてから入れ直す。
 * 外す物：アップ絵（characters/<人>/portrait_*）、PANDEMIC ARK の絵（作り直し中）、アプリのアイコン、名前を直接書いている物（下の一覧）。
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shippedBytes } from '../scripts/ship/unshipped';

const ROOT = 'public/assets';
const SKIP = [/^characters\/[^/]+\/portrait_/, /^ui\/ark\//, /^ui\/logo\/app_icon\.png$/];
const LIMIT = 200 * 1024;
/** 公開データ全体の目安（public から、公開しない素材＝scripts/ship/unshipped.ts を除いた大きさ）。GitHub Pages の上限 1GB に、プログラム（dist の JS など）と余裕の分を残す（2026-12-23） */
const TOTAL_LIMIT = 930e6;

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith('.png')) out.push(p);
  }
  return out;
}

describe('公開データの容量', () => {
  it('200KB を超える PNG を足していない（scripts/to-webp.py で無劣化 WebP にする）', () => {
    const big = walk(ROOT)
      .map((p) => p.slice(ROOT.length + 1).split('\\').join('/'))
      .filter((rel) => !SKIP.some((r) => r.test(rel)) && statSync(join(ROOT, rel)).size > LIMIT);
    expect(big, 'python3 -I scripts/to-webp.py を走らせてください').toEqual([]);
  });

  it('公開データの合計が上限に近づいていない（曲は scripts/compress-bgm.py、大きい背景は scripts/shrink-scenes.py で縮める）', () => {
    const total = shippedBytes();
    expect(total, `いま ${Math.round(total / 1e6)}MB`).toBeLessThan(TOTAL_LIMIT);
  });
});
