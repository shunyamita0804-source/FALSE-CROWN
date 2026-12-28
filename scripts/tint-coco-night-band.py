#!/usr/bin/env python3
"""ココの部屋着 b の小さい絵の、うさぎのヘアバンド（薄紫）を、描き直したアップ絵と同じ桃色へ寄せる（12-27）。1回だけ掛ける。
使い方: python3 -I scripts/tint-coco-night-band.py <night_b のフォルダ>
形・髪・ニットは変えない。1コマ 192×256。頭の側にある薄紫のかたまりだけを選ぶ（ニットは首より下）。
"""
import glob
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

PINK = np.array([238., 188., 194.])


def main(folder):
    for file in sorted(glob.glob(f'{folder}/*.webp')):
        a = np.asarray(Image.open(file).convert('RGBA')).astype(np.float32)
        for y in range(0, a.shape[0], 256):
            for x in range(0, a.shape[1], 192):
                c = a[y:y + 256, x:x + 192]
                solid = (c[..., 3] > 20).astype(np.float32)
                if not solid.any():
                    continue
                w = np.maximum(nd.gaussian_filter(solid, 1), .05)
                r, g, b = (nd.gaussian_filter(c[..., i] * solid, 1) / w for i in range(3))
                k = np.clip((b - g - 12) / 10, 0, 1) * np.clip((b - r + 6) / 6, 0, 1) * solid
                top = np.flatnonzero(solid.any(1))[0]
                lab, n = nd.label(k > .4)
                keep = [i for i in range(1, n + 1) if (lab == i).sum() > 40 and nd.center_of_mass(lab == i)[0] < top + 62]
                k = k * nd.binary_dilation(np.isin(lab, keep), iterations=2)
                m = (k > .9) & (c[..., 3] > 250)
                if m.sum() < 30:
                    continue
                gain = PINK / np.median(c[..., :3][m], 0)
                c[..., :3] = np.clip(c[..., :3] * (1 + (gain - 1) * k[..., None]), 0, 255)
        Image.fromarray(a.round().astype(np.uint8), 'RGBA').save(file, quality=96, method=6, lossless=b'VP8L' in open(file, 'rb').read(64))


if __name__ == '__main__':
    main(sys.argv[1])
