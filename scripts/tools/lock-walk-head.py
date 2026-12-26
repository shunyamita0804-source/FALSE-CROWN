#!/usr/bin/env python3
"""歩く絵の頭（髪・飾り・顔・あご）を、向きごとに 4 コマとも同じ 1 枚にそろえる。
2026-12-26 本人「顔が上の部分と下の部分で動いていて顔が取れている」。

歩く絵はコマごとに顔まで描き直されていて、目と口の間隔や輪郭がコマで変わる。続けて見ると顔の上と下が別々に動く。
- 手本：4 コマのうち、ほかの 3 コマといちばん似ている頭。
- 置く場所：そのコマの頭があった場所（1px 単位。同じ画素のまま動かすので形は変わらない）。
  頭の上下・左右は、右足の歩と左足の歩で同じ動きにする（片方だけ沈む・浮くのを無くす）。
- つなぎ：あごの下端（横顔の輪郭から人ごとに測る）より下。下へ続く髪・耳飾り・首は、手本の頭につながるように上の端だけ寄せ、下へ行くほど元の絵に戻す。
  首から下の動き（腕・脚・髪の先）は変えない。

fix-walk-cycle.py・import-outfit-1226.py で絵を作り直したら、その後に流す。2 回流しても絵は変わらない。
使い方: python3 scripts/tools/lock-walk-head.py [--apply] [--out 確かめ用の保存先] 人物のフォルダ名/walk ...
"""
import argparse
import importlib.util
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage as ni

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location('check_head_rigid', HERE + '/check-head-rigid.py')
chk = importlib.util.module_from_spec(_s)
_s.loader.exec_module(chk)
FW, FH = 192, 256
CH = 'public/assets/characters/'
FADE = 4       # つなぎ目を混ぜる高さ
EASE = 34      # 寄せた分を元へ戻すまでの高さ
YY, XX = np.mgrid[0:FH, 0:FW].astype(np.float32)


def chin_of(path):
    """あごの下端の高さ。横向きの行（左・右）で、顔の前の方の輪郭が途切れる所を測る（コマの中央値）"""
    a = np.asarray(Image.open(path).convert('RGBA'))[..., 3] > 128
    v = []
    for r in (2, 3):
        for c in range(4):
            m = a[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]
            if r == 3:
                m = m[:, ::-1]
            t = int(np.argmax(m.sum(1) > 6))
            front = [int(np.argmax(m[y])) for y in range(t + 58, t + 72)]   # 鼻〜口の高さの、顔のいちばん前
            x0 = min(front)
            ends = []
            for x in range(x0 + 5, x0 + 15):
                y = t + 66
                while y < t + 100 and m[y, x]:
                    y += 1
                if y < t + 95:
                    ends.append(y)
            if len(ends) > 3:
                v.append(max(ends))
    return int(round(float(np.median(v)))) if len(v) >= 3 else None


def below_chin(base):
    """つないでよい、いちばん上の高さ。輪郭を読み違えても顔を切らないよう 98 より上にはしない"""
    return min(max(chin_of(base + '@2x.webp') or 98, 95), 106) + 3


def move(a, dx, dy):
    o = np.zeros_like(a)
    h, w = a.shape[:2]
    o[max(dy, 0):h + min(dy, 0), max(dx, 0):w + min(dx, 0)] = a[max(-dy, 0):h - max(dy, 0), max(-dx, 0):w - max(dx, 0)]
    return o


def seam_shift(top, bot, y):
    """つなぎ目の高さで、下の絵を左右にどれだけ寄せれば上の絵につながるか（x ごと）"""
    n, half, reach = 8, 9, 5
    a, b = top[y - 6:y + 6], bot[y - 6:y + 6]
    xs, ds, ws = [], [], []
    for x in range(half + reach, FW - half - reach, n):
        t = a[:, x - half:x + half]
        if (t[..., 3] > 128).mean() < .25:
            continue
        e = [np.abs(b[:, x - half + d:x + half + d] - t).mean() + .25 * abs(d) for d in range(-reach, reach + 1)]
        i = int(np.argmin(e))
        xs.append(x)
        ds.append(i - reach)
        ws.append(e[reach] - e[i] + .5)
    if not xs:
        return np.zeros(FW, np.float32)
    k = np.exp(-((np.arange(FW)[:, None] - np.array(xs)[None]) / 9.) ** 2 / 2) * np.array(ws)[None] + 1e-6
    return ((k * np.array(ds)[None]).sum(1) / k.sum(1)).astype(np.float32)


def sample(a, sx, sy):
    return np.stack([ni.map_coordinates(a[..., i], [sy, sx], order=1, mode='constant') for i in range(4)], -1)


def even(d):
    """頭の動きを左右の歩でそろえる：足が着くコマ（0・2）どうし、足が交わるコマ（1・3）どうしを同じ高さにし、上下・左右の幅は 2px まで"""
    o = np.zeros_like(d)
    for k in (0, 1):
        a, b = d[[0, 2], k].mean(), d[[1, 3], k].mean()
        t = np.clip(a - b, -2, 2)
        o[[0, 2], k] = round(float(b + (a - b - t) / 2)) + round(float(t))
        o[[1, 3], k] = round(float(b + (a - b - t) / 2))
    return o


