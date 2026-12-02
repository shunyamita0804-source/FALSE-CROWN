"""係員の歩行・待機・着席の絵を、ほかの人物と同じ寸法にそろえる（看守 guard の納品 2026-12-02 で使った）。
使い方: python3 -I scripts/normalize-staff-sheet.py <入力.png> <出力.png> <rows> <head_top> <foot>
- 1 コマ 192×256。コマごとに、決めた頭の上端 head_top と足元 foot の間に収まるよう縮め（全コマ同じ倍率）、
  コマごとに頭（上から 60px）の左右の中心をコマの中心 96 に置く
  （納品の歩きはコマごとに体が左右へ最大 30px ずれ、足元が 248 と低く、着席が立ち姿と同じ背丈だった）。
  着席は横向きで膝が前へ出るので、頭ではなく納品の位置のまま（--keep-x）。
"""
import sys
import numpy as np
from PIL import Image

src, dst, rows, head_top, foot = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
keep_x = '--keep-x' in sys.argv
im = Image.open(src).convert('RGBA')
W, H = 192, 256
cells = [[im.crop((c * W, r * H, (c + 1) * W, (r + 1) * H)) for c in range(4)] for r in range(rows)]
def bbox(cell):
    a = np.asarray(cell)[:, :, 3]
    ys, xs = np.where(a > 20)
    return ys.min(), ys.max()
tops, feet = zip(*[bbox(c) for row in cells for c in row])
k = (foot - head_top) / (np.median(feet) - np.median(tops))
out = Image.new('RGBA', im.size, (0, 0, 0, 0))
for r, row in enumerate(cells):
    scaled = [c.resize((round(W * k), round(H * k)), Image.LANCZOS) for c in row]
    heads = []
    for s in scaled:
        a = np.asarray(s)[:, :, 3]
        ys, xs = np.where(a > 20)
        top = ys.min()
        band = a[top:top + int(60 * k)]
        hy, hx = np.where(band > 20)
        heads.append(((hx.min() + hx.max()) / 2, ys.max()))
    for c, (s, (hx, fy)) in enumerate(zip(scaled, heads)):
        dx = round((W - s.width) / 2) if keep_x else round(W / 2 - hx)
        dy = round(foot - fy)
        cell = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        cell.alpha_composite(s, (max(0, dx), max(0, dy)), (max(0, -dx), max(0, -dy)))
        out.alpha_composite(cell, (c * W, r * H))
out.save(dst, optimize=True)
print(dst, 'k=%.3f' % k)
