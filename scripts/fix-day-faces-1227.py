#!/usr/bin/env python3
"""昼と夜のアップ絵の、描き直しの要らない直し（2026-12-27 の総点検）。1回だけ掛ける（2回掛けない）。
- モニカの 6 枚（笑う・照れ・泣く・青ざめ・決意・疲れ）は、ふだんの絵より左へ16px・下へ27px 寄っていて、表情が替わると頭が跳ねる → 動かしてそろえる
- ユリアの部屋着 d の悲しい顔も下へ16px → 頭が切れない 9px だけ動かして近づける
- ロザリーの青ざめた顔は顔全体が青い → おでこだけにする（2026-12-10 本人の決まり）
動かすだけで、形は変えない。空いた端は、いちばん外の 160px（肩・髪の先・服の裾）をなだらかに広げて埋める。
使い方: python3 -I scripts/fix-day-faces-1227.py
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'characters')
MOVE = {f'npc_26_monica/portrait_{e}': (16, -27) for e in ('laugh', 'blush', 'cry', 'pale', 'resolve', 'tired')}
MOVE['npc_16_yulia/portrait_night_d_sad'] = (0, -9)


def load(name):
    return np.asarray(Image.open(f'{A}/{name}.webp').convert('RGBA')).astype(np.float32)


def save(name, a):
    Image.fromarray(a.clip(0, 255).round().astype(np.uint8), 'RGBA').save(f'{A}/{name}.webp', quality=92, method=6)


def slide(p, d, axis):
    """軸に沿って d だけ動かす（p は透けを掛けた色）"""
    if not d:
        return p
    n, w = p.shape[axis], 160
    x = np.arange(n, dtype=np.float32)
    if d > 0:
        src = np.where(x < w, x * (w - d) / w, x - d)
    else:
        src = np.where(x > n - 1 - w, n - 1 - (n - 1 - x) * (w + d) / w, x - d)
    i = np.clip(src.astype(int), 0, n - 2)
    f = np.clip(src - i, 0, 1).reshape([-1 if k == axis else 1 for k in range(3)])
    return np.take(p, i, axis) * (1 - f) + np.take(p, i + 1, axis) * f


def main():
    for name, (dx, dy) in MOVE.items():
        a = load(name)
        p = np.dstack([a[..., :3] * a[..., 3:] / 255, a[..., 3]])
        p = slide(slide(p, dx, 1), dy, 0)
        save(name, np.dstack([p[..., :3] * 255 / np.maximum(p[..., 3:], 1), p[..., 3]]))
    # ロザリー：眉から下の肌の色を、ふだんの絵の肌の色へ戻す（明るさの陰影は残す）
    pale, day = load('npc_11_kisaragi/portrait_pale'), load('npc_11_kisaragi/portrait_normal')
    c = pale[..., :3]
    yy, xx = np.mgrid[0:1024, 0:768]
    face = nd.gaussian_filter(((((xx - 395) / 150) ** 2 + ((yy - 440) / 162) ** 2) < 1).astype(np.float32), 8)
    soft = nd.gaussian_filter(c, (2, 2, 0))
    skin = np.clip((soft.min(-1) - 105) / 30, 0, 1) * np.clip((soft[..., 2] - soft[..., 0] + 85) / 20, 0, 1) * np.clip((soft[..., 0] - soft[..., 2] - 4) / 14, 0, 1)
    box = (yy > 420) & (yy < 520) & (face > .9)
    d_skin = day[..., 0] - day[..., 2]
    ref = np.median(day[box & (day[..., 0] > 200) & (d_skin > 15) & (d_skin < 90)][:, :3], 0)
    cur = np.median(c[box & (skin > .9)], 0)
    print('肌 今', cur, 'ふだん', ref)
    down = np.clip((yy - 335) / 60, 0, 1)
    k = nd.gaussian_filter(skin, 1) * face * down
    save('npc_11_kisaragi/portrait_pale', np.dstack([c * (1 - k[..., None]) + c * (ref / cur) * k[..., None], pale[..., 3]]))


if __name__ == '__main__':
    main()
