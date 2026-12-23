#!/usr/bin/env python3
"""机の上の物・影・継ぎ目の直し（2026-12-23、本人「ろうそくみたいに机に置けていない物が他にないか」「グラスはもう少しテーブルの真ん中に」）。
使い方: python3 -I scripts/fix-props-1223.py [名前…]   （名前を省くと全部。どれも git の BASE の絵から作り直すので、何度走らせても同じ）

hall     … ゲームホールの丸テーブルのグラス（線だけの平らな絵だった）を会議室の卓のグラスに替え、天板の真ん中に置く。
           低いテーブルの紙とペンは、お茶のセットと雑誌・本に替え、天板の中に収める。
shadows  … ギザギザで大きすぎた影（植木・私物のかばん）をなめらかにする。
table4   … 奈落棟の 4 人掛けの食卓と長椅子の、まん中の縦の明るさの段をならす（scripts/make-prison-table4.py の後に走らせる）。
counter  … 奈落棟の配膳台の、鍋・皿・カップのまわりに残っていた灰色の地を抜く。
coffee   … リビングと談話室の低いテーブルの物を、奥の縁から天板の真ん中へ（元の置き方は scripts/import-life-props.py）。
desk     … 個室の机の左上の縁に残っていた点線のごみを消す。
envelopes … 第零牢の棚の「挑戦状」の束。灰色の四角だった絵を封筒の束に。
"""
import glob, io, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PROPS = os.path.join(ROOT, 'public', 'assets', 'props')
BASE = '2a6981fc'
TOP = 14


def load(rel):
    data = subprocess.run(['git', '-C', ROOT, 'show', f'{BASE}:public/assets/props/{rel}.webp'], check=True, capture_output=True).stdout
    return Image.open(io.BytesIO(data)).convert('RGBA')


def save(im, rel):
    im.save(os.path.join(PROPS, f'{rel}.webp'), 'WEBP', lossless=True, method=6)
    print(rel, im.size)


def scaled(im, k):
    """透明な所の色がにじまないように縮める"""
    a = np.asarray(im).astype(np.float32)
    a[..., :3] *= a[..., 3:] / 255
    size = (round(im.width * k), round(im.height * k))
    ch = [np.asarray(Image.fromarray(a[..., i]).resize(size, Image.LANCZOS)) for i in range(4)]
    al = np.clip(ch[3], 0, 255)
    rgb = [np.clip(c / np.maximum(al, 1) * 255, 0, 255) for c in ch[:3]]
    return Image.fromarray(np.stack(rgb + [al], -1).round().astype(np.uint8))


def put(canvas, im, cx, by, shadow=True):
    """物の絵を、底の真ん中が (cx, by) に来るように置く。下に小さな影"""
    if shadow:
        s = Image.new('L', canvas.size, 0)
        ImageDraw.Draw(s).ellipse([cx - im.width * .46, by - 5, cx + im.width * .46, by + 2], fill=95)
        dark = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
        dark.putalpha(s.filter(ImageFilter.GaussianBlur(1.4)))
        canvas.alpha_composite(dark)
    canvas.alpha_composite(im, (round(cx - im.width / 2), round(by - im.height)))


def hall():
    # 会議室の卓に描かれたグラス。卓の濃い紺より明るい分だけを、白いガラスの透け具合として取り出す
    table = load('meeting/meeting_table_full')
    g = np.asarray(table.crop((106, 80, 129, 109))).astype(np.float32)[..., :3]
    lum = g @ np.array([.3, .59, .11], np.float32)
    alpha = np.clip((lum - 66) / 150, 0, 1)
    glass = Image.fromarray(np.dstack([np.full_like(alpha, 236), np.full_like(alpha, 242), np.full_like(alpha, 250), alpha * 255]).round().astype(np.uint8))
    glass = glass.crop(glass.getbbox())
    glass = scaled(glass, .82)
    # 物の頭が切れないよう、卓の絵より上に TOP だけ足した画布（furniture.json では y を TOP だけ上げて置く）
    c = Image.new('RGBA', (110, 105 + TOP), (0, 0, 0, 0))
    put(c, glass, 45, TOP + 18)
    put(c, glass, 66, TOP + 21)
    save(c, 'hall/high_table_items')
    for name, items in {
        'lounge_table_small_items': [('tea_set', .74, 54, 33), ('magazines', .62, 103, 30)],
        'lounge_table_small_items_2': [('book_stack', .62, 50, 27), ('open_book', .62, 92, 33)],
    }.items():
        c = Image.new('RGBA', (150, 65 + TOP), (0, 0, 0, 0))
        for n, k, x, y in items:
            put(c, scaled(load(f'lifeprops/{n}'), k), x, TOP + y)
        save(c, f'hall/{name}')


