"""
監獄棟を 4 房に縮めた版（v7、2026-12-01）の配置を組み立てる。

    python3 -I scripts/compose-prison-v7.py <FALSE_CROWN_prison_complete_v6> <FALSE_CROWN_prison_cells_v7> <隠し通路 v1> <出力フォルダ>
    python3 -I scripts/import-prison.py <出力フォルダ> <出力フォルダ>/hidden

監獄の担当の納品 v7 は「背景（v6 の縦 600〜1080 の帯を抜いて 2720×1280 に詰め、継ぎ目を直した物）」と
「新しい家具（看守の詰所・運動と読書の一角）」だけで、房・格子・扉・食卓などは v6 の部品をそのまま使う約束（依頼書）。
納品の placement.json の既存部品の位置は「下絵からの暫定値」なので使わず、v6 の placement.json から、ここで決めた移し方で並べ直す。
結果は v6 と同じ形の placement.json（import-prison.py がそのまま読める）。画像は元のフォルダを絶対パスで指す。

並べ直し（v6 の座標 → v7）：
- 上の房 cell_01〜04：そのまま。cell_05 の区画は看守の詰所にする（奥の壁と左右の仕切り・角の柱だけ残し、前の格子と扉・寝台は外す）
- 左右の 6 房（cell_06〜11）、左右の角石：外す
- 下の壁（出口・案内板・外周の前景・隠し通路）：縦 −480（背景で抜いた帯の高さ）
- 食卓と長椅子 2 本：縦 −170（房の前に 1 マス半の通り道を残す）
- 配膳台：食卓の右（横 +736、縦 −546）
- 会話の一角（長椅子 2 本と仕切り）：右の壁ぎわ（横 +506、縦 −323）
- 新しい家具：納品の位置のまま（腰かけは本棚の右脇へ STOOL_SHIFT。鍵掛けだけ、詰所の右の仕切りの内に入るよう左へ 46px）
"""
import copy, json, os, sys
from PIL import Image

W, H = 2720, 1280
CUT = 480  # 背景で抜いた帯の高さ（v6 の y 600〜1080）
G_KEEP = (0, 0)
G_BOTTOM = (0, -CUT)
G_TABLE = (0, -170)
G_COUNTER = (736, -546)
G_TALK = (506, -323)
KEEP_CELLS = ('cell_01', 'cell_02', 'cell_03', 'cell_04')
# cell_05 の区画（看守の詰所）に残す部品
GUARD_KEEP = ('wall_back', 'plinth_left', 'fixed_left', 'plinth_right', 'fixed_right', 'post_A', 'post_D', 'post_E', 'post_F')
KEYBOARD_X = 2134
# 腰かけ：納品の位置（405,785）は本棚から離れて床の真ん中にぽつんと見えた（2026-12-01 本人の指摘）。本棚の右脇に寄せる
STOOL_SHIFT = (-73, -85)


def moved(o, d):
    """納品の家具を、絵・影・席・当たり判定ごと d だけ動かした写し"""
    o = copy.deepcopy(o)
    mv = lambda p: [p[0] + d[0], p[1] + d[1]]
    o['position'] = mv(o['position'])
    if 'shadow_position' in o:
        o['shadow_position'] = mv(o['shadow_position'])
    o['sort_y'] = o['sort_y'] + d[1]
    o['collider'] = [mv(q) for q in o.get('collider', [])]
    for q in o.get('seats', []):
        for k in ('hip', 'approach', 'leave'):
            q[k] = mv(q[k])
    return o
# 足元がこの高さより下の人は、下の壁より手前（下の壁の前景・案内板・隠し通路はその後ろに描く）
WALL_FRONT_DEPTH = 1500 - CUT


