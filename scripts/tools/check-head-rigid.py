#!/usr/bin/env python3
"""歩く絵の頭が、4 コマの間でひとかたまりのまま動いているかを測る（2026-12-26 本人「顔が上の部分と下の部分で動いていて顔が取れている」）。

向きごとに、頭のてっぺん〜あごを小さな四角に分け、四角ごとに「手本のコマからどれだけ動いたか」を 0.1px 単位で求める。
頭が 1 つのかたまりなら、どの四角も同じだけ動く。上（髪）・中（目）・下（口とあご）の動きの差がそのまま崩れの大きさになる。
使い方: python3 scripts/tools/check-head-rigid.py [--root 絵の場所] [--limit 1.0] [--json 出力先] [人物のフォルダ名の一部 ...]
差が limit（px）を超えた向きを並べ、1 つでもあれば終了コード 1。要 numpy・Pillow。
"""
import argparse
import glob
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

FW, FH = 192, 256
R = 6                      # 探す範囲（px）
SKIP = ('guard/', 'host_observer/', 'reception_clerk/')   # 館の中を歩かない人
BANDS = ((8, 38), (40, 62), (62, 76))  # 頭のてっぺんからの高さ：髪・目・口とあご
HALF = 26                  # 頭の中心から左右に見る幅


def gray(c):
    a = c[..., 3:] / 255
    rgb = c[..., :3] * a + 128 * (1 - a)
    return rgb @ np.array([.299, .587, .114], np.float32)


def top_of(c):
    return int(np.argmax((c[..., 3] > 128).sum(1) > 6))


def match(ref, cur, y0, y1, x0, x1):
    """ref の四角が cur のどこへ動いたか（dx, dy）と、元の位置のままの時との食い違い"""
    ref, cur = (np.pad(v, R + 8, mode='edge') for v in (ref, cur))   # 頭が枠の端に近くても探せるように
    y0, y1, x0, x1 = (v + R + 8 for v in (y0, y1, x0, x1))
    t = ref[y0:y1, x0:x1]
    if t.std() < 5:
        return None
    e = np.full((2 * R + 1, 2 * R + 1), 1e9, np.float32)
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            q = cur[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
            if q.shape == t.shape:
                d = q - t
                e[dy + R, dx + R] = ((d - d.mean()) ** 2).mean()
    j, i = np.unravel_index(e.argmin(), e.shape)

    def sub(a, b, c):
        den = a - 2 * b + c
        return 0 if den <= 0 or max(a, c) > 1e8 else .5 * (a - c) / den
    fx = sub(e[j, i - 1], e[j, i], e[j, i + 1]) if 0 < i < 2 * R else 0
    fy = sub(e[j - 1, i], e[j, i], e[j + 1, i]) if 0 < j < 2 * R else 0
    return i - R + fx, j - R + fy, e


def apart(p, q):
    """2 つの四角の動きの差。片方の動きをもう片方に当てても合う時（まっすぐな髪など、縦にずらしても同じ絵）は差なし"""
    i, j = int(round(q[0])) + R, int(round(q[1])) + R
    if p[2][j, i] < p[2].min() + 6:
        return 0.
    return float(np.hypot(p[0] - q[0], p[1] - q[1]))


def measure(path):
    s = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    out = []
    for r in range(4):
        cs = [s[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW] for c in range(4)]
        g = [gray(c) for c in cs]
        top = top_of(cs[0])
        row = cs[0][top + 45, :, 3] > 128
        xs = np.nonzero(row)[0]
        cx = int((xs[0] + xs[-1]) / 2)
        worst, detail = 0, []
        for c in range(1, 4):
            back = r in ((2, 3) if 'walk_diag' in path else (1,))   # 後ろ姿は下の方がもう揺れる髪
            m = [match(g[0], g[c], top + a, top + (min(b, 68) if back else b), cx - HALF, cx + HALF) for a, b in BANDS]
            m = [v for v in m if v]
            d = max((apart(p, q) for p in m for q in m), default=0)
            detail.append([round(d, 1), [[round(float(z), 1) for z in v[:2]] for v in m]])
            worst = max(worst, d)
        out.append([round(worst, 1), detail])
    return path, out


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default='public/assets/characters')
    ap.add_argument('--limit', type=float, default=1.0)
    ap.add_argument('--json')
    ap.add_argument('names', nargs='*')
    o = ap.parse_args()
    ps = sorted(glob.glob(o.root + '/**/walk*@2x.webp', recursive=True))
    ps = [p for p in ps if (any(n in p for n in o.names) if o.names else not any(n in p for n in SKIP))]
    with ProcessPoolExecutor() as ex:
        res = list(ex.map(measure, ps))
    bad = 0
    for p, rows in res:
        k = os.path.relpath(p, o.root)[:-len('@2x.webp')]
        if max(v[0] for v in rows) > o.limit:
            bad += 1
            print(k.ljust(38), ' '.join(f'{v[0]:4.1f}' for v in rows))
    print(f'{len(res)} 枚中 {bad} 枚で、頭の中のずれが {o.limit}px を超える')
    if o.json:
        json.dump({os.path.relpath(p, o.root)[:-len('@2x.webp')]: r for p, r in res}, open(o.json, 'w'))
    sys.exit(bad > 0)
