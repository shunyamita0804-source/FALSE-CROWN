#!/usr/bin/env python3
"""共同牢の房の列の両端の壁を、房の仕切り壁と同じ高さの壁に建て直す（2026-12-06 本人の実機の指摘）。

使い方: python3 -I scripts/fix-prison-end-walls.py docs/assets/prison_floor_1202/prison_v9.png public/assets/maps/b1/prison_v10.png
（v9 は compose-prison-floor.py が作った前の背景。v10 を使い始めた時に docs/assets/prison_floor_1202/ へ移した）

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

sl, tl = slab(PART_L)
im.alpha_composite(sl, (400, tl))
sr, tr = slab(PART_R)
im.alpha_composite(sr, (2262, tr))
im.convert('RGB').save(OUT, optimize=True)
print('left slab', 400, tl, sl.size, 'right slab', 2262, tr, sr.size)
