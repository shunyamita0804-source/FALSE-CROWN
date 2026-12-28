#!/usr/bin/env python3
"""
2026-12-28 納品の、終盤の1対1の場面の絵（依頼 T）を切り抜いて、ゲームの絵にする（D-3296）。

  python3 scripts/import-duel-1228.py <T1〜T9.png を展開したフォルダ>

元の絵：共有フォルダ design_1228/accepted_T/。使う所は src/ui/duel.css（切れ目の値もそこ）。
"""
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1]
PUB = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets')
OUT = os.path.join(PUB, 'ui', 'duel')
os.makedirs(OUT, exist_ok=True)


def png(n): return np.asarray(Image.open(os.path.join(SRC, f'{n}.png')).convert('RGB')).astype(np.float32)


def key(a, x, y, w, h, m=12):
    """置き場所の図の四角を少し広めに切り、外から続く背景の1色だけを抜く。縁は内側の色に置きかえて、背景色の混ざりを残さない"""
    a = a[max(0, y - m):y + h + m, max(0, x - m):x + w + m]
    bg = np.median(np.concatenate([a[:3].reshape(-1, 3), a[-3:].reshape(-1, 3)]), 0)
    near = np.pad(np.sqrt(((a - bg) ** 2).sum(-1)) < 120, 1, constant_values=True)
    im = Image.fromarray((near * 128).astype(np.uint8)).copy()
    ImageDraw.floodfill(im, (0, 0), 255)
    out = Image.fromarray(((np.asarray(im)[1:-1, 1:-1] == 255) * 255).astype(np.uint8))
    inner = np.asarray(out.filter(ImageFilter.MaxFilter(5))) < 128
    # 内側の色を、縁へ3画素ひろげる
    rgb, ok = np.where(inner[..., None], a, 0), inner.astype(np.float32)
    for _ in range(4):
        p, q = np.pad(rgb, ((1, 1), (1, 1), (0, 0))), np.pad(ok, 1)
        s = sum(np.roll(p, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1))[1:-1, 1:-1]
        k = sum(np.roll(q, (dy, dx), (0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1))[1:-1, 1:-1]
        new = (ok == 0) & (k > 0)
        rgb[new] = (s[new] / k[new][:, None])
        ok[new] = 1
    # 1画素ほど細らせて、なめらかな縁にする
    al = 255 - np.asarray(out.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32)
    o = Image.fromarray(np.dstack([rgb, al]).clip(0, 255).astype(np.uint8), 'RGBA')
    return o.crop(o.getchannel('A').point(lambda v: 255 if v > 100 else 0).getbbox())


def save(name, im, w=None, base=OUT, q=90):
    if w and im.width != w:
        im = im.convert('RGBa').resize((w, round(im.height * w / im.width)), Image.LANCZOS).convert('RGBA') if im.mode == 'RGBA' else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.save(os.path.join(base, f'{name}.webp'), quality=q, method=6)
    print(name, im.size, os.path.getsize(os.path.join(base, f'{name}.webp')) // 1024, 'KB')


# T1 王冠の札
a = png('T1')
for i, n in enumerate(['card_back', 'card_crown', 'card_empty', 'card_on']):
    c = key(a, 35 + i * 375, 274, 340, 476).resize((340, 476), Image.LANCZOS)
    save(n, c)
# T2 札の台
save('tray', key(png('T2'), 48, 192, 1440, 640), 1200)
# T3 中継の画面（大画面の四角の形に、上下を切る）
save('live_bg', Image.open(os.path.join(SRC, 'T3.png')).convert('RGB').crop((0, 60, 1536, 60 + 867)), 1200, q=86)
# T4 中継に重ねる板
a = png('T4')
for n, x, y, w, h, s in [('score', 418, 40, 700, 240, 640), ('name_navy', 68, 340, 660, 140, 520), ('name_red', 808, 340, 660, 140, 520), ('win_gold', 268, 560, 1000, 150, 800), ('live', 518, 790, 500, 130, 400)]:
    save(n, key(a, x, y, w, h), s)
# T5 向かい合う2人の札：地と、上に重ねる枠（ふちと名前の帯だけ）に分ける
a = png('T5')
for n, x in [('vs_left', 60), ('vs_right', 796)]:
    c = key(a, x, 60, 680, 900)
    W, H = c.size
    save(n, c, 480)
    al = np.asarray(c.getchannel('A')).astype(np.float32)
    hole = Image.new('L', (W * 2, H * 2), 0)
    k, e = H * .105, 7
    px = lambda t: k * (1 - t / H)  # 左のふちの横位置
    band = 768
    ImageDraw.Draw(hole).polygon([(2 * v[0], 2 * v[1]) for v in [(px(e) + e, e), (W - k + px(e) - e, e), (W - k + px(band) - e, band), (px(band) + e, band)]], fill=255)
    f = c.copy()
    f.putalpha(Image.fromarray((al * (1 - np.asarray(hole.resize((W, H), Image.LANCZOS)).astype(np.float32) / 255)).astype(np.uint8)))
    save(n + '_frame', f, 480)
# T6 会話の部品
a = png('T6')
for n, x, y, w, h, s in [('title_bar', 48, 30, 1440, 120, 1000), ('time', 48, 190, 460, 130, 460), ('point', 538, 190, 460, 130, 460), ('cheer', 1028, 190, 460, 130, 460), ('memory', 938, 370, 550, 560, 550)]:
    save(n, key(a, x, y, w, h), s)
sp = key(a, 48, 370, 840, 560)
R = sp.crop((sp.width - 380, 0, sp.width, sp.height))
body = Image.new('RGBA', (760, sp.height))
body.paste(R.transpose(Image.FLIP_LEFT_RIGHT), (0, 0))
body.paste(R, (380, 0))
save('speech', body, 380)
save('speech_tail', sp.crop((0, 282, 47, 351)))
# T7・T8 場面
for n, f in [('duo_pk', 'T7'), ('duo_fort', 'T8')]:
    save(n, Image.open(os.path.join(SRC, f'{f}.png')).convert('RGB'), base=os.path.join(PUB, 'backgrounds'), q=84)
# T9 取引の紙。書いた紙は、波の線が子どもの絵に見えるので、白紙に走り書きの線（読めない）を描く
a = png('T9')
blank = key(a, 90, 58, 600, 420)
save('paper_blank', blank, 420)
rnd = random.Random(11)
S = 3
ink = Image.new('L', (blank.width * S, blank.height * S), 0)
d = ImageDraw.Draw(ink)
for r in range(8):
    x, y = 62.0 + rnd.uniform(-5, 6), 58 + r * 43
    end = blank.width - (62 if r < 7 else 300)
    while x < end:
        n, pts = rnd.randint(3, 8), []
        if x + n * 10 > blank.width - 45:
            break
        for i in range(n * 8):
            t = i / 8
            tall = 1.9 if int(t) in (0, n // 2) and rnd.random() < .75 else 1
            up = np.sin(t * 2 * np.pi)
            pts.append((x + t * 10 + 3.4 * np.sin(t * 2 * np.pi + 1.2), y - 7.5 * up * (tall if up > 0 else .8) - (x - 62) * .012 + rnd.uniform(-.7, .7)))
        for i in range(1, len(pts)):
            wd = 2.0 + 1.1 * abs(np.sin(i * .8 + r))
            d.line([(pts[i - 1][0] * S, pts[i - 1][1] * S), (pts[i][0] * S, pts[i][1] * S)], fill=225, width=round(wd * S))
        x += n * 10 + rnd.uniform(11, 20)
ink = ink.resize(blank.size, Image.LANCZOS)
w = blank.copy()
w.paste(Image.new('RGBA', blank.size, (34, 38, 84, 255)), (0, 0), ink)
w.putalpha(blank.getchannel('A'))
save('paper_written', w, 420)
save('env_sealed', key(a, 90, 626, 600, 348), 420)
save('env_open', key(a, 850, 518, 594, 456), 420)
