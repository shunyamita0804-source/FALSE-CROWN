# 日本語が描かれた小さい絵の英語版を作る（2026-12-25）。元の絵の字の所だけを周りの色で埋め、英語を描く。
# 使い方: python3 scripts/gen-en-art.py　→ public/assets/en/ の下に、元と同じ道のりで書き出す（src/assets/registry.ts が英語の時に先に探す）。
# 元の絵を描き直したら、もう一度回す。サバイバルの説明の写真（ui/ls/tut）は画面の写真なので、ここでは作らない。
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets')
SANS = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
SERIF = '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'

def load(p): return Image.open(os.path.join(ROOT, p + '.webp')).convert('RGBA')
def save(im, p):
    out = os.path.join(ROOT, 'en', p + '.webp'); os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, quality=92, method=6)

def wipe(im, box):
    """字の所を、左右のすぐ外の色を横につないで埋める"""
    x0, y0, x1, y1 = box; px = im.load()
    for y in range(y0, y1):
        a, b = px[x0 - 1, y], px[x1, y]
        for x in range(x0, x1):
            k = (x - x0) / max(1, x1 - x0 - 1); px[x, y] = tuple(round(a[i] * (1 - k) + b[i] * k) for i in range(4))

def text(im, s, box, font, fill, size, shadow=None, track=0):
    """box の真ん中に、はみ出さない大きさで描く（4倍で描いて縮める）"""
    x0, y0, x1, y1 = box; k = 4; f = ImageFont.truetype(font, size * k)
    wide = lambda f: sum(f.getlength(c) for c in s) + track * k * (len(s) - 1)
    while wide(f) > (x1 - x0) * k: f = ImageFont.truetype(font, f.size - 1)
    lay = Image.new('RGBA', ((x1 - x0) * k, (y1 - y0) * k), tuple(fill) + (0,)); d = ImageDraw.Draw(lay)
    x = ((x1 - x0) * k - wide(f)) / 2; cap = f.getbbox('H'); y = ((y1 - y0) * k - (cap[3] - cap[1])) / 2 - cap[1]
    for c in s: d.text((x, y), c, font=f, fill=tuple(fill) + (255,)); x += f.getlength(c) + track * k
    lay = lay.resize((x1 - x0, y1 - y0), Image.LANCZOS)
    if shadow:
        sh = Image.new('RGBA', lay.size, tuple(shadow) + (0,)); sh.putalpha(lay.getchannel('A').filter(ImageFilter.GaussianBlur(0.8))); im.alpha_composite(sh, (x0 + 1, y0 + 1))
    im.alpha_composite(lay, (x0, y0))

GOLD, NAVY = (240, 184, 64), (12, 24, 58)
for r in 'ABC':
    p = f'props/meeting/meeting_{r}_nameplate'; im = load(p); wipe(im, (30, 4, 130, 30)); text(im, f'MEETING ROOM {r}', (12, 4, 148, 30), SANS, (240, 232, 205), 14); save(im, p)
for g, s in (('male', 'MEN'), ('female', 'WOMEN')):
    p = f'props/toilet/sign_{g}'; im = load(p); wipe(im, (44, 10, 102, 39)); text(im, s, (43, 10, 103, 39), SANS, GOLD, 18); save(im, p)
    p = f'props/shower/sign_{g}_shower'; im = load(p); wipe(im, (76, 11, 130, 40)); text(im, s, (75, 11, 128, 40), SANS, GOLD, 17); save(im, p)
for p, s, icon in (('sign_hall', 'GAME HALL', (84, 12, 120, 50)), ('sign_match', 'ABYSS MATCH', (118, 10, 156, 50))):
    # 印（王冠・塔）は、金色の所だけを抜いて、字の無い板に載せる
    ic = load('props/prison/' + p).crop(icon); ic.putdata([(r, g, b, max(0, min(255, (r - b - 14) * 5))) for r, g, b, _ in ic.get_flattened_data()])
    im = load('props/prison/sign_blank'); im.alpha_composite(ic, (88, icon[1])); text(im, s, (96 + icon[2] - icon[0], 8, 390, 52), SERIF, (206, 160, 84), 32, (0, 0, 0), 2); save(im, 'props/prison/' + p)
for p, s in (('bomb', 'BOMB'), ('empty', 'EMPTY'), ('gem', 'GEM')):
    p = f'ui/tb/tb_card_{p}'; im = load(p); wipe(im, (134, 92, 378, 204)); text(im, s, (138, 92, 374, 204), SERIF, (16, 34, 74), 92, None, 2); save(im, p)
