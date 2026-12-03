#!/usr/bin/env python3
"""監獄棟（共同牢）の食卓の 4 人掛けの絵を、今の 12 人掛け（長椅子 6 人ずつ）の絵から作る（2026-12-03。監獄棟は最大 4 人）。

食卓・長椅子 2 本（後ろ・前の 2 枚ずつ）・それぞれの影の中央を、席 4 つ分の幅（86px × 4 = 344px）だけ縦に切り抜いてつなぐ。
板の木目・縁は横に流れているので、つなぎ目は前後 5px を重ねてぼかすだけで見えない。脚と端の飾りはそのまま残る。
食卓 640→296、長椅子 580→236、食卓の影 652→308、長椅子の影 592→248（px）。

席は 12 人掛けの 3・4 番目（腰 x 1012・1098）をそのまま使う。家具の差分は src/data/prison_table4.json
（読み込みの時に src/world/furniture.ts が当てる）。

使い方: python3 -I scripts/make-prison-table4.py
出力: public/assets/props/prison/*_4seat.png
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / 'public/assets/props/prison'
CUT = 344
HALF = 5
NAMES = ['table', 'table_shadow_0_1', 'bench_upper_rear', 'bench_upper_foreground', 'bench_lower_rear', 'bench_lower_foreground',
         'bench_upper_shadow_0_1', 'bench_lower_shadow_0_1']


def cut_middle(img: Image.Image) -> Image.Image:
    a = np.asarray(img.convert('RGBA')).astype(float)
    w = a.shape[1]
    s = (w - CUT) // 2
    t = np.linspace(0, 1, 2 * HALF + 2)[1:-1][None, :, None]
    r = np.concatenate([a[:, :s - HALF], a[:, s - HALF:s + HALF] * (1 - t) + a[:, s + CUT - HALF:s + CUT + HALF] * t, a[:, s + CUT + HALF:]], axis=1)
    assert r.shape[1] == w - CUT
    return Image.fromarray(np.clip(r + 0.5, 0, 255).astype(np.uint8))


def main() -> None:
    for n in NAMES:
        cut_middle(Image.open(DIR / f'{n}.png')).save(DIR / f'{n}_4seat.png', optimize=True)
    print('ok')


if __name__ == '__main__':
    main()