def soft_shadow(im, shrink=1.0, blur=2.2):
    """影の形をならす：同じ所・同じ濃さのまま、縁をぼかす"""
    a = np.asarray(im.getchannel('A')).astype(np.float32)
    ys, xs = np.nonzero(a > a.max() * .3)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    cx, cy, rx, ry = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 * shrink, (y1 - y0) / 2 * shrink
    s = 4
    m = Image.new('L', (im.width * s, im.height * s), 0)
    ImageDraw.Draw(m).ellipse([(cx - rx) * s, (cy - ry) * s, (cx + rx) * s, (cy + ry) * s], fill=int(a.max()))
    m = m.resize(im.size, Image.BOX).filter(ImageFilter.GaussianBlur(blur))
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.putalpha(m)
    return out


def shadows():
    for n in ['plant_large_01_shadow', 'plant_large_02_shadow']:
        save(soft_shadow(load(f'hall/{n}'), .8), f'hall/{n}')
    for f in sorted(glob.glob(os.path.join(PROPS, 'belongings', '*', 'baggage_*_shadow.webp'))):
        rel = os.path.relpath(f, PROPS)[:-5]
        im = load(rel)
        a = np.asarray(im.getchannel('A'))
        if 'freeter' in rel:        # 影なのに黄土色で濃かった 2 枚は、ほかの人の影と同じ濃さの黒に
            out = Image.new('RGBA', im.size, (0, 0, 0, 0))
            out.putalpha(im.getchannel('A').point(lambda v: v * 100 // int(a.max())))
            save(out, rel)
        elif not ((a > 0) & (a < a.max() * .9)).any():
            save(soft_shadow(im, .96, 1.6), rel)


def table4():
    """列ごとの明るさの段（つなぎ目）を、なだらかな坂に置き換える"""
    for name, rows in {'table': (0, 122), 'bench_upper_rear': (0, 36), 'bench_lower_rear': (0, 36)}.items():
        im = load(f'prison/{name}_4seat')
        a = np.asarray(im).astype(np.float32)
        y0, y1 = rows
        rgb, al = a[y0:y1, :, :3], a[y0:y1, :, 3:] / 255
        wide = lambda v, sig: ndimage.gaussian_filter(v, sig + (0,), mode='nearest')
        near = wide(rgb * al, (6, 4)) / np.maximum(wide(al, (6, 4)), 1e-3)
        far = wide(rgb * al, (6, 55)) / np.maximum(wide(al, (6, 55)), 1e-3)
        # 段は真ん中だけなので、端へ行くほど元のままにする
        t = np.abs(np.linspace(-1, 1, a.shape[1], dtype=np.float32))
        w = np.clip((1 - t) / .25, 0, 1)
        a[y0:y1, :, :3] = np.clip(rgb * (1 + w[None, :, None] * (far / np.maximum(near, 1) - 1)), 0, 255)
        save(Image.fromarray(a.round().astype(np.uint8)), f'prison/{name}_4seat')


def counter():
    im = load('prison/service_counter_743_1159')
    s = 4
    m = Image.new('L', (im.width * s, im.height * s), 0)
    d = ImageDraw.Draw(m)
    ell = lambda *b: d.ellipse([v * s for v in b], fill=255)
    poly = lambda *p: d.polygon([(x * s, y * s) for x, y in p], fill=255)
    # 鍋（ふた・つまみ・胴）
    ell(41, 11.5, 99.5, 41); ell(64, 3, 76, 14); poly((65, 8), (75, 8), (76, 16), (64, 16)); poly((41.5, 26), (99, 26), (98.5, 66), (43, 66))
    # 皿の山
    ell(141.5, 34.5, 213.8, 61); poly((141.8, 47), (213.6, 47), (212.6, 66), (142.4, 66))
    # カップ 3 組（重ねた上のカップ・下のカップ・取っ手）
    for x in (244, 284, 323.5):
        ell(x + .5, 35, x + 28, 46); poly((x + .8, 40), (x + 27.6, 40), (x + 27, 54), (x + 1.4, 54)); poly((x - .6, 53), (x + 28.4, 53), (x + 28.4, 66), (x - .6, 66))
        ell(x + 20, 52, x + 39, 71.5)
    ell(233.5, 52, 254, 72)
    # 鉢
    ell(387, 37, 456, 63); poly((387.5, 50), (455.5, 50), (452, 66), (391, 66))
    # 台：天板・板・脚
    poly((9, 64), (490, 64), (530, 98), (530, 116), (520, 116), (520, 174), (7, 174), (7, 116), (1, 116), (1, 99), (3.5, 98))
    m = m.resize(im.size, Image.BOX)
    a = np.asarray(im).copy()
    a[..., 3] = np.minimum(a[..., 3], np.asarray(m))
    save(Image.fromarray(a), 'prison/service_counter_743_1159')


def coffee():
    for base, name, items in [
        ('living_coffee_table_bare', 'living_coffee_table_tea', [('magazines', 95, 72), ('tea_set', 235, 77)]),
        ('living_coffee_table_bare', 'living_coffee_table_chess', [('chess_board', 120, 77), ('book_stack', 255, 71)]),
        ('talk_coffee_table_bare', 'talk_coffee_table_tea', [('tea_set', 80, 58), ('playing_cards', 185, 55)]),
    ]:
        c = load(f'lifeprops/{base}')
        for n, x, y in items:
            put(c, load(f'lifeprops/{n}'), x, y)
        save(c, f'lifeprops/{name}')


def desk():
    # 左奥の角は縁の金具が欠けて黒と色の点が並んでいた。きれいな右奥の角を左右反転して写す
    rear, fore = np.asarray(load('belongings/common/bedroom_desk_bare_rear')).copy(), np.asarray(load('belongings/common/bedroom_desk_bare_foreground')).copy()
    w = rear.shape[1]
    for a in (rear, fore):
        flip = a[:, ::-1].copy()
        a[:27, :w // 2] = flip[:27, :w // 2]
        a[27:95, :10] = flip[27:95, :10]
        a[:, :, 3][a[:, :, 3] < 40] = 0
    save(Image.fromarray(rear), 'belongings/common/bedroom_desk_bare_rear')
    save(Image.fromarray(fore), 'belongings/common/bedroom_desk_bare_foreground')


def envelopes():
    # 第零牢の棚の「挑戦状」の束。灰色の四角だけの絵で棚を覆っていたので、封ろうのついた封筒 3 通にする（文字はゲームが (30,16) に重ねる）
    s = 8
    out = Image.new('RGBA', (57 * s, 36 * s), (0, 0, 0, 0))
    def one(cx, cy, w, h, deg, paper, seal):
        e = Image.new('RGBA', (int((w + 6) * s), int((h + 6) * s)), (0, 0, 0, 0))
        d = ImageDraw.Draw(e)
        q = lambda x, y: ((x + 3) * s, (y + 3) * s)
        edge = tuple(int(v * .55) for v in paper) + (255,)
        fold = tuple(int(v * .78) for v in paper) + (255,)
        d.rounded_rectangle([q(0, 0), q(w, h)], radius=s, fill=paper + (255,), outline=edge, width=int(s * .7))
        d.polygon([q(.8, .8), q(w - .8, .8), q(w / 2, h * .42)], fill=tuple(min(255, int(v * 1.05)) for v in paper) + (255,))
        d.line([q(.8, .8), q(w / 2, h * .42), q(w - .8, .8)], fill=fold, width=int(s * .7), joint='curve')
        if seal:
            x, y = q(w / 2, h * .36)
            d.ellipse([x - 2.6 * s, y - 2.6 * s, x + 2.6 * s, y + 2.6 * s], fill=(122, 26, 30, 255))
            d.ellipse([x - 1.6 * s, y - 1.8 * s, x + 1.2 * s, y + 1 * s], fill=(164, 48, 48, 255))
        e = e.rotate(deg, Image.BICUBIC, expand=True)
        sh = Image.new('RGBA', e.size, (0, 0, 0, 0))
        sh.putalpha(e.getchannel('A').filter(ImageFilter.GaussianBlur(s * .9)).point(lambda v: v * 45 // 100))
        x, y = int(cx * s - e.width / 2), int(cy * s - e.height / 2)
        for im, dy in ((sh, s), (e, 0)):
            out.paste(Image.alpha_composite(out.crop((x, y + dy, x + im.width, y + dy + im.height)), im), (x, y + dy))
    one(24, 13.5, 40, 21, 5, (196, 178, 142), False)
    one(36, 14, 40, 21, -5, (206, 189, 152), False)
    one(30, 14.5, 44, 22, 0, (222, 206, 170), True)
    save(scaled(out, 1 / s), 'cell_zero/challenge_envelopes')


if __name__ == '__main__':
    for n in sys.argv[1:] or ['hall', 'shadows', 'table4', 'counter', 'coffee', 'desk', 'envelopes']:
        globals()[n]()
