#!/usr/bin/env python3
"""丸いボタンの絵（依頼 F・H、2026-12-27）を取り込む。

  python3 scripts/import-redbtn-1227.py F1.png [H2.png]   （F1 を - にすると、映りこみだけ作る）

F1（緑の背景、512 四方が横3×縦2：上が赤・下が紺、左から ふだん・押した時・押せない時）を切り抜き、
玉と、上のほうの映りこみ（昼の窓）を分ける。玉は映りこみを外した絵、映りこみは半透明の別の絵にする
（いる場所で映りこみだけ替える。src/ui/btnrefl.ts）。H2（黒い背景、同じ並び。届いた2枚のうち、実寸で形が見分けられるほう）があれば、ほかの場所の映りこみも作る。
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / 'public/assets/ui/button/redbtn'
S = 352
NAMES = {(0, 0): 'idle', (0, 1): 'pressed', (0, 2): 'disabled', (1, 0): 'navy', (1, 1): 'navy_pressed', (1, 2): 'navy_disabled'}
SCENES = ['night', 'abyss', 'arena', 'ark', 'ls', 'comp']  # H の並び
# 昼の窓と同じくらいの見え方になるように、場所ごとに明るさを足す
GAIN = {'comp': 1.8, 'abyss': 1.5}

y4, x4 = np.mgrid[0:S * 4, 0:S * 4]
DISC = np.asarray(Image.fromarray(((np.hypot(x4 - S * 2 + .5, y4 - S * 2 + .5) < S * 2 - 3) * 255).astype(np.uint8)).resize((S, S), Image.BOX)) / 255
yy, xx = np.mgrid[0:S, 0:S] / S
RAD = np.hypot(xx - .5, yy - .5)
# 映りこみのある所：上のふちの内側から、弓なりの下の線まで
WIN = (RAD < .474) & (yy < .255 + .42 * np.abs(xx - .5)) & (xx > .075) & (xx < .925)


def save(name, rgb, alpha):
    im = np.dstack([np.clip(rgb, 0, 255), np.clip(alpha * 255, 0, 255)]).round().astype(np.uint8)
    Image.fromarray(im).save(OUT / f'ui_redbtn_{name}.webp', quality=90, method=6)


def ball(sheet, row, col):
    c = sheet.crop((col * 512, row * 512, (col + 1) * 512, (row + 1) * 512))
    a = np.asarray(c).astype(int)
    ys, xs = np.where(~((a[..., 1] > 150) & (a[..., 0] < 110) & (a[..., 2] < 110)))
    box = (xs.min() + 1, ys.min() + 1, xs.max(), ys.max())
    b = np.asarray(c.resize((S, S), Image.LANCZOS, box=box)).astype(float).copy()
    m = np.maximum(b[..., 0], b[..., 2])
    b[..., 1] = np.where((RAD > .47) & (b[..., 1] > m), m, b[..., 1])  # ふちに残る緑
    return b


def without_window(b):
    """映りこみの所を、まわりの色からなめらかに埋める"""
    f = b.copy()
    f[WIN] = b[int(.33 * S), S // 2]
    y1 = int(.5 * S)
    sub, mask = f[:y1], WIN[:y1]
    for _ in range(5000):
        n = (np.roll(sub, 1, 0) + np.roll(sub, -1, 0) + np.roll(sub, 1, 1) + np.roll(sub, -1, 1)) / 4
        sub[mask] = n[mask]
    return f


def main():
    sheet = None if sys.argv[1] == '-' else Image.open(sys.argv[1]).convert('RGB')
    for (row, col), name in (NAMES.items() if sheet else []):
        b = ball(sheet, row, col)
        f = without_window(b)
        save(name, f, DISC)
        if name == 'navy':  # 紺の玉のほうが、窓の色がにごらずに取れる
            base = np.clip(f, 0, 250)
            a = np.where(WIN, np.clip(np.clip((b - base) / (255 - base), 0, 1).max(2) - .01, 0, 1), 0)
            save('refl_day', np.where((a > 0)[..., None], base + (b - base) / np.maximum(a, .02)[..., None], 255), a)
    if len(sys.argv) > 2:
        sheet = Image.open(sys.argv[2]).convert('RGB')
        for i, name in enumerate(SCENES):
            x, y = i % 3 * 512 + 37, i // 3 * 512 + 36
            c = np.asarray(sheet.resize((S, S), Image.LANCZOS, box=(x, y, x + 437, y + 441))).astype(float)
            a = np.clip((c.max(2) / 255 - .02) * GAIN.get(name, 1.35), 0, 1)
            a = np.where(RAD < .474, a, 0)
            save(f'refl_{name}', np.where((a > 0)[..., None], c / np.maximum(c.max(2), 1)[..., None] * 255, 255), a)


main()