def path_of(cost, lo, hi):
    """列ごとの切る高さ。食い違い（cost）の合計が最小で、となりの列と 1px ずつしか変わらない線"""
    ys = np.arange(lo.min(), hi + 1)
    c = cost[ys].copy()
    c[ys[:, None] < lo[None]] = 1e6
    acc, back = c.copy(), np.zeros(c.shape, int)
    for x in range(1, FW):
        p = np.pad(acc[:, x - 1], 1, constant_values=1e9)
        t = np.stack([p[:-2] + .8, p[1:-1], p[2:] + .8])
        b = t.argmin(0)
        back[:, x] = b - 1
        acc[:, x] = c[:, x] + t.min(0)
    s = np.zeros(FW, int)
    s[-1] = acc[:, -1].argmin()
    for x in range(FW - 1, 0, -1):
        s[x - 1] = s[x] + back[s[x], x]
    return ys[s]


def join(ref, own, d, real, neck, r, cx):
    """手本の頭（ref）を d だけ動かし、そのコマ（own）の首から下につなぐ。つなぎ目の食い違いも返す"""
    dx, dy = int(d[0]), int(d[1])
    head = move(ref, dx, dy)
    y = neck + dy
    own_dy = real[1] - dy     # 頭を上下に動かした分、首も寄せる
    sh = seam_shift(head, own, y)
    k = np.clip(1 - (YY - y) / EASE, 0, 1)
    k = k * k * (3 - 2 * k)
    body = sample(own, XX + sh[None] * k, YY + own_dy * k) if np.abs(sh).max() > .05 or abs(own_dy) > .05 else own
    # 切ってよいいちばん上：顔のある所はあごの下、外へ行くほど（肩・後ろ髪）上でもよい。後ろ姿はどこでも 10px 上まで
    away = np.abs(np.arange(FW) - cx - dx)
    rise = np.full(FW, 10) if r == 'back' else np.clip((away - (34 if r == 'side' else 12)) * .5, 0, 10)
    diff = ni.uniform_filter1d(np.abs(head - body).mean(-1), 3, axis=0)
    s = path_of(diff, np.round(y - rise).astype(int), y + 6)
    w = np.clip((s[None] + FADE / 2 - YY) / FADE, 0, 1)[..., None]
    return head * w + body * (1 - w), float(np.percentile(diff[s, np.arange(FW)], 95))


def lock_row(cs, neck, kind):
    """cs：1 つの向きの 4 コマ（色は透明度を掛けた値）"""
    un = [np.concatenate([np.where(c[..., 3:] > 0, c[..., :3] * 255 / np.maximum(c[..., 3:], 1e-3), 0), c[..., 3:]], -1) for c in cs]
    g = [chk.gray(u) for u in un]
    tops = [chk.top_of(u) for u in un]
    xs = np.nonzero(un[0][tops[0] + 45, :, 3] > 128)[0]
    cx = int(xs[0] + xs[-1]) // 2
    box = (tops[0] + 6, min(neck - 6, tops[0] + 80), cx - 30, cx + 30)

    wide = (tops[0] - 4, box[1], max(cx - 46, chk.R), min(cx + 46, FW - chk.R))   # 位置は頭の輪郭まで入れて合わせる

    def to(i, j, b):
        v = chk.match(g[i], g[j], *b)
        return np.array(v[:2] if v else (0, 0), np.float32)
    # 手本を選ぶ
    pos = [to(0, c, box) for c in range(4)]
    cost = np.zeros(4)
    al = [ni.shift(g[c], (-pos[c][1], -pos[c][0]), order=1) for c in range(4)]
    for i in range(4):
        for j in range(4):
            cost[i] += np.abs(al[i] - al[j])[box[0]:box[1], box[2]:box[3]].mean()
    m = int(cost.argmin())
    real = np.array([to(m, c, wide) for c in range(4)])
    want = even(real)
    t = [join(cs[m], cs[c], want[c], real[c], neck, kind, cx) for c in range(4)]
    return [x for x, _ in t], m, [(int(d[0]), int(d[1])) for d in want], [round(g, 1) for _, g in t]


def run(job):
    key, src, dst, neck = job
    a = np.asarray(Image.open(src + key + '@2x.webp').convert('RGBA')).astype(np.float32)
    a[..., :3] *= a[..., 3:] / 255
    note = []
    for r in range(4):
        cs = [a[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW].copy() for c in range(4)]
        kind = ('front', 'front', 'back', 'back')[r] if key.endswith('_diag') else ('front', 'back', 'side', 'side')[r]
        o, m, info, gap = lock_row(cs, neck, kind)
        note.append((m, info, gap))
        for c in range(4):
            a[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW] = o[c]
    al = np.clip(a[..., 3:], 0, 255)
    rgb = np.where(al > 0, a[..., :3] * 255 / np.maximum(al, 1e-3), 0)
    b = np.clip(np.concatenate([rgb, al], -1) + .5, 0, 255).astype(np.uint8)
    b[b[..., 3] == 0] = 0
    os.makedirs(os.path.dirname(dst + key), exist_ok=True)
    Image.fromarray(b).save(dst + key + '@2x.webp', 'WEBP', quality=92, method=6 if dst == CH else 0)
    return key, note


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    ap.add_argument('--out', default='/tmp/lock_head/')
    ap.add_argument('--src', default=CH)
    ap.add_argument('keys', nargs='+')
    o = ap.parse_args()
    dst = CH if o.apply else o.out.rstrip('/') + '/'
    with ProcessPoolExecutor() as ex:
        for k, note in ex.map(run, [(k, o.src, dst, below_chin(o.src + k.replace('walk_diag', 'walk'))) for k in o.keys]):
            print(k, note)
