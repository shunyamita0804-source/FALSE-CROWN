#!/usr/bin/env python3
"""モニカの昼のアップ絵で、あごの線が二重になっている所と、ほおの下のふちのぎざぎざを直す（12-27）。
使い方: python3 -I scripts/fix-monica-jaw.py <直す前の portrait_*.webp があるフォルダ> <書き出すフォルダ>
同じ下絵の「にやり」（portrait_smirk）は、あごの線が1本できれいなので、あごのふちの細い帯だけをそこから写す。
帯の中の色は、その表情の肌の色に合わせてなじませる。目・口・髪・輪郭の形は変えない。
"""
import sys
import cv2
import numpy as np
from PIL import Image

FACES = ['smile', 'wary', 'sad', 'surprise', 'anger']
# 「にやり」のあごの輪郭（左のほお → あごの先 → 右のほお）
JAW = np.array([(286, 484), (298, 501), (316, 526), (346, 549), (386, 572), (413, 585), (425, 591), (437, 594), (449, 592), (460, 585), (487, 561), (513, 530), (524, 516)], np.int32)


def load(path):
    a = np.asarray(Image.open(path).convert('RGBA'))
    return a[..., :3].astype(np.float32), a[..., 3].astype(np.float32)


def band(shape, inner):
    """輪郭から内へ inner px・外へ 5px の帯"""
    line = np.full(shape, 255, np.uint8)
    cv2.polylines(line, [JAW], False, 0, 1)
    dist = cv2.distanceTransform(line, cv2.DIST_L2, 5)
    face = np.zeros(shape, np.uint8)
    cv2.fillPoly(face, [JAW], 1)
    m = np.where(face > 0, dist < inner, dist < 5)
    m[:JAW[0, 1]] = False
    return m


def spread(diff, m, solid):
    """帯の外の色の差を、帯の中へなめらかに広げる"""
    known = ~m & solid
    out = np.where(known[..., None], diff, 0)
    w = known.astype(np.float32)
    for k in (81, 41, 21, 11, 5):
        out = np.where(known[..., None], diff, cv2.blur(out, (k, k)) / np.maximum(cv2.blur(w, (k, k)), 1e-3)[..., None])
        w = np.ones_like(w)
    return cv2.GaussianBlur(out, (0, 0), 3)


def main(src, dst):
    donor, dal = load(f'{src}/portrait_smirk.webp')
    # 「にやり」の右のあごに残る、ごく薄い2本目の線を消してから写す
    thin = np.zeros(dal.shape, np.uint8)
    cv2.line(thin, (450, 576), (492, 541), 255, 3)
    donor = cv2.inpaint(donor.astype(np.uint8), thin, 3, cv2.INPAINT_TELEA).astype(np.float32)
    m = band(dal.shape, 17)
    soft = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.2) * m
    for f in FACES:
        cur, al = load(f'{src}/portrait_{f}.webp')
        fill = donor + spread(cur - donor, m, (al > 250) & (dal > 250))
        # 透けている所との境は、色だけの差が出ないよう、そのまま写す
        k = np.where(m & (al < 250), 1, soft)
        out = cur * (1 - k[..., None]) + fill * k[..., None]
        oal = np.where(m, dal, al)
        Image.fromarray(np.dstack([out, oal]).clip(0, 255).round().astype(np.uint8), 'RGBA').save(f'{dst}/portrait_{f}.webp', quality=92, method=6)
        print(f, '変えた画素', int((np.abs(out - cur).max(2) > 6).sum()))


if __name__ == '__main__':
    main(*sys.argv[1:3])