def group_of(oid):
    """v6 の物の id → 移し方（None は外す）"""
    for c in KEEP_CELLS:
        if oid.startswith(c):
            return G_KEEP
    if oid.startswith('cell_05_'):
        rest = oid[len('cell_05_'):]
        return G_KEEP if rest in GUARD_KEEP else None
    if oid.startswith('cell_'):
        return None
    if oid.startswith(('table', 'bench_upper', 'bench_lower', 'dining_')):
        return G_TABLE
    if oid.startswith('service_counter'):
        return G_COUNTER
    if oid.startswith(('talk_bench', 'conversation_screen')):
        return G_TALK
    if oid.startswith(('exit_', 'to_', 'sign', 'hidden')):
        return G_BOTTOM
    if oid.startswith(('left_corner', 'right_corner')):
        return None
    raise SystemExit(f'移し方の決まっていない物: {oid}')


PAIR_KEYS = ('position', 'waist', 'approach', 'leave', 'standing_mount_point', 'use', 'arrival', 'hinge', 'free_floor_tip',
             'shadow_position', 'module_origin', 'inside_stand', 'outside_operating_point', 'follower_wait', 'owner_label_anchor',
             'from_foot', 'to_waist', 'start', 'end')
PAIRS_KEYS = ('collision_polygon', 'mount_path', 'walk_mount_path', 'entry_route', 'exit_route', 'opening_floor_line')
RECT_KEYS = ('rect', 'trigger_rect', 'room_rect', 'future_opening_rect', 'aperture_rect')
Y_KEYS = ('sort_y', 'seated_sort_y')


def shift(o, g):
    """位置の値（決まったキーだけ）を g だけ動かした写し"""
    dx, dy = g
    if isinstance(o, list):
        return [shift(v, g) for v in o]
    if not isinstance(o, dict):
        return o
    out = {}
    for k, v in o.items():
        if k in PAIR_KEYS and isinstance(v, list) and len(v) == 2 and all(isinstance(n, (int, float)) for n in v):
            out[k] = [v[0] + dx, v[1] + dy]
        elif k in PAIRS_KEYS:
            out[k] = [[p[0] + dx, p[1] + dy] for p in v]
        elif k in RECT_KEYS and isinstance(v, list) and len(v) == 4:
            out[k] = [v[0] + dx, v[1] + dy, v[2], v[3]]
        elif k in Y_KEYS and isinstance(v, (int, float)):
            out[k] = v + dy
        else:
            out[k] = shift(v, g)
    return out


