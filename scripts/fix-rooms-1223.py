#!/usr/bin/env python3
"""部屋の背景と手前の絵の直し（2026-12-23）。背景は縮める前の元の絵（git の履歴 BASE）から作り直し、画質 95 の WebP で置く。
使い方: python3 -I scripts/fix-rooms-1223.py [vault] [hall] [living]

vault … 隠し金庫室。右の端に 2 つ目の石の通路が描いてあり、出入口が二重に見えた（本人の写真 2026-12-22）。
        出入口の右の柱から先を、手前へ続く木の壁にする。壁は同じ部屋の左の壁の絵を左右反転して使う。
        柱と壁は手前の絵（props/vault/entrance_right_foreground）にも切り出し、出て行く人が壁の後ろに隠れるようにする。
hall  … ゲームホール。右奥の角の明かりが半分ずれて二重・壁の継ぎ目・床の光の切れ・右の壁の縁のギザギザ。
        左奥の角（きれいな方）の左右反転で描き直す。
living … リビングの左の奥の壁。額絵が 2 枚重なっていたのを 1 枚にすると見える、壁の色の違う四角をまわりの壁になじませる。
"""
import importlib.util, io, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ASSETS = os.path.join(ROOT, 'public', 'assets')
BASE = 'e4fb4de8'


def original(rel):
    data = subprocess.run(['git', '-C', ROOT, 'show', f'{BASE}:public/assets/{rel}'], check=True, capture_output=True).stdout
    im = Image.open(io.BytesIO(data))
    im.load()
    return im


def scene(im, rel):
    """縮め方は scripts/shrink-scenes.py と同じ（細い金の線の色を守る）"""
    spec = importlib.util.spec_from_file_location('shrink_scenes', os.path.join(ROOT, 'scripts', 'shrink-scenes.py'))
    shrink = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(shrink)
    shrink.install_sharp()
    with tempfile.TemporaryDirectory() as d:
        png = os.path.join(d, 'scene.png')
        im.save(png, compress_level=1)
        data = shrink.encode_scene(png)
    with open(os.path.join(ASSETS, rel), 'wb') as f:
        f.write(data)


def polygon(size, pts, feather=0, scale=4):
    """なめらかな縁の多角形の型"""
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    pad = 3 * feather + 2
    x0, y0 = int(max(0, min(xs) - pad)), int(max(0, min(ys) - pad))
    x1, y1 = int(min(size[0], max(xs) + pad)), int(min(size[1], max(ys) + pad))
    m = Image.new('L', ((x1 - x0) * scale, (y1 - y0) * scale), 0)
    ImageDraw.Draw(m).polygon([((x - x0) * scale, (y - y0) * scale) for x, y in pts], fill=255)
    m = m.resize((x1 - x0, y1 - y0), Image.BOX)
    if feather:
        m = m.filter(ImageFilter.GaussianBlur(feather))
    full = Image.new('L', size, 0)
    full.paste(m, (x0, y0))
    return full


def shade(im, box, start, end, axis):
    """box の中を、端 start 倍 → end 倍の明るさでなだらかに変える"""
    a = np.asarray(im.crop(box)).astype(np.float32)
    n = a.shape[1] if axis == 'x' else a.shape[0]
    t = np.linspace(start, end, n, dtype=np.float32)
    a *= t[None, :, None] if axis == 'x' else t[:, None, None]
    im.paste(Image.fromarray(a.clip(0, 255).astype(np.uint8)), box[:2])


