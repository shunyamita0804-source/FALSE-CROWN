#!/usr/bin/env python3
"""リビング（dining）を左右に 512px 詰める（2026-12-03 本人「両側で 8 マス縮める」）。4096 → 3584。

建物②の納品（FALSE_CROWN_living_v8_縮小）は、奥の壁の冷蔵庫のくぼみが消えてスクリーンに冷蔵庫が重なる・
外した額の跡が見える・手前の壁の柱が 2 本くっついて切れ目が出る・書斎の戸口が食卓の椅子の真下に来る、
の崩れがあったので、背景はこの道具が元の絵（v2 の 4096 幅）から縦の帯を抜いて作る。
帯は、つなぎ目の前後が元の絵でよく似ている所を選び（scripts の外で列の差を測った）、前後 8px をぼかしてつなぐ。

高さで 3 段に分けて、段ごとに抜く所を変える（家具は絵の外の部品なので、段の中の模様だけが続けばよい）:
- 奥の壁（y 0〜383）: 食堂の壁の「表示板」の区画 1028〜1284（板と額の跡ごと抜く）、右奥の額の区画 3680〜3936
- 床（y 384〜942）: 食卓の下の枠の中 1028〜1284、絨毯の中 3248〜3376、絨毯の右 3768〜3896
- 手前の壁（y 943〜）: 書斎と玄関側の間の壁 1464〜1720、玄関側と遊戯室の間の壁 2552〜2808
  （談話室・書斎の戸口は今の位置のまま、玄関側は 256、遊戯室は 512 左へ）
床と手前の壁の境（y 911〜942）は上下にぼかす。

元の絵は git の e462ed3（v0.100.0）から読む。手前の壁の前景（props/living/front_wall_foreground、y 943 から）と
夜の重ね絵（maps/3f/living_night_shade・glow）も同じに詰める。

家具・席・当たり判定・出入口（src/data/furniture.json の dining）も、同じ元（e462ed3）から新しい位置へ置き直す（layout()）。
飲み物の台・返却台は建物②の v8 納品の細い版（280px）を、さらに 232px に横だけ縮めて使う
（食堂の奥の壁は 1584 で終わり、配膳台 430 の右に 464px しか残らないため）。

使い方: python3 -I scripts/shrink-living.py [v8 納品の assets/parts フォルダ（台の絵を作り直す時だけ）]
"""
import copy, io, json, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
A = ROOT / 'public/assets'
SRC = 'e462ed3'
W0, W1 = 4096, 3584
K = 8  # つなぎ目のぼかし（片側）

WALL = [(1028, 256), (3680, 256)]
FLOOR = [(1028, 256), (3248, 128), (3768, 128)]
FRONT = [(1464, 256), (2552, 256)]
WALL_END, FRONT_TOP = 384, 943
BLEND = (911, 943)  # 床と手前の壁の境のぼかし


def old(path: str) -> np.ndarray:
    raw = subprocess.run(['git', 'show', f'{SRC}:{path}'], cwd=ROOT, capture_output=True, check=True).stdout
    return np.asarray(Image.open(io.BytesIO(raw)).convert('RGBA')).astype(np.float32)


def cut(img: np.ndarray, cuts) -> np.ndarray:
    """縦の帯を抜く。つなぎ目は前後 K px を、抜いた帯の左右の画素の間でぼかす"""
    parts, x = [], 0
    t = np.linspace(0, 1, 2 * K + 2)[1:-1][None, :, None]
    for s, w in cuts:
        parts.append(img[:, x:s - K])
        parts.append(img[:, s - K:s + K] * (1 - t) + img[:, s + w - K:s + w + K] * t)
        x = s + w + K
    parts.append(img[:, x:])
    r = np.concatenate(parts, axis=1)
    assert r.shape[1] == img.shape[1] - sum(w for _, w in cuts), r.shape
    return r


def shrink(img: np.ndarray, y0: int = 0) -> np.ndarray:
    """img は元の絵の y0 から下。3 段を別々に詰めて重ねる"""
    h = img.shape[0]
    rows = np.arange(y0, y0 + h)
    wall, floor, front = cut(img, WALL), cut(img, FLOOR), cut(img, FRONT)
    # 右奥の細くなった壁の区画（新しい x 3384〜3478）：元の区画の右の縁は斜めに描かれていて、細くすると目立つ。
    # 左の縁を含む左半分（元の 3640〜3687）を左右に反転して右半分にする
    half = img[:, 3640:3687]
    wall[:, 3384:3478] = np.concatenate([half, half[:, ::-1]], axis=1)
    out = np.where((rows < WALL_END)[:, None, None], wall, floor)
    # 床 → 手前の壁：BLEND の間でなだらかに切り替える
    a = np.clip((rows - BLEND[0]) / (BLEND[1] - BLEND[0]), 0, 1)[:, None, None]
    return out * (1 - a) + front * a


