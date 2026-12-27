#!/usr/bin/env python3
"""モニカの部屋着のアップ絵（12-27 の描き直し K1〜K5、1枚に2つ）を取り込む。
使い方: python3 -I scripts/import-monica-night.py <K1.png〜K5.png があるフォルダ> <書き出すフォルダ>
緑の背景を抜き、色味は頭と顔が同じ位置にある昼の同じ表情の絵にそろえる。形は変えない。届いた分だけ取り込む。
"""
import importlib.util
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('art1227c', f'{HERE}/import-art-1227c.py')
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)
DAY = f'{HERE}/../public/assets/characters/npc_26_monica/portrait_'
# (部屋着, 表情) を左・右の順に
SHEETS = {1: ('a', 'a_smile'), 2: ('b', 'b_smile'), 3: ('d', 'd_smile'), 4: ('a_sad', 'b_sad'), 5: ('d_sad',)}


def hair_only(raw, fixed):
    """昼に合わせた色は、頭と髪だけに使う。首から下で緑みの無い所（服）と、黒い所（まつ毛・黒い服）は、納品の色のまま"""
    green = nd.gaussian_filter(raw[..., 1] - (raw[..., 0] + raw[..., 2]) / 2, 3)
    hair = np.clip(green / 3, 0, 1)
    above = np.clip((640 - np.arange(raw.shape[0])) / 80, 0, 1)[:, None]
    light = np.clip((raw @ np.array([.3, .59, .11], np.float32) - 70) / 60, 0, 1)
    k = (np.maximum(hair, above) * light)[..., None]
    return fixed * k + raw * (1 - k)


def main(src, dst):
    for n, names in SHEETS.items():
        if not os.path.exists(f'{src}/K{n}.png'):
            print(f'K{n} は未納品')
            continue
        sheet = Image.open(f'{src}/K{n}.png')
        for s, name in enumerate(names):
            mood = name.split('_')[1] if '_' in name else 'normal'
            c, al = art.cut(sheet.crop((768 * s, 0, 768 * s + 768, 1024)))
            print(name)
            day = Image.open(f'{DAY}{mood}.webp').convert('RGBA')
            # 色を比べるのは頭だけ（服は昼と違う）
            head = np.asarray(day).copy()
            head[600:, :, 3] = 0
            c = hair_only(c, art.match(c, al, Image.fromarray(head, 'RGBA')))
            Image.fromarray(np.dstack([c, al * 255]).round().astype(np.uint8), 'RGBA').save(f'{dst}/portrait_night_{name}.webp', quality=90, method=6)


if __name__ == '__main__':
    main(*sys.argv[1:3])
