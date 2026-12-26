#!/usr/bin/env python3
"""主人公の夜の部屋着（night_a）で、髪や服のふちに残った赤紫と緑を消す（2026-12-26）。

赤紫の背景を抜いた時に、ふちの内側へ赤紫が染み、外側は引きすぎて緑に寄っていた。
ふちの画素の色味を、近くにあって明るさの似た「内側の正しい色」に合わせる。明るさと形（透明度）は変えない。
正しい色＝その人の歩きの絵の奥（ふちから離れた所）によく出てくる色。ピンクの部屋着のように、奥にもある色は消えない。
使い方: python3 scripts/tools/clean-night-fringe.py [--apply] [--out 確かめ用の保存先] 人物のフォルダ名/night_a/stand ...
"""
import argparse
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage as ni

CH = 'public/assets/characters/'
AXIS = np.array([.85, -.53], np.float32)   # Lab の a・b で見た、赤紫（＋）と緑（−）の向き
W = np.array([.95047, 1, 1.08883])
M = np.array([[.4124564, .3575761, .1804375], [.2126729, .7151522, .0721750], [.0193339, .1191920, .9503041]])


def to_lab(c):
    c = c / 255.
    c = np.where(c > .04045, ((c + .055) / 1.055) ** 2.4, c / 12.92) @ M.T / W
    f = np.where(c > .008856, np.cbrt(c), 7.787 * c + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def to_rgb(L):
    y = (L[..., 0] + 16) / 116
    f = np.stack([y + L[..., 1] / 500, y, y - L[..., 2] / 200], -1)
    c = np.where(f > .206893, f ** 3, (f - 16 / 116) / 7.787) * W @ np.linalg.inv(M).T
    c = np.clip(c, 0, 1)
    return np.where(c > .0031308, 1.055 * c ** (1 / 2.4) - .055, 12.92 * c) * 255


def bins(L):
    """明るさを 14 刻み、a・b を 4 刻みにした升目の番号"""
    q = np.clip(np.round(L[..., 1:] / 4).astype(int) + 32, 0, 63)
    return np.clip(L[..., 0] / 14, 0, 7).astype(int), q[..., 0], q[..., 1]


def palette(base, src):
    """その人の正しい色（よく出てくる升目）。赤紫がほとんど染みていない歩きの絵の、ふちから離れた所から取る"""
    n = np.zeros((8, 64, 64))
    for k in ('walk', 'walk_diag'):
        f = f'{src}{base}/{k}@2x.webp'
        if os.path.exists(f):
            p = np.asarray(Image.open(f).convert('RGBA')).astype(np.float64)
            deep = ni.distance_transform_edt(p[..., 3] > 40) > 6
            np.add.at(n, tuple(q[deep] for q in bins(to_lab(p[..., :3]))), 1)
    n = ni.gaussian_filter(n, (.4, .7, .7))
    n = n / np.maximum(n.sum((1, 2), keepdims=True), 200)
    return n


def one_hair(L, op, top):
    """フリーター（女）：頭の上の方だけ髪が赤く、横一線で色が変わっている。下の髪の、同じ明るさの色にそろえる"""
    y = np.arange(L.shape[0])[:, None]
    hair = op & (L[..., 0] < 58) & (L[..., 2] > 0) & (L[..., 2] < 20)
    low = hair & (y > top + 42) & (y < top + 80)
    up = np.clip((top + 46 - y) / 10., 0, 1) * hair
    for lo in range(0, 58, 6):
        m = low & (np.abs(L[..., 0] - lo - 3) < 6)
        t = hair & (L[..., 0] >= lo) & (L[..., 0] < lo + 6)
        if m.sum() > 30:
            ref = np.median(L[m][:, 1:], 0)
            L[..., 1:] += ((ref - L[..., 1:]) * .85 * (up * t)[..., None])
    return up > 0


def clean(p, key, good):
    # 体から離れた小さな点（抜き残し）を消す
    n, m = ni.label(p[..., 3] > 24, np.ones((3, 3)))
    if m:
        size = ni.sum_labels(np.ones(n.shape), n, np.arange(m + 1))
        dust = (size < 90)[n] & (n > 0)
        keep = ni.binary_dilation((size >= 90)[n] & (n > 0), iterations=2)
        p = p.copy()
        p[..., 3] = np.where(ni.binary_dilation(dust, iterations=2) & ~keep, 0, p[..., 3])
    a = p[..., 3]
    op = a > 8
    d = ni.distance_transform_edt(np.pad(a > 40, 1))[1:-1, 1:-1]
    L = to_lab(p[..., :3])
    ab = L[..., 1:]
    share = good[bins(L)]
    ok = share > .002
    pinkish = (ab[..., 0] > 7) & (ab[..., 1] < ab[..., 0] * .75) & (L[..., 0] < 74)
    ok &= ~pinkish | (share > .02)          # 赤紫寄りの色は、その人にとって本当に多い色の時だけ正しいとみなす
    if key.startswith('hero_m_artist'):     # 薄紫の部屋着と同じ色が、白い髪に染みている
        y = np.arange(p.shape[0])[:, None]
        ok &= ~((y < (122 if '/sit' in key else 96)) & (ab[..., 0] > 4) & (ab[..., 1] < 3))
    trust = (d > 3.2) & ok
    # 近くて明るさの似た、正しい色の平均
    R = 9
    num, den = np.zeros(ab.shape), np.full(a.shape, 1e-9)
    src = [np.pad(v, ((R, R), (R, R)) + ((0, 0),) * (v.ndim - 2)) for v in (ab * trust[..., None], trust.astype(float), L[..., 0])]
    h, w = a.shape
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            r2 = dy * dy + dx * dx
            if r2 > R * R:
                continue
            s = np.s_[R + dy:R + dy + h, R + dx:R + dx + w]
            k = np.exp(-r2 / 32. - ((src[2][s] - L[..., 0]) / 16) ** 2 / 2) * src[1][s] + src[1][s] * 1e-5
            num += src[0][s] * k[..., None]
            den += k
    ref = num / den[..., None]
    off = ((ab - ref) @ AXIS)
    edge = np.clip((np.abs(off) - 2.5) / 3.5, 0, 1) * np.clip((5 - d) / 1.5, 0, 1)
    deep = np.clip((np.abs(off) - 4) / 4, 0, 1) * ~ok * np.clip((13 - d) / 3, 0, 1)   # 髪の束の奥まで染みた所
    n = np.maximum(ni.uniform_filter(trust.astype(float), 9), 1e-6)
    ml, ma = (ni.uniform_filter(v * trust, 9) / n for v in (L[..., 0], ab[..., 0]))
    deep = deep * ~((ml > 71) & (ma > 6))                       # まわりが肌（唇・ほお）
    deep = deep * ~((ab[..., 1] < -7) & (ab[..., 0] < 9))      # 青い目・青い服
    t = np.maximum(edge, deep) * op * (den > 1e-6)
    if key.startswith('hero_f_artist'):     # 薄紫のリボン
        t = t * ~((L[..., 0] > 58) & (ab[..., 1] < -9) & (ab[..., 0] < 22))
    if '_oilheir' in key:                   # 緑の宝石
        t = t * ~((ab[..., 0] < -15) & (d > 1.5))
    L[..., 1:] += (ref - ab) * t[..., None]
    if key.startswith('hero_f_freeter'):
        t = np.maximum(t, one_hair(L, op, int(np.argmax((a > 128).sum(1) > 6))))
    out = p.copy()
    out[..., :3] = np.where(t[..., None] > 0, to_rgb(L), p[..., :3])
    return out


def run(job):
    key, src, dst, good = job
    f = src + key + '@2x.webp'
    with open(f, 'rb') as h:
        lossless = h.read(16)[12:] == b'VP8L'      # 劣化なしで保存してある絵は、劣化なしのまま書く
    a = np.asarray(Image.open(f).convert('RGBA')).astype(np.float64)
    for r in range(a.shape[0] // 256):
        for c in range(a.shape[1] // 192):
            s = np.s_[r * 256:(r + 1) * 256, c * 192:(c + 1) * 192]
            a[s] = clean(a[s], key, good)
    b = np.clip(a + .5, 0, 255).astype(np.uint8)
    b[b[..., 3] == 0] = 0
    os.makedirs(os.path.dirname(dst + key), exist_ok=True)
    Image.fromarray(b).save(dst + key + '@2x.webp', 'WEBP', lossless=lossless, quality=100 if lossless else 92,
                            method=6 if dst == CH else 0)
    return key


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    ap.add_argument('--out', default='/tmp/night_fringe/')
    ap.add_argument('--src', default=CH)
    ap.add_argument('keys', nargs='+')
    o = ap.parse_args()
    dst = CH if o.apply else o.out.rstrip('/') + '/'
    pal = {b: palette(b, o.src) for b in {os.path.dirname(k) for k in o.keys}}   # 書き込む前に全部読む
    with ProcessPoolExecutor() as ex:
        for k in ex.map(run, [(k, o.src, dst, pal[os.path.dirname(k)]) for k in o.keys]):
            print(k)