def save(arr: np.ndarray, path: Path, **kw) -> None:
    Image.fromarray(np.clip(arr + 0.5, 0, 255).astype(np.uint8)).save(path, **kw)


def old_text(path: str) -> str:
    return subprocess.run(['git', 'show', f'{SRC}:{path}'], cwd=ROOT, capture_output=True, check=True).stdout.decode()


def shift_wall(x):
    """奥の壁の物の x（元 → 新）"""
    return x if x < 1028 else x - 256 if x < 3680 else x - 512


def shift_front(x):
    """手前の壁・戸口の x（元 → 新）"""
    return x if x < 1464 else x - 256 if x < 2552 else x - 512


def mv(poly, dx):
    return [[round(x + dx, 1), y] for x, y in poly]


# 食卓（8 人掛け＝長辺 4 席ずつ、両端に椅子なし、天板に何も置かない。700px）。床の枠（430〜1245）の真ん中に置く。
# 椅子は 140px おき、並びの中心は食卓の中心（2026-12-05 本人「椅子が全体に少し左に寄ってる」→ 納品 v2 の 25px 左寄りをやめた）
TABLE_X = 488
CHAIR_X = [578, 718, 858, 998]
# 手前の列の立つ位置：談話室の戸口の前（x 535〜775）と書斎の戸口の前（1145〜1370）に入れない。1 番目は談話室の戸口の左
SOUTH_A = [480, 800, 864, 992]
# 団らん側：ソファ 2 台（間 150）は絨毯（足元の高さで 1460〜3267）の真ん中あたり。元の位置からちょうど 256 左（マス目との
# ずれ方が同じなので、ソファの間の通れるマスも 2 マスのまま）。ローテーブルはソファの組の中心に寄せて 50px ずつ内へ
# （右のローテーブルと読書の一角の間を空けるため）。読書の一角は右の壁のトイレの戸口の前（3368〜）に入れない
SOFA_X = [1734, 2464]
COFFEE_X = [1899, 2529]
READING = {'reading_chair_left': 2938, 'reading_side_table_01': 3093, 'reading_music_sheet_01': 3138, 'reading_chair_right': 3190}
PLANT_X = 3402


