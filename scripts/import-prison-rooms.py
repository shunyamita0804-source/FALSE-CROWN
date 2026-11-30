"""
監獄の残りの部屋 v1（2026-11-30、「監獄」担当）のうち、監獄マッチ会場（1536×1152）と第零牢（1152×896）を取り込む。

    python3 -I scripts/import-prison-rooms.py <FALSE_CROWN_prison_arena_v1 のフォルダ> <FALSE_CROWN_cell_zero_v1 のフォルダ>
    python3 -I scripts/import-prison-rooms.py --wc-doors   （水回りの前室の入口の扉。下の wc_vestibule）

- 絵は加工しない（納品の部品は物の大きさに切ってある）。背景は public/assets/maps/b1/、部品は public/assets/props/prison_arena/・cell_zero/。
- 描き順：背景 0 → 光（加算）0.2 → 床の影 0.3 → 扉の影 0.35 → 物と人（納品の sort_y と足元の y）。
  後ろの絵と前の絵に分かれた物（ベンチ・寝台）は rear_sort_y と foreground_sort_y。
- 歩けるマス（1 マス 64px）：マスの足元（マスの左上から x 32・y 54）が納品の歩行範囲の中にあり、
  壁と扉の当たり判定（納品の static_colliders のうち家具以外と、開いたままにする競技区画の扉の開いた姿）を 8px ふくらませた範囲に入らず、
  家具（卓・ベンチ・寝台・棚）の当たり判定が人の足（x 18〜46、y 48〜58）を 25% 以上おおわないマス
  （2026-11-30 本人の指示：当たり判定は物の絵ちょうどかギリギリに）。
  出口の扉の閉じた当たり判定は使わない（出口の扉は人が通る時だけ開いた絵にする。door.pass）。
- 競技区画の扉（contest_gate）は開けたままにする（区画の中の卓とベンチへ行く道。閉じるのは今のゲームに無い）。
結果は src/data/furniture.json の prison_arena と cell_zero（どちらも上書き）。部屋の大きさ・扉・調べる物は src/world/maps.ts。
"""
import json, os, shutil, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
T = 64
PAD = 8
# 人の足（家具に当たるかを見る範囲）。家具の当たり判定がこの 25% 以上をおおうマスは歩けない
FEET = (18, 48, 46, 58)
FEET_COVER = 0.25
FURNITURE = ('table', 'bench_', 'bed', 'shelf')
FACING = {'south': 'S', 'north': 'N', 'east': 'E', 'west': 'W'}
# 部屋ごとの決めごと：出口の扉が通す maps.ts の扉 id、開けたままにする扉、出口のマス（maps.ts の D と同じ）
ROOMS = {
    'prison_arena': {'bg': 'maps/b1/prison_arena_v1', 'props': 'props/prison_arena', 'pass': {'exit_gate': 'to_hall'}, 'always_open': {'contest_gate'},
                     'door_tiles': [(11, 16), (12, 16)]},
    'cell_zero': {'bg': 'maps/b1/cell_zero_v1', 'props': 'props/cell_zero', 'pass': {'exit_gate': 'from_cells'}, 'always_open': set(),
                  'door_tiles': [(8, 12), (9, 12)]},
}


def bbox(poly):
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    return min(xs), min(ys), max(xs), max(ys)


def size_of(path):
    return Image.open(path).size


