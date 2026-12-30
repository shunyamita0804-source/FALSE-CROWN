#!/usr/bin/env python3
"""丸い顔アイコンの絵（face_icon）が、アップ絵（portrait_normal）のどこを何倍で写した物かを測り、src/data/face_icon_fit.json に書く。
顔の大きさは data/headfit.ts の表（アップ絵の頭の大きさ）から決めるので、アイコンごとに目で数字を決めなくてよい。
face_icon か portrait_normal を足した・差し替えたら流し直す： pip install opencv-python-headless numpy pillow && python3 scripts/make-face-icon-fit.py
書く数字は [倍率, x のずれ, y のずれ]（アイコンの px ＝ アップ絵の px × 倍率 ＋ ずれ）。"""
import glob, json, sys
import cv2
import numpy as np
from PIL import Image

sift = cv2.SIFT_create(3000)


def feats(path):
    a = np.array(Image.open(path).convert('RGBA')).astype(float)
    al = a[..., 3:] / 255
    rgb = (a[..., :3] * al + np.array([20, 28, 58]) * (1 - al)).astype(np.uint8)
    return sift.detectAndCompute(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), None)


out, bad = {}, []
for p in sorted(glob.glob('public/assets/characters/*/face_icon.webp')):
    who = p.split('/')[-2]
    (ka, da), (kb, db) = feats(p.replace('face_icon', 'portrait_normal')), feats(p)
    good = [m for m, n in cv2.BFMatcher().knnMatch(da, db, k=2) if m.distance < .75 * n.distance]
    src, dst = np.float32([ka[m.queryIdx].pt for m in good]), np.float32([kb[m.trainIdx].pt for m in good])
    m, inl = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=4)
    if m is None or inl.sum() < 40:
        bad.append(who)
        continue
    out[who] = [round(float(np.hypot(m[0, 0], m[1, 0])), 4), round(float(m[0, 2]), 1), round(float(m[1, 2]), 1)]
with open('src/data/face_icon_fit.json', 'w') as f:
    f.write('{\n' + ',\n'.join(f'  "{k}": {json.dumps(v)}' for k, v in out.items()) + '\n}\n')
print(len(out), '人', '測れなかった人：' + '、'.join(bad) if bad else '')
sys.exit(1 if bad else 0)
