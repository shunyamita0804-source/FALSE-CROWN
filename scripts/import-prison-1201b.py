"""
監獄棟の描き直し 1201b（本人の個人 ChatGPT「監獄」の納品 FALSE_CROWN_prison_redraw_1201b、2026-12-02）を取り込む。

    python3 -I scripts/import-prison-1201b.py <FALSE_CROWN_prison_redraw_1201b のフォルダ>

今の src/data/furniture.json の prison_cells（v7、scripts/compose-prison-v7.py → import-prison.py の結果）を書き換える。
一度だけ流す（v6 の房の部品が残っている状態から）。やり直す時は furniture.json を git で戻してから。

共同牢：
- 背景を差し替え（奥の壁に高さのある石の面、房と詰所の厚い仕切り壁）。public/assets/maps/b1/prison_v8.png
- v6 の房の骨組み（奥の石・台石・横の細い格子・前の格子・横木・柱 A〜F）と詰所（cell_05_*）の部品を外し、
  納品の房の手前 cell_front（4 房で同じ絵）と詰所の手前 guard_front を置く。房の中の人より手前、扉のマスに立つ人より奥。
- 格子戸は横に動く引き戸 cell_door。開いた時は左へ 110px（左の固定の格子の裏）。
  ゲームの扉は「同じ位置・同じ大きさの絵を順に送る」作りなので、幅 244 の画布に戸を 7 段階ずらした絵を作る（絵の中身は変えない）。
- 房の棚と壁の灯りは奥の壁の面へ上げる（床の上に浮いて見えないように。床の影は外す）。
- 運動と読書の一角：低い本棚を左の奥の壁に背を付けて置き、腰かけをその前に。マットはそのまま（腕立て勝負の印の位置）。
  左上（横 1〜4）と右上（横 38〜40）の床を歩けるようにする。
- 食卓の右端に木のカップとサイコロ（嘘つきダイスの目印）。
- 看守の鍵掛けは詰所の奥の壁の面へ上げる。
監獄の水回り（トイレ・シャワー）：引き戸の板・レール・洗面台（鏡付き）・タオル棚（タオル込み）・返却かご・使用中の札。
扉の絵は今と同じ画布（閉じた絵は右端、開いた絵は左端に板）で作り直すので、位置・動きの決まりは変えない。
"""
import json, os, shutil, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
A = os.path.join(ROOT, 'public', 'assets')
T = 64
CELL_X = {'cell_01': 434, 'cell_02': 804, 'cell_03': 1174, 'cell_04': 1544}
FRONT_Y = 380
DOOR_DX, DOOR_Y, SLIDE = 126, 397, 110
# 房の中の人（足元 502 まで）より手前、扉のマス（縦 8、足元 566）に立つ人より奥
DOOR_DEPTH, FRONT_DEPTH = 563, 564
DOOR_STEPS = 7
WALL_ITEM_DEPTH = 229  # 奥の壁に付いた物（縦 3 に立つ人、足元 246 より奥）
LAMP_DY, SHELF_Y = -35, 180
KEYBOARD_Y = 100
BOOKSHELF = (82, 232)
STOOL = (168, 380)
DICE = (1245, 705)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    d = os.path.abspath(sys.argv[1])
    part = lambda n: os.path.join(d, 'assets', 'parts', n)
    path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    data = json.load(open(path, encoding='utf-8'))
    r = data['rooms']['prison_cells']
    if not any(p['id'] == 'cell_01_post_E' for p in r['props']):
        sys.exit('v6 の房の部品がありません（取り込み済み？ furniture.json を git で戻してから流してください）')

    # ---- 絵 ----
    bg = Image.open(os.path.join(d, 'assets', 'background.png'))
    if bg.size != (2720, 1280):
        sys.exit('背景の大きさが違います')
    bg.save(os.path.join(A, 'maps', 'b1', 'prison_v8.png'), optimize=True)
    old = os.path.join(A, 'maps', 'b1', 'prison_v7.png')
    if os.path.exists(old):
        os.remove(old)
    pp = os.path.join(A, 'props', 'prison')
    for n in ('cell_front', 'guard_front', 'dice_cup'):
        shutil.copyfile(part(n + '.png'), os.path.join(pp, n + '.png'))
    door = Image.open(part('cell_door.png')).convert('RGBA')
    dw, dh = door.size
    frames = []
    for i in range(DOOR_STEPS):
        # 0 = 閉（右端）… 6 = 開（左へ 110px）
        im = Image.new('RGBA', (dw + SLIDE, dh), (0, 0, 0, 0))
        im.paste(door, (SLIDE - round(SLIDE * i / (DOOR_STEPS - 1)), 0))
        im.save(os.path.join(pp, f'cell_door_slide_{i}.png'), optimize=True)
        frames.append(f'props/prison/cell_door_slide_{i}')
    # 使わなくなった v6 の房の骨組み・開き戸の絵は消す
    drop_ids = []
    keep = []
    for p in r['props']:
        pid = p['id']
        if pid.startswith('cell_05_') or (pid.startswith('cell_0') and pid.split('_', 2)[2].startswith(('wall_back', 'plinth', 'fixed', 'header', 'post_'))) \
                or pid == 'shadow_structure' or (pid.startswith('shadow_cell_') and pid.endswith(('_shelf', '_lamp'))):
            drop_ids.append(pid)
            continue
        keep.append(p)
    r['props'] = keep

    # ---- 共同牢の部品 ----
    for p in r['props']:
        pid = p['id']
        if p.get('door', {}).get('cell'):
            cx = CELL_X[p['door']['cell']]
            p.update({'img': frames[-1], 'x': cx + DOOR_DX - SLIDE, 'y': DOOR_Y, 'w': dw + SLIDE, 'h': dh, 'depth': DOOR_DEPTH})
            dd = p['door']
            dd.update({'open': frames[-1], 'closed': frames[0], 'frames': frames})
            dd.pop('angles', None)
            dd.pop('shadow', None)
        elif pid.endswith('_shelf') and pid.startswith('cell_'):
            p.update({'y': SHELF_Y, 'depth': WALL_ITEM_DEPTH})
        elif pid.endswith('_lamp') and pid.startswith('cell_'):
            p.update({'y': p['y'] + LAMP_DY, 'depth': WALL_ITEM_DEPTH})
        elif pid.startswith('light_0'):
            p['y'] += LAMP_DY
        elif pid == 'guard_key_board':
            p['y'] = KEYBOARD_Y
            p['depth'] = WALL_ITEM_DEPTH
        elif pid == 'bookshelf_low':
            p['x'], p['y'] = BOOKSHELF
            p['depth'] = BOOKSHELF[1] + p['h']
        elif pid == 'shadow_bookshelf_low':
            p['x'], p['y'] = BOOKSHELF[0] - 10, BOOKSHELF[1] + 120
        elif pid == 'stool':
            sdx, sdy = STOOL[0] - p['x'], STOOL[1] - p['y']
            p['x'], p['y'] = STOOL
            p['depth'] = STOOL[1] + p['h']
    for p in r['props']:
        if p['id'] == 'shadow_stool':
            p['x'] += sdx
            p['y'] += sdy
    for s in r['seats']:
        if s['id'] == 'stool_1':
            mv = lambda q: [q[0] + sdx, q[1] + sdy]
            s['hip'], s['aSrc'], s['exit'] = mv(s['hip']), mv(s['aSrc']), mv(s['exit'])
            # 立つ位置は腰かけの前のマス（縦 7）
            s['a'] = [(s['hip'][0] // T) * T + 32, 7 * T + 54]
    fw, fh = Image.open(part('cell_front.png')).size
    for cid, cx in CELL_X.items():
        r['props'].append({'id': f'{cid}_front', 'img': 'props/prison/cell_front', 'x': cx, 'y': FRONT_Y, 'w': fw, 'h': fh, 'depth': FRONT_DEPTH, 'cell': cid})
    gw, gh = Image.open(part('guard_front.png')).size
    r['props'].append({'id': 'guard_front', 'img': 'props/prison/guard_front', 'x': 1922, 'y': FRONT_Y, 'w': gw, 'h': gh, 'depth': FRONT_DEPTH})
    # 食卓の右端の小物：食卓（820）と、奥の席の人の上半身（821）より手前
    cw, ch = Image.open(part('dice_cup.png')).size
    r['props'].append({'id': 'dice_cup', 'img': 'props/prison/dice_cup', 'x': DICE[0], 'y': DICE[1], 'w': cw, 'h': ch, 'depth': 822})
    r['bg'] = 'maps/b1/prison_v8'

    # ---- 歩けるマス：左上（本棚の前）と右上（詰所の右）の床 ----
    walk = {(x, y) for x0, y, x1 in r['tileWalk'] for x in range(x0, x1 + 1)}
    add = {(x, y) for x in range(1, 5) for y in (6, 7)} - {(2, 6), (3, 6), (4, 6)}
    add |= {(x, y) for x in range(38, 41) for y in range(4, 8)}
    walk |= add
    runs = []
    for y in sorted({t[1] for t in walk}):
        xs = sorted(x for x, yy in walk if yy == y)
        i = 0
        while i < len(xs):
            k = i
            while k + 1 < len(xs) and xs[k + 1] == xs[k] + 1:
                k += 1
            runs.append([xs[i], y, xs[k]])
            i = k + 1
    r['tileWalk'] = runs
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # ---- 監獄の水回り ----
    pw = os.path.join(A, 'props', 'prison_wc')
    leaf = Image.open(part('cubicle_door_leaf.png')).convert('RGBA')
    for pre, w in (('t', 354), ('s', 338)):
        for c in (1, 2):
            for st in ('closed', 'open'):
                im = Image.new('RGBA', (w, 230), (0, 0, 0, 0))
                im.paste(leaf, (w - leaf.size[0] if st == 'closed' else 0, 0))
                im.save(os.path.join(pw, f'{pre}_cubicle_{c}_door_{st}.png'), optimize=True)
    shutil.copyfile(part('cubicle_door_rail.png'), os.path.join(pw, 'cubicle_door_rail.png'))
    shutil.copyfile(part('occupied_plaque.png'), os.path.join(pw, 't_indicator_occupied.png'))
    for n in ('washstand', 'towel_shelf', 'return_basket'):
        shutil.copyfile(part(n + '.png'), os.path.join(pw, f'p_{n}.png'))
    print('外した部品', len(drop_ids), '歩けるマスを足した', sorted(add))


if __name__ == '__main__':
    main()
