#!/usr/bin/env python3
"""開会式の広間に並ぶ後ろ姿（characters/<人>/back_hall.webp）を、6 人 1 枚の納品から切り出す（2026-12-25、ui/cerhall.ts）。
使い方：python3 scripts/cut-back-hall.py <納品の PNG> <green|magenta> <人の ID 6 つ（左から）> [--out <characters の場所>]
絵は 360×470。人の背の高さは 330px、靴の底は y=340 にそろえ、その下に床へ伸びる影を焼き込む（光は正面の上から）。
"""
import argparse
import os
import cv2
import numpy as np
from PIL import Image

CW, CH, BODY, FOOT = 360, 470, 330, 340


def matte(rgb, key):
    """塗りつぶしの 1 色を抜く。ふちに残る抜き色も取る"""
    a = rgb.astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = g - np.maximum(r, b) if key == 'green' else np.minimum(r, b) - g
    corner = np.median(np.concatenate([spill[:12].ravel(), spill[-12:].ravel()]))
    # 緑の服や桃色の髪を欠けさせないよう、背景の強さに近い所だけを透かす
    alpha = np.clip((corner * 0.86 - spill) / (corner * 0.56), 0, 1)
    out = a.copy()
    edge = cv2.dilate((alpha < 0.98).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    s = np.clip(spill, 0, None) * edge
    if key == 'green':
        out[..., 1] -= s
    else:
        out[..., 0] -= s
        out[..., 2] -= s
    return np.dstack([np.clip(out, 0, 255), alpha * 255]).astype(np.uint8)


def split(rgba, n):
    """つながったかたまりを、中心の近い枠の人に配る（髪や服が枠を少しはみ出しても切らない）"""
    m = (rgba[..., 3] > 40).astype(np.uint8)
    cnt, lab, st, cen = cv2.connectedComponentsWithStats(m, connectivity=8)
    w = rgba.shape[1] / n
    own = [[] for _ in range(n)]
    for i in range(1, cnt):
        if st[i, 4] >= 60:
            own[min(n - 1, int(cen[i][0] // w))].append(i)
        if st[i, 2] > w * 1.5:
            print(f'注意：幅 {st[i, 2]}px のかたまりがある（隣の人とくっついている）')
    for ids in own:
        keep = cv2.dilate(np.isin(lab, ids).astype(np.uint8), np.ones((3, 3), np.uint8))
        one = rgba.copy()
        one[..., 3] = one[..., 3] * keep
        ys, xs = np.nonzero(one[..., 3] > 40)
        yield one[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def cell(one):
    k = BODY / one.shape[0]
    im = Image.fromarray(one).convert('RGBa').resize((max(1, round(one.shape[1] * k)), BODY), Image.LANCZOS).convert('RGBA')
    if im.width > CW:
        raise SystemExit(f'幅 {im.width}px が枠 {CW}px を超える')
    a = np.asarray(im)[..., 3]
    # 体の中心は靴の真ん中（髪や鞄が片側に出ていても、立つ位置がずれない）
    feet = np.nonzero(a[int(BODY * .94):].max(0) > 60)[0]
    x0 = min(max(0, round(CW / 2 - (feet.min() + feet.max()) / 2)), CW - im.width)
    body = Image.new('RGBA', (CW, CH))
    body.paste(im, (x0, FOOT - BODY))
    al = np.asarray(body)[..., 3].astype(np.float32) / 255
    # 床へ手前に伸びる影：体の形を上下に返して縮め、遠いほどぼかして薄く
    sh = np.zeros((CH, CW), np.float32)
    depth = CH - FOOT + 6
    flip = cv2.resize(al[FOOT - BODY:FOOT][::-1], (CW, int(BODY * .52)), interpolation=cv2.INTER_AREA)[:depth]
    sh[FOOT - 6:FOOT - 6 + flip.shape[0]] = flip
    near, far = cv2.GaussianBlur(sh, (0, 0), 3), cv2.GaussianBlur(sh, (0, 0), 9)
    t = np.clip((np.arange(CH) - FOOT + 6) / (CH - FOOT), 0, 1)[:, None]
    sh = (near * (1 - t) + far * t) * .5 * (1 - t) ** 1.3
    # 靴のすぐ下の濃い影
    c = np.zeros((CH, CW), np.float32)
    cv2.ellipse(c, (int(x0 + (feet.min() + feet.max()) / 2), FOOT - 4), (int((feet.max() - feet.min()) / 2 + 9), 9), 0, 0, 360, 1, -1)
    sh = np.maximum(sh, cv2.GaussianBlur(c, (0, 0), 4) * .55)
    shadow = np.zeros((CH, CW, 4), np.uint8)
    shadow[..., :3] = (26, 15, 12)
    shadow[..., 3] = (np.clip(sh, 0, 1) * 255).astype(np.uint8)
    out = Image.fromarray(shadow)
    out.alpha_composite(body)
    return out


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('sheet')
    p.add_argument('key', choices=['green', 'magenta'])
    p.add_argument('ids', nargs='+')
    p.add_argument('--out', default='public/assets/characters')
    a = p.parse_args()
    rgba = matte(np.asarray(Image.open(a.sheet).convert('RGB')), a.key)
    for who, one in zip(a.ids, split(rgba, len(a.ids))):
        os.makedirs(f'{a.out}/{who}', exist_ok=True)
        f = f'{a.out}/{who}/back_hall.webp'
        cell(one).save(f, quality=88, alpha_quality=90, method=6)
        print(who, one.shape[1], 'x', one.shape[0], os.path.getsize(f) // 1024, 'KB')
