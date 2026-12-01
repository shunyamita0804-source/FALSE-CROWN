#!/usr/bin/env python3
"""個室廊下 v2（建物担当の納品 FALSE_CROWN_private_corridor_v2、2026-12-01）を取り込む。
使い方: python3 -I scripts/import-corridor-v2.py <FALSE_CROWN_private_corridor_v2 のフォルダ>
- 背景（2048×768）を maps/3f/living_hallway.png に、部品を props/corridor2/ に写す
- src/data/furniture.json の living_hallway を作り直す（奥の扉 6 枚・飾り台・花台・植木と当たり判定）
- 位置は納品の placement.json ではなく、背景の扉の開口部と縁の切れ目を測って決める
  （納品の placement は右の 3 枚の扉が開口部から 10〜16px ずれ、壁の照明が扉の上に重なっていた）
- 照明・名札の板・手前の上枠とマットは maps.ts の decals（CORRIDOR_DECALS を書き出す）
取り込んだ後は python3 -I scripts/furniture-mask.py を動かす。
"""
import json, os, shutil, sys
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PROPS = 'props/corridor2'


def runs(row, minw):
    out, s = [], None
    for x, v in enumerate(list(row) + [False]):
        if v and s is None:
            s = x
        if not v and s is not None:
            if x - s >= minw:
                out.append((s, x - 1))
            s = None
    return out


