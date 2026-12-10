#!/usr/bin/env python3
"""小さい絵の体の横幅だけを太らせる（頭・縦は変えない）。重ねがけ禁止:
元の絵を resources/characters_original/<dir>/ に退避してから、その元の絵から作る。
使い方: widen-sprite.py <src.webp> <dst.webp> <k> <chin_y> [ramp=14]
各 192×256 コマごとに、あご以下を体の軸まわりで横に k 倍（あご〜あご+ramp で 1→k になめらかに）。"""
import sys
import numpy as np
from PIL import Image

def widen(src, dst, k, chin, ramp=14):
    im = Image.open(src).convert('RGBA')
    W, H = im.size
    a = np.array(im)
    out = np.zeros_like(a)
    for cy in range(0, H, 256):
        for cx in range(0, W, 192):
            c = a[cy:cy+256, cx:cx+192]
            al = c[..., 3] > 40
            ys, xs = np.where(al[chin+6:240])
            axis = xs.mean() if len(xs) else 96
            o = np.zeros_like(c)
            for y in range(256):
                t = min(1.0, max(0.0, (y - chin) / ramp))
                t = t * t * (3 - 2 * t)
                kk = 1 + (k - 1) * t
                row = c[y]
                # 出力 x から元 x = axis + (x-axis)/kk
                xo = np.arange(192)
                xi = axis + (xo - axis) / kk
                x0 = np.clip(np.floor(xi).astype(int), 0, 191)
                x1 = np.clip(x0 + 1, 0, 191)
                f = (xi - np.floor(xi))[:, None]
                p0 = row[x0].astype(float) * row[x0][:, 3:4] / 255
                p1 = row[x1].astype(float) * row[x1][:, 3:4] / 255
                pm = p0 * (1 - f) + p1 * f
                al_ = pm[:, 3:4]
                rgb = np.where(al_ > 0, pm[:, :3] * 255 / np.maximum(al_, 1e-6), 0)
                res = np.concatenate([rgb, al_], axis=1)
                valid = (xi >= 0) & (xi <= 191)
                res[~valid] = 0
                o[y] = np.clip(res + 0.5, 0, 255).astype(np.uint8)
            out[cy:cy+256, cx:cx+192] = o
    Image.fromarray(out).save(dst, lossless=True, quality=100, method=6)

if __name__ == '__main__':
    s, d, k, chin = sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4])
    widen(s, d, k, chin, int(sys.argv[5]) if len(sys.argv) > 5 else 14)