def vault():
    wide = original('maps/3f/secret_vault_wide.webp').convert('RGBA')
    post = original('props/vault/entrance_right_foreground.webp').convert('RGBA')
    full = wide.copy()
    full.alpha_composite(post, (1410, 160))
    out = full.convert('RGB')
    x0, foot, crown = 1452, 512, 24      # 柱の右の端・壁の足元・天井ぎわの横木の下
    w, h = out.size
    # 壁：左の壁（横木の下から足元まで）を反転して、手前の高さに伸ばす。横木は元の絵の続きをそのまま使う
    k = (foot - crown) / (316 - 27)
    left = ImageOps.mirror(full.convert('RGB').crop((0, 27, 234, 316)))
    left = left.resize((round(234 * k), foot - crown), Image.LANCZOS)
    out.paste(left.crop((0, 0, w - x0, foot - crown)), (x0, crown))
    top = full.convert('RGB').crop((1300, 0, 1420, crown))
    for x in range(x0 - 12, w, 120):
        out.paste(top if (x - x0) // 120 % 2 else ImageOps.mirror(top), (x, 0))
    # 床：石の床をやめて、部屋のじゅうたんの続きにする
    floor = ImageOps.mirror(full.convert('RGB').crop((1000, foot, 1000 + w - x0 + 30, 657)))
    m = Image.new('L', floor.size, 255)
    d = ImageDraw.Draw(m)
    for i in range(30):
        d.line((i, 0, i, floor.height), fill=int(255 * i / 30))
    out.paste(floor, (x0 - 30, foot), m)
    # 柱の影が壁に、壁の影が床に落ちる
    shade(out, (x0, crown, x0 + 26, foot), 0.55, 1, 'x')
    dark = out.copy()
    shade(dark, (x0 - 22, foot, w, foot + 20), 0.62, 1, 'y')
    out.paste(dark, (0, 0), polygon(out.size, [(x0 - 8, foot), (w + 9, foot), (w + 9, foot + 30), (x0 + 8, foot + 30)], 3))
    # にじみで壁の足元へ影が上がらないよう、壁はもう一度のせる
    out.paste(left.crop((0, foot - crown - 12, w - x0, foot - crown)), (x0, foot - 12))
    shade(out, (x0, foot - 12, x0 + 26, foot), 0.55, 1, 'x')
    scene(out, 'maps/3f/secret_vault_wide.webp')
    scene(out.crop((200, 0, 1480, 720)), 'maps/3f/secret_vault.webp')
    # 手前の絵：柱（細い板の所と台）と壁だけ。床・通路の石は入れない
    size = out.size
    keep = polygon(size, [(1435, 215), (1453, 221), (1453, 200), (w, 200), (w, foot), (1440, foot), (1429, 495), (1429, 474), (1431.5, 463), (1431.5, 442), (1435, 442)])
    fg = out.convert('RGBA')
    fg.putalpha(keep)
    fg = fg.crop((1424, 200, w, foot))
    fg.save(os.path.join(ASSETS, 'props/vault/entrance_right_foreground.webp'), 'WEBP', lossless=True, method=6)
    print('vault', fg.size, '置き場所（部屋の座標）', 1424 - 200, 200)
    return out


def hall():
    im = original('maps/1f/game_hall.webp').convert('RGB')
    w, h = im.size
    size = (w, h)
    mirror = ImageOps.mirror(im)
    out = im.copy()
    # 床：途中で切れていた明かりの映り込み
    out.paste(mirror, (0, 0), polygon(size, [(2030, 300), (2212, 300), (2214, 480), (2224, 640), (2224, 760), (2030, 760)], 14))
    # 奥の壁の柱と明かり・右の壁・その下の腰壁（扉の板の所まで）
    out.paste(mirror, (0, 0), polygon(size, [(2069, 0), (w, 0), (w, 200), (2208, 200), (2208, 485), (2162.5, 325), (2162.5, 336), (2069, 336)]))
    # 扉の枠と柱の間の無地の壁
    out.paste(im.crop((1962, 0, 2016, 330)), (2015, 0))
    out.paste(mirror, (0, 0), polygon(size, [(2012, 328), (2070, 328), (2070, 348), (2012, 348)], 2))
    # 右の壁の下：扉の板に隠れる所は暗い壁にして、床との境をまっすぐにする
    edge = lambda y: 2201.5 + (y - 330) * 35 / 520
    light = np.asarray(im).astype(np.float32) @ np.array([.3, .59, .11], np.float32)
    dark = Image.fromarray(np.stack([light * .30 + 10, light * .31 + 12, light * .40 + 20], -1).clip(0, 255).astype(np.uint8))
    out.paste(dark, (0, 0), polygon(size, [(2207, 205), (2207, 330), (edge(850), 850), (w + 1, 850), (w + 1, 205)]))
    line = polygon(size, [(edge(490), 490), (edge(850), 850), (edge(850) + 2, 850), (edge(490) + 2, 490)])
    out.paste(Image.new('RGB', size, (150, 104, 40)), (0, 0), line.point(lambda v: int(v * .8)))
    scene(out, 'maps/1f/game_hall.webp')
    print('hall')


def living():
    from scipy import ndimage, sparse
    from scipy.sparse import linalg
    im = original('maps/3f/living.webp').convert('RGB')
    x0, y0, x1, y1 = 651, 71, 912, 200
    # 貼った板（653,73〜910,192）の下に残っていた額の影まで、板を少し伸ばして覆う
    im.paste(im.crop((654, 74, 909, 191)).resize((x1 - x0, y1 - y0), Image.LANCZOS), (x0, y0))
    a = np.asarray(im).astype(np.float64)
    h, w = y1 - y0, x1 - x0
    # 四角の縁での外と内の色の差を、中へなだらかに広げて足す（縁の差だけが消え、木目は残る）
    idx = np.arange(h * w).reshape(h, w)
    A = sparse.lil_matrix((h * w, h * w))
    b = np.zeros((h * w, 3))
    src = a[y0:y1, x0:x1]
    smooth = lambda v: ndimage.gaussian_filter1d(v, 3, axis=0)
    rim = {'t': smooth(a[y0 - 3:y0, x0:x1].mean(0) - src[:3].mean(0)), 'b': smooth(a[y1:y1 + 3, x0:x1].mean(0) - src[-3:].mean(0)),
           'l': smooth(a[y0:y1, x0 - 3:x0].mean(1) - src[:, :3].mean(1)), 'r': smooth(a[y0:y1, x1:x1 + 3].mean(1) - src[:, -3:].mean(1))}
    for y in range(h):
        for x in range(w):
            i = idx[y, x]
            A[i, i] = 4
            for yy, xx, k, at in ((y - 1, x, 't', x), (y + 1, x, 'b', x), (y, x - 1, 'l', y), (y, x + 1, 'r', y)):
                if 0 <= yy < h and 0 <= xx < w:
                    A[i, idx[yy, xx]] = -1
                else:
                    b[i] += rim[k][at]
    solve = linalg.factorized(A.tocsc())
    add = np.stack([solve(b[:, c]) for c in range(3)], -1).reshape(h, w, 3)
    a[y0:y1, x0:x1] = np.clip(src + add, 0, 255)
    scene(Image.fromarray(a.round().astype(np.uint8)), 'maps/3f/living.webp')
    print('living')


if __name__ == '__main__':
    for name in sys.argv[1:] or ['vault', 'hall', 'living']:
        globals()[name]()
