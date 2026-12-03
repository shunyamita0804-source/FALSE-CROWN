#!/usr/bin/env python3
"""リビングの食卓の 8 人掛けの絵を、今の 12 人掛けの絵から作る（2026-12-03 本人「生活棟は最大 8 人」）。

12 人掛け（長辺 5 席ずつ＋両端 1 席ずつ、840×255）から、長辺の 2 番目と 4 番目の席の幅（140px ずつ）を縦に切り抜いて
つなぎ、長辺 3 席ずつ＋両端 1 席ずつの 8 人掛け（560×255）にする。木目・縁の線・天板の縁は横に流れているので、
つなぎ目は前後 5px を重ねてぼかすだけで見えない。
食卓の上には何も置かない（本人「食卓は豪華だが上には何も置かない」）ので、使うのは何も無い天板の絵（dining_table_bare）だけ。
皿・料理の版も同じ切り方で作れる（CUTS の位置は皿の版のつなぎ目でも確かめてある。中央の器は敷物に入らないので置き直しが要る）。

席の位置は 12 人掛けの 2・3・4 番目の椅子とそのまま重なる（食卓の中心は同じ x=1140）。両端の椅子は 140px ずつ内へ寄せる。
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

# 切り抜く範囲の左端（幅は 140）。つなぎ目の左右の列の色の差が最も小さい所を、全部の版でまとめて選んだ
CUTS = (205, 486)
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
    assert r.shape[1] == a.shape[1] - 2 * SEAT_W
    return Image.fromarray(np.clip(r + 0.5, 0, 255).astype(np.uint8))


def main() -> None:
    cut(Image.open(LIFE / 'dining_table_bare.png')).save(LIFE / 'dining_table8_bare.png', optimize=True)
    print("ok")


if __name__ == '__main__':
    main()
