"""共同牢の床の桃色を、ほかの奈落棟の部屋（1227 の絵）と同じ石の茶色へ寄せる。

元の絵は resources/ui_original/art_1227/prison_floor_before/。何度流しても元の絵から作り直す。
明るく桃色がかった所だけを、まわりをならした色で見分けて下げる（鉄格子・灯り・奥の壁・個室の床はほぼそのまま）。
使い方：python3 scripts/tone-prison-floor.py
"""
import os
import numpy as np
from PIL import Image, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'resources/ui_original/art_1227/prison_floor_before')
OUT = os.path.join(ROOT, 'public/assets')
FILES = {'prison_v11': 'maps/b1', 'exterior_foreground_0_1529': 'props/prison', 'guard_front': 'props/prison',
         **{f'hidden_wall_open{k}': 'props/prison' for k in ('', '_25', '_50', '_75')}}
GAIN = np.array([.745, .76, .70])


def step(x, a, b):
    x = np.clip((x - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)


def blur(a, r=10):
    return np.asarray(Image.fromarray(np.clip(a, 0, 255).round().astype('uint8')).filter(ImageFilter.GaussianBlur(r))).astype(float)


for name, folder in FILES.items():
    im = Image.open(os.path.join(SRC, name + '.webp'))
    arr = np.asarray(im.convert('RGBA')).astype(float)
    alpha = arr[..., 3]
    cover = np.maximum(blur(alpha), 1) / 255  # 透明な所の色が混ざらないようにならす
    r, g, b = (blur(arr[..., k] * alpha / 255) / cover for k in range(3))
    near = step(b, 98, 132) * step(r - b, 12, 32)
    here = step(arr[..., 2], 96, 124) * step(arr[..., 0] - arr[..., 2], 10, 26)  # 暗い物のきわは、その点の色で見る
    w = np.maximum(near, blur(np.maximum(near, here) * 255, 1.5) / 255)[..., None]
    arr[..., :3] *= 1 - w * (1 - GAIN)
    out = Image.fromarray(arr.round().clip(0, 255).astype('uint8'))
    path = os.path.join(OUT, folder, name + '.webp')
    (out if im.mode == 'RGBA' else out.convert('RGB')).save(path, quality=90, method=6)
    print(name, im.mode, os.path.getsize(path))
