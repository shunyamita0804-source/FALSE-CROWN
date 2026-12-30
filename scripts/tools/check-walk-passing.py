#!/usr/bin/env python3
"""横歩きで、足が本当にすれ違っているかを測る（2026-12-29 本人「エミリーの歩き方がやばい。全員分チェックしたよね？」）。

12-26 の点検は 左右の交互・腕の振り・頭と足の高さ を見ていて、すれ違うコマ（列 1・3）で 2 本の足が体の下に集まるかを測っていなかった。
後ろの足が後ろの床に残ったままだと、脚が開いて閉じるだけ（コンパス歩き）に見える。
- 床の幅：いちばん下の 7px に写っている足の幅 ÷ 待機の足 1 本の同じ幅。すれ違うコマは 1 に近い（床に着いている足は 1 本だけ）。
  limit（既定 1.4）を超えたら不合格。主人公は全員 1.11 以下。
- 入れ違い：足が着くコマ（列 0・2）より、すれ違うコマ（列 1・3）の方が幅が広い（足音とずれる）。
使い方: python3 -I scripts/tools/check-walk-passing.py [--root 絵の場所] [--limit 1.4] [人物のフォルダ名の一部 ...]
不合格が 1 つでもあれば終了コード 1。目で見て良いと決めた物は OK に上限を書く。要 numpy・Pillow。
数字で合格でも、必ずゲームの中で歩かせて見る（すその長い服・ロングスカートは数字だけでは分からない）。
"""
import argparse
import glob
import os
import sys

import numpy as np
from PIL import Image

FW, FH = 192, 256
# 後ろの足がつま先で蹴り出す形（かかとは上がっている）で、歩きとして目で見て良いとした人
OK = {
    'npc_02_julius': 1.6, 'npc_02_julius/night_b': 1.5, 'npc_04_mido/night_a': 1.5, 'npc_04_mido/night_b': 1.6,
    'npc_15_helena': 1.8, 'npc_16_yulia/night_a': 1.8, 'npc_16_yulia/night_b': 1.8,
    'npc_17_allen': 1.7, 'npc_17_allen/night_a': 1.6, 'npc_17_allen/night_b': 2.1,  # アレンは 12-26 に本人 OK
    'npc_18_lance/night_b': 1.6, 'npc_19_celine/night_a': 1.6,
    'npc_25_rex': 1.6, 'npc_25_rex/night_a': 1.5, 'npc_25_rex/night_b': 1.5,
}

LONG = {'npc_11_kisaragi'}  # 床までのドレスで、開いた時の後ろの足がすそに隠れる。目で見て決める


def floor(a, r, c):
    x = a[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW, 3] > 128
    b = np.where(x.any(1))[0][-1]
    f = np.where(x[b - 6:b + 1].any(0))[0]
    return int(f[-1] - f[0] + 1)


def ratio(path):
    """左・右それぞれ（すれ違うコマの幅, 着くコマの幅）"""
    a, s = (np.asarray(Image.open(p).convert('RGBA')) for p in (path, path.replace('walk@', 'stand@')))
    out = []
    for r in (2, 3):
        e = [floor(a, r, c) / floor(s, 0, r) for c in range(4)]
        out.append((max(e[1], e[3]), max(e[0], e[2])))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default='public/assets/characters')
    ap.add_argument('--limit', type=float, default=1.4)
    ap.add_argument('names', nargs='*')
    o = ap.parse_args()
    bad = n = 0
    for p in sorted(glob.glob(os.path.join(o.root, '**', 'walk@2x.webp'), recursive=True)):
        k = os.path.relpath(os.path.dirname(p), o.root)
        if not k.startswith(('npc_', 'hero_')) or (o.names and not any(x in k for x in o.names)):
            continue
        n += 1
        v = ratio(p)
        lim = OK.get(k, o.limit)
        if any(x > lim or (x > y and k not in LONG) for x, y in v):
            bad += 1
            print(f'NG {k} 左 {v[0][0]:.2f}/{v[0][1]:.2f} 右 {v[1][0]:.2f}/{v[1][1]:.2f}（すれ違い/着く、上限 {lim}）')
    print(f'{n} 着のうち不合格 {bad}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
