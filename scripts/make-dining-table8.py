#!/usr/bin/env python3
"""リビングの食卓の 8 人掛けの絵を、今の 12 人掛けの絵から作る（2026-12-03 本人「生活棟は最大 8 人」「食卓は 4×4 で左右に椅子は置かない」）。

12 人掛け（長辺 5 席ずつ＋両端 1 席ずつ、840×255）の真ん中の 1 席の幅（140px）を縦に切り抜いてつなぎ、
長辺 4 席ずつの 8 人掛け（700×255、両端に椅子は置かない）にする。木目・縁の線・天板の縁は横に流れているので、
つなぎ目は前後 5px を重ねてぼかすだけで見えない。
食卓の上には何も置かない（本人「食卓は豪華だが上には何も置かない」）ので、使うのは何も無い天板の絵（dining_table_bare）だけ。

食卓の中心は同じ x=1140。長辺の椅子は 12 人掛けの 1・2 番目を 70px 右へ、4・5 番目を 70px 左へ寄せ、3 番目と両端は片付ける。
家具の差分は src/data/living_table8.json（読み込みの時に src/world/furniture.ts が当てる）。

使い方: python3 -I scripts/make-dining-table8.py
出力: public/assets/props/lifeprops/dining_table8_bare.png
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
LIV = ROOT / 'public/assets/props/living'
LIFE = ROOT / 'public/assets/props/lifeprops'

# 切り抜く範囲の左端（幅は 140）。真ん中（(840 - 140) / 2）の 1 席分
CUTS = (350,)
SEAT_W = 140
HALF = 5


def cut(img: Image.Image) -> Image.Image:
    a = np.asarray(img.convert('RGBA')).astype(float)
    parts, x = [], 0
    t = np.linspace(0, 1, 2 * HALF + 2)[1:-1][None, :, None]
    for s in CUTS:
        parts.append(a[:, x:s - HALF])
        parts.append(a[:, s - HALF:s + HALF] * (1 - t) + a[:, s + SEAT_W - HALF:s + SEAT_W + HALF] * t)
        x = s + SEAT_W + HALF
    parts.append(a[:, x:])
    r = np.concatenate(parts, axis=1)
    assert r.shape[1] == a.shape[1] - len(CUTS) * SEAT_W
    return Image.fromarray(np.clip(r + 0.5, 0, 255).astype(np.uint8))


def main() -> None:
    cut(Image.open(LIFE / 'dining_table_bare.png')).save(LIFE / 'dining_table8_bare.png', optimize=True)
    print("ok")


if __name__ == '__main__':
    main()
