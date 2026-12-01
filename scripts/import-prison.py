"""
監獄棟 完成素材 v6（FALSE_CROWN_prison_complete_v6、全 11 房＋共用部、2720×1760）を、部屋 prison_cells（共同牢）として取り込む。

    python3 -I scripts/import-prison.py <FALSE_CROWN_prison_complete_v6 のフォルダ> [<FALSE_CROWN_prison_cells_hidden_route_v1 のフォルダ>]

- 2 つ目のフォルダ（監獄の残りの部屋 v1 の隠し通路、2026-11-30）があれば、第零牢への隠し通路が開く絵 5 枚
  （閉・25%・50%・75%・開、256×256 の同じ画布）を、扉の部品 hidden_wall として足す（h04_open で開く。docs/prison_wc.md）。

- 絵の中身は加工しない。納品の部品は透過の余白が大きい（房の部品は 560×720、案内板などは 2720×1680 の画布）ので、
  透過の外側だけを切り詰め、切った分だけ置く位置をずらす（見た目の位置は納品と同じ。iPhone の画像メモリを抑えるため）。
  後ろの絵と前の絵、扉の 7 つの角度、扉の影の 7 つの角度は、それぞれ同じ範囲で切る（重ねた時にずれない）。
- 描き順（納品の rendering）：背景 0 → 光 0.2 → 床の影 0.3 → 扉の影 0.35 → 物と人（sort_y と足元の y）→ 案内板。
- 歩けるマス（1 マス 64px）：マスの足元の点（マスの左上から x 32、y 54）が納品の歩行範囲の中にあり、
  壁・格子・柱の当たり判定（8px ふくらませる）に触れず、家具（食卓・長椅子・配膳台・寝台・棚など、納品の *_image）の
  接地範囲が人の足（x 18〜46、y 48〜58）を 25% 以上おおわないマス（2026-11-30 本人の指示：当たり判定は物の絵ちょうどかギリギリに）。さらに、房の中と外が格子越しに隣り合うマスは、
  扉のマスを除いて片方をふさぐ（細い格子はマスをおおわないので、そのままだと格子を通り抜けられる）。
- 扉のマス：房ごとに 1 つ。扉の外側で、開口部の中を通る列。閉じている時だけふさがる。
結果は src/data/furniture.json の prison_cells と、絵の public/assets/maps/b1/prison_v6.png・public/assets/props/prison/。
"""
import json, math, os, shutil, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ROOM = 'prison_cells'
BG = 'maps/b1/prison_v6'
PROPS = 'props/prison'
T = 64
# 食卓の奥の席で、上半身を食卓の上に描く境の y（納品 render_preview.py の split）
UPPER_SPLIT_Y = 870
# 下の壁に付いた物（前景・案内板）の描き順。下の通路に立つ人（足元 1526 以上）より奥
WALL_FRONT_DEPTH = 1500
# 当たり判定をふくらませる幅（足元の点が壁・家具・柱にこれより近いマスは歩けない）
PAD = 8
FOOT = (14, 36, 50, 62)
# 人の足（家具に当たるかを見る範囲）。家具の接地範囲がこの 25% 以上をおおうマスは歩けない
FEET = (18, 48, 46, 58)
FEET_COVER = 0.25
FACING = {'down': 'S', 'up': 'N', 'right': 'E', 'left': 'W'}
# 房ごとに通る列（扉の外のマス）。開いた扉の細い姿と柱に人の絵が重ならない列を選ぶ（README の経路 x に一番近い列）
GATE_COL = {'top': None, 'left': None, 'right': None}


def foot_box(tx, ty):
    return (tx * T + FOOT[0], ty * T + FOOT[1], tx * T + FOOT[2], ty * T + FOOT[3])


def foot_pt(tx, ty):
    return (tx * T + 32, ty * T + 54)


def feet_cover(r, tx, ty):
    x0, y0, x1, y1 = tx * T + FEET[0], ty * T + FEET[1], tx * T + FEET[2], ty * T + FEET[3]
    ix = max(0, min(x1, r[0] + r[2]) - max(x0, r[0]))
    iy = max(0, min(y1, r[1] + r[3]) - max(y0, r[1]))
    return ix * iy / ((x1 - x0) * (y1 - y0))


