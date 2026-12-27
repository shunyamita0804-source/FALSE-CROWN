#!/usr/bin/env python3
"""12-27 の納品 C（夜の場面9枚）・D/E2（表情）を取り込む。
使い方: python3 -I scripts/import-art-1227c.py <展開したフォルダ（C_night・D_faces・E2_faces・R2_faces_fix・W_twins_fix が入る）> [--fix] [人物 または 人物:表情 ...]
- 表情: 緑の背景を抜き、ふちの色は内側の色に合わせ、全体の色味をふだんの絵（portrait_normal）にそろえる
- 描き直した 16 個（FIXED）は R2_faces_fix と W_twins_fix の絵を使う
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets')
D = ['npc_03_kurose', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_15_helena', 'npc_02_kanzaki', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo']
E = ['npc_04_mido', 'npc_02_julius', 'npc_21_noir', 'npc_22_niveal', 'npc_23_sebastian']
# 12-27 夕方の描き直し（R2_faces_fix/R1.png〜R7.png の 左, 右）。D・E2 の同じ顔の代わりに使う
FIX = [(('npc_03_kurose', 'cry'), ('npc_03_kurose', 'laugh')), (('npc_06_kiryu', 'cry'), ('npc_06_kiryu', 'laugh')),
       (('npc_09_asahina', 'cry'), ('npc_21_noir', 'cry')), (('npc_03_kurose', 'resolve'), ('npc_06_kiryu', 'resolve')),
       (('npc_09_asahina', 'resolve'), ('npc_04_mido', 'resolve')), (('npc_02_julius', 'cry'), ('npc_02_julius', 'laugh')),
       (('npc_23_sebastian', 'cry'), ('npc_23_sebastian', 'laugh'))]
FIXED = {k: (f'R2_faces_fix/R{i + 1}.png', s) for i, pair in enumerate(FIX) for s, k in enumerate(pair)}
# 12-27 夜の描き直し（双子の決意）：目鼻口が上へ寄って顔が小さく見えたため、ふだんの絵を土台に描いた物
FIXED[('npc_21_noir', 'resolve')] = ('W_twins_fix/W1.png', 0)
FIXED[('npc_22_niveal', 'resolve')] = ('W_twins_fix/W1.png', 1)
CG = {1: 'bluff_living', 2: 'bluff_prison', 3: 'petition', 4: 'cards_prison', 5: 'circle_living', 6: 'radio_living', 7: 'note_tray', 8: 'duel_prison', 9: 'radio_prison'}


def cut(im):
    """緑を抜く。返すのは色（float）と透け（0..1）"""
    a = np.asarray(im.convert('RGB')).astype(np.float32)
    bg = np.median(a[:8].reshape(-1, 3), axis=0)
    g = a[..., 1] - np.maximum(a[..., 0], a[..., 2])
    al = 1 - np.clip((g - 8) / ((bg[1] - max(bg[0], bg[2])) * .80 - 8), 0, 1)
    c = np.clip((a - (1 - al[..., None]) * bg) / np.maximum(al, .08)[..., None], 0, 255)
    # ふち4pxの色みは、いちばん近い内側の色から取る（明るさは残す）
    solid = nd.binary_erosion(al > .995, iterations=4)
    edge = (al > 0) & ~solid
    _, (iy, ix) = nd.distance_transform_edt(~solid, return_indices=True)
    soft = nd.uniform_filter(np.where(solid[..., None], c, 0), (5, 5, 1)) / np.maximum(nd.uniform_filter(solid.astype(np.float32), 5), 1e-3)[..., None]
    ref = soft[iy, ix]
    W = np.array([.3, .3, .4], np.float32)  # 緑のかぶりで明るく見えないよう、緑の重みは軽く
    lum = (np.minimum(c, np.maximum(c[..., :1], c[..., 2:3])) @ W) / np.maximum(ref @ W, 4)
    tint = np.clip(ref * np.clip(lum, .25, 1.6)[..., None], 0, 255)
    green = np.clip((c[..., 1] - c[..., 0] * ref[..., 1] / np.maximum(ref[..., 0], 4)) / 10, 0, 1)
    lum = np.where(al < .05, .7, lum)
    k = np.where(edge | (al < .05), np.maximum(green, (al < .995) * 1.0), 0)[..., None]
    # 納品のふちは白黒2値に近いので、少しぼかして段を消す（外へは広げない）
    al = np.clip(nd.gaussian_filter(al, .8) * 1.25 - .22, 0, 1)
    return c * (1 - k) + tint * k, al


def match(c, al, cur):
    """ふだんの絵と重なって同じ所の色から、色味の差（1次式）を求めて合わせる"""
    t = np.asarray(cur).astype(np.float32)
    ok = (al > .995) & (t[..., 3] > 250)
    x, y = c[ok][::7], t[..., :3][ok][::7]
    keep = np.abs(x - y).max(1) < 45
    M = None
    for _ in range(6):
        X = np.c_[x[keep], np.ones(keep.sum())]
        M = np.linalg.lstsq(X.T @ X + np.diag([1e3] * 3 + [0]), X.T @ y[keep] + np.r_[np.eye(3) * 1e3, np.zeros((1, 3))], rcond=None)[0]
        r = np.abs(np.c_[x, np.ones(len(x))] @ M - y).max(1)
        keep = r < 18
    out = np.clip(c.reshape(-1, 3) @ M[:3] + M[3], 0, 255).reshape(c.shape)
    print('   同じ所', round(float(keep.mean()), 2), '色の差', (y[keep] - x[keep]).mean(0).round(1))
    return out


def faces(src, only, fix_only):
    for folder, who in (('D_faces', D), ('E2_faces', E)):
        n = len(who)
        for i, w in enumerate(who):
            for m, f, s in (('cry', i + 1, 0), ('laugh', i + 1, 1), ('resolve', n + 1 + i // 2, i % 2)):
                if only and w not in only and f'{w}:{m}' not in only:
                    continue
                if fix_only and (w, m) not in FIXED:
                    continue
                file, s = FIXED.get((w, m), (f'{folder}/{folder[0]}{f}.png', s))
                im = Image.open(f'{src}/{file}').crop((768 * s, 0, 768 * s + 768, 1024))
                c, al = cut(im)
                print(w, m)
                c = match(c, al, Image.open(f'{A}/characters/{w}/portrait_normal.webp').convert('RGBA'))
                Image.fromarray(np.dstack([c, al * 255]).round().astype(np.uint8), 'RGBA').save(f'{A}/characters/{w}/portrait_{m}.webp', quality=90, method=6)


def night(src):
    for n, name in CG.items():
        im = Image.open(f'{src}/C_night/C{n}.png').convert('RGB')
        if n == 3:  # 両端が削れた鉛筆：右の先を、平らな木口にする
            im = pencil(im)
        im.save(f'{A}/cg/night/{name}.webp', quality=86, method=6)


def pencil(im):
    """両端が削れた鉛筆の、右の削り口を板の色で消し、平らな木口を付ける"""
    from PIL import ImageDraw, ImageFilter
    k = 4
    m = Image.new('L', (im.width, im.height), 0)
    ImageDraw.Draw(m).polygon([(1147, 531), (1127, 562), (1150, 578), (1180, 580), (1178, 558)], fill=255)
    table = Image.new('RGB', im.size)
    table.paste(im, (-58, 0))
    im = Image.composite(table, im, m.filter(ImageFilter.GaussianBlur(1.2)))
    box = (1110, 520, 1170, 580)
    big = im.crop(box).resize((60 * k, 60 * k), Image.BICUBIC)
    cap = Image.new('RGBA', big.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(cap)
    d.ellipse((66, 100, 174, 140), fill=(150, 104, 62, 255), outline=(70, 42, 22, 255), width=4)
    d.ellipse((110, 113, 130, 127), fill=(38, 33, 30, 255))
    cap = cap.rotate(56, center=(120, 120), resample=Image.BICUBIC)
    big.paste(cap, (0, 0), cap)
    im.paste(big.resize((60, 60), Image.LANCZOS), box)
    return im


if __name__ == '__main__':
    src, only = sys.argv[1], sys.argv[2:]
    fix_only = '--fix' in only  # 描き直しの 16 個だけ
    only = [w for w in only if w != '--fix']
    faces(src, only, fix_only)
    if not only and not fix_only:
        night(src)
