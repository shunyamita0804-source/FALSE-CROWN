#!/usr/bin/env python3
"""共同牢の房の列の両端の壁を、房の仕切り壁と同じ高さの壁に建て直す（2026-12-06 本人の実機の指摘）。

使い方: python3 -I scripts/fix-prison-end-walls.py docs/assets/prison_floor_1202/prison_v9.png public/assets/maps/b1/prison_v11.png
（v9 は compose-prison-floor.py が作った前の背景。v10 を使い始めた時に docs/assets/prison_floor_1202/ へ移した）

v11（2026-12-06 夜、本人の実機「横の仕切りの壁と前のドアの位置の壁が合ってない」）：
- 背景の房の仕切り壁は約 380px おきに描かれているが、手前の格子（furniture の cell_front）は 370px おき。右へ行くほど壁が柱の組より右にずれていた
  （B01/B02 で 16px、B02/B03 で 27px、B03/B04 で 34px、B04/詰所で 36px）。壁を切り抜いて、手前の柱の組の真ん中へ左に寄せる。
  空いた右の細い所は、すぐ右の房の中（奥の壁と床）を横に少し伸ばして埋める（目地が二重にならない）。
- 両端の壁も同じく端の柱の真ん中へ（左端 400→428、右端 2262→2208）。
- 下の壁のトイレ・シャワーの扉のまわりの、目地の無い四角い継ぎ当てを今の石床で敷き直す（本人「ドアの周りがうまく切り取れてない」）。

本人「個室の端っこ両方とも壁が低い。黒い四角形がうっすら見える、前のドアと壁に隙間がある」：
- 左端（B01 の左）と右端（看守の詰所の右）の壁は、奥から手前へ長く寝た低い壁で、房の仕切り壁（背の高い石の板）と高さが合っていなかった。
  壁の下の端が房の手前の柱（furniture の cell_front・guard_front）より左右に離れていて、その間に房の中の暗い床が四角くのぞいていた。
- 古い低い壁を消して廊下の石床で埋め、房の仕切り壁の絵（左端は B01/B02 の間の壁＝右の面が見える、右端は詰所の左の壁＝左の面が見える）を
  端の柱の位置に置き直す。端の壁は手前の柱の下の端（y 570）まで届かせる（下の 2 段の石積みを繰り返して伸ばす）。
- 床：compose-prison-floor.py の make_floor で今の石床を作り直し（同じ乱数なので今の床と同じ）、古い壁の所に敷く。
"""
import importlib.util
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = sys.argv[1], sys.argv[2]
im = Image.open(SRC).convert('RGBA')
orig = im.copy()

# 仕切り壁の絵（元の背景の原寸の座標）。多角形は壁だけを切り抜く形
PART_L = {'box': (740, 170, 900, 480), 'poly': [(128, 42), (233, 40), (246, 105), (246, 560), (218, 588), (95, 588), (95, 235), (108, 120)]}
PART_R = {'box': (1880, 170, 2040, 480), 'poly': [(62, 42), (168, 44), (200, 120), (218, 235), (218, 585), (108, 588), (58, 560), (55, 60)]}
BOTTOM = 572   # 手前の柱の下の端


def slab(part):
    x0, y0, x1, y1 = part['box']
    crop = orig.crop(part['box'])
    m = Image.new('L', crop.size, 0)
    ImageDraw.Draw(m).polygon([(x / 2, y / 2) for x, y in part['poly']], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(0.7))
    crop.putalpha(m)
    bb = m.point(lambda v: 255 if v > 8 else 0).getbbox()
    s = crop.crop(bb)
    top = y0 + bb[1]
    # 手前の柱の下の端まで伸ばす：下の角（斜めに欠けた所）の上の 2 段の石積み（80px）を繰り返し、最後に元の下の端を付ける
    need = BOTTOM - (top + s.height)
    if need > 0:
        h = s.height
        head = s.crop((0, 0, s.width, h - 40))
        course = s.crop((0, h - 120, s.width, h - 40))
        foot = s.crop((0, h - 40, s.width, h))
        ext = Image.new('RGBA', (s.width, h + need), (0, 0, 0, 0))
        ext.paste(head, (0, 0))
        y = h - 40
        while y < h - 40 + need:
            ext.paste(course, (0, y))
            y += 80
        ext.paste(foot, (0, h + need - 40))
        s = ext
    return s, top


# 石床は compose-prison-floor.py が納品の石から作った 1 枚絵（同じ乱数で作り直すと今の床と 1 画素も違わない）。
# 古い低い壁と、その脇の房の暗い床の所に、その石床を敷く（目地も割れの小物もそのままつながる）
_spec = importlib.util.spec_from_file_location('compose_prison_floor', os.path.join(HERE, 'compose-prison-floor.py'))
_cpf = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_cpf)
FLOOR_IMG, _ = _cpf.make_floor(Image.open(os.path.join(HERE, '..', 'docs', 'assets', 'prison_floor_1202', 'base_prison_v8.png')).convert('RGBA'))


