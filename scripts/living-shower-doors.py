#!/usr/bin/env python3
"""生活棟のシャワーの個室の扉を、壁の手前の真鍮のレールに吊った木の引き戸にする（2026-12-27）。使い方: python3 -I scripts/living-shower-doors.py
- props/shower/hung_door_1・2：板（180×228、滑車・吊り金具・影つきで 204×264）。1 は左へ、2 は右へ動くので取っ手も左右逆
- props/shower/hung_rail：レール（板が動く長さちょうど）
- props/shower/cubicle_wall_foreground：開いた扉がかぶる所の壁の灯り 2 つを外し、となりの壁板の絵で埋める（元の絵は resources/shower_original）
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
P = f'{R}/public/assets/props/shower/'
LZ, S, BRASS = Image.LANCZOS, 4, (176, 122, 52)


def bar(d, box, base, r=2):
    x0, y0, x1, y1 = box
    d.rounded_rectangle((x0 - 1, y0 - 1, x1 + 1, y1 + 1), r + 1, fill=(34, 16, 6, 255))
    for y in range(y0, y1 + 1):
        f = 1.4 - .95 * (y - y0) / max(1, y1 - y0)
        d.line((x0, y, x1, y), fill=tuple(int(min(255, v * f)) for v in base) + (255,))
    d.line((x0 + 1, y0 + 2, x1 - 1, y0 + 2), fill=(255, 222, 150, 255), width=2)


def bolt(d, x, y, r):
    d.ellipse((x - r, y - r, x + r, y + r), fill=(52, 28, 10, 255)); d.ellipse((x - r + 1, y - r + 1, x + r - 1, y + r - 1), fill=(150, 100, 42, 255))
    d.ellipse((x - r // 2 - 1, y - r // 2 - 1, x, y), fill=(250, 214, 140, 255))


def door(flip):
    w, h, x, y, dw, dh = 204, 264, 8, 26, 180, 228
    im = Image.new('RGBA', (w * S, h * S)); sh = Image.new('L', im.size)
    ImageDraw.Draw(sh).rectangle(((x - 3) * S, (y + 8) * S, (x + dw + 7) * S, (y + dh + 4) * S), fill=180)
    im.paste((20, 6, 0, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(5 * S)))
    d = ImageDraw.Draw(im)
    d.rectangle((x * S, y * S, (x + dw) * S, (y + dh) * S), fill=(36, 14, 4, 255))
    d.rectangle((x * S + 2, y * S + 2, (x + dw) * S - 2, (y + 4) * S), fill=(206, 122, 58, 255))
    d.rectangle(((x + dw - 5) * S, (y + 4) * S, (x + dw) * S - 2, (y + dh) * S - 2), fill=(70, 28, 8, 255))
    leaf = Image.open(f'{R}/resources/shower_original/pocket_door_leaf.webp').convert('RGBA')
    if flip: leaf = leaf.transpose(Image.FLIP_LEFT_RIGHT)
    im.alpha_composite(leaf.resize(((dw - 5) * S, (dh - 5) * S), LZ), (x * S, (y + 5) * S))
    d = ImageDraw.Draw(im)
    for cx in (x + 34, x + dw - 39):
        bar(d, ((cx - 6) * S, 12 * S, (cx + 6) * S, (y + 24) * S), BRASS, S)
        d.ellipse(((cx - 10) * S, 1 * S, (cx + 10) * S, 21 * S), fill=(40, 20, 8, 255)); d.ellipse(((cx - 9) * S, 2 * S, (cx + 9) * S, 20 * S), fill=(214, 162, 82, 255))
        d.ellipse(((cx - 6) * S, 5 * S, (cx + 6) * S, 17 * S), fill=(118, 72, 26, 255)); bolt(d, cx * S, 11 * S, 3 * S)
        for by in (y + 10, y + 19): bolt(d, cx * S, by * S, 2 * S + 2)
    return im.resize((w * 2, h * 2), LZ)


def rail(w):
    im = Image.new('RGBA', (w * S, 22 * S)); sh = Image.new('L', im.size)
    ImageDraw.Draw(sh).rectangle((6 * S, 9 * S, (w - 4) * S, 15 * S), fill=170); im.paste((20, 6, 0, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(2 * S)))
    d = ImageDraw.Draw(im); bar(d, (4 * S, 4 * S, (w - 5) * S, 11 * S), BRASS, S)
    for x in [round(3 + (w - 17) * i / 3) for i in range(4)]:
        bar(d, (x * S, 2 * S, (x + 10) * S, 13 * S), (150, 98, 40), S); bolt(d, (x + 5) * S, 7 * S, 2 * S + 2)
    return im.resize((w * 2, 44), LZ)


def wall():
    im = Image.open(f'{R}/resources/shower_original/cubicle_wall_foreground.webp').convert('RGBA'); src = im.copy()
    # 灯りの板（248〜340・941〜1030）を、灯りの無いとなりの板（137〜246。右は左右を返す）の絵に置き換える
    for (a, b), (c, e) in (((247, 341), (137, 246)), ((937, 1031), (137, 246))):
        t = src.crop((c, 34, e, 276)).resize((b - a, 242), LZ)
        if a > 640: t = t.transpose(Image.FLIP_LEFT_RIGHT)
        x = np.asarray(t).astype(float)
        full = np.asarray(src.crop((a, 34, b, 276))).astype(float)
        # 上下の飾り（灯りの光の届かない下の板）で明るさを合わせる
        k = full[190:, :, :3].mean((0, 1)) / x[190:, :, :3].mean((0, 1)); x[..., :3] = np.clip(x[..., :3] * k, 0, 255)
        t = Image.fromarray(x.round().astype('uint8'), 'RGBA')
        m = Image.new('L', t.size, 0); ImageDraw.Draw(m).rectangle((3, 3, t.width - 4, t.height), fill=255)
        im.paste(t, (a, 34), m.filter(ImageFilter.GaussianBlur(2)))
    return im


door(False).save(P + 'hung_door_1.webp', quality=92, method=6)
door(True).save(P + 'hung_door_2.webp', quality=92, method=6)
rail(357).save(P + 'hung_rail.webp', quality=92, method=6)
wall().save(P + 'cubicle_wall_foreground.webp', quality=92, method=6)
