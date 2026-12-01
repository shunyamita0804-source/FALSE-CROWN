#!/usr/bin/env python3
"""手前の壁の前景から床を外す（2026-12-01 本人「灰色の床のやつが綺麗に切り取られてない」）。

前景は背景の同じ画素を人物より上に重ねる絵。上の端が壁・柱の天板より上（床）まで入っていると、
一番下の歩けるマスに立つ人の足元が床の色で隠れる。列ごとに「上の床の色」と違う色が始まる所（壁の天板）を探し、
それより上を透明にした前景を背景から作り直す。絵の画素は背景と同じ（check-front-wall.py）。

使い方: python3 -I scripts/fore-cut.py
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
A = ROOT / 'public/assets'


def detect_tops(bg, x0, x1, y0, y1, ref, thr):
    """列ごとに、ref の行（床）の色から thr 以上離れた色が 4 画素続く最初の y。見つからなければ y1"""
    tops = np.full(x1 - x0, y1, int)
    for x in range(x0, x1):
        r = np.median(bg[ref[0]:ref[1], max(0, x - 6):x + 7].reshape(-1, 3), 0)
        d = np.abs(bg[y0:y1, x] - r).max(-1) > thr
        run = d[:-3] & d[1:-2] & d[2:-1] & d[3:]
        i = np.argmax(run) if run.any() else None
        if i is not None:
            tops[x - x0] = y0 + int(i)
    # 床の模様の点で 1〜3 列だけ跳ねた所をならす（中央値 7 列）
    pad = np.pad(tops, 3, mode='edge')
    return np.array([int(np.median(pad[i:i + 7])) for i in range(len(tops))])


def build(bg_rgba, x0, y0, x1, y1, tops, open_below):
    """tops より下だけ不透明。tops が open_below 以上の列（扉の開口の中の床）は全部透明"""
    h = y1 - y0
    out = np.zeros((h, x1 - x0, 4), np.uint8)
    region = bg_rgba[y0:y1, x0:x1]
    ys = np.arange(y0, y1)[:, None]
    t = np.asarray(tops)[None, :] - 1  # 天板の縁を 1 画素残す
    m = (ys >= t) & (np.asarray(tops)[None, :] < open_below)
    out[m] = region[m]
    return Image.fromarray(out, 'RGBA')


def load(p):
    im = Image.open(p).convert('RGBA')
    return np.asarray(im).astype(int), np.asarray(im)


# 1. リビング（y 943 から下、4096 幅）。納品の前景は柱の位置が 5〜30px ずれていて、柱の脇の床が入り、柱の端が欠けていた
bgf, bgu = load(A / 'maps/3f/living.png')
W = bgf.shape[1]
tops = detect_tops(bgf[..., :3], 0, W, 900, 1152, (900, 940), 45)
build(bgu, 0, 943, W, 1152, tops, 1060).save(A / 'props/living/front_wall_foreground.png', optimize=True)

# 2. 遊戯室（fore の y 940 からの長方形は床ごと切っていた）。柱の天板は y 943
bgf, bgu = load(A / 'maps/3f/game_room.png')
W = bgf.shape[1]
tops = detect_tops(bgf[..., :3], 0, W, 900, 1152, (900, 935), 45)
(A / 'props/gameroom').mkdir(exist_ok=True)
build(bgu, 0, 900, W, 1152, tops, 1060).save(A / 'props/gameroom/front_wall_foreground.png', optimize=True)

# 3. 玄関側（fore の y 957 からの長方形は柱の天板 y 904 を切っていた）
bgf, bgu = load(A / 'maps/3f/entrance_side.png')
W = bgf.shape[1]
tops = detect_tops(bgf[..., :3], 0, W, 880, 1152, (860, 895), 45)
build(bgu, 0, 880, W, 1152, tops, 1060).save(A / 'props/entrance_side/front_wall_foreground.png', optimize=True)

# 4. ゲームホール（y 896 から下）。床は灰色で壁の天板と色が近く、床の金の線もあるので、納品の前景の形を土台に 2 か所だけ直す
#  - 中央の柱（x 1740〜1830）：柱の上に床の四角（y 908〜951）が入っていた → 柱の天板 y 952 から
#  - 監獄棟の門の梁（x 2534〜2933）：納品の前景は梁の上の床の細い帯（y 896〜908）だけで、梁は maps.ts の fore（床ごとの長方形）だった
#    → 床の帯を外す。梁も人の上に重ねない：梁の下端（y 956）は門の前（縦 14、足元 y 950）の人の腰の高さで、
#      重ねると門の前の人が上半身だけに見える。通路は手前へ開いた道（屋根なし）なので、通路の中の人も梁より手前に描く。
#      門の左右の柱は納品の前景に入っているので maps.ts の fore は要らない
bgu = np.asarray(Image.open(A / 'maps/1f/game_hall.png').convert('RGBA'))
fgp = A / 'props/hall/front_wall_foreground.png'
fg = np.array(Image.open(fgp).convert('RGBA'))
Y = 896
fg[:952 - Y, 1740:1831] = 0
#  - 柱の脇の床の細い帯（納品の柱の範囲が実際より 10〜18px 広い）：中央の柱の左、門の左の柱の左、門の右の柱の右。低い壁の天板 y 989 から
for a, b in ((1740, 1752), (2426, 2439), (3024, 3042)):
    fg[:989 - Y, a:b] = 0
fg[:, 2534:2934] = 0
Image.fromarray(fg, 'RGBA').save(fgp, optimize=True)
print('ok')
