#!/usr/bin/env python3
"""部屋着のアップ絵の描き直し（12-27）を取り込む。モニカ K1〜K5・ココ Y1〜Y3、1枚に2つ。
使い方: python3 -I scripts/import-night-redraw.py <monica か coco> <K1.png などがあるフォルダ> <書き出すフォルダ>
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
ART = f'{HERE}/../public/assets/characters'
# 人物: (フォルダ, 納品の頭文字, {番号: 左・右の順に (部屋着, 表情)})
WHO = {
    'monica': ('npc_26_monica', 'K', {1: ('a', 'a_smile'), 2: ('b', 'b_smile'), 3: ('d', 'd_smile'), 4: ('a_sad', 'b_sad'), 5: ('d_sad',)}),
    'coco': ('npc_03_kurose', 'Y', {1: ('c', 'c_smile'), 2: ('d', 'd_smile'), 3: ('c_sad', 'd_sad')}),
}


def hair_part(who, raw):
    """首から下で、髪（ココは肌も）らしい色の所。0..1"""
    r, g, b = (nd.gaussian_filter(raw[..., i], 3) for i in range(3))
    if who == 'monica':  # 緑みのある銀色
        return np.clip((g - (r + b) / 2) / 3, 0, 1)
    # ココ：桃色の髪。生成りのニットは赤みが弱く、桃色のサテンは青みが強い
    return np.clip((r - g - 29) / 6, 0, 1) * np.clip((g - b - 3) / 3, 0, 1)


def hair_only(who, raw, fixed):
    """昼に合わせた色は、頭と髪だけに使う。首から下の服と、黒い所（まつ毛・眼鏡・黒い服）は、納品の色のまま"""
    above = np.clip((640 - np.arange(raw.shape[0])) / 80, 0, 1)[:, None]
    light = np.clip((raw @ np.array([.3, .59, .11], np.float32) - 70) / 60, 0, 1)
    k = (np.maximum(hair_part(who, raw), above) * light)[..., None]
    return fixed * k + raw * (1 - k)


def main(who, src, dst):
    npc, letter, sheets = WHO[who]
    for n, names in sheets.items():
        file = f'{src}/{letter}{n}.png'
        if not os.path.exists(file):
            print(f'{letter}{n} は未納品')
            continue
        sheet = Image.open(file)
        for s, name in enumerate(names):
            mood = name.split('_')[1] if '_' in name else 'normal'
            c, al = art.cut(sheet.crop((768 * s, 0, 768 * s + 768, 1024)))
            print(name)
            # 色を比べるのは頭だけ（服は昼と違う）
            head = np.asarray(Image.open(f'{ART}/{npc}/portrait_{mood}.webp').convert('RGBA')).copy()
            head[600:, :, 3] = 0
            c = hair_only(who, c, art.match(c, al, Image.fromarray(head, 'RGBA')))
            Image.fromarray(np.dstack([c, al * 255]).round().astype(np.uint8), 'RGBA').save(f'{dst}/portrait_night_{name}.webp', quality=90, method=6)


if __name__ == '__main__':
    main(*sys.argv[1:4])
