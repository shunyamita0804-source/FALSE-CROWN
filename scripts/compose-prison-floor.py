#!/usr/bin/env python3
"""共同牢の房の外の床を、建物担当の納品（2026-12-02、docs/assets/prison_floor_1202/）の石床に敷き替える。

使い方: python3 scripts/compose-prison-floor.py docs/assets/prison_floor_1202/base_prison_v8.png public/assets/maps/b1/prison_v9.png

- 元の背景（監獄 v8）の平らな砂色の床（下の FLOOR の長方形）だけを置き換える。壁・房・鉄格子の枠はそのまま。
- 納品のタイルはそのまま並べると左右のつなぎ目にぼけた縦の帯が出るので、タイルを目地で 1 枚ずつの石に切り、
  A・B の石を無作為に互い違いに並べ直す（同じ模様の繰り返しも出ない）。石は 約 170×68 → 160×64 に縮め、行をマス 64px に合わせる。
- 元の床の大きな明暗（壁ぎわの影など）は残す。ランタンの下に暖かい光のたまりを加算で重ねる。
- 小物：排水口 1、割れ 2、敷物 2（出入口の鉄格子の前）。家具・人の通る出入口の印と重ならない所に置く。
"""
import os
import random
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'docs', 'assets', 'prison_floor_1202')

# 元の背景の房の外の床（2720×1280 の原寸。2026-12-02 の依頼の赤い所）
K = 2720 / 1600
FLOOR = [(35, 140, 210, 332), (1395, 140, 1555, 332), (50, 330, 1555, 606), (40, 606, 318, 705), (407, 606, 483, 705),
         (737, 606, 860, 705), (1110, 606, 1194, 705), (1284, 606, 1560, 705)]

ROW = 64     # 石の行の高さ＝マス 64px
STONE = 160  # 石の横幅（納品の 約 170 を 64/68 に縮めた幅）


def mins(prof, th):
    return [i for i in range(1, len(prof) - 1) if prof[i] < prof[i - 1] and prof[i] <= prof[i + 1] and prof[i] < prof.mean() - th]


def cut_stones(im):
    """納品のタイルを目地で 1 枚ずつの石に切る。タイルの左右の端（つなぎ目をぼかした所）は使わない。
    石は上の目地を含み、左の目地の中心から右の目地の中心の手前まで。並べ直すと目地が 1 本ずつになる。"""
    g = np.asarray(im.convert('L')).astype(np.float32)
    rgb = im.convert('RGB')
    rows = [0] + mins(g.mean(1), 12) + [g.shape[0] - 1]
    out = []
    for y0, y1 in zip(rows, rows[1:]):
        if y1 - y0 < 50:
            continue
        cols = mins(g[y0 + 10:y1 - 10].mean(0), 20)
        cols = [c for c in cols if 40 <= c <= g.shape[1] - 40]
        for x0, x1 in zip(cols, cols[1:]):
            if 150 < x1 - x0 < 190:
                st = rgb.crop((x0, y0, x1, y1))
                out.append(st.resize((round((x1 - x0) * ROW / (y1 - y0)), ROW), Image.LANCZOS))
    return out


def load(name):
    return Image.open(os.path.join(SRC, name)).convert('RGBA')


def make_floor(base):
    """石床の 1 枚絵（小物まで描き込んだ物）と、差し替える床の範囲。scripts/fix-prison-end-walls.py も使う"""
    W, H = base.size
    stones = []
    for n in ('a', 'b'):
        stones += cut_stones(load(f'prison_floor_tile_{n}.png'))
    rng = random.Random(1202)
    floor = Image.new('RGB', (W, H))
    for k in range(H // ROW + 1):
        x = -(k % 2) * (STONE // 2) - STONE // 4
        while x < W:
            st = rng.choice(stones)
            if rng.random() < 0.5:
                st = st.transpose(Image.FLIP_LEFT_RIGHT)  # 1 枚の石の中だけの反転なので目地はつながる
            floor.paste(st, (x, k * ROW))
            x += st.width
    f = np.asarray(floor).astype(np.float32)

    # 明るさ：今の砂色の床の平均に近づける（少しだけ暖かく明るく）
    mask = Image.new('L', (W, H), 0)
    from PIL import ImageDraw
    dr = ImageDraw.Draw(mask)
    for x0, y0, x1, y1 in FLOOR:
        dr.rectangle((round(x0 * K), round(y0 * K), round(x1 * K) - 1, round(y1 * K) - 1), fill=255)
    m = np.asarray(mask) > 127
    b = np.asarray(base.convert('RGB')).astype(np.float32)
    f *= (b[m].mean(0) * 0.97) / f[m].mean(0)

    # 元の床の大きな明暗（壁ぎわの影など）を残す
    bl = np.asarray(base.convert('L').filter(ImageFilter.GaussianBlur(40))).astype(np.float32)
    ref = bl[m].mean()
    shade = np.clip(bl / ref, 0.85, 1.08)
    f *= shade[:, :, None]

    # ランタンの下の光のたまり（加算）
    light = load('prison_floor_light.png')
    la = np.zeros((H, W, 3), np.float32)
    for lx in (136, 349, 2363, 2584):
        s = 520
        L = light.resize((s, s), Image.LANCZOS)
        arr = np.asarray(L).astype(np.float32)
        add = arr[:, :, :3] * (arr[:, :, 3:4] / 255.0) * 0.32
        x0, y0 = lx - s // 2, 250 - s // 2 + 60
        xs0, ys0 = max(0, -x0), max(0, -y0)
        xe, ye = min(W, x0 + s), min(H, y0 + s)
        la[y0 + ys0:ye, x0 + xs0:xe] += add[ys0:ye - y0, xs0:xe - x0]
    f += la
    f = np.clip(f, 0, 255)

    fl = Image.fromarray(f.astype(np.uint8), 'RGB').convert('RGBA')

    # 小物（床に直接描き込む）
    def put(img, cx, cy, w=None, flip=False):
        if w:
            img = img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
        if flip:
            img = img.transpose(Image.FLIP_LEFT_RIGHT)
        fl.alpha_composite(img, (round(cx - img.width / 2), round(cy - img.height / 2)))

    put(load('prison_drain.png'), 190, 640, w=128)
    crack = load('prison_floor_crack.png')
    put(crack, 2470, 480, w=210)
    put(crack, 1360, 995, w=190, flip=True)
    runner = load('prison_floor_runner.png')
    put(runner, 1040, 985, w=470)
    put(runner, 1680, 985, w=470, flip=True)

    return fl, mask


def main(base_path, out_path):
    base = Image.open(base_path).convert('RGBA')
    fl, mask = make_floor(base)
    # 床の所だけ差し替え（縁は 2px なじませる）
    soft = mask.filter(ImageFilter.GaussianBlur(1.2))
    out = base.copy()
    out.paste(fl, (0, 0), soft)
    # 元のアルファ（下の絵の外）はそのまま
    out.putalpha(base.getchannel('A'))
    out.save(out_path, optimize=True)
    print('saved', out_path, out.size)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