def main():
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    v6, v7, hid, out = (os.path.abspath(a) for a in sys.argv[1:])
    j = json.load(open(os.path.join(v6, 'placement.json'), encoding='utf-8'))
    n = json.load(open(os.path.join(v7, 'placement.json'), encoding='utf-8'))
    if j.get('map_size') != [2720, 1760] or n.get('size') != [W, H]:
        sys.exit('v6（2720×1760）と v7（2720×1280）の placement.json を渡してください')
    os.makedirs(os.path.join(out, 'hidden'), exist_ok=True)
    a6 = lambda rel: os.path.join(v6, rel)
    a7 = lambda rel: os.path.join(v7, rel)

    def img_abs(o, key='image'):
        o = dict(o)
        o[key] = a6(o[key])
        return o

    r = {k: j[k] for k in ('viewport', 'coordinates', 'camera', 'character', 'portal_policy', 'rendering')}
    r['schema'] = 'FALSE_CROWN.prison_cells.v7'
    r['map_size'] = [W, H]
    r['background'] = {'image': a7(n['background']), 'position': [0, 0]}
    bf = j['background_foreground']
    r['background_foreground'] = {'image': a6(bf['image']), 'position': [0, -CUT], 'sort_y': bf['sort_y'] - CUT}

    objs = []
    for o in j['objects']:
        g = group_of(o['id'])
        if g is None:
            continue
        objs.append(shift(img_abs(o), g))

    # 新しい家具（v7 納品）。後ろ・前に分けた物は v6 と同じ名前の付け方（*_rear_image / *_foreground_image）にする
    seats_new = []
    walk_colliders = []
    by = {o['id']: o for o in n['objects']}
    def add_layered(pid, o, rear_sort, fg_sort):
        objs.append({'id': f'{pid}_rear_image', 'image': a7(o['layers']['rear']), 'position': o['position'], 'sort_y': rear_sort})
        objs.append({'id': f'{pid}_foreground_image', 'image': a7(o['layers']['foreground']), 'position': o['position'], 'sort_y': fg_sort})
    # 看守の詰所：机（人が机の向こうに立てる前後の絵）、椅子、机の上の帳簿とランプ、壁の鍵掛け。
    # 詰所の中は看守の場所なので歩けない（机が開口をふさぐ）。椅子は席にしない
    gd = by['guard_desk']
    add_layered('guard_desk', gd, 470, gd['sort_y'])
    gc = by['guard_chair']
    add_layered('guard_chair', gc, gc['sort_y'] - 1, gc['sort_y'])
    objs.append({'id': 'guard_desk_items_image', 'image': a7(by['guard_desk_items']['image']), 'position': by['guard_desk_items']['position'], 'sort_y': gd['sort_y'] + 1})
    kb = by['guard_key_board']
    objs.append({'id': 'guard_key_board_image', 'image': a7(kb['image']), 'position': [KEYBOARD_X, kb['position'][1]], 'sort_y': kb['sort_y']})
    # 運動・読書の一角：低い本棚、マット（床に敷く。人が上に乗る）、腰かけ（席）
    bs = by['bookshelf_low']
    objs.append({'id': 'bookshelf_low_image', 'image': a7(bs['image']), 'position': bs['position'], 'sort_y': bs['sort_y']})
    st = moved(by['stool'], STOOL_SHIFT)
    # 腰かけ：正面を向いて座る人は、腰かけ全体より手前（前後に分けると、前の絵＝座面の縁と脚が太ももに重なる）。
    # 納品の後ろの絵と前の絵（同じ画布）を 1 枚に重ねて使う（絵の中身は変えない）
    im = Image.open(a7(st['layers']['rear'])).convert('RGBA')
    im.alpha_composite(Image.open(a7(st['layers']['foreground'])).convert('RGBA'))
    stool_png = os.path.join(out, 'stool.png')
    im.save(stool_png)
    objs.append({'id': 'stool_image', 'image': stool_png, 'position': st['position'], 'sort_y': st['sort_y']})
    s0 = st['seats'][0]
    seats_new.append({'id': 'stool_1', 'furniture': 'stool', 'waist': s0['hip'], 'facing': 'down', 'approach': s0['approach'], 'leave': s0['leave'],
                      'standing_mount_point': s0['approach']})
    # 当たり判定（家具の接地範囲。import-prison.py が絵の不透明な横幅に切り詰める）
    def foot_rect(o, frac):
        im = Image.open(a7(o['image'] if 'image' in o else o['layers']['foreground']))
        x, y = o['position']
        w, h = im.size
        return [x, y + round(h * (1 - frac)), w, round(h * frac)]
    walk_colliders.append({'id': 'bookshelf_low_image', 'rect': foot_rect(bs, 0.35)})
    walk_colliders.append({'id': 'stool_image', 'rect': [st['position'][0] + 6, st['position'][1] + 73, 84, 26]})
    # 机の前の 1 列（房の前と同じ縦 8）は、人が机の前板に重なるので立たない（机の下の縁 552 から 20px）
    walk_colliders.append({'id': 'guard_desk_rear_image', 'rect': [gd['position'][0], 470, 316, 572 - 470]})
    r['objects'] = objs

    # 床に置く物（マット）は人の下：床の影と同じ層
    mat = by['exercise_mat']
    shadows = [{'id': 'exercise_mat', 'image': a7(mat['image']), 'position': mat['position']}]
    for s in j['ground_shadows']:
        sid = s.get('id')
        if sid is None:
            # 房の壁の接地影（全体で 1 枚）：残した 4 房と詰所の区画だけを切り出す（前の格子の影は詰所の分を消す）
            im = Image.open(a6(s['image'])).convert('RGBA')
            keep = Image.new('RGBA', im.size, (0, 0, 0, 0))
            keep.paste(im.crop((400, 0, 1910, 600)), (400, 0))
            keep.paste(im.crop((1910, 0, 2320, 540)), (1910, 0))
            p = os.path.join(out, 'structure_contact_shadow_v7.png')
            keep.crop((0, 0, W, H)).save(p)
            shadows.append({'id': 'structure', 'image': p, 'position': [0, 0]})
            continue
        g = group_of(sid)
        if g is None:
            continue
        shadows.append(shift(img_abs(s), g))
    for o in (gd, gc, bs, st):
        shadows.append({'id': o['id'], 'image': a7(o['shadow']), 'position': o['shadow_position']})
    r['ground_shadows'] = shadows
    # 灯り：残した 4 房の分だけ（詰所は机のランプ）
    r['light_overlays'] = [img_abs(L) for L in j['light_overlays'] if L['position'][1] < 200 and L['position'][0] < 1900]

    r['cells'] = [img_abs_door(c, a6) for c in j['cells'] if c['id'] in KEEP_CELLS]
    seats = []
    for s in j['seats']:
        g = group_of(s.get('cell_id') or s['id'])
        if g is not None:
            seats.append(shift(s, g))
    r['seats'] = seats + seats_new
    r['signs'] = [shift(img_abs(s), G_BOTTOM) for s in j['signs']]
    cols = []
    for c in j['static_colliders']:
        g = group_of(c['id'])
        if g is not None:
            cols.append(shift(c, g))
    r['static_colliders'] = cols + walk_colliders
    # 歩ける床：残した 4 房の中と、房の前から下の通路まで（左右の房が無くなった分、壁ぎわまで）
    r['walkable'] = dict(j['walkable'])
    r['walkable']['physical_regions'] = [c['room_rect'] for c in r['cells']] + [[92, 564, 2557, 1700 - CUT - 564]]
    nw = []
    for q in j['no_wait_regions']:
        g = group_of(q['id'])
        if g is not None:
            nw.append(shift(q, g))
    r['no_wait_regions'] = nw
    r['exits'] = []
    for e in j['exits']:
        e2 = shift(e, G_BOTTOM)
        if e2.get('foreground_grille'):
            e2['foreground_grille'] = a6(e2['foreground_grille'])
        r['exits'].append(e2)
    r['hidden_route_candidate'] = shift(j['hidden_route_candidate'], G_BOTTOM)
    r['services'] = shift(j['services'], G_COUNTER)
    r['game'] = {'wall_front_depth': WALL_FRONT_DEPTH, 'upper_split_y': 870 + G_TABLE[1], 'table_seat_prefix': 'dining_upper'}
    json.dump(r, open(os.path.join(out, 'placement.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # 隠し通路（v1、v6 の座標）：下の壁なので縦 −480
    h = json.load(open(os.path.join(hid, 'placement.json'), encoding='utf-8'))
    h2 = copy.deepcopy(h)
    for o in h2['objects']:
        o.update(shift({k: o[k] for k in ('position', 'sort_y') if k in o}, G_BOTTOM))
        if 'aperture_rect' in o:
            o['aperture_rect'] = shift({'aperture_rect': o['aperture_rect']}, G_BOTTOM)['aperture_rect']
        o['collider'] = [[p[0], p[1] - CUT] for p in o.get('collider', [])]
        o['images'] = {k: os.path.join(hid, v) for k, v in o['images'].items()}
    h2['exits'] = [shift(e, G_BOTTOM) for e in h2.get('exits', [])]
    h2['size'] = [W, H]
    json.dump(h2, open(os.path.join(out, 'hidden', 'placement.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('物', len(objs), '席', len(r['seats']), '房', len(r['cells']), '当たり判定', len(r['static_colliders']))


def img_abs_door(c, a6):
    c = copy.deepcopy(c)
    for s in c['door']['states']:
        s['image'] = a6(s['image'])
        s['shadow_image'] = a6(s['shadow_image'])
    return c


if __name__ == '__main__':
    main()
