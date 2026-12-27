#!/usr/bin/env python3
"""モニカの部屋着のアップ絵（3 着 × 3 表情）の、頭の傾きを起こす。
使い方: python3 -I scripts/upright-monica-night.py
元の絵は頭が約 16 度かたむき、頭のてっぺんが体の中心から左へ外れていた。昼は二つ結びの傾きで分かるが、
部屋着は髪が下りて左右に広がるので、顔が頭の中心からずれて見えた（2026-12-27 本人の実機の指摘）。
首を軸に頭だけを DEG 度起こし、肩と画面の端へ向けてなめらかに 0 へもどす。顔立ち・髪・服は描き変えない。
元の絵：resources/ui_original/monica_night_before/（何度流しても、ここから作り直す）
"""
import glob, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'resources', 'ui_original', 'monica_night_before')
OUT = os.path.join(ROOT, 'public', 'assets', 'characters', 'npc_26_monica')
DEG = 12
NECK = (418, 600)         # 回す軸
HEAD = (375, 330)         # 頭の中心。ここから R0 までは頭ごと回し、R1 で 0
R0, R1 = 235, 470
TOP, BOTTOM = 545, 690    # あごの高さから肩へ向けて 0 へ
STEPS = 60


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def source_of(h, w):
    """出力の点が、元の絵のどこから来るか。小さい回転を STEPS 回つなぐので、絵が折り返さない"""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    d = -np.deg2rad(DEG) / STEPS
    for _ in range(STEPS):
        r = np.hypot(x - HEAD[0], y - HEAD[1])
        k = d * ease((R1 - r) / (R1 - R0)) * ease((BOTTOM - y) / (BOTTOM - TOP))
        x, y = x - k * (y - NECK[1]), y + k * (x - NECK[0])
    return y, x


def turn(im):
    a = np.asarray(im).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    c = source_of(*a.shape[:2])
    o = np.stack([nd.map_coordinates(a[..., i], c, order=3, mode='constant') for i in range(4)], -1)
    al = np.clip(o[..., 3:], 0, 1)
    rgb = np.where(al > 1e-3, o[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(np.dstack([rgb, al]), 0, 1) * 255).round().astype(np.uint8), 'RGBA')


if __name__ == '__main__':
    for f in sorted(glob.glob(os.path.join(SRC, '*.webp'))):
        turn(Image.open(f).convert('RGBA')).save(os.path.join(OUT, os.path.basename(f)), quality=92, method=6)
        print(os.path.basename(f))