def lay_floor(x0, x1, y0=238, y1=576):
    patch = FLOOR_IMG.crop((x0, y0, x1, y1))
    a = np.full((y1 - y0, x1 - x0), 255, np.uint8)
    a[:3, :] = np.array([90, 170, 230], np.uint8)[:, None]  # 奥の壁の下の縁となじませる
    patch.putalpha(Image.fromarray(a))
    im.alpha_composite(patch, (x0, y0))


# 左端：B01 の手前の柱（x 440）まで。右端：詰所の手前の柱の右（x 2286）から、古い壁の右（x 2400）まで
lay_floor(330, 440)
lay_floor(2286, 2400)

# 房の仕切り壁（背景の原寸の座標の多角形）と、手前の柱の組の真ん中へ寄せる量（左へ負）。
# 柱の組の真ん中：B01/B02 804、B02/B03 1174、B03/B04 1544、B04/詰所 1923（cell_front x 434+370i の柱 6〜45・325〜364、guard_front x 1922 の柱 8〜56）
MOVES = [
    ([(804, 190), (857, 189), (863, 222), (863, 450), (849, 466), (787, 466), (787, 287), (794, 230)], -16),
    ([(1179, 187), (1231, 187), (1234, 290), (1234, 466), (1169, 468), (1169, 285)], -27),
    ([(1547, 187), (1595, 187), (1612, 290), (1612, 466), (1544, 468), (1542, 300)], -34),
    ([(1911, 187), (1963, 187), (1992, 290), (1992, 466), (1927, 469), (1907, 440), (1906, 200)], -36),
]
FILL_BOTTOM = 560   # 房の床の手前の縁（その下は廊下の石。伸ばさない）
SPAN = 260   # 空いた所を埋めるのに伸ばす、すぐ右の幅


def move_partition(poly, d):
    xs = [x for x, _ in poly]; ys = [y for _, y in poly]
    x0, y0, x1, y1 = min(xs) - 6, min(ys) - 4, max(xs) + 6, max(ys) + 4
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    hard = np.array(m) > 0
    # 縁のにじみと右の影も一緒に動かす（少し太らせた形で切り抜く）
    grown = np.array(m.filter(ImageFilter.MaxFilter(7))) > 0
    soft = m.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
    src = np.array(orig).copy()
    cur = np.array(im).copy()
    # 1) 壁を消す：各行で、動かした後の壁の右の端から右（今の右端＋SPAN まで）を、壁の右の外側から横に伸ばして埋める。
    #    壁の下の端より下（房の床の手前の縁 FILL_BOTTOM まで、格子ごしに見える房の床）も、最後の行と同じ伸ばし方で続ける（床の目地が途中で折れない）
    last = None
    for y in range(y0, FILL_BOTTOM + 1):
        cols = np.where(grown[y, x0:x1 + 1])[0] if y <= y1 else []
        if len(cols):
            # 右の端は上からの最大（下の角の斜めで行ごとに伸ばし方が変わると、床の目地がそこで折れる）
            last = (x0 + cols[0], max(x0 + cols[-1] + 1, last[1] if last else 0))
        elif last is None:
            continue
        r = last[1]                   # 今の壁の右の外側
        e = r + SPAN
        a = r + d - 2                 # 動かした後の壁の右の端（少し重ねる）から
        seg = src[y, r:e].astype(float)
        n = e - a
        xs_ = np.linspace(0, len(seg) - 1, n)
        fill = np.stack([np.interp(xs_, np.arange(len(seg)), seg[:, c]) for c in range(4)], 1)
        cur[y, a:e] = fill.round().astype(np.uint8)
    out = Image.fromarray(cur)
    # 2) 壁を左へずらして貼る
    piece = orig.crop((x0, y0, x1 + 1, y1 + 1)).copy()
    piece.putalpha(soft.crop((x0, y0, x1 + 1, y1 + 1)))
    out.alpha_composite(piece, (x0 + d, y0))
    return out


for poly, d in MOVES:
    im = move_partition(poly, d)


def patch_wall(x0, x1, dx, y0=198, y1=239):
    """端の壁を寄せて見えるようになった、古い低い壁の上の端（奥の壁の下の所）を、横の奥の壁で塗り直す"""
    p = orig.crop((x0 + dx, y0, x1 + dx, y1)).copy()
    m = Image.new('L', p.size, 0)
    ImageDraw.Draw(m).rectangle((4, 4, p.width - 5, p.height - 1), fill=255)
    p.putalpha(m.filter(ImageFilter.GaussianBlur(2)))
    im.alpha_composite(p, (x0, y0))