def hit(r, b):
    x, y, w, h = r
    return x < b[2] and x + w > b[0] and y < b[3] and y + h > b[1]


def in_rect(r, p):
    return r[0] <= p[0] <= r[0] + r[2] and r[1] <= p[1] <= r[1] + r[3]


def in_poly(poly, p):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > p[1]) != (yj > p[1]) and p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def rect_poly(r):
    x, y, w, h = r
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    d = sys.argv[1]
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    global BG, UPPER_SPLIT_Y, WALL_FRONT_DEPTH, HIDDEN_DEPTH
    if j.get('schema') == 'FALSE_CROWN.prison_cells.v7' and j.get('map_size') == [2720, 1280]:
        # 4 房に縮めた版（scripts/compose-prison-v7.py が組み立てた配置。画像は絶対パス）
        BG = 'maps/b1/prison_v7'
        UPPER_SPLIT_Y = j['game']['upper_split_y']
        WALL_FRONT_DEPTH = j['game']['wall_front_depth']
        HIDDEN_DEPTH = WALL_FRONT_DEPTH + 1
    elif j.get('schema') != 'FALSE_CROWN.prison_complete.v6' or j.get('map_size') != [2720, 1760]:
        sys.exit('監獄棟 完成素材 v6 の placement.json（または compose-prison-v7.py の出力）ではありません')
    W, H = j['map_size']
    for old in ('prison_v6', 'prison_v7'):
        q = os.path.join(ROOT, 'public', 'assets', 'maps', 'b1', old + '.png')
        if 'maps/b1/' + old != BG and os.path.exists(q):
            os.remove(q)
    pdir = os.path.join(ROOT, 'public', 'assets', PROPS)
    if os.path.isdir(pdir):
        shutil.rmtree(pdir)
    os.makedirs(pdir)
    shutil.copyfile(os.path.join(d, j['background']['image']), os.path.join(ROOT, 'public', 'assets', BG + '.png'))
    done = {}

    def name_of(rel):
        parts = rel.split('/')
        return (parts[-2] + '_' + parts[-1]) if parts[-3:-2] == ['modules'] else parts[-1]

    def bbox(rel):
        im = Image.open(os.path.join(d, rel))
        b = im.getchannel('A').getbbox() if im.mode == 'RGBA' else (0, 0) + im.size
        return b or (0, 0, 1, 1), im.size

    def cut(rels, pos):
        """同じ範囲で切り詰めて写す。戻り値は（キーの一覧、x、y、w、h）"""
        boxes = [bbox(r) for r in rels]
        x0 = max(0, min(b[0][0] for b in boxes) - 1)
        y0 = max(0, min(b[0][1] for b in boxes) - 1)
        x1 = max(b[0][2] for b in boxes) + 1
        y1 = max(b[0][3] for b in boxes) + 1
        x1 = min(x1, min(b[1][0] for b in boxes))
        y1 = min(y1, min(b[1][1] for b in boxes))
        keys = []
        for r in rels:
            key = f'{name_of(r)[:-4]}@{x0}_{y0}_{x1}_{y1}'
            if key not in done:
                fn = (name_of(r)[:-4] + ('' if (x0, y0) == (0, 0) and (x1, y1) == bbox(r)[1] else f'_{x0}_{y0}') + '.png')
                Image.open(os.path.join(d, r)).crop((x0, y0, x1, y1)).save(os.path.join(pdir, fn), optimize=True)
                done[key] = f'{PROPS}/{fn[:-4]}'
            keys.append(done[key])
        return keys, pos[0] + x0, pos[1] + y0, x1 - x0, y1 - y0

    r = {'bg': BG, 'px': [W, H], 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []}

    def flat(pid, rel, pos, depth):
        (k,), x, y, w, h = cut([rel], pos)
        r['props'].append({'id': pid, 'img': k, 'x': x, 'y': y, 'w': w, 'h': h, 'depth': depth})

    for i, L in enumerate(j['light_overlays']):
        flat(f'light_{i + 1:02d}', L['image'], L['position'], 0.2)
    for i, s in enumerate(j['ground_shadows']):
        flat(f'shadow_{s.get("id", i)}', s['image'], s['position'], 0.3)
    # 物：後ろ（rear）と前（foreground）は 1 つの家具にまとめる
    objs = j['objects']
    by_id = {o['id']: o for o in objs}
    used = set()
    for o in objs:
        if o['id'] in used:
            continue
        if o['id'].endswith('_rear_image'):
            base = o['id'][:-len('_rear_image')]
            fg = by_id[base + '_foreground_image']
            if fg['position'] != o['position']:
                sys.exit(f'前後の絵の位置が違います: {base}')
            (kr, kf), x, y, w, h = cut([o['image'], fg['image']], o['position'])
            r['props'].append({'id': base, 'img': kr, 'x': x, 'y': y, 'w': w, 'h': h, 'depth': o['sort_y'], 'fg': {'img': kf, 'depth': fg['sort_y']}, 'layered': True,
                               **({'cell': o['cell_id']} if o.get('cell_id') else {})})
            used.update({o['id'], fg['id']})
            continue
        pid = o['id'][:-len('_image')] if o['id'].endswith('_image') else o['id']
        (k,), x, y, w, h = cut([o['image']], o['position'])
        p = {'id': pid, 'img': k, 'x': x, 'y': y, 'w': w, 'h': h, 'depth': o['sort_y']}
        if o.get('cell_id'):
            p['cell'] = o['cell_id']
        r['props'].append(p)
        used.add(o['id'])
    # 下の壁の前景（壁の上の縁とトイレ・シャワーの扉の枠）と、鉄格子の上の案内板は、壁に付いている物。
    # 納品は「いつも人より前」（sort_y 1730・1745）だが、下の通路に立つ人（足元 1526〜1654）は壁より手前にいるので、
    # 人の後ろに描く（扉の前に立った人の体が扉の枠に隠れない。案内板が人の足に重ならない）
    bf = j['background_foreground']
    flat('exterior_foreground', bf['image'], bf['position'], WALL_FRONT_DEPTH)
    for s in j['signs']:
        flat(f'sign_{s["id"]}', s['image'], s['position'], WALL_FRONT_DEPTH)

    # ---- 歩けるマス ----
    statics = [c['rect'] for c in j['static_colliders']]
    # 家具（納品の id が _image で終わる物）と、壁・格子・柱（それ以外）
    # 家具の当たり判定は、横を絵の不透明な範囲に合わせて切り詰める（納品の判定が絵より少し広い物がある。長椅子の右端など）
    def clip_x(c):
        pid = c['id'][:-len('_image')]
        pid = pid[:-len('_rear')] if pid.endswith('_rear') else pid
        prop = next((q for q in r['props'] if q['id'] == pid), None)
        x, y, w, h = c['rect']
        if not prop:
            return c['rect']
        xs = []
        for key in [prop['img']] + ([prop['fg']['img']] if prop.get('fg') else []):
            a = Image.open(os.path.join(ROOT, 'public', 'assets', key + '.png')).getchannel('A').point(lambda v: 255 if v >= 160 else 0).getbbox()
            if a:
                xs += [prop['x'] + a[0], prop['x'] + a[2]]
        if not xs:
            return c['rect']
        x0, x1 = max(x, min(xs)), min(x + w, max(xs))
        return [x0, y, x1 - x0, h] if x1 > x0 else c['rect']
    furn_rects = [clip_x(c) for c in j['static_colliders'] if c['id'].endswith('_image')]
    wall_rects = [c['rect'] for c in j['static_colliders'] if not c['id'].endswith('_image')]
    phys = j['walkable']['physical_regions']
    cols, rows = (W + T - 1) // T, (H + T - 1) // T
    cells = j['cells']

    def cell_poly(c):
        rx, ry, rw, rh = c['room_rect']
        if c['side'] == 'top':
            return rect_poly(c['room_rect'])
        if c['side'] == 'left':  # 前庭（右下）を除いた L 字
            return [[rx, ry], [rx + rw, ry], [rx + rw, 800 + (ry - 625)], [320, 800 + (ry - 625)], [320, ry + rh], [rx, ry + rh]]
        return [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [2404, ry + rh], [2404, 800 + (ry - 625)], [rx, 800 + (ry - 625)]]

    def court_rect(c):
        if c['side'] == 'top':
            return None
        rx, ry, rw, rh = c['room_rect']
        y = 800 + (ry - 625)
        return [320, y, 180, 85] if c['side'] == 'left' else [2224, y, 180, 85]

    polys = {c['id']: cell_poly(c) for c in cells}
    grille_box = {}
    for e in j['exits']:
        if e.get('foreground_grille'):
            o = next(o for o in objs if o['image'] == e['foreground_grille'])
            (bx0, by0, bx1, by1), _ = bbox(o['image'])
            grille_box[e['id']] = (o['position'][0] + bx0, o['position'][1] + by0, o['position'][0] + bx1, o['position'][1] + by1)
    courts = {c['id']: court_rect(c) for c in cells}
    region = {}
    for ty in range(rows):
        for tx in range(cols):
            p = foot_pt(tx, ty)
            if not any(in_rect(q, p) for q in phys):
                continue
            # 当たり判定（少しふくらませる）が足元の点を含むマスは歩けない。細い格子の通り抜けは、下の「隣り合い」で防ぐ
            if any(in_rect([q[0] - PAD, q[1] - PAD, q[2] + 2 * PAD, q[3] + 2 * PAD], p) for q in wall_rects):
                continue
            if any(feet_cover(q, tx, ty) >= FEET_COVER for q in furn_rects):
                continue
            # 下の出口の鉄格子の絵の前（縦 24・25）：足元が鉄格子の絵の中になるマスは歩かない（人が鉄格子に隠れる。出口へはその上のマスから下へ進む）
            if any(e['foreground_grille'] and grille_box[e['id']][0] <= p[0] <= grille_box[e['id']][2] and p[1] >= grille_box[e['id']][1] for e in j['exits'] if e.get('foreground_grille')):
                continue
            reg = 'hall'
            for c in cells:
                if in_poly(polys[c['id']], p):
                    reg = c['id']
                elif courts[c['id']] and in_rect(courts[c['id']], p):
                    reg = 'court:' + c['id']
            region[(tx, ty)] = reg
    # 扉のマス：房の中のマスと縦に隣り合う、扉の外のマス。開口部の中で、README の経路 x に一番近い列
    gates = {}
    for c in cells:
        (ox0, oy), (ox1, _) = c['opening_floor_line']
        route_x = c['entry_route'][1][0]
        cand = []
        for (tx, ty), reg in region.items():
            if reg == c['id'] or not (ox0 + 16 <= tx * T + 32 <= ox1 - 16):
                continue
            if ty * T + 54 > oy and region.get((tx, ty - 1)) == c['id']:
                cand.append((abs(tx * T + 32 - route_x), tx, ty))
        if not cand:
            sys.exit(f'扉のマスが見つかりません: {c["id"]}')
        _, gx, gy = min(cand)
        gates[c['id']] = (gx, gy)
    gate_set = {v: k for k, v in gates.items()}
    # 格子越しの隣り合い：房（c）とその外（廊下、ほかの房、前庭）が隣り合うのは扉のマスだけ。前庭は廊下と房の扉にだけつながる
    important = set(gates.values())
    def snap(p):
        """足元 p に一番近い歩けるマス（足元どうしの距離。同じ房の中・同じ廊下の中だけ）"""
        t = (int(p[0] // T), int(p[1] // T))
        want = region.get(t)
        if want is None:
            for c in cells:
                if in_poly(polys[c['id']], p):
                    want = c['id']
            want = want or 'hall'
        best = min((q for q in region if region[q] == want), key=lambda q: (foot_pt(*q)[0] - p[0]) ** 2 + (foot_pt(*q)[1] - p[1]) ** 2)
        return best
    seat_tile = {s['id']: snap(s['standing_mount_point']) for s in j['seats']}
    important.update(seat_tile.values())
    for c in cells:
        important.add((int(c['inside_stand'][0] // T), int(c['inside_stand'][1] // T)))
    # 前庭のうち廊下に面するマス（扉のマスから廊下へ出る道）もふさがない
    for t, reg in list(region.items()):
        if reg.startswith('court:') and any(region.get((t[0] + dx, t[1] + dy)) == 'hall' for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            important.add(t)
    blocked_fix = []

    def wall_dist(t):
        """マスの足元の点から、一番近い当たり判定（壁・格子・柱・家具）までの距離"""
        px, py = foot_pt(*t)
        return min(math.hypot(max(q[0] - px, 0, px - q[0] - q[2]), max(q[1] - py, 0, py - q[1] - q[3])) for q in statics)

    def ok_pair(a, b):
        ra, rb = region[a], region[b]
        if ra == rb:
            return True
        pair = {ra, rb}
        for cid, g in gates.items():
            if g in (a, b) and cid in pair:
                return True
        if 'hall' in pair and any(x.startswith('court:') for x in pair):
            return True
        return False

    changed = True
    while changed:
        changed = False
        for (tx, ty) in sorted(region):
            if (tx, ty) not in region:
                continue
            for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
                n = (tx + dx, ty + dy)
                if n not in region or ok_pair((tx, ty), n):
                    continue
                a = (tx, ty)
                # 格子・壁に近い方のマスをふさぐ。大事なマス（扉・席の前・房の立つ位置・前庭の出口）はふさがない
                order = sorted([a, n], key=lambda q: (q in important, wall_dist(q)))
                victim = order[0]
                if victim in important:
                    sys.exit(f'大事なマス同士が格子越しに隣り合っています: {a} {n}')
                del region[victim]
                blocked_fix.append(victim)
                changed = True
                break
    # 出入口のどこからも行けないマス（孤立した 1 マス）は外す
    hall_exit = next(e for e in j['exits'] if e['id'] == 'to_hall')
    start = min(region, key=lambda q: (foot_pt(*q)[0] - hall_exit['approach'][0]) ** 2 + (foot_pt(*q)[1] - hall_exit['approach'][1]) ** 2)  # ゲームホールの出口の前
    seen = {start}
    q = [start]
    while q:
        a = q.pop()
        for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
            n = (a[0] + dx, a[1] + dy)
            if n in region and n not in seen:
                seen.add(n)
                q.append(n)
    lone = [t for t in region if t not in seen]
    if os.environ.get('DUMP'):
        for ty in range(rows):
            line = ''
            for tx in range(cols):
                rg = region.get((tx, ty))
                line += '#' if rg is None else ('G' if (tx, ty) in gate_set else 'c' if rg.startswith('court') else '.' if rg == 'hall' else chr(ord('a') + int(rg[5:]) - 1))
            print(f'{ty:2d} {line}')
    for t in lone:
        del region[t]
    runs = []
    for ty in range(rows):
        xs = sorted(tx for (tx, y) in region if y == ty)
        i = 0
        while i < len(xs):
            k = i
            while k + 1 < len(xs) and xs[k + 1] == xs[k] + 1:
                k += 1
            runs.append([xs[i], ty, xs[k]])
            i = k + 1
    r['tileWalk'] = runs

    # ---- 房 ----
    for c in cells:
        cid = c['id']
        st = c['door']['states']
        imgs = [s['image'] for s in st]
        shs = [s['shadow_image'] for s in st]
        keys, x, y, w, h = cut(imgs, st[0]['position'])
        skeys, sx, sy, sw, shh = cut(shs, st[0]['shadow_position'])
        gx, gy = gates[cid]
        r['props'].append({'id': f'{cid}_gate', 'img': keys[-1], 'x': x, 'y': y, 'w': w, 'h': h, 'depth': c['door']['sort_y'], 'cell': cid,
                           'door': {'cell': cid, 'open': keys[-1], 'closed': keys[0], 'initial': 'open',
                                    'closedPoly': [[round(px, 1), round(py, 1)] for px, py in st[0]['collision_polygon']],
                                    'frames': keys, 'angles': [s['angle'] for s in st], 'tiles': [[gx, gy]],
                                    'shadow': {'frames': skeys, 'x': sx, 'y': sy, 'w': sw, 'h': shh, 'depth': 0.35}}})
        seat = next(s for s in j['seats'] if s['id'] == c['seat_id'])
        out = c['outside_operating_point']
        r['cells'].append({'id': cid, 'row': 'upper' if c['side'] == 'top' else 'lower', 'side': c['side'], 'door': f'{cid}_gate', 'enabled': True,
                           'inside': c['inside_stand'], 'outside': [gx * T + 32, gy * T + 54] if c['side'] == 'top' else out,
                           'floor': polys[cid], 'label': c['owner_label_anchor'], 'followerWait': c['follower_wait']})
        bt = seat_tile[seat['id']]
        r['anchors'].append({'id': f'{cid}_bed', 'kind': 'lie', 'x': seat['waist'][0], 'y': seat['waist'][1], 'ax': bt[0] * T + 32, 'ay': bt[1] * T + 54, 'cell': cid})

    # ---- 席 ----
    for s in j['seats']:
        m = s['standing_mount_point']
        t = seat_tile[s['id']]
        if t not in region:
            sys.exit(f"席の立つ位置のマスが歩けません: {s['id']} {t} 格子でふさいだ={t in blocked_fix} 孤立={t in lone}")
        e = {'id': s['id'], 'prop': s['furniture'], 'hip': s['waist'], 'facing': FACING[s['facing']], 'a': [t[0] * T + 32, t[1] * T + 54], 'aSrc': m,
             'exit': s['leave']}
        if s.get('cell_id'):
            e['cell'] = s['cell_id']
        if s['id'].startswith('dining_upper'):
            # 食卓の奥の席：y 870 より上（上半身）は食卓の後に重ねる（納品 render_preview.py と同じ。脚は食卓に隠れる）
            e['over'] = {'y': UPPER_SPLIT_Y, 'depth': by_id['table_image']['sort_y'] + 1}
        r['seats'].append(e)
    names = {p['id'] for p in r['props']}
    for s in r['seats']:
        if s['prop'] not in names:
            sys.exit(f'席の家具がありません: {s["id"]} → {s["prop"]}')
    for x in j['exits']:
        r['exits'].append({'id': x['id'], 'poly': rect_poly(x['trigger_rect']), 'a': x['approach'], 'destination': x['destination']})
    r['seatedOffPath'] = True
    r['noWait'] = [{'id': q['id'], 'poly': rect_poly(q['rect'])} for q in j['no_wait_regions']]
    r['hiddenRoute'] = j['hidden_route_candidate']
    if len(sys.argv) == 3:
        add_hidden_wall(sys.argv[2], r, pdir)
    r['services'] = j['services']

    path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    data = json.load(open(path, encoding='utf-8'))
    data['rooms'][ROOM] = r
    data['rooms'] = dict(sorted(data['rooms'].items()))
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for fn in ('furniture_mask.json', 'furniture_freed.json'):
        p = os.path.join(ROOT, 'src', 'data', fn)
        t = json.load(open(p, encoding='utf-8'))
        if t.get('rooms', {}).pop(ROOM, None) is not None:
            json.dump(t, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'絵 {len(done)} 点、家具 {len(r["props"])}、席 {len(r["seats"])}、房 {len(r["cells"])}、歩けるマス {len(region)}')
    print('扉のマス', {k: list(v) for k, v in gates.items()})
    print('格子越しの隣り合いでふさいだマス', sorted(blocked_fix))
    print('出入口から行けないので外したマス', sorted(lone))


# 隠し通路の絵の描き順：下の壁の前景（WALL_FRONT_DEPTH）より上、下の通路の人（足元 1526 以上）より下。
# 絵の開口の外は v6 の背景＋外周前景と同じ画素なので、閉じた絵を重ねても見た目は変わらない
HIDDEN_DEPTH = WALL_FRONT_DEPTH + 1


def add_hidden_wall(d, r, pdir):
    h = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    o = next(x for x in h['objects'] if x['id'] == 'hidden_wall')
    x, y = o['position']
    w, hh = o['canvas']
    frames = []
    for st in ('closed', 'open_25', 'open_50', 'open_75', 'open'):
        src = os.path.join(d, o['images'][st])
        if Image.open(src).size != (w, hh):
            sys.exit(f'隠し通路の絵の大きさが違います: {st}')
        shutil.copyfile(src, os.path.join(pdir, f'hidden_wall_{st}.png'))
        frames.append(f'{PROPS}/hidden_wall_{st}')
    # 当たり判定は変えない（扉のマスの通行は maps.ts の secret の lock h04_open が決める）。closedPoly は空
    r['props'].append({'id': 'hidden_wall', 'img': frames[0], 'x': x, 'y': y, 'w': w, 'h': hh, 'depth': HIDDEN_DEPTH,
                       'door': {'open': frames[-1], 'closed': frames[0], 'initial': 'closed', 'closedPoly': [], 'frames': frames, 'flag': 'h04_open'}})
    r['hiddenRoute'] = {**r['hiddenRoute'], 'aperture': o['aperture_rect'], 'approach': h['exits'][0]['approach'], 'enabled': True, 'interior_not_produced': False}


if __name__ == '__main__':
    main()
