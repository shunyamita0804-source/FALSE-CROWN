"""会議室の横向きの椅子（meeting_chair_e・w）を、今ある絵の部品から組み直す（2026-12-26 本人「手すりと椅子の境目がおかしい」）。

元の絵は、手前の手すりが座面と同じ高さの板で、支えも無く、左右で形も違った。左向き（w）の絵を部品に分けて、
- 座面の手前の縁を端から端まで通す　- 手すりを座面より上へ上げ、前に支えの柱を立てる（奥の手すりも同じ高さ）
- 座面の奥行きを縮める（人の体に合わせる）　- 右向き（e）は左向きの反転にする
手前の手すりと柱だけを前の絵（foreground）にして、座った人の体の手前に重ねる。

使い方：python3 -I scripts/fix-meeting-chair-1226.py [出力先]（元の絵は git の 2f5e63c8 から読む。何度走らせても同じ）
"""
import io
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = 'public/assets/props/meeting/'
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, DIR)
SRC = '2f5e63c8'
K = 4  # 組む時と出力の倍率（元の絵 95×110 の何倍か）
CUT = 24  # 座面の奥行きを縮める幅（元の px）
RISE = 10  # 手すりを上げる高さ（元の px）


def load(name: str) -> Image.Image:
    b = subprocess.run(['git', 'show', f'{SRC}:{DIR}{name}.webp'], cwd=ROOT, capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(b)).convert('RGBA')


def pm(im: Image.Image) -> np.ndarray:
    a = np.asarray(im, dtype=np.float32) / 255
    return np.dstack([a[..., :3] * a[..., 3:], a[..., 3]])


def over(dst: np.ndarray, src: np.ndarray, x: float = 0, y: float = 0) -> None:
    X, Y = round(x * K), round(y * K)
    h, w = src.shape[:2]
    y0, x0 = max(0, Y), max(0, X)
    y1, x1 = min(dst.shape[0], Y + h), min(dst.shape[1], X + w)
    s = src[y0 - Y:y1 - Y, x0 - X:x1 - X]
    dst[y0:y1, x0:x1] = s + dst[y0:y1, x0:x1] * (1 - s[..., 3:])


def smooth(lo: float, hi: float, v: np.ndarray) -> np.ndarray:
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


full = load('meeting_chair_w_rear')
full.alpha_composite(load('meeting_chair_w_foreground'))
W, H = full.size
big = pm(full.resize((W * K, H * K), Image.LANCZOS))
big = np.clip(big, 0, 1)
yy, xx = np.mgrid[0:H * K, 0:W * K].astype(np.float32) / K