def build(d, room_id):
    cfg = ROOMS[room_id]
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    if j.get('room_id') != room_id:
        sys.exit(f'{room_id} の placement.json ではありません: {d}')
    W, H = j['size']
    pdir = os.path.join(ROOT, 'public', 'assets', cfg['props'])
    if os.path.isdir(pdir):
        shutil.rmtree(pdir)
    os.makedirs(pdir)
    shutil.copyfile(os.path.join(d, j['background']), os.path.join(ROOT, 'public', 'assets', cfg['bg'] + '.png'))

    def copy(rel):
        name = os.path.basename(rel)[:-4]
        src = os.path.join(d, rel)
        shutil.copyfile(src, os.path.join(pdir, name + '.png'))
        return f"{cfg['props']}/{name}", size_of(src)

    r = {'bg': cfg['bg'], 'px': [W, H], 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': j['walkable']}

    def flat(pid, rel, pos, depth, **extra):
        k, (w, h) = copy(rel)
        r['props'].append({'id': pid, 'img': k, 'x': pos[0], 'y': pos[1], 'w': w, 'h': h, 'depth': depth, **extra})

    for g in j['glow']:
        flat(f"glow_{g['bound_to']}", g['image'], g['position'], 0.2, **({'blend': 'add'} if g.get('blend') == 'add' else {}))
    for o in j['objects']:
        sh = o.get('shadow')
        if sh:
            flat(f"{o['id']}_shadow", sh['image'], sh['position'], 0.3)
    hard = [bbox(c['polygon']) for c in j['static_colliders'] if not c['id'].startswith(FURNITURE)]
    furn = [bbox(c['polygon']) for c in j['static_colliders'] if c['id'].startswith(FURNITURE)]

    def feet_cover(b, tx, ty):
        x0, y0, x1, y1 = tx * T + FEET[0], ty * T + FEET[1], tx * T + FEET[2], ty * T + FEET[3]
        ix = max(0, min(x1, b[2]) - max(x0, b[0]))
        iy = max(0, min(y1, b[3]) - max(y0, b[1]))
        return ix * iy / ((x1 - x0) * (y1 - y0))
    for o in j['objects']:
        im = o['images']
        if o['kind'] == 'door':
            (kc, (w, h)), (ko, _) = copy(im['closed']), copy(im['open'])
            sc, ss = copy(o['shadow_images']['closed']), copy(o['shadow_images']['open'])
            if o['id'] in cfg['always_open']:
                # 開けたままの扉：開いた絵と開いた影だけ。開いた扉の細い姿は当たり判定にする
                r['props'].append({'id': o['id'], 'img': ko, 'x': o['position'][0], 'y': o['position'][1], 'w': w, 'h': h, 'depth': o['sort_y']})
                r['props'].append({'id': f"{o['id']}_shadow", 'img': ss[0], 'x': o['shadow_position'][0], 'y': o['shadow_position'][1], 'w': ss[1][0], 'h': ss[1][1], 'depth': 0.35})
                hard.append(bbox(o['collider_when_open']))
                continue
            r['props'].append({'id': o['id'], 'img': kc, 'x': o['position'][0], 'y': o['position'][1], 'w': w, 'h': h, 'depth': o['sort_y'],
                               'door': {'open': ko, 'closed': kc, 'initial': 'closed', 'closedPoly': [], 'pass': cfg['pass'][o['id']], 'frames': [kc, ko],
                                        'shadow': {'frames': [sc[0], ss[0]], 'x': o['shadow_position'][0], 'y': o['shadow_position'][1], 'w': sc[1][0], 'h': sc[1][1], 'depth': 0.35}}})
            if sc[1] != ss[1]:
                sys.exit(f"扉の影の大きさが開閉で違います: {o['id']}")
            continue
        if o['kind'] == 'seat':
            (kr, (w, h)), (kf, _) = copy(im['rear']), copy(im['foreground'])
            r['props'].append({'id': o['id'], 'img': kr, 'x': o['position'][0], 'y': o['position'][1], 'w': w, 'h': h, 'depth': o['rear_sort_y'],
                               'fg': {'img': kf, 'depth': o['foreground_sort_y']}, 'layered': True})
            continue
        rel = im.get('present') or im.get('on')
        flat(o['id'], rel, o['position'], o['sort_y'])

    # ---- 歩けるマス ----
    if len(j['walkable']) != 1:
        sys.exit('歩行範囲が 1 つではありません')
    wx0, wy0, wx1, wy1 = bbox(j['walkable'][0])
    cols, rows = W // T, H // T
    ok = set()
    for ty in range(rows):
        for tx in range(cols):
            px, py = tx * T + 32, ty * T + 54
            if not (wx0 <= px <= wx1 and wy0 <= py <= wy1):
                continue
            if any(b[0] - PAD <= px <= b[2] + PAD and b[1] - PAD <= py <= b[3] + PAD for b in hard):
                continue
            if any(feet_cover(b, tx, ty) >= FEET_COVER for b in furn):
                continue
            ok.add((tx, ty))
    for t in cfg['door_tiles']:
        if t not in ok:
            sys.exit(f'{room_id}: 出口のマスが歩けません {t}')
    seen = set(cfg['door_tiles'])
    q = list(seen)
    while q:
        a = q.pop()
        for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
            n = (a[0] + dx, a[1] + dy)
            if n in ok and n not in seen:
                seen.add(n)
                q.append(n)
    lone = sorted(ok - seen)
    runs = []
    for ty in range(rows):
        xs = sorted(tx for (tx, y) in seen if y == ty)
        i = 0
        while i < len(xs):
            k = i
            while k + 1 < len(xs) and xs[k + 1] == xs[k] + 1:
                k += 1
            runs.append([xs[i], ty, xs[k]])
            i = k + 1
    r['tileWalk'] = runs

    # ---- 席：立つ位置は納品の approach に一番近い歩けるマス ----
    for s in j['seats']:
        ax, ay = s['approach']
        t = min(seen, key=lambda q: ((q[0] * T + 32 - ax) ** 2 + (q[1] * T + 54 - ay) ** 2))
        r['seats'].append({'id': s['id'], 'prop': s['furniture'], 'hip': s['hip'], 'facing': FACING[s['facing']], 'a': [t[0] * T + 32, t[1] * T + 54],
                           'aSrc': s['approach'], 'exit': s['leave']})
    r['seatedOffPath'] = True
    r['exits'] = [{'id': x['id'], 'poly': [[x['rect'][0], x['rect'][1]], [x['rect'][0] + x['rect'][2], x['rect'][1]],
                                           [x['rect'][0] + x['rect'][2], x['rect'][1] + x['rect'][3]], [x['rect'][0], x['rect'][1] + x['rect'][3]]], 'a': x['approach']} for x in j['exits']]
    r['noWait'] = [{'id': q['id'], 'poly': [[q['rect'][0], q['rect'][1]], [q['rect'][0] + q['rect'][2], q['rect'][1]],
                                            [q['rect'][0] + q['rect'][2], q['rect'][1] + q['rect'][3]], [q['rect'][0], q['rect'][1] + q['rect'][3]]]}
                   for q in j['no_wait_regions'] if q['id'].split('_swing')[0] not in cfg['always_open']]
    if j.get('inspectables'):
        r['explore'] = [{'id': i['id'], 'a': i['approach']} for i in j['inspectables']]
    print(f'{room_id}: 家具 {len(r["props"])}、席 {len(r["seats"])}、歩けるマス {len(seen)}、外したマス {lone}')
    return r


# 監獄の水回りの前室（トイレ・シャワーは同じ絵）の入口の扉 3 枚。直し v2（2026-11-30）で開いた絵（内開き 80 度）が届いた。
# 絵は public/assets/props/prison_wc/v_entry_{0,1,2}_{closed,open}.png（閉じた絵は水回り v1、開いた絵は直し v2 の toilet_entry_*_open）。
# 背景の開口は無地なので、閉じた絵をいつも重ね、人が通る 0.65 秒だけ開いた絵にする（door.pass）。層は納品の phase 250＋sort_y 282/1000
WC_DOORS = [('entry_0', 304, 'to_male'), ('entry_1', 548, 'to_prison'), ('entry_2', 792, 'to_female')]


def wc_vestibule():
    props = []
    for pid, x, pas in WC_DOORS:
        n = pid[-1]
        kc, ko = f'props/prison_wc/v_entry_{n}_closed', f'props/prison_wc/v_entry_{n}_open'
        for k in (kc, ko):
            if Image.open(os.path.join(ROOT, 'public', 'assets', k + '.png')).size != (184, 230):
                sys.exit(f'前室の扉の絵の大きさが違います: {k}')
        props.append({'id': pid, 'img': kc, 'x': x, 'y': 56, 'w': 184, 'h': 230, 'depth': 250.282,
                      'door': {'open': ko, 'closed': kc, 'initial': 'closed', 'closedPoly': [], 'pass': pas, 'frames': [kc, ko]}})
    return {'bg': 'maps/b1/prison_wc_vestibule', 'px': [1280, 720], 'props': props, 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []}


def main():
    if sys.argv[1:] == ['--wc-doors']:
        path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
        data = json.load(open(path, encoding='utf-8'))
        for k in ('prison_toilet', 'prison_shower'):
            data['rooms'][k] = wc_vestibule()
        data['rooms'] = dict(sorted(data['rooms'].items()))
        json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        return
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    data = json.load(open(path, encoding='utf-8'))
    data['rooms']['prison_arena'] = build(sys.argv[1], 'prison_arena')
    data['rooms']['cell_zero'] = build(sys.argv[2], 'cell_zero')
    data['rooms'] = dict(sorted(data['rooms'].items()))
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for fn in ('furniture_mask.json', 'furniture_freed.json'):
        p = os.path.join(ROOT, 'src', 'data', fn)
        t = json.load(open(p, encoding='utf-8'))
        changed = False
        for k in ('prison_arena', 'cell_zero'):
            if t.get('rooms', {}).pop(k, None) is not None:
                changed = True
        if changed:
            json.dump(t, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