def main():
    d = sys.argv[1]
    bg = os.path.join(d, 'assets', 'background.png')
    im = Image.open(bg)
    if im.size != (2048, 768):
        sys.exit('背景が 2048×768 ではありません')
    a = np.asarray(im.convert('L')).astype(int)
    backs = runs(a[200] < 40, 60)  # 奥の扉の開口部（暗い戸口）
    gaps = runs(a[695] > 150, 100)  # 手前の縁の切れ目（床の色が下まで続く所）
    if len(backs) != 6 or len(gaps) != 7:
        sys.exit(f'開口部 {len(backs)}・切れ目 {len(gaps)} が想定（6・7）と違います')
    shutil.copyfile(bg, os.path.join(ROOT, 'public', 'assets', 'maps', '3f', 'living_hallway.png'))
    pdir = os.path.join(ROOT, 'public', 'assets', PROPS)
    os.makedirs(pdir, exist_ok=True)
    for sub in ['parts', 'glow', 'foreground', 'shadows']:
        for f in os.listdir(os.path.join(d, 'assets', sub)):
            if f.endswith('.png'):  # v3（直し 1）で上枠・マット・額絵を描き直した。v2 のフォルダなら額絵は使わない（斜めにゆがんでいる）
                shutil.copyfile(os.path.join(d, 'assets', sub, f), os.path.join(pdir, f))
    # 花台の上の花びんは v1 の部品（同じ画風）
    shutil.copyfile(os.path.join(ROOT, 'public', 'assets', 'props', 'corridor', 'flower_vase.png'), os.path.join(pdir, 'flower_vase.png'))

    P = lambda n: f'{PROPS}/{n}'
    props, cols = [], []
    for i, (x0, x1) in enumerate(backs):
        c = (x0 + x1 + 1) / 2
        props.append({'id': f'door_{301 + i}', 'x': round(c - 70), 'y': 100, 'w': 140, 'h': 230, 'img': P('door_back_closed'), 'depth': 330,
                      'door': {'open': P('door_back_open'), 'closed': P('door_back_closed'), 'initial': 'closed', 'closedPoly': [], 'pass': f'room{i}'}})
    props += [
        {'id': 'console_table', 'x': 942, 'y': 220, 'w': 164, 'h': 102, 'img': P('console_table'), 'depth': 325},
        {'id': 'console_clock', 'x': 1006, 'y': 190, 'w': 37, 'h': 51, 'img': P('console_clock'), 'depth': 326},
    ]
    cols.append({'id': 'console_table', 'poly': [[946, 305], [1102, 305], [1102, 327], [946, 327]]})
    for side, sx, px in [('left', 10, 14), ('right', 1910, 1942)]:
        props += [
            {'id': f'flower_stand_{side}', 'x': sx, 'y': 340, 'w': 128, 'h': 103, 'img': P('flower_stand'), 'depth': 443},
            {'id': f'flower_vase_{side}', 'x': sx + 22, 'y': 293, 'w': 84, 'h': 90, 'img': P('flower_vase'), 'depth': 444},
            {'id': f'plant_{side}', 'x': px, 'y': 470, 'w': 92, 'h': 163, 'img': P('potted_plant'), 'depth': 633},
        ]
        cols.append({'id': f'flower_stand_{side}', 'poly': [[sx + 40, 420], [sx + 88, 420], [sx + 88, 443], [sx + 40, 443]]})
        cols.append({'id': f'plant_{side}', 'poly': [[px + 23, 598], [px + 70, 598], [px + 70, 633], [px + 23, 633]]})

    furn_path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    furn = json.load(open(furn_path, encoding='utf-8'))
    furn['rooms']['living_hallway'] = {
        'bg': 'maps/3f/living_hallway', 'props': props, 'seats': [], 'colliders': cols, 'cells': [], 'anchors': [],
        'exits': [], 'walkable': [[[0, 320], [2048, 320], [2048, 704], [0, 704]]],
    }
    txt = json.dumps(furn, ensure_ascii=False, indent=1)
    open(furn_path, 'w', encoding='utf-8').write(txt + '\n')

    # maps.ts と doorglow.ts に貼る値
    lamps = [62, 260, 288, 489, 516, 752]
    lamps += [2047 - x for x in lamps]
    dec = []
    for x in sorted(lamps):
        dec.append(f"{{image: '{P('wall_lamp_on')}', x: {x - 14}, y: 145, w: 28, h: 66, depth: 300}}")
        dec.append(f"{{image: '{P('wall_lamp_glow')}', x: {x - 85}, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'}}")
    for x0, x1 in backs:
        c = round((x0 + x1 + 1) / 2)
        dec.append(f"{{image: '{P('nameplate_back')}', x: {c - 48}, y: 69, w: 96, h: 24, depth: 330.5}}")
    fronts = [g for i, g in enumerate(gaps) if i != 3]
    living = gaps[3]
    for x0, x1 in fronts:
        c = round((x0 + x1 + 1) / 2)
        dec.append(f"{{image: '{P('front_mat')}', x: {c - 72}, y: 650, w: 144, h: 44, depth: 0.95}}")
        dec.append(f"{{image: '{P('front_lintel')}', x: {c - 78}, y: 694, w: 156, h: 30, depth: 1100}}")
    c = round((living[0] + living[1] + 1) / 2)
    dec.append(f"{{image: '{P('living_mat')}', x: {c - 105}, y: 640, w: 210, h: 56, depth: 0.95}}")
    dec.append(f"{{image: '{P('living_lintel')}', x: {c - 120}, y: 694, w: 240, h: 40, depth: 1100}}")
    dec.append(f"{{image: '{P('art_center')}', x: 924, y: 75, w: 200, h: 130, depth: 299}}")
    dec.append(f"{{image: '{P('flower_stand_shadow')}', x: 10, y: 425, w: 128, h: 24, depth: 0.9}}")
    dec.append(f"{{image: '{P('flower_stand_shadow')}', x: 1910, y: 425, w: 128, h: 24, depth: 0.9}}")
    dec.append(f"{{image: '{P('potted_plant_shadow')}', x: 14, y: 615, w: 92, h: 23, depth: 0.9}}")
    dec.append(f"{{image: '{P('potted_plant_shadow')}', x: 1942, y: 615, w: 92, h: 23, depth: 0.9}}")
    print('backs', backs)
    print('fronts', fronts, 'living', living)
    print('BEDROOM_DOOR_X', [round((x0 + x1 + 1) / 2 / 64 - 1) for x0, x1 in backs] + [round((x0 + x1 + 1) / 2 / 64 - 1) for x0, x1 in fronts])
    print('PLATES back', [round((x0 + x1 + 1) / 2) for x0, x1 in backs], 'front', [round((x0 + x1 + 1) / 2) for x0, x1 in fronts])
    print('GLOW', {f'room{i}': [x0, x1 + 1, 328] for i, (x0, x1) in enumerate(backs)}, {f'room{i + 6}': [x0, x1 + 1, 707] for i, (x0, x1) in enumerate(fronts)})
    print('DECALS'); print(',\n'.join(dec))


if __name__ == '__main__':
    main()