patch_wall(396, 470, -120)
patch_wall(2250, 2330, 96)

# 下の壁のトイレ・シャワーの扉のまわり（本人「ドアの周りがうまく切り取れてない」）：背景の扉の穴のまわりに、
# 床の目地の無い四角い継ぎ当てが残っていた（1202 に床を作り直した時、扉のまわりだけ前の絵のまま）。
# 扉の穴と上の石の楣（まぐさ）を残して、まわりに今の石床を敷き直す。扉そのものは exterior_foreground の部品
def patch_door(lx0, lx1, fx0, fx1, pad=22):
    """lx0〜lx1：背景に描かれた楣の左右（縦 1036〜1050）、fx0〜fx1：扉の部品（exterior_foreground）の不透明な左右（縦 1050〜）"""
    rx0, ry0, rx1, ry1 = lx0 - pad, 1018, lx1 + pad, 1214
    patch = FLOOR_IMG.crop((rx0, ry0, rx1, ry1)).copy()
    m = Image.new('L', patch.size, 255)
    d = ImageDraw.Draw(m)
    d.rectangle((lx0 - rx0, 1035 - ry0, lx1 - rx0, 1050 - ry0), fill=0)
    d.rectangle((fx0 + 1 - rx0, 1050 - ry0, fx1 - 1 - rx0, ry1 - ry0), fill=0)
    m = m.filter(ImageFilter.GaussianBlur(0.8))
    edge = Image.new('L', patch.size, 0)
    ImageDraw.Draw(edge).rectangle((3, 3, patch.width - 4, patch.height + 10), fill=255)
    edge = edge.filter(ImageFilter.GaussianBlur(2))
    patch.putalpha(Image.fromarray(np.minimum(np.array(m), np.array(edge))))
    im.alpha_composite(patch, (rx0, ry0))


patch_door(544, 685, 548, 685)
patch_door(2031, 2171, 2034, 2170)   # 右は扉の部品の端を透明に寄せた所（下）まで床を敷く

# シャワーの扉の部品の右の端（x 2171〜2178）に、前の継ぎ当ての明るい床が 8px 焼き込まれていた → そこだけ透明に寄せて、下の今の床を見せる
# （何度走らせても同じになるよう、透明度は「今の値と坂の小さい方」）
FG = os.path.join(HERE, '..', 'public', 'assets', 'props', 'prison', 'exterior_foreground_0_1529.png')
fg = np.array(Image.open(FG).convert('RGBA'))
ramp = np.clip((2178 - np.arange(2169, 2180)) / 8.0, 0, 1) * 255
for i, x in enumerate(range(2169, 2180)):
    col = fg[1050 - 1049:1213 - 1049, x, 3]
    fg[1050 - 1049:1213 - 1049, x, 3] = np.minimum(col, int(ramp[i]))
Image.fromarray(fg).save(FG, optimize=True)

LEFT_X, RIGHT_X = 428, 2208
sl, tl = slab(PART_L)
im.alpha_composite(sl, (LEFT_X, tl))
sr, tr = slab(PART_R)
im.alpha_composite(sr, (RIGHT_X, tr))
im.convert('RGB').save(OUT, optimize=True)
print('left slab', LEFT_X, tl, sl.size, 'right slab', RIGHT_X, tr, sr.size)

# 第零牢への隠し扉（furniture.json の hidden_wall、x 1792・y 1024 の 256×256）の 5 枚の絵は、1202 に床を作り直す前の床と下の壁を
# 四角ごと持っていて、閉じている時も扉の左に目地の合わない四角が見えていた（本人「ドアの周りがうまく切り取れてない」）。
# 閉じた絵は透明に（背景と下の壁の部品がそのまま見える）、開く途中と開いた絵は、開口部（x 100〜227・y 128〜255）だけ残して、まわりを今の背景と下の壁にする。
# 何度走らせても同じ（開口部は元の絵のまま、まわりは毎回今の背景から作る）
HW = os.path.join(HERE, '..', 'public', 'assets', 'props', 'prison')
base = Image.open(OUT).convert('RGBA')
base.alpha_composite(Image.open(FG).convert('RGBA'), (0, 1049))
base = base.crop((1792, 1024, 2048, 1280))
Image.new('RGBA', (256, 256), (0, 0, 0, 0)).save(os.path.join(HW, 'hidden_wall_closed.png'), optimize=True)
for n in ('open_25', 'open_50', 'open_75', 'open'):
    path = os.path.join(HW, f'hidden_wall_{n}.png')
    old = Image.open(path).convert('RGBA')
    new = base.copy()
    new.paste(old.crop((100, 128, 228, 256)), (100, 128))
    new.save(path, optimize=True)
print('hidden wall frames rebuilt')
