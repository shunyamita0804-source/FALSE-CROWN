#!/usr/bin/env python3
"""夜の部屋着のアップ絵で、昼と別の人に見える人（クロエ・ユリア・ロザリー c,d・双子 a）に薄い化粧を足す（2026-12-27 本人「夜の別人はやろう」）。
使い方: python3 -I scripts/makeup-night-faces.py <元の絵のフォルダ（characters と同じ形）> <書き出すフォルダ>
昼の同じ表情の絵から、目のまわりの濃い線（まつげ・まぶた）だけを 6 割の濃さで写し、くちびるとほおの赤みを少し足す。形は変えない。
2 回掛けると濃くなるので、元の絵（v0.264.0 までの部屋着の絵）から作る。
"""
import os
import sys
import cv2
import numpy as np
from PIL import Image

ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'characters')
MOODS = ('', '_smile', '_sad')
TWIN = dict(eyes=[((220, 365, 350, 455), (290, 412, 62, 34)), ((390, 325, 530, 425), (468, 376, 62, 34))], lip=(350, 500, 450, 560), blue=True)
# eyes: (昼と重ねる箱, 線を写す楕円 中心x・y・半径x・y)。blue: 青い瞳には掛けない。gold: 金髪には掛けない。upper: 上まぶただけ
CFG = {
    'npc_05_shiraishi': dict(eyes=[((290, 310, 430, 420), (352, 364, 60, 34)), ((440, 340, 570, 450), (508, 400, 52, 32))], lip=(350, 480, 460, 535)),
    'npc_16_yulia': dict(eyes=[((175, 380, 290, 470), (222, 430, 54, 34)), ((325, 330, 465, 440), (394, 386, 64, 38))], lip=(285, 500, 425, 585),
                         cheek=[(235, 500, 34, 24), (420, 480, 44, 30)]),
    'npc_11_kisaragi': dict(eyes=[((255, 325, 395, 425), (325, 370, 66, 36)), ((400, 335, 540, 435), (458, 390, 50, 34))], lip=(320, 480, 460, 550), blue=True, gold=True),
    'npc_11_kisaragi:d': dict(eyes=[((255, 325, 395, 425), (322, 364, 60, 32)), ((400, 335, 540, 435), (470, 382, 40, 30))], lip=(320, 480, 460, 550), blue=True, gold=True, upper=True),
    'npc_21_noir': TWIN, 'npc_22_niveal': TWIN,
}
JOBS = [('npc_05_shiraishi', 'abd', MOODS), ('npc_16_yulia', 'abd', MOODS), ('npc_11_kisaragi', 'cd', MOODS),
        ('npc_21_noir', 'a', MOODS[:2]), ('npc_22_niveal', 'a', MOODS[:2])]


def load(p):
    a = np.asarray(Image.open(p).convert('RGBA')).astype(np.float32)
    return a[..., :3], a[..., 3]


def gray(c):
    return c @ np.array([.3, .59, .11], np.float32)


def align(day, night, box):
    """昼の目を夜の目の位置に重ねる"""
    x, y, X, Y = box
    g, n = (cv2.GaussianBlur(gray(c)[y:Y, x:X], (0, 0), 1.5).astype(np.float32) for c in (day, night))
    m = np.eye(2, 3, dtype=np.float32)
    _, _, _, (dx, dy) = cv2.minMaxLoc(cv2.matchTemplate(n, g[20:-20, 20:-20], cv2.TM_CCOEFF_NORMED))
    m[0, 2], m[1, 2] = 20 - dx, 20 - dy
    try:
        _, m = cv2.findTransformECC(n, g, m, cv2.MOTION_AFFINE, (3, 200, 1e-6), None, 5)
    except cv2.error:
        pass
    return cv2.warpAffine(day[y:Y, x:X], m, (X - x, Y - y), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE), m


def oval(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def relief(g):
    """まわりの肌に対する暗さ（1 = 肌と同じ）"""
    return g / np.maximum(cv2.GaussianBlur(cv2.morphologyEx(g, cv2.MORPH_CLOSE, oval(31)), (0, 0), 6), 1)


def makeup(src, who, k, mood, strength=.6):
    cfg = CFG.get(f'{who}:{k}', CFG[who])
    day, _ = load(f'{ART}/{who}/portrait_{mood[1:] or "normal"}.webp')
    night, al = load(f'{src}/{who}/portrait_night_{k}{mood}.webp')
    out = night.copy()
    for box, (cx, cy, rx, ry) in cfg['eyes']:
        x, y, X, Y = box
        warped, m = align(day, night, box)
        p = night[y:Y, x:X]
        rd, rn = relief(gray(warped.clip(0, 255))), relief(gray(p))
        d = (1 - np.minimum(1, (rd + .03) / (rn + .03))) * np.clip((.62 - rd) / .25, 0, 1)
        yy, xx = np.mgrid[0:Y - y, 0:X - x].astype(np.float32)
        dx = m[0, 0] * xx + m[0, 1] * yy + m[0, 2] + x - cx
        dy = m[1, 0] * xx + m[1, 1] * yy + m[1, 2] + y - cy
        d = cv2.GaussianBlur(d, (0, 0), .6) * np.clip((1 - np.sqrt((dx / rx) ** 2 + (dy / ry) ** 2)) / .18, 0, 1) * strength
        if cfg.get('upper'):
            d *= np.clip((8 - dy) / 8, 0, 1)
        if cfg.get('blue'):
            iris = ((p[..., 2] - p[..., 0] > 4) | ((p.min(-1) > 150) & (p.max(-1) - p.min(-1) < 28))).astype(np.uint8)
            iris = cv2.morphologyEx(cv2.morphologyEx(iris, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)), cv2.MORPH_CLOSE, oval(15))
            near = cv2.GaussianBlur(cv2.dilate(((rn < .72) & (iris == 0)).astype(np.float32), oval(17)), (0, 0), 3)
            d *= (1 - cv2.GaussianBlur(iris.astype(np.float32), (0, 0), 1.2)) * near
        if cfg.get('gold'):
            soft = cv2.GaussianBlur(p, (0, 0), 1)
            d *= 1 - cv2.GaussianBlur(np.clip((soft[..., 0] - soft[..., 2] - 88) / 18, 0, 1), (0, 0), 1.2)
        out[y:Y, x:X] = p * (1 - d[..., None])
    x, y, X, Y = cfg['lip']
    p = out[y:Y, x:X]
    red = p[..., 0] - p[..., 1]
    k2 = cv2.GaussianBlur(np.clip((red - np.median(red) - 8) / 14, 0, 1), (0, 0), 1.5)[..., None] * (gray(p) > 90)[..., None]
    out[y:Y, x:X] = p * (1 - k2 * np.array([.02, .10, .07], np.float32))
    for cx, cy, rx, ry in cfg.get('cheek', []):
        yy, xx = np.mgrid[0:1024, 0:768]
        g = np.exp(-(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2))[..., None]
        skin = ((out[..., 0] - out[..., 2] > 15) & (out[..., 0] > 190))[..., None]
        out = out * (1 - g * skin * np.array([0, .05, .035], np.float32))
    return np.dstack([out.clip(0, 255), al]).round().astype(np.uint8)


def main(src, dst):
    for who, wears, moods in JOBS:
        os.makedirs(f'{dst}/{who}', exist_ok=True)
        for k in wears:
            for mood in moods:
                Image.fromarray(makeup(src, who, k, mood), 'RGBA').save(f'{dst}/{who}/portrait_night_{k}{mood}.webp', quality=92, method=6)


if __name__ == '__main__':
    main(*sys.argv[1:3])
