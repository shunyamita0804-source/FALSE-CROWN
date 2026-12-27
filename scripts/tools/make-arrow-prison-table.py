#!/usr/bin/env python3
"""アロー・ナイト（奈落棟の手作り版）の卓の天板 ui/arrow/ar_table_prison.webp を作る。
前の絵は単色の板に線を引いた仮の絵だったので、合格済みの描いた木目（ui/ls/hud/ls_board_frame）から、古い板 4 枚と鉄の縁の天板にする（12-27）。
使い方：python3 scripts/tools/make-arrow-prison-table.py（リポジトリの根元で）"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

A = 'public/assets/ui/'
W, H, EDGE = 1040, 480, 22
src = Image.open(A + 'ls/hud/ls_board_frame.webp').convert('L').crop((40, 60, 1540, 720))
wood = np.zeros((H, W), np.float32)
rng = np.random.default_rng(1227)
rows = np.linspace(EDGE, H - EDGE, 5).astype(int)
for i, (y0, y1) in enumerate(zip(rows[:-1], rows[1:])):
    # 板ごとに別の所の木目を使う。元の絵の光のむらは引いて、木目だけを残す
    h = y1 - y0
    x = int(rng.integers(0, src.width - W))
    y = i * (src.height - h) // 3
    p = src.crop((x, y, x + W, y + h))
    if i % 2:
        p = p.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    grain = np.asarray(p, np.float32) - np.asarray(p.filter(ImageFilter.GaussianBlur(26)), np.float32)
    v = 0.92 + rng.uniform(-.07, .07) + grain / 46
    d = np.minimum(np.arange(h), np.arange(h)[::-1])[:, None]  # 板のふちは丸く沈み、上の角が少し光る
    v *= 1 - 0.55 * np.exp(-d / 2.2)
    v[3:5] += 0.12
    wood[y0:y1] = v
yy, xx = np.mgrid[0:H, 0:W]
wood *= 1.08 - 0.34 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H * .42) / (H / 2)) ** 2) / 1.6
rgb = np.clip(wood[..., None] * np.array([124, 84, 54], np.float32), 0, 255).astype(np.uint8)
img = Image.fromarray(rgb).convert('RGBA')
d = ImageDraw.Draw(img)
# 鉄の縁とびょう
for k in range(EDGE):
    t = k / EDGE
    c = int(34 + 46 * np.exp(-((t - .22) / .12) ** 2) - 14 * t)
    d.rounded_rectangle((k, k, W - 1 - k, H - 1 - k), 26 - k * .6, outline=(c, c + 1, c + 5, 255), width=2)
for x in np.linspace(60, W - 60, 9):
    for y in (EDGE / 2, H - EDGE / 2):
        d.ellipse((x - 6, y - 6, x + 6, y + 6), fill=(24, 24, 28, 255)); d.ellipse((x - 5, y - 6, x + 3, y + 2), fill=(104, 104, 110, 255))
mask = Image.new('L', (W * 2, H * 2), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, W * 2 - 1, H * 2 - 1), 52, fill=255)
img.putalpha(mask.resize((W, H), Image.LANCZOS))
img.save(A + 'arrow/ar_table_prison.webp', quality=88)
