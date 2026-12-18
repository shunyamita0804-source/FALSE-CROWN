#!/usr/bin/env python3
"""
斜めの着席の絵（sit_diag@2x）のコマの向きを点検する（2026-12-18）。

ゲームのコマの並び（src/scenes/FieldScene.ts の SIT_DIAG）：0=右下（SE）・1=左下（SW）・2=右上（NE）・3=左上（NW）。
向きは「脚・足の先がどちらに出ているか」で見る。正しい向きなら、
  0（SE）と 2（NE）は脚が右へ、1（SW）と 3（NW）は脚が左へ出る。
各コマの人物の下 30%（脚・足）の横の重心から、人物全体の横の重心を引いた値を出し、符号が逆のシートを書き出す。
2026-12-18 にユリア（npc_16_yulia）と立花（npc_07_tachibana）の 2・3 コマ目が逆になっていたのを見つけて入れ替えた。
新しい人物の sit_diag を取り込んだ時に走らせる：python3 -I scripts/tools/check-sit-diag-direction.py
値が小さい（±3 未満）コマはほぼ正面・真後ろの絵なので、目で見て判断する。
"""
import glob
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
EXPECT = (1, -1, 1, -1)  # 右下・左下・右上・左上で、脚が出る向き（+1=右）


def leg_offsets(path):
    a = np.array(Image.open(path).convert('RGBA'))
    h, w = a.shape[:2]
    fw = w // 4
    vals = []
    for i in range(4):
        ys, xs = np.where(a[:, i * fw:(i + 1) * fw, 3] > 40)
        if len(xs) == 0:
            vals.append(0.0)
            continue
        top, bot = ys.min(), ys.max()
        low = ys > bot - (bot - top) * 0.3
        vals.append(float(xs[low].mean() - xs.mean()))
    return vals


def main():
    files = sorted(glob.glob(os.path.join(ROOT, 'public', 'assets', 'characters', '**', 'sit_diag@2x.*'), recursive=True))
    bad = 0
    for f in files:
        v = leg_offsets(f)
        wrong = [i for i in range(4) if abs(v[i]) >= 3 and (v[i] > 0) != (EXPECT[i] > 0)]
        rel = os.path.relpath(f, ROOT)
        if wrong:
            bad += 1
            print(f'NG  {rel}  逆のコマ={wrong}  値={[round(x, 1) for x in v]}')
    print(f'{len(files)} 枚を点検、向きが逆のシート {bad} 枚')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
