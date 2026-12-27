"""12-27 の納品 B（FALSE_CROWN_1227_B_shapes.zip）を取り込む。使い方: python3 -I scripts/import-art-1227b.py <B のフォルダ>
- B1〜B5：インサイトの影絵 39 こ（cin/sil/）。入れた後に gen-cin-sil-crops.py → gen-cin-questions.py → gen-cin-clues.py を流す
- B6：ロッカーの手とコンロのつまみ、B7：蛇口の水、B8：サバイバルの共用部屋の床と壁、B9：行き先の絵 2 枚
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, 'public/assets')
SRC = sys.argv[1]
SIL = ['elephant giraffe deer camel kangaroo rabbit turtle snail', 'owl dolphin octopus butterfly scorpion piano guitar trumpet',
       'hairdryer teapot alarm_clock lightbulb glasses key hanger umbrella', 'broom castle lighthouse balloon rocket airplane helicopter submarine',
       'bicycle snowman pineapple mushroom cherry cactus palm_tree']

def opened(n): return Image.open(f'{SRC}/{n}.png').convert('RGB')
def save(im, rel, **k):
    im.save(os.path.join(A, rel), **(k or dict(lossless=True, quality=100, method=6)))

# ---------- 影絵：1024 の透過の画布のまん中に、長い辺 820 で置く。白黒 2 値の絵なので、4 倍にしてから縁をなめらかにする ----------
for n, row in enumerate(SIL):
    g = opened(f'B{n + 1}').convert('L')
    for k, name in enumerate(row.split()):
        c = g.crop((k % 4 * 384, k // 4 * 512, k % 4 * 384 + 384, k // 4 * 512 + 512)).point(lambda v: 255 - v)
        c = c.crop(c.getbbox())
        s = 820 / max(c.size)
        pad = Image.new('L', (c.width + 16, c.height + 16)); pad.paste(c, (8, 8))
        W, H = round(pad.width * s * 2), round(pad.height * s * 2)
        big = pad.filter(ImageFilter.GaussianBlur(.9)).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(3))
        big = big.point(lambda v: max(0, min(255, round((v - 127) * 5 + 127)))).resize((W // 2, H // 2), Image.LANCZOS)
        a = Image.new('L', (1024, 1024)); a.paste(big, ((1024 - big.width) // 2, (1024 - big.height) // 2))
        out = Image.new('RGBA', (1024, 1024), (0, 0, 0, 255)); out.putalpha(a)
        out.save(f'{A}/cin/sil/sil_{name}.png', optimize=True)

def key(im):
    c = np.asarray(im).astype(float)
    m = (np.minimum(c[..., 0], c[..., 2]) - c[..., 1]) / 248
    near = np.asarray(Image.fromarray(((m > .5) * 255).astype('uint8')).filter(ImageFilter.MaxFilter(9))) > 0
    a = np.where(near, 1 - np.clip((m - .03) / .92, 0, 1), 1)
    rgb = np.clip((c - (1 - a[..., None]) * np.array([253., 1., 252.])) / np.maximum(a, .02)[..., None], 0, 255)
    sp = np.where(near, np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - np.maximum(rgb[..., 1], rgb[..., 0] * .72), 0, 255), 0)
    rgb[..., 2] -= sp
    a[a < .03] = 0
    return np.dstack([rgb, a * 255])

def fit(arr, w, h):
    a = arr[..., 3:] / 255
    f = lambda x: np.asarray(Image.fromarray(x.astype('float32')).resize((w, h), Image.LANCZOS))
    al = np.clip(f(a[..., 0]), 0, 1)
    rgb = np.dstack([f(arr[..., i] * a[..., 0]) for i in range(3)]) / np.maximum(al, .01)[..., None]
    al[al < .02] = 0
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).round().astype('uint8'), 'RGBA')

def box(arr):
    ys, xs = np.where(arr[..., 3] > 60)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1

# ---------- 手（手首の位置をそろえて、同じ縮め方）とつまみ ----------
b6 = key(opened('B6'))
hands = [b6[:512, :768], b6[:512, 768:]]
bb = [box(h) for h in hands]
s = 185 / max(b[3] - b[1] for b in bb)
for h, b, n in zip(hands, bb, ('open', 'grab')):
    wrist = np.where(h[b[3] - 6, :, 3] > 60)[0]; cx = (wrist.min() + wrist.max()) / 2
    im = fit(h[b[1]:b[3], b[0]:b[2]], round((b[2] - b[0]) * s), round((b[3] - b[1]) * s))
    o = Image.new('RGBA', (192, 192)); o.paste(im, (round(96 - (cx - b[0]) * s), 190 - im.height), im)
    save(o, f'ui/ls/ls_hand_{n}.webp')
for h, n in ((b6[512:, :768], 'off'), (b6[512:, 768:], 'on')):
    b = box(h); o = Image.new('RGBA', (112, 112)); im = fit(h[b[1]:b[3], b[0]:b[2]], 98, 98); o.paste(im, (7, 9), im)
    save(o, f'ui/ls/kitchen/ls_ck_knob_{n}.webp')

# ---------- 水：黒を抜いて、明るさを透け具合にする ----------
b7 = np.asarray(opened('B7')).astype(float)
def water(x0, y0, x1, y1, w, h, flip=False, gain=1.25):
    c = b7[y0:y1, x0:x1]
    v = c.max(axis=2); a = np.clip((v - 10) / 245 * gain, 0, 1)
    arr = np.dstack([np.clip(c / np.maximum(a, .05)[..., None], 0, 255), a * 255])
    if flip: arr = arr[:, ::-1]
    return fit(arr, w, h)
def cols(x0, x1, y0, y1, th=40):
    v = b7[y0:y1, x0:x1].max(axis=2) > th
    xs = np.where(v.any(axis=0))[0]; ys = np.where(v.any(axis=1))[0]
    return x0 + xs.min(), y0 + ys.min(), x0 + xs.max() + 1, y0 + ys.max() + 1
sx = cols(0, 384, 0, 1024)
for i, (y, fl) in enumerate(((0, False), (170, True), (340, False))):  # 3 コマ：すじの場所をずらして流れて見せる
    o = Image.new('RGBA', (48, 200)); im = water(sx[0], y, sx[2], y + 640, 26, 200, fl, 1.6); o.paste(im, (11, 0)); save(o, f'ui/ls/ls_water_stream_{i + 1}.webp')
sp = cols(400, 768, 0, 1024)
for i, y in enumerate((0, 180)):
    o = Image.new('RGBA', (48, 80)); im = water(sp[0], y, sp[2], y + 420, 18, 80 if i == 0 else 78, False, 1.7); o.paste(im, (15, 0)); save(o, f'ui/ls/ls_water_sputter_{i + 1}.webp')
for i, (y0, y1, w) in enumerate(((160, 380, 112), (560, 900, 128))):
    b = cols(800, 1500, y0, y1, 30); h = round((b[3] - b[1]) * w / (b[2] - b[0]))
    o = Image.new('RGBA', (160, 80)); im = water(*b, w, h, False, 1.7); o.paste(im, (80 - w // 2, 70 - h)); save(o, f'ui/ls/ls_water_splash_{i + 1}.webp')

# ---------- 共用部屋：依頼の画像は 1280×1024 を横 128 に置いた物 ----------
b8 = opened('B8').crop((128, 0, 1408, 1024)).resize((2560, 2048), Image.LANCZOS).filter(ImageFilter.UnsharpMask(2, 60, 2))
save(b8, 'ui/ls/field/common/background.webp', quality=88, method=6)

# ---------- 行き先の絵：角と縁は前の絵の透過をそのまま使う ----------
for x, n in ((0, 'supply'), (768, 'off')):
    p = f'ui/ls/talk/ls_dest_{n}.webp'
    a = Image.open(f'{A}/ui/ls/talk/ls_dest_food.webp').convert('RGBA').getchannel('A')
    im = opened('B9').crop((x + 4, 0, x + 764, 502)).resize((340, 224), Image.LANCZOS).convert('RGBA'); im.putalpha(a)
    if n == 'supply':  # ほかの行き先とそろう金の細い枠
        f = Image.new('RGBA', (1360, 896)); ImageDraw.Draw(f).rounded_rectangle((14, 14, 1345, 881), 44, outline=(190, 164, 106, 255), width=6)
        im.alpha_composite(f.resize((340, 224), Image.LANCZOS))
    save(im, p)