def outline(pts: list[tuple[float, float]], line: float = 0) -> np.ndarray:
    """点をなめらかな曲線でつないだ形の覆い（Catmull-Rom。縁は 1px の中でなじませる）。line を渡すと、塗らずにその太さの線"""
    n = len(pts)
    path = []
    for i in range(n):
        a, b, c, d = (np.array(pts[(i + k) % n], float) for k in (-1, 0, 1, 2))
        for t in np.linspace(0, 1, 12, endpoint=False):
            path.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3) * K * 2))
    im = Image.new('L', (W * K * 2, H * K * 2))
    if line:
        ImageDraw.Draw(im).line(path + path[:2], fill=255, width=round(line * K * 2), joint='curve')
    else:
        ImageDraw.Draw(im).polygon(path, fill=255)
    return np.asarray(im.resize((W * K, H * K), Image.BOX).filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255


def piece(m: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
    return (big * m[..., None])[y0 * K:y1 * K, x0 * K:x1 * K].copy()


# ---- 手すり（手前の絵の方が縁取りがそろっているので、奥の手すりにも使う） ----
PAD = [(32.3, 69), (33.2, 65.8), (36, 63.4), (40, 62.4), (50, 62.2), (62, 62.0), (70, 62.0), (73, 63.2), (74.9, 66.5), (74.7, 70), (72.6, 72.9), (66, 73.2), (50, 73.4), (36, 73.5), (33.4, 72)]
pad = piece(outline(PAD), 31, 61, 76, 75)
# 金の縁取り：元の絵は上の縁だけ色が抜けていたので、ぐるりと同じ太さで引き直す（上ほど明るい）
IN = [(53.5 + (x - 53.5) * 0.972, 67.7 + (y - 67.7) * 0.89) for x, y in PAD]
trim = outline(IN, 1.15)[61 * K:75 * K, 31 * K:76 * K, None] * pad[..., 3:]
lit = np.linspace(1.12, 0.78, pad.shape[0], dtype=np.float32)[:, None, None]
pad[..., :3] = pad[..., :3] * (1 - trim) + np.array([0.70, 0.53, 0.26], np.float32) * lit * trim
# 長さを座面に合わせて縮める（真ん中の、横に同じ絵が続く所を抜く）
short = 11
t = np.linspace(0, 1, 8 * K, dtype=np.float32)[None, :, None]
pad = np.concatenate([pad[:, :14 * K], pad[:, 14 * K:22 * K] * (1 - t) + pad[:, (14 + short) * K:(22 + short) * K] * t, pad[:, (22 + short) * K:]], axis=1)

# ---- 手すりの無い椅子 ----
base = big.copy()
# 座面の手前の縁：手すりの左の、縁だけの列（16〜29）の色を右へ通す
prof = base[:, 16 * K:29 * K].mean(axis=1, keepdims=True)
tex = base[:, 16 * K:30 * K] - prof
tile = np.concatenate([tex, tex[:, ::-1]] * 3, axis=1)[:, : 47 * K]
fill = np.clip(prof + tile, 0, 1)
# 奥の、元のままの座面の明るさに合わせて、背もたれに近いほど少し暗くする
top = slice(46 * K, 51 * K)
ratio = base[top, 30 * K:77 * K, :3].mean(axis=(0, 2)) / prof[top, :, :3].mean()
flat = ratio[: 40 * K]  # 背もたれの合わせ目より手前だけを使う
fit = np.polyval(np.polyfit(np.arange(len(flat)), flat, 1), np.arange(len(ratio)))
fill[..., :3] *= np.clip(fit, 0.78, 1.1)[None, :, None]
X0 = 30 * K
m = (smooth(30, 32, xx) * (1 - smooth(74.6, 75.6, xx)) * smooth(50, 57, yy) * (1 - smooth(80.5, 81.2, yy)))[:, X0:77 * K, None]
# 背もたれの布と座面の合わせ目より右は、元のまま残す
seam = 71.5 + (yy - 60) * 0.35
m *= (1 - smooth(0, 1.2, xx - seam))[:, X0:77 * K, None] * (yy < 63)[:, X0:77 * K, None] + (yy >= 63)[:, X0:77 * K, None]
base[:, X0:77 * K] = fill * m + base[:, X0:77 * K] * (1 - m)
# 座面と後ろの柱の合わせ目の影
dark = 0.55 * np.exp(-((xx - 75.0) / 0.9) ** 2) * smooth(62, 65, yy) * (1 - smooth(76, 79, yy)) * (xx < 75.8)
base[..., :3] *= (1 - dark)[..., None]

# 奥の手すりを消す（座面の奥の縁より上は透明、背もたれは残す）
edge = base[:, 18 * K:25 * K].mean(axis=1, keepdims=True)
em = (smooth(25, 27, xx) * (1 - smooth(64.8, 65.8, xx)) * smooth(26, 27, yy) * (1 - smooth(39.6, 40.6, yy)))[..., None]
es = np.repeat(edge, W * K, axis=1)
es[..., :3] *= (1 - 0.3 * smooth(28, 66, xx))[..., None]
base = es * em + base * (1 - em)

# ---- 座面の奥行きを縮める（x 14〜14+CUT の列を抜き、継ぎ目を 6px でなじませる） ----
def shrink(a: np.ndarray) -> np.ndarray:
    b = 6 * K
    at = 14 * K
    c = CUT * K
    left, right = a[:, :at + b], a[:, at + c:]
    t = np.linspace(0, 1, b, dtype=np.float32)[None, :, None]
    mid = left[:, at:] * (1 - t) + right[:, :b] * t
    return np.concatenate([left[:, :at], mid, right[:, b:]], axis=1)


base = shrink(base)
w2 = base.shape[1] // K

# ---- 支えの柱：椅子の前の脚の木目から作る ----
leg = big[84 * K:103 * K, 3 * K:11 * K]


def post(h: float, w: float, dim: float) -> np.ndarray:
    im = Image.fromarray((np.clip(leg, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((round(w * K), round(h * K)), Image.LANCZOS)
    a = np.asarray(im, dtype=np.float32) / 255
    a = a.copy()
    a[..., :3] *= dim
    return a


JOIN = 75.2 - CUT  # 手すりの後ろの端（後ろの柱に当たる所）
pw = pad.shape[1] / K
near_x, near_y = JOIN - pw + 1.0, 61 - RISE
far_x, far_y = 47.5 - pw, 27.6 - RISE
far_pad = pad.copy()
far_pad[..., :3] *= 0.9

rear = np.zeros((H * K, w2 * K, 4), np.float32)
back = np.zeros_like(rear)
# 奥の柱と手すり → 椅子の本体（背もたれが手すりの後ろの端を隠す）
over(back, post(39.5 - far_y - 10, 5.4, 0.7), far_x + 4.2, far_y + 10)
over(back, far_pad, far_x, far_y)
over(rear, back)
over(rear, base)

front = np.zeros_like(rear)
over(front, post(80.9 - near_y - 10.5, 6.0, 1.0), near_x + 4.0, near_y + 10.5)
# 手すりのすぐ下の柱は影になる
ys, xs = np.mgrid[0:H * K, 0:w2 * K].astype(np.float32) / K
front[..., :3] *= (1 - 0.45 * (1 - smooth(near_y + 11, near_y + 15, ys)))[..., None]
over(front, pad, near_x, near_y)
# 手すりが座面に落とす影
sh = 0.28 * smooth(near_x + 2, near_x + 8, xs) * (1 - smooth(JOIN - 1, JOIN, xs)) * smooth(near_y + 9, near_y + 12, ys) * (1 - smooth(70, 75, ys))
rear[..., :3] *= (1 - sh)[..., None]


def save(a: np.ndarray, name: str) -> None:
    al = np.maximum(a[..., 3:], 1e-4)
    im = Image.fromarray((np.clip(np.dstack([a[..., :3] / al, a[..., 3]]), 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, f'meeting_chair_w_{name}.webp'), quality=92, method=6)
    im.transpose(Image.Transpose.FLIP_LEFT_RIGHT).save(os.path.join(OUT, f'meeting_chair_e_{name}.webp'), quality=92, method=6)


save(rear, 'rear')
save(front, 'foreground')
print('w', w2, 'h', H, '×', K)
