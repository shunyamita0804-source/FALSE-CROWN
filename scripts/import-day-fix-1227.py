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
from scipy import ndimage as nd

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


def keep_ribbon(c, al, raw):
    """セリーヌの深い緑のリボンは背景と一緒に抜けるので、納品の色のまま残す（背景の緑は明るさ 250、リボンは 150 以下）"""
    r, g, b = (raw[..., i] for i in range(3))
    box = np.zeros(al.shape, bool)
    box[270:570, 560:740] = True
    dark = box & (g < 165) & (g > r + 6) & (g - np.maximum(r, b) < 75)
    lab, n = nd.label(nd.binary_opening(dark, iterations=2))
    size = nd.sum(np.ones_like(al), lab, range(n + 1))
    core = nd.binary_fill_holes(np.isin(lab, [i for i in range(1, n + 1) if size[i] > 300]))
    dist, (iy, ix) = nd.distance_transform_edt(~core, return_indices=True)
    # ふち 3px は、いちばん近いリボンの色にし、背景の混ざりぐあいで透けを決める
    edge = (dist > 0) & (dist < 4) & (g > r + 25)
    over = np.clip((250 - g) / np.maximum(250 - raw[iy, ix, 1], 1), 0, 1)
    c = np.where(core[..., None], raw, np.where(edge[..., None], raw[iy, ix], c))
    return c, np.where(core, 1, np.where(edge, over, al)), core | edge


def main(src):
    for name, faces in SHEETS.items():
        file = f'{src}/{name}.png'
        if not os.path.exists(file):
            print(name, 'は未納品')
            continue
        sheet = Image.open(file).convert('RGB').resize((768 * len(faces), 1024), Image.LANCZOS)
        for s, (who, mood) in enumerate(faces):
            print(name, who, mood)
            part = sheet.crop((768 * s, 0, 768 * s + 768, 1024))
            c, al = night.art.cut(part)
            ribbon = np.zeros(al.shape, bool)
            if who == 'npc_19_celine':
                c, al, ribbon = keep_ribbon(c, al, np.asarray(part).astype(np.float32))
            al = night.drop_scraps(al)
            kept = c
            base = night.load(f'{night.ART}/{who}/portrait_normal.webp')
            c = night.tone(c, al, base)
            if ribbon.any():  # リボンの色も、ふだんの絵のリボンにそろえる
                both = ribbon & (al == 1) & (base[..., 1] > base[..., 0] + 15)
                c = np.where(ribbon[..., None], np.clip(kept + np.median(base[both][:, :3] - kept[both], axis=0), 0, 255), c)
            Image.fromarray(np.dstack([c, al * 255]).round().astype(np.uint8), 'RGBA').save(f'{night.ART}/{who}/portrait_{mood}.webp', quality=90, method=6)


if __name__ == '__main__':
    main(sys.argv[1])
