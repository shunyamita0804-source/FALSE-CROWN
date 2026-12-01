"""遊戯室 v1 の取り込み（2026-12-01、docs/game_room.md）。
使い方: python3 -I scripts/import-gameroom-v1.py <layout_rough.png> <1_empty.png> <2_door_open.png>
- 背景：配置ラフ v3（2048×1152）の家具の所だけ、本人の個人 ChatGPT の「家具を消した絵」に差し替える（縁はぼかしてつなぐ）
- 家具：配置ラフと背景の差から切り出す。部品を背景に重ねると、配置ラフと同じ画素になる（色を逆算して入れる）
- 扉：開いた絵は納品 2 の戸口の中だけ（枠の中は不透明、外は背景のまま）。閉じた絵は背景の同じ所
- furniture.json の game_room を作り直す（家具・席・当たり判定・出入口）
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = 'public/assets/props/gameroom'
CROP1 = (562, 0, 1918, 904)
CROP2 = (50, 50, 560, 390)
DOOR = (150, 108, 470, 380)

def k(v):  # 配置ラフ（表示 2000 幅で測った値）→ 原寸
    return [round(a * 1.024) for a in v]

# 部品（原寸の四角）。先に書いた物ほど優先して画素を受け持つ
LEFT = {'chair_s': k((723, 695, 853, 872)), 'chair_w': k((553, 560, 664, 760)), 'chair_e': k((910, 560, 1020, 760)),
        'table': k((653, 538, 920, 800)), 'chair_n': k((731, 452, 854, 545))}
RIGHT = {'chair_s': k((1374, 695, 1507, 872)), 'chair_w': k((1201, 560, 1312, 760)), 'chair_e': k((1558, 560, 1667, 760)),
         'table': k((1296, 538, 1572, 800)), 'chair_n': k((1363, 452, 1487, 545))}
WALL = {'plant': k((560, 180, 706, 410)), 'console_l': k((706, 240, 1012, 405)), 'shelf': k((1040, 90, 1456, 410)),
        'console_r': k((1484, 205, 1828, 405))}

def main():
    rough, empty, door = sys.argv[1:4]
    R = np.asarray(Image.open(rough).convert('RGB')).astype(float)
    H, W = R.shape[:2]
    E = R.copy()
    E[CROP1[1]:CROP1[3], CROP1[0]:CROP1[2]] = np.asarray(Image.open(empty).convert('RGB').resize((CROP1[2]-CROP1[0], CROP1[3]-CROP1[1]), Image.LANCZOS)).astype(float)
    m = np.zeros((H, W))
    yy, xx = np.mgrid[0:H, 0:W]
    for x0, y0, x1, y1 in [(568, 80, 1912, 426), (560, 420, 1712, 900)]:
        d = np.minimum.reduce([xx - x0, x1 - xx, yy - y0, y1 - yy]).astype(float)
        m = np.maximum(m, np.clip(d / 14, 0, 1))
    B = R * (1 - m[..., None]) + E * m[..., None]
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(B.round().clip(0, 255).astype('uint8')).save('public/assets/maps/3f/game_room.png', optimize=True)
    # 扉
    Dimg = Image.open(door).convert('RGB').resize((CROP2[2]-CROP2[0], CROP2[3]-CROP2[1]), Image.LANCZOS)
    box = (DOOR[0]-CROP2[0], DOOR[1]-CROP2[1], DOOR[2]-CROP2[0], DOOR[3]-CROP2[1])
    Dimg.crop(box).convert('RGBA').save(f'{OUT}/door_living_open.png', optimize=True)
    Image.fromarray(B.round().clip(0, 255).astype('uint8')).crop(DOOR).convert('RGBA').save(f'{OUT}/door_living_closed.png', optimize=True)
    # 家具
    diff = np.abs(R - B).max(2)
    taken = np.zeros((H, W), bool)
    boxes = {}
    groups = [('l', LEFT), ('r', RIGHT), ('', WALL)]
    for suf, g in groups:
        for name, (x0, y0, x1, y1) in g.items():
            pid = f'{name}_{suf}' if suf else name
            sub = diff[y0:y1, x0:x1]
            a = np.clip((sub - 14) / 26, 0, 1)
            a = np.maximum(a, holes(a, 11 if name.startswith('chair') else 5))
            if name == 'chair_s':
                # 手前の椅子の背もたれ（白いクッション）は床と色が近く、差が小さくて透けた（座った人の体が縞に見えた）。
                # 上の 65%（背もたれ）は、各行の左右の端の間を全部不透明にする
                for yy in range(int((y1 - y0) * 0.65)):
                    xs = np.where(a[yy] > 0.5)[0]
                    if len(xs) > 1: a[yy, xs[0]:xs[-1] + 1] = 1
            a[taken[y0:y1, x0:x1]] = 0
            taken[y0:y1, x0:x1] |= a > 0
            r = R[y0:y1, x0:x1]; b = B[y0:y1, x0:x1]
            with np.errstate(divide='ignore', invalid='ignore'):
                c = np.where(a[..., None] > 0, (r - (1 - a[..., None]) * b) / np.maximum(a[..., None], 1e-6), 0)
            rgba = np.dstack([c.clip(0, 255), a * 255]).round().astype('uint8')
            im = Image.fromarray(rgba, 'RGBA')
            bb = im.getbbox()
            im = im.crop(bb)
            im.save(f'{OUT}/{pid}.png', optimize=True)
            boxes[pid] = (x0 + bb[0], y0 + bb[1], im.size[0], im.size[1])
    json.dump(boxes, open('/dev/stdout', 'w'), indent=0)
    write_furniture(boxes)

def holes(a, k=5):
    """物の輪郭に囲まれた所（椅子のクッション・盤の白い駒など、床と色が近くて差が小さい所）を埋める。後ろを通る人が透けないように"""
    m = Image.fromarray(((a > 0.3) * 255).astype('uint8')).filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))
    pad = Image.new('L', (m.size[0] + 2, m.size[1] + 2), 0)
    pad.paste(m, (1, 1))
    ImageDraw.floodfill(pad, (0, 0), 128)
    q = np.asarray(pad)[1:-1, 1:-1]
    return ((q == 0) | ((q == 255) & (a > 0.3))).astype(float)

def rect(x0, y0, x1, y1):
    return [[float(x0), float(y0)], [float(x1), float(y0)], [float(x1), float(y1)], [float(x0), float(y1)]]

def write_furniture(boxes):
    props, seats, col = [], [], []
    def P(pid, depth):
        x, y, w, h = boxes[pid]
        props.append({'id': pid, 'x': x, 'y': y, 'w': w, 'h': h, 'depth': depth, 'img': f'props/gameroom/{pid}'})
    # 壁際（人は前を通る。奥に描く）
    for pid in ('plant', 'console_l', 'shelf', 'console_r'):
        x, y, w, h = boxes[pid]
        P(pid, y + h - 10)
        col.append({'id': pid, 'poly': rect(x + 8, 386, x + w - 8, 414)})
    for s in ('l', 'r'):
        tx, ty, tw, th = boxes[f'table_{s}']
        P(f'chair_n_{s}', 545)           # 奥の椅子：座った人の後ろ
        P(f'table_{s}', ty + th)        # 卓：奥の席の人より前、手前の席の人より後ろ
        P(f'chair_w_{s}', 765)
        P(f'chair_e_{s}', 765)
        sx, sy, sw, sh = boxes[f'chair_s_{s}']
        P(f'chair_s_{s}', sy + sh)      # 手前の椅子（背もたれ）：座った人の前。すぐ前に立つ人よりは奥
        cx = tx + tw // 2
        col.append({'id': f'table_{s}', 'poly': rect(tx + 22, 655, tx + tw - 22, ty + th - 6)})
        nx, ny, nw, nh = boxes[f'chair_n_{s}']
        col.append({'id': f'chair_n_{s}', 'poly': rect(nx + 12, 515, nx + nw - 12, 560)})
        sx, sy, sw, sh = boxes[f'chair_s_{s}']
        col.append({'id': f'chair_s_{s}', 'poly': rect(sx + 12, sy + sh - 44, sx + sw - 12, sy + sh - 4)})
        for side in ('w', 'e'):
            x, y, w, h = boxes[f'chair_{side}_{s}']
            col.append({'id': f'chair_{side}_{s}', 'poly': rect(x + 8, y + h - 60, x + w - 8, y + h - 4)})
        ncx = nx + nw // 2; scx = sx + sw // 2
        seats.append({'id': f'G{s.upper()}1', 'prop': f'chair_n_{s}', 'hip': [ncx, 540], 'facing': 'S', 'a': [ncx, 438], 'depth': 600})
        seats.append({'id': f'G{s.upper()}2', 'prop': f'chair_s_{s}', 'hip': [scx, 770], 'facing': 'N', 'a': [scx, 950], 'depth': 880})
    props.append({'id': 'door_living', 'x': DOOR[0], 'y': DOOR[1], 'w': DOOR[2]-DOOR[0], 'h': DOOR[3]-DOOR[1], 'depth': 381,
                  'img': 'props/gameroom/door_living_closed',
                  'door': {'open': 'props/gameroom/door_living_open', 'closed': 'props/gameroom/door_living_closed', 'initial': 'closed', 'closedPoly': [], 'pass': 'to_hall'}})
    room = {'bg': 'maps/3f/game_room', 'px': [2048, 1152], 'props': props, 'seats': seats, 'colliders': col, 'cells': [], 'anchors': [],
            'exits': [{'id': 'to_hall', 'poly': rect(150, 108, 470, 386), 'a': [310, 438]}],
            'walkable': [rect(64, 390, 1984, 960)], 'seatedOffPath': True,
            'noWait': [{'id': 'game_nowait_door', 'poly': rect(130, 386, 500, 520)}]}
    replace_room('game_room', room)

def replace_room(key, room):
    """furniture.json の 1 部屋だけを書き換える（ほかの部屋の書式はさわらない。ほかの PR とぶつからないように）"""
    path = 'src/data/furniture.json'
    text = open(path, encoding='utf-8').read()
    body = json.dumps(room, ensure_ascii=False, indent=1).replace('\n', '\n  ')
    tag = f'  "{key}": '
    i = text.find(tag)
    if i < 0:
        j = text.index('"rooms": {') + len('"rooms": {')
        text = text[:j] + '\n' + tag + body + ',' + text[j:]
    else:
        start = i + len(tag)
        _, end = json.JSONDecoder().raw_decode(text, start)
        text = text[:start] + body + text[end:]
    json.loads(text)
    open(path, 'w', encoding='utf-8').write(text)

if __name__ == '__main__':
    main()
