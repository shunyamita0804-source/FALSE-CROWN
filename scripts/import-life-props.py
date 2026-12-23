#!/usr/bin/env python3
"""生活棟の小物と食事（個人用 2、FALSE_CROWN_life_props_meals_v1、2026-12-01）を取り込む。

納品：
  1〜5 は、今の家具を灰色 (128,128,128) の地に並べた下絵（design_1201 の個人用 2 の input/、配置は claude_memo/layout.json）を
  画像生成で編集した絵。画素は固定されていないので、家具の輪郭（灰色でない所）が元の家具の形に最もよく重なる位置と倍率を探して切り出し、
  元の家具の透明度を型にして、同じ画布の「別の版の絵」にする（差分は取らない。食卓・配膳台は版ごと絵を替える）。
  6〜8 は透過のシート。枠（列×段）ごとに不透明な所を切り出し、ゲームの大きさに縮める。

使い方: python3 scripts/import-life-props.py <納品フォルダ>
出力: public/assets/props/lifeprops/
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1])
OUT = ROOT / 'public/assets/props/lifeprops'
OUT.mkdir(parents=True, exist_ok=True)
LIV = ROOT / 'public/assets/props/living'
TS = ROOT / 'public/assets/props/talkstudy'

def load(p): return Image.open(p).convert('RGBA')

def silhouette(img):
    a = np.asarray(img.convert('RGB')).astype(np.int16)
    return (np.abs(a - 128).max(2) > 22)

def register(gen, orig, xy, scale):
    """生成の絵 gen の中で、元の家具 orig（xy に scale 倍で置いた下絵）が最もよく重なる位置と倍率を探す"""
    sil = silhouette(gen)
    oa = np.asarray(orig.split()[3]) > 128
    best = None
    for s in np.arange(0.97, 1.031, 0.006):
        w, h = round(orig.width * scale * s), round(orig.height * scale * s)
        m = np.asarray(Image.fromarray(oa.astype(np.uint8) * 255).resize((w, h))) > 128
        for dy in range(-14, 15, 2):
            for dx in range(-14, 15, 2):
                x0 = xy[0] + dx - round((w - orig.width * scale) / 2); y0 = xy[1] + dy - round((h - orig.height * scale) / 2)
                if x0 < 0 or y0 < 0 or x0 + w > gen.width or y0 + h > gen.height: continue
                g = sil[y0:y0 + h, x0:x0 + w]
                iou = (g & m).sum() / max(1, (g | m).sum())
                if best is None or iou > best[0]: best = (iou, x0, y0, w, h)
    iou, x0, y0, w, h = best
    # 1 画素ずつ詰める
    m = np.asarray(Image.fromarray(oa.astype(np.uint8) * 255).resize((w, h))) > 128
    bx, by = x0, y0
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            g = sil[y0 + dy:y0 + dy + h, x0 + dx:x0 + dx + w]
            if g.shape != m.shape: continue
            v = (g & m).sum() / max(1, (g | m).sum())
            if v > iou: iou, bx, by = v, x0 + dx, y0 + dy
    return (bx, by, w, h), iou

def cut_like(gen_path, orig, xy, scale, name, extra_top=0):
    """元の家具と同じ画布で、生成の絵から切り出す。extra_top は上に足す余白（配膳台の上の料理）"""
    gen = load(gen_path)
    (x0, y0, w, h), iou = register(gen, orig, xy, scale)
    k = w / orig.width
    top = round(extra_top * k)
    crop = gen.crop((x0, y0 - top, x0 + w, y0 + h)).resize((orig.width, orig.height + extra_top), Image.LANCZOS)
    alpha = Image.new('L', crop.size, 0); alpha.paste(orig.split()[3], (0, extra_top))
    if extra_top:
        # 台の上に載った物：灰色でない所（台の上の帯だけ）を足す
        rgb = np.asarray(crop.convert('RGB')).astype(np.int16)
        keep = (np.abs(rgb - 128).max(2) > 26).astype(np.uint8) * 255
        k_img = Image.fromarray(keep).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
        band_bottom = extra_top + int(np.argmax((np.asarray(orig.split()[3]) > 128).any(1))) + 30
        kk = np.asarray(k_img).copy(); kk[band_bottom:] = 0
        alpha = Image.fromarray(np.maximum(np.asarray(alpha), kk))
    # 元の家具の型のうち、生成の絵で灰色の地になった所（天板から外した花・本の形など）は透明にする
    rgb = np.asarray(crop.convert('RGB')).astype(np.int16)
    solid = Image.fromarray((np.abs(rgb - 128).max(2) > 14).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    alpha = Image.fromarray(np.minimum(np.asarray(alpha), np.asarray(solid)))
    crop.putalpha(alpha)
    crop.save(OUT / f'{name}.png')
    print(f'{name}: iou={iou:.3f} size={crop.size}')
    return crop

dining = load(LIV / 'dining_table.png')
counter = load(LIV / 'serving_counter_empty.png')
coffee = load(LIV / 'coffee_table.png')
talk = load(TS / 'coffee_table_full.png')
desk = load(TS / 'reading_desk_rear.png')

# 1：天板を空にした机
cut_like(SRC / '1_tables_bare.png', dining, (96, 30), 1.6, 'dining_table_bare')
cut_like(SRC / '1_tables_bare.png', coffee, (60, 470), 1.6, 'living_coffee_table_bare')
cut_like(SRC / '1_tables_bare.png', talk, (760, 500), 1.6, 'talk_coffee_table_bare')
cut_like(SRC / '1_tables_bare.png', desk, (420, 725), 1.6, 'study_desk_bare_rear')
# 2〜5：食卓と配膳台の料理（配膳台は上に 40px 足した画布）
for i, meal in [(2, 'breakfast'), (3, 'lunch'), (4, 'dinner')]:
    f = SRC / f'{i}_{meal}.png'
    cut_like(f, dining, (33, 40), 1.75, f'dining_table_{meal}')
    cut_like(f, counter, (392, 600), 1.75, f'serving_counter_{meal}', extra_top=40)
cut_like(SRC / '5_used.png', dining, (33, 289), 1.75, 'dining_table_used')
# 配膳台の今の 2 枚も同じ画布（上に 40px）に
for n in ['serving_counter_empty', 'serving_counter_with_items']:
    im = load(LIV / f'{n}.png'); c = Image.new('RGBA', (im.width, im.height + 40), (0, 0, 0, 0)); c.alpha_composite(im, (0, 40)); c.save(OUT / f'{n}_tall.png')

# 6〜8：シート
def sheet(fname, cols, rows, items):
    im = load(SRC / fname); cw, rh = im.width / cols, im.height / rows
    A = np.asarray(im.split()[3]) > 16
    for k, (name, box_w, box_h) in enumerate(items):
        if not name: continue
        x, y = int((k % cols) * cw), int((k // cols) * rh)
        # 枠で切ると、隣の枠にはみ出した絵（飾り棚の右端）が欠け、隣の枠に切れ端が入る（2026-12-01 本人の指摘）。
        # 中心がこの枠にある塊（つながった不透明な所）だけを、枠をはみ出してもまるごと切り出す
        lab, n = ndimage.label(A)
        keep = np.zeros_like(A)
        for i in range(1, n + 1):
            ys, xs = np.nonzero(lab == i)
            if len(xs) < 40: continue
            if x <= xs.mean() < x + cw and y <= ys.mean() < y + rh: keep |= lab == i
        ys, xs = np.nonzero(keep)
        arr = np.asarray(im).copy(); arr[..., 3] = np.where(keep, arr[..., 3], 0)
        part = Image.fromarray(arr, 'RGBA').crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        s = min(box_w / part.width, box_h / part.height)
        part = part.resize((max(1, round(part.width * s)), max(1, round(part.height * s))), Image.LANCZOS)
        part.save(OUT / f'{name}.png'); print(f'{name}: {part.size}')

sheet('6_small_items.png', 4, 3, [('magazines', 70, 40), ('tea_set', 80, 50), ('chess_board', 70, 45), ('playing_cards', 56, 34),
                                   ('open_book', 50, 32), ('book_stack', 40, 40), ('pen_paper', 45, 30), ('desk_lamp_on', 45, 60), ('desk_lamp_off', 45, 60), ('globe', 50, 75)])
sheet('7_floor_items.png', 5, 2, [('display_cabinet', 170, 140), ('plant_large_01', 90, 180), ('plant_large_02', 90, 180), ('floor_lamp_on', 60, 180), ('floor_lamp_off', 60, 180),
                                   ('painting_landscape', 170, 110), ('painting_still_life', 100, 140), ('flower_stand', 70, 120), ('step_ladder', 60, 120)])
sheet('8_vestibule_items.png', 3, 2, [('bench_2seat', 190, 116), ('doormat', 120, 50), ('towel_wagon', 100, 130), ('laundry_basket', 60, 50), ('plant_small', 70, 130)])

# 灯りのにじみ（加算で重ねる、ふちまで透明な丸い光）
def glow(name, w, h):
    yy, xx = np.mgrid[0:h, 0:w]; d = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2)
    a = (np.clip(1 - d, 0, 1) ** 2 * 170).astype(np.uint8)
    rgb = np.zeros((h, w, 4), np.uint8); rgb[..., 0] = 255; rgb[..., 1] = 205; rgb[..., 2] = 130; rgb[..., 3] = a
    Image.fromarray(rgb, 'RGBA').save(OUT / f'{name}.png')
glow('lamp_glow', 160, 120)

# 低いテーブル・書斎の机：空にした天板に、シートの小物を載せた絵（置く所は天板の奥行きの中ほど。足元＝物の下の端）
# pad：上に足す透明の高さ。書斎の机は地球儀（高さ 75）と灯り（60）が天板の奥の縁（y52）から上へはみ出して切れていた（2026-12-02 本人の指摘）。
# 上に 40px 足し、furniture.json の机は y260・高さ 225（前の層 study_desk_foreground_tall も同じ画布）
def compose(base, items, name, pad=0):
    b0 = load(OUT / f'{base}.png'); b = Image.new('RGBA', (b0.width, b0.height + pad), (0, 0, 0, 0)); b.alpha_composite(b0, (0, pad))
    for it, cx, by in items:
        im = load(OUT / f'{it}.png'); b.alpha_composite(im, (round(cx - im.width / 2), round(by + pad - im.height)))
    b.save(OUT / f'{name}.png'); print(name, b.size)
# 物は天板の真ん中に置く（2026-12-23。それまでは奥の縁に寄っていた。物の下の影は scripts/fix-props-1223.py の coffee）
compose('living_coffee_table_bare', [('magazines', 95, 72), ('tea_set', 235, 77)], 'living_coffee_table_tea')
compose('living_coffee_table_bare', [('chess_board', 120, 77), ('book_stack', 255, 71)], 'living_coffee_table_chess')
compose('talk_coffee_table_bare', [('tea_set', 80, 58), ('playing_cards', 185, 55)], 'talk_coffee_table_tea')
compose('study_desk_bare_rear', [('desk_lamp_on', 100, 52), ('globe', 215, 52), ('desk_lamp_on', 330, 52), ('open_book', 160, 80), ('pen_paper', 265, 78), ('book_stack', 385, 74)], 'study_desk_rear_items', pad=40)
f = load(ROOT / 'public/assets/props/talkstudy/reading_desk_foreground.png'); c = Image.new('RGBA', (f.width, f.height + 40), (0, 0, 0, 0)); c.alpha_composite(f, (0, 40)); c.save(OUT / 'study_desk_foreground_tall.png')
