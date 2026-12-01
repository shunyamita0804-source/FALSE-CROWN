#!/usr/bin/env python3
"""リビングの開いた扉 2 枚（廊下・シャワー）を取り込む（個人用 1、living_open_doors_v1、2026-12-01）。

納品は「閉じた扉を重ねたリビングの切り出し（300×450 を 1024×1536 に拡大）」を編集した全面の絵。
縮めて元の切り出しと比べ、変わった所だけを納品の画素、それ以外は元の画素にして、
閉じた絵と同じ画布（必要なら変わった所まで広げる）の不透明な部品にする。閉じた絵も同じ画布に置き直す。

使い方: python3 scripts/import-living-open-doors.py <納品フォルダ>
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PROPS = ROOT / 'public/assets/props/living'
src = Path(sys.argv[1])
bg = Image.open(ROOT / 'public/assets/maps/3f/living.png').convert('RGBA')
fw = Image.open(PROPS / 'front_wall_foreground.png').convert('RGBA')
furn_path = ROOT / 'src/data/furniture.json'
furn = json.loads(furn_path.read_text())

JOBS = [
    # (部品の id, 納品の絵, 切り出し (x0,y0,x1,y1), 依頼書の赤い枠（切り出しの中の座標）)
    ('door_private_corridor', '1_corridor_open.png', (0, 355, 300, 805), (0, 90, 80, 360)),
    ('door_shower', '2_shower_open.png', (3796, 500, 4096, 950), (214, 55, 300, 400)),
]

def find(pid):
    def walk(o):
        if isinstance(o, dict):
            if o.get('id') == pid and 'door' in o: return o
            for v in o.values():
                r = walk(v)
                if r: return r
        elif isinstance(o, list):
            for v in o:
                r = walk(v)
                if r: return r
    return walk(furn)

for pid, fname, box, red in JOBS:
    p = find(pid)
    closed_img = Image.open(PROPS / f'{pid}_closed.png').convert('RGBA')
    comp = bg.copy()
    comp.alpha_composite(closed_img, (p['x'], p['y']))
    comp.alpha_composite(fw, (0, 943))
    orig = np.asarray(comp.crop(box).convert('RGB')).astype(np.float32)
    got = np.asarray(Image.open(src / fname).convert('RGB').resize((300, 450), Image.LANCZOS)).astype(np.float32)
    diff = np.abs(got - orig).max(2) > 18
    frame = np.zeros_like(diff); frame[red[1]:red[3], red[0]:red[2]] = True
    diff &= frame  # 赤い枠の外は縮めた時のにじみだけなので使わない
    m = Image.fromarray((diff * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
    a = np.asarray(m).astype(np.float32)[..., None] / 255
    out = got * a + orig * (1 - a)
    ys, xs = np.nonzero(np.asarray(m) > 8)
    x0 = min(p['x'], box[0] + xs.min()); y0 = min(p['y'], box[1] + ys.min())
    x1 = max(p['x'] + p['w'], box[0] + xs.max() + 1); y1 = max(p['y'] + p['h'], box[1] + ys.max() + 1)
    x1 = min(x1, 4096); y1 = min(y1, 943)
    full = Image.fromarray(out.clip(0, 255).astype(np.uint8)).convert('RGBA')
    open_img = full.crop((x0 - box[0], y0 - box[1], x1 - box[0], y1 - box[1]))
    canvas_closed = Image.new('RGBA', (x1 - x0, y1 - y0), (0, 0, 0, 0))
    canvas_closed.alpha_composite(closed_img, (p['x'] - x0, p['y'] - y0))
    canvas_closed.save(PROPS / f'{pid}_closed.png')
    open_img.save(PROPS / f'{pid}_open.png')
    x0, y0, x1, y1 = (int(v) for v in (x0, y0, x1, y1))
    p.update({'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0})
    p['door']['open'] = f'props/living/{pid}_open'
    print(pid, 'rect', (x0, y0, x1 - x0, y1 - y0), 'changed px', int(diff.sum()))

furn_path.write_text(json.dumps(furn, ensure_ascii=False, indent=1) + '\n')
