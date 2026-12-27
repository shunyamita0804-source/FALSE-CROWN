#!/usr/bin/env python3
"""昼の服の表情の直し（12-27 の依頼 AA1〜AA3・BB1）を取り込む。届いた分だけ取り込む。
使い方: python3 -I scripts/import-day-fix-1227.py <AA1.png などがあるフォルダ>
緑の背景を抜き、色を同じ人のふだんの絵にそろえる。形は変えない。
"""
import importlib.util
import os
import sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('night1227b', f'{HERE}/import-night-1227b.py')
night = importlib.util.module_from_spec(spec)
spec.loader.exec_module(night)
SHEETS = {
    'AA1': [('npc_03_kurose', 'sp_crysmile'), ('npc_26_monica', 'laugh')],
    'AA2': [('npc_11_kisaragi', 'cry'), ('npc_16_yulia', 'cry')],
    'AA3': [('npc_11_kisaragi', 'think'), ('npc_24_watt', 'laugh')],
    'BB1': [('npc_19_celine', 'pale')],
}


def main(src):
    for name, faces in SHEETS.items():
        file = f'{src}/{name}.png'
        if not os.path.exists(file):
            print(name, 'は未納品')
            continue
        sheet = Image.open(file).convert('RGB').resize((768 * len(faces), 1024), Image.LANCZOS)
        for s, (who, mood) in enumerate(faces):
            print(name, who, mood)
            c, al = night.art.cut(sheet.crop((768 * s, 0, 768 * s + 768, 1024)))
            al = night.drop_scraps(al)
            c = night.tone(c, al, night.load(f'{night.ART}/{who}/portrait_normal.webp'))
            Image.fromarray(np.dstack([c, al * 255]).round().astype(np.uint8), 'RGBA').save(f'{night.ART}/{who}/portrait_{mood}.webp', quality=90, method=6)


if __name__ == '__main__':
    main(sys.argv[1])
