#!/usr/bin/env python3
"""共同牢の両端の壁の布（背景に描かれた旗）を外した絵を作る（2026-12-24 本人「両端の壁にかかっている布も取れるようにして」）。

使い方: python3 -I scripts/make-prison-bare-banner.py [左の元 x] [右の元 x] [確認用の大きい絵]
入力 public/assets/maps/b1/prison_v11.webp、出力 public/assets/props/prison/banner_bare_{left,right}.webp

布は背景の絵の一部なので、布を外した時だけ、この絵（金の棒だけ残した石壁）を上に重ねる（data/prison_table4.json の esc_banner_*）。
同じ高さの石壁を横から写す（横の目地がそろう）。明るさは、布の周りの壁に合わせて境目をならす（勾配を写して、縁の色から解く）。
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = 'public/assets/maps/b1/prison_v11.webp'
OUT = 'public/assets/props/prison/banner_bare_%s.webp'
Y0, W, H = 66, 144, 166                    # 出力の上の端と大きさ
BOX = {'left': 176, 'right': 2402}          # 出力の左の端
FROM = {'left': int(sys.argv[1]) if len(sys.argv) > 1 else 560, 'right': int(sys.argv[2]) if len(sys.argv) > 2 else 2020}
# 布と、その影（出力の中の座標）。棒（縦 5〜17）は残す
CLOTH = [(15, 16), (128, 16), (130, 122), (124, 134), (72, 163), (20, 134), (14, 122)]

bg = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float64)
views = []
for side, x0 in BOX.items():
    dst = bg[Y0:Y0 + H, x0:x0 + W]
    src = bg[Y0:Y0 + H, FROM[side]:FROM[side] + W]
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).polygon(CLOTH, fill=255)
    inside = np.asarray(m) > 0
    inside[[0, -1], :] = False
    inside[:, [0, -1]] = False
    # 縁の差（周りの壁 − 写す壁）を布の中へなめらかに広げて足す
    diff = dst - src
    # 棒のすぐ下は、棒の金色ではなく左右の壁の差を使う：上の縁は断熱（下の行を写す）
    f = np.where(inside[..., None], 0.0, diff)
    f[inside] = diff[~inside & (np.asarray(m.filter(ImageFilter.MaxFilter(5))) > 0)].mean(0)
    for _ in range(6000):
        g = f.copy()
        g[15] = g[16]                       # 棒の行は見ない
        avg = (np.roll(g, 1, 0) + np.roll(g, -1, 0) + np.roll(g, 1, 1) + np.roll(g, -1, 1)) / 4
        f[inside] = avg[inside]
    out = np.clip(src + f, 0, 255)
    alpha = np.where(inside, 255, 0).astype(np.uint8)
    rgba = np.dstack([out.round().astype(np.uint8), alpha])
    img = Image.fromarray(rgba, 'RGBA')
    img.save(OUT % side, quality=92, method=6, exact=True)
    x1 = x0 - 90
    v = Image.fromarray(bg[30:250, x1:x1 + 330].astype(np.uint8)).convert('RGBA')
    v.alpha_composite(img, (x0 - x1, Y0 - 30))
    views.append(v)
if len(sys.argv) > 3:
    o = Image.new('RGB', (660, 220))
    for i, v in enumerate(views):
        o.paste(v.convert('RGB'), (330 * i, 0))
    o.resize((1980, 660), Image.LANCZOS).save(sys.argv[3])
