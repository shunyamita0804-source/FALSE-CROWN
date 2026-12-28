#!/usr/bin/env python3
"""ココの部屋着の小さい絵（待機・歩き・座り・斜め）の髪を、昼に近い、少し茶色がかった淡い桃色へ寄せる（12-27）。
使い方: python3 -I scripts/tint-coco-night-hair.py <直す前の night_c などが入るフォルダ> <書き出す npc_03_kurose> [着ごとのフォルダ名 ...]
形・肌・服の色は変えない。必ず直す前の絵から作る（二度掛けしない）。
"""
import glob
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

TARGET = np.array([213., 162., 152.])  # 描き直したアップ絵の髪の、中くらいの明るさの色


def hair_mask(a):
    """赤みの強さ（明るさに対する 赤-緑）で髪を選ぶ。髪は 0.3 前後、肌と桃色のサテンは 0.2 以下"""
    solid = (a[..., 3] > 20).astype(np.float32)
    w = np.maximum(nd.gaussian_filter(solid, 1.2), .05)
    r, g, b = (nd.gaussian_filter(a[..., i] * solid, 1.2) / w for i in range(3))
    k = np.clip(((r - g) / np.maximum((r + g + b) / 3, 1) - .225) / .05, 0, 1)
    # 髪は大きなひと続き。くちびる・指先・服のしわの小さな点は外す
    lab, n = nd.label(k > .5)
    size = nd.sum(k > .5, lab, range(1, n + 1))
    big = np.isin(lab, 1 + np.flatnonzero(size > 150))
    return k * nd.binary_dilation(big, iterations=3) * solid


def main(src, dst, names):
    for name in names:
        base = np.asarray(Image.open(f'{src}/{name}/stand@2x.webp').convert('RGBA')).astype(np.float32)
        k = hair_mask(base)
        gain = TARGET / np.median(base[..., :3][(k > .95) & (base[..., 3] > 250)], axis=0)
        for file in sorted(glob.glob(f'{src}/{name}/*.webp')):
            a = np.asarray(Image.open(file).convert('RGBA')).astype(np.float32)
            k = hair_mask(a)[..., None]
            a[..., :3] = a[..., :3] * (1 + (gain - 1) * k)
            Image.fromarray(a.clip(0, 255).round().astype(np.uint8), 'RGBA').save(f'{dst}/{name}/{os.path.basename(file)}', quality=96, method=6, lossless=b'VP8L' in open(file, 'rb').read(64))
        print(name, '掛けた割合', gain.round(3))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:] or ['night_c', 'night_d'])
