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


def matte(rgb, key, keep_tint=()):
    """塗りつぶしの 1 色を抜く。ふちに残る抜き色も取る。keep_tint：もともと紫の物がある人の枠（赤紫のかぶりを引かない）の (左, 右)"""
    a = rgb.astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = g - np.maximum(r, b) if key == 'green' else np.minimum(r, b) - g
    corner = np.median(np.concatenate([spill[:12].ravel(), spill[-12:].ravel()]))
    # 緑の服や桃色の髪を欠けさせないよう、背景の強さに近い所だけを透かす
    alpha = np.clip((corner * 0.86 - spill) / (corner * 0.56), 0, 1)
    out = a.copy()
    if key == 'magenta':
        # 背景の赤紫が人物全体に薄く映り込んでいる（灰色が藤色に見える）ので、かぶりの分を引く
        s = np.clip(spill, 0, None) * .85
        for x0, x1 in keep_tint:
            s[:, x0:x1] = 0
        out[..., 0] -= s
        out[..., 2] -= s
    # ふちの色みは、すぐ内側の色に合わせる（明るさはそのまま）。金髪の毛先の黄緑・茶髪の毛先の桃色が残らない
    lab = cv2.cvtColor((np.clip(out, 0, 255) / 255).astype(np.float32), cv2.COLOR_RGB2LAB)
    inner = cv2.erode((alpha > .98).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=6).astype(np.float32)
    blur = lambda v, r: cv2.GaussianBlur(v, (0, 0), r)
    base, wsum = np.zeros_like(lab[..., 1:]), np.zeros_like(inner)
    for r, k in ((5, 1.0), (14, .05), (40, .002)):
        base += blur(lab[..., 1:] * inner[..., None], r) * k
        wsum += blur(inner, r) * k
    base /= np.maximum(wsum, 1e-6)[..., None]
    t = blur((inner < .5).astype(np.float32), 1.5)[..., None]
    # 襟・靴下・リボンなど、もともと色の違う物は残す：抜き色の側へ寄った画素だけを直す
    toward = (base[..., 0] - lab[..., 1] if key == 'green' else lab[..., 1] - base[..., 0])
    w = np.clip((toward - 2) / 5, 0, 1)[..., None] * t * (wsum[..., None] > 1e-6)
    lab[..., 1:] = lab[..., 1:] * (1 - w) + base * w
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB) * 255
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
    img = np.asarray(Image.open(a.sheet).convert('RGB'))
    slot = img.shape[1] // len(a.ids)
    rgba = matte(img, a.key, [(i * slot, (i + 1) * slot) for i, who in enumerate(a.ids) if who == 'hero_f_artist'])
    for who, one in zip(a.ids, split(rgba, len(a.ids))):
        os.makedirs(f'{a.out}/{who}', exist_ok=True)
        f = f'{a.out}/{who}/back_hall.webp'
        cell(one).save(f, quality=88, alpha_quality=90, method=6)
        print(who, one.shape[1], 'x', one.shape[0], os.path.getsize(f) // 1024, 'KB')
