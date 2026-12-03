#!/usr/bin/env python3
"""リビングの食卓の 8 人掛けの絵を、今の 12 人掛けの絵から作る（2026-12-03 本人「生活棟は最大 8 人」）。

12 人掛け（長辺 5 席ずつ＋両端 1 席ずつ、840×255）から、長辺の 2 番目と 4 番目の席の幅（140px ずつ）を縦に切り抜いて
つなぎ、長辺 3 席ずつ＋両端 1 席ずつの 8 人掛け（560×255）にする。木目・縁の線・天板の縁は横に流れているので、
つなぎ目は前後 5px を重ねてぼかすだけで見えない。中央の花はそのまま中央に残る。
料理の絵（朝食・夕食）は、切り抜きで消えた中央の器（朝食のパンかご 2 つ）を、残った敷物の左右の空きに置き直す。
夕食の大皿（ロースト）は 8 人掛けの敷物に入らない大きさなので、朝食と同じパンかごを置く（大皿を縮めると敷物の縁が二重に見えた）。

席の位置は 12 人掛けの 2・3・4 番目の椅子とそのまま重なる（食卓の中心は同じ x=1140）。両端の椅子は 140px ずつ内へ寄せる。
家具の表は src/data/living_table8.json、切り替えは src/world/furniture.ts の setLivingTable。

使い方: python3 -I scripts/make-dining-table8.py
出力: public/assets/props/living/dining_table8.png、public/assets/props/lifeprops/dining_table8_{breakfast,dinner,used,bare}.png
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
# 朝食のパンかご（12 人掛けの絵の上の範囲）と、8 人掛けで置く中心の x（敷物 148〜412 の左右の空き。花は 238〜322）
BASKETS = [((250, 50, 331, 102), 193), ((496, 50, 577, 102), 367)]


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


def put_baskets(dst: Image.Image, src: Image.Image) -> Image.Image:
    out = dst.copy()
    for (x0, y0, x1, y1), dx in BASKETS:
        m = 6
        X0, Y0, X1, Y1 = x0 - m, y0 - m, x1 + m, y1 + m
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        rx, ry = (x1 - x0) / 2 + 3, (y1 - y0) / 2 + 3
        yy, xx = np.mgrid[Y0:Y1, X0:X1]
        r = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
        al = np.clip((1.08 - r) / 0.12, 0, 1)
        p = np.asarray(src.crop((X0, Y0, X1, Y1))).copy()
        p[..., 3] = (p[..., 3] * al).astype(np.uint8)
        out.alpha_composite(Image.fromarray(p), (round(dx - (cx - X0)), round(Y0)))
    return out


def main() -> None:
    breakfast = Image.open(LIFE / 'dining_table_breakfast.png').convert('RGBA')
    cut(Image.open(LIV / 'dining_table.png')).save(LIV / 'dining_table8.png', optimize=True)
    for name in ('used', 'bare'):
        cut(Image.open(LIFE / f'dining_table_{name}.png')).save(LIFE / f'dining_table8_{name}.png', optimize=True)
    for name in ('breakfast', 'dinner'):
        put_baskets(cut(Image.open(LIFE / f'dining_table_{name}.png')), breakfast).save(LIFE / f'dining_table8_{name}.png', optimize=True)
    print('ok')


if __name__ == '__main__':
    main()