def layout() -> None:
    src = json.loads(old_text('src/data/furniture.json'))['rooms']['dining']
    r = copy.deepcopy(src)
    props = {p['id']: p for p in r['props']}
    cols = {c['id']: c for c in r['colliders']}
    seats = {q['id']: q for q in r['seats']}

    def move(pid, x):
        p = props[pid]
        dx = x - p['x']
        p['x'] = x
        for cid, c in cols.items():
            if cid == pid or cid.startswith(pid + '_'):
                c['poly'] = mv(c['poly'], dx)
        for q in r['seats']:
            if q['prop'] == pid:
                q['hip'][0] += dx
                q['a'][0] += dx
                q['exit'][0] += dx
        return dx

    gone = ['dining_north_3', 'dining_south_3', 'dining_west', 'dining_east', 'painting_back_02', 'display_cabinet_01']
    # 食卓：12 人掛けの当たり判定（天板と脚）を 700px に詰める（脚は両端に寄せたまま）
    t = props['dining_table_01']
    t.update({'x': TABLE_X, 'w': 700, 'img': 'props/lifeprops/dining_table8_bare', 'meal': {}})
    cols['dining_table_01']['poly'] = [[TABLE_X + 15, 602], [TABLE_X + 685, 602], [TABLE_X + 685, 757], [TABLE_X + 15, 757]]
    cols['dining_table_01_1']['poly'] = [[TABLE_X + 15, 757], [TABLE_X + 50, 757], [TABLE_X + 50, 815], [TABLE_X + 15, 815]]
    cols['dining_table_01_2']['poly'] = [[TABLE_X + 650, 757], [TABLE_X + 685, 757], [TABLE_X + 685, 815], [TABLE_X + 650, 815]]
    for side in ('north', 'south'):
        for k, x in zip((1, 2, 4, 5), CHAIR_X):
            move(f'dining_{side}_{k}', x)
    for k, ax in zip((1, 2, 4, 5), SOUTH_A):
        q = seats[f'dining_S{k}']
        q['a'] = [ax, 918]
        q['exit'] = [ax, 918]
    # 奥の壁の物
    move('serving_counter', 690)
    for pid, x, img in (('drink_counter', 1120, 'drink_counter_with_items'), ('return_counter', 1352, 'return_counter_with_items')):
        props[pid].update({'x': x, 'w': 232, 'img': f'props/living/{img}'})
    move('living_fridge', shift_wall(1905))
    for pid in ('door_toilet', 'door_shower'):
        move(pid, props[pid]['x'] - 512)
    # 団らん側
    for pid, x in zip(('sofa_1', 'sofa_2'), SOFA_X):
        move(pid, x)
    # 背を向けて座るソファの腰は 752 → 736（2026-12-05 本人「ソファでちょん切れている」：頭の上しか見えなかった。頭と肩が背もたれの上に出る高さ）
    for q in r['seats']:
        if q['prop'] in ('sofa_1', 'sofa_2'):
            q['hip'][1] = 736
    for pid, x in zip(('coffee_table_1', 'coffee_table_2'), COFFEE_X):
        move(pid, x)
    for pid, x in READING.items():
        move(pid, x)
    move('plant_large_01', PLANT_X)
    r['props'] = [p for p in r['props'] if p['id'] not in gone]
    r['colliders'] = [c for c in r['colliders'] if not any(c['id'] == g or c['id'].startswith(g + '_') for g in gone)]
    r['seats'] = [q for q in r['seats'] if q['prop'] not in gone]
    # 出入口（手前の 4 つは手前の壁と同じに、右の壁の 2 つは 512 左へ）
    for e in r['exits']:
        if e['id'] in ('entrance', 'games_room'):
            dx = shift_front(e['poly'][0][0]) - e['poly'][0][0]
        elif e['id'] in ('toilet', 'shower'):
            dx = -512
        else:
            continue
        e['poly'], e['apron'] = mv(e['poly'], dx), mv(e['apron'], dx)
        e['a'][0] += dx
    walk = []
    for pg in r['walkable']:
        x0, x1 = pg[0][0], pg[1][0]
        if x1 >= 4000:  # 床全体と右の壁の戸口
            walk.append([[x0 if x0 < 3900 else x0 - 512, y] if i in (0, 3) else [x1 - 512, y] for i, (x, y) in enumerate(pg)])
        elif x0 >= 1464:  # 玄関側・遊戯室の戸口
            walk.append(mv(pg, shift_front(x0) - x0))
        else:
            walk.append(pg)
    r['walkable'] = walk
    r['fixed'] = [{'id': 'fixed_buffet_and_back_wall', 'poly': [[560, 0], [1574, 0], [1574, 410], [560, 410]]},
                  {'id': 'screen_wall', 'poly': [[1574, 0], [3144, 0], [3144, 392], [1574, 392]]}]
    r['board'] = {**r['board'], 'x': r['board']['x'] - 256}
    r['noWait'] = [
        {'id': 'sofa_center', 'poly': [[2314, 585], [2454, 585], [2454, 915], [2314, 915]]},
        {'id': 'sofa_back', 'poly': [[1560, 835], [3150, 835], [3150, 960], [1560, 960]]},
        {'id': 'lounge_right', 'poly': [[3363, 430], [3478, 430], [3478, 905], [3363, 905]]},
        {'id': 'center_between_zones', 'poly': [[1408, 430], [1536, 430], [1536, 920], [1408, 920]]},
    ]
    # 配膳の待ち列：食卓の右（返却台の前）。食卓が枠の真ん中に来て、左の端は北の椅子にかかるため
    r['queues'] = [{**r['queues'][0], 'poly': [[1216, 450], [1344, 450], [1344, 620], [1216, 620]], 'points': [[1248, 470], [1248, 535], [1248, 600]]}]
    path = ROOT / 'src/data/furniture.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    data['rooms']['dining'] = r
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')


def counters(parts: Path) -> None:
    for n in ('drink_counter_with_items', 'drink_counter_empty', 'return_counter_with_items', 'return_counter_empty'):
        im = Image.open(parts / f'{n}.png').convert('RGBA')
        im.resize((232, im.height), Image.LANCZOS).save(A / f'props/living/{n}.png', optimize=True)


def main() -> None:
    if len(sys.argv) > 1:
        counters(Path(sys.argv[1]))
    layout()
    bg = shrink(old('public/assets/maps/3f/living.png'))
    save(bg[..., :3], A / 'maps/3f/living.png', optimize=True)
    fg = old('public/assets/props/living/front_wall_foreground.png')
    save(cut(fg, FRONT), A / 'props/living/front_wall_foreground.png', optimize=True)
    for n in ('living_night_shade', 'living_night_glow'):
        save(shrink(old(f'public/assets/maps/3f/{n}.webp')), A / f'maps/3f/{n}.webp', quality=90)
    print('ok', bg.shape)


if __name__ == '__main__':
    main()
