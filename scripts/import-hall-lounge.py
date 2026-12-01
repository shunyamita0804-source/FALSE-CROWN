#!/usr/bin/env python3
"""ゲームホールの待合 v1（建物担当の納品 FALSE_CROWN_game_hall_lounge_v1、2026-12-01）のうち、合格した部品だけを取り込む。
使い方: python3 -I scripts/import-hall-lounge.py <FALSE_CROWN_game_hall_lounge_v1 のフォルダ>
- 使う：手前向きの肘掛け椅子（lounge_chair_south_rear/foreground と影）、大きな鉢植え 01・02
- 使わない（直し依頼）：低い机と上の物・床置きの灯り・立て看板・給水台・ベルトのポール（平板な絵）、奥向きの椅子（正面から見た椅子の絵だった）
- 配置は納品の案を元に、会議室 B・C の扉の前（右の壁ぎわ）と受付室の扉の前をあけて並べ直す。2 脚ずつ横に並べる（机は直しが届いたら間に置く）
- src/data/furniture.json の main_arena に lounge_ で始まる家具・席・当たり判定を作り直す（前の lounge_ は消す。ほかは触らない）
取り込んだ後は python3 -I scripts/furniture-mask.py を動かす。
"""
import json, os, shutil, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PROPS = 'props/hall'
FOOT_Y = 54

# 椅子の左上 x（4 脚、y は 445）。納品の案は 2320・2610・3340・3630（右の端の椅子が会議室 B の扉の前に掛かっていた）
CHAIRS = [2290, 2500, 3320, 3520]
CHAIR_Y = 445
# 鉢植え（id, 絵, x, y）。納品の plant_03 は会議室 C の扉の前だったので置かない
PLANTS = [('lounge_plant_1', 'plant_large_01', 185, 610), ('lounge_plant_2', 'plant_large_02', 2700, 365)]


def main():
    d = sys.argv[1]
    a = os.path.join(d, 'assets')
    pdir = os.path.join(ROOT, 'public', 'assets', PROPS)
    for sub, f in [('parts', 'lounge_chair_south_rear'), ('parts', 'lounge_chair_south_foreground'), ('shadows', 'lounge_chair_south_shadow'),
                   ('parts', 'plant_large_01'), ('parts', 'plant_large_02'), ('shadows', 'plant_large_01_shadow'), ('shadows', 'plant_large_02_shadow')]:
        shutil.copyfile(os.path.join(a, sub, f + '.png'), os.path.join(pdir, f + '.png'))
    P = lambda n: f'{PROPS}/{n}'
    props, seats, cols = [], [], []
    for i, x in enumerate(CHAIRS, 1):
        pid = f'lounge_armchair_{i}'
        sy = CHAIR_Y + 180  # 椅子の絵の下の端
        props.append({'id': f'{pid}_shadow', 'x': x, 'y': sy - 14, 'w': 166, 'h': 28, 'img': P('lounge_chair_south_shadow'), 'depth': 0.9})
        props.append({'id': pid, 'x': x, 'y': CHAIR_Y, 'w': 166, 'h': 180, 'img': P('lounge_chair_south_rear'), 'depth': sy - 1,
                      'fg': {'img': P('lounge_chair_south_foreground'), 'depth': sy + 1}, 'layered': True})
        cols.append({'id': pid, 'poly': [[x + 12, sy - 32], [x + 154, sy - 32], [x + 154, sy], [x + 12, sy]]})
        cx = x + 83
        ay = 666
        a_ = [cx, round((ay - FOOT_Y) / 64) * 64 + FOOT_Y]
        seats.append({'id': f'lounge_seat_{i}', 'prop': pid, 'hip': [cx, CHAIR_Y + 100], 'facing': 'S', 'a': a_, 'aSrc': [cx, ay], 'exit': [cx, ay]})
    for pid, img, x, y in PLANTS:
        from PIL import Image
        w, h = Image.open(os.path.join(a, 'parts', img + '.png')).size
        props.append({'id': f'{pid}_shadow', 'x': x, 'y': y + h - 15, 'w': w, 'h': 24, 'img': P(img + '_shadow'), 'depth': 0.9})
        props.append({'id': pid, 'x': x, 'y': y, 'w': w, 'h': h, 'img': P(img), 'depth': y + h})
        cols.append({'id': pid, 'poly': [[x + 30, y + h - 28], [x + w - 30, y + h - 28], [x + w - 30, y + h], [x + 30, y + h]]})

    path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    furn = json.load(open(path, encoding='utf-8'))
    r = furn['rooms']['main_arena']
    keep = lambda x: not x['id'].startswith('lounge_')
    r['props'] = [p for p in r['props'] if keep(p)] + props
    r['seats'] = [s for s in r['seats'] if keep(s)] + seats
    r['colliders'] = [c for c in r['colliders'] if keep(c)] + cols
    open(path, 'w', encoding='utf-8').write(json.dumps(furn, ensure_ascii=False, indent=1) + '\n')
    print(len(props), 'props', len(seats), 'seats')


if __name__ == '__main__':
    main()
