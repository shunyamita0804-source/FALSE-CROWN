#!/usr/bin/env python3
"""大きい場面の絵（部屋の背景・画面の背景）を、見た目の変わらない高画質の WebP に縮める（2026-12-23、公開データの 1GB 上限の対策）。
使い方: python3 -I scripts/shrink-scenes.py [--dry]   （新しい部屋・背景を足した後に走らせる。何度走らせても、縮めた物は二度と触らない）
初回だけ、変換に使う npm の sharp を ~/.cache/false-crown-sharp/ に入れる（ゲームの package.json には足さない）。

1. 場面の絵（SCENES の置き場にある、無劣化の WebP・PNG で 300KB を超える物）→ 画質 95 の WebP。
   WebP は色を縦横半分の細かさで持つので、そのままだと細い金の線がくすむ。sharp の smartSubsample で線の色を守る
   （Pillow の use_sharp_yuv は効かず、同じ絵が出る）。
   透明な所の形はそのまま残す。色の差の平均が MAX_MEAN（256 段階）を超える絵は縮めずに残す。
   人物・小物・ボタンなど小さい絵には使わない（線がにじむと目立ち、縮む量も少ない）。
2. 透明な所が多い絵（部屋の手前に重ねる絵など）→ 無劣化のまま、見えない所に残っていた色だけを捨てる。見える所は 1 画素も変わらない。

縮める前の無劣化の絵は git の履歴にある（2026-12-23 の分は git show e4fb4de8:public/assets/maps/... で取り出せる）。
絵を描き直す・切り出す時は、縮めた物ではなく元の絵から作る。
"""
import io, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageChops, ImageStat

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ASSETS = os.path.join(ROOT, 'public', 'assets')
SCENES = re.compile(r'^(maps/|backgrounds/|cg/|ui/background/|ui/v11/bg/|ui/v11/day12/morning_corridor\.|ui/games/arkconcepts/)')
SCENE_MIN = 300 * 1000
QUALITY = 95
SHARP = 'sharp@0.35.6'
SHARP_DIR = os.path.join(os.path.expanduser('~'), '.cache', 'false-crown-sharp')
ENCODE = """
const sharp = require('sharp');
const [src, quality] = process.argv.slice(1);
sharp(src).keepIccProfile().webp({ quality: Number(quality), alphaQuality: 100, smartSubsample: true, effort: 6 }).toBuffer()
  .then((b) => process.stdout.write(b)).catch((e) => { console.error(e); process.exit(1); });
"""
MAX_MEAN = 3.0
# 2 で書き直すのは、これだけ減る時だけ（小さな差のために絵を作り直さない）
TRIM_MIN = 30 * 1000


def install_sharp():
    if not os.path.isdir(os.path.join(SHARP_DIR, 'node_modules', 'sharp')):
        os.makedirs(SHARP_DIR, exist_ok=True)
        subprocess.run(['npm', 'install', '--prefix', SHARP_DIR, '--no-audit', '--no-fund', SHARP], check=True, stdout=subprocess.DEVNULL)


def encode_scene(path):
    env = {**os.environ, 'NODE_PATH': os.path.join(SHARP_DIR, 'node_modules')}
    return subprocess.run(['node', '-e', ENCODE, os.path.abspath(path), str(QUALITY)], env=env, check=True, capture_output=True).stdout


def lossless(path):
    if path.endswith('.png'):
        return True
    with open(path, 'rb') as f:
        return b'VP8L' in f.read(64)


def shrink(path):
    rel = os.path.relpath(path, ASSETS).replace(os.sep, '/')
    a = os.path.getsize(path)
    im = Image.open(path)
    im.load()
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGBA' if 'transparency' in im.info else 'RGB')
    if im.mode == 'RGBA' and im.getchannel('A').getextrema()[0] == 255:
        im = im.convert('RGB')
    icc = {'icc_profile': im.info['icc_profile']} if im.info.get('icc_profile') else {}
    buf = io.BytesIO()
    if SCENES.search(rel):
        if a <= SCENE_MIN:
            return None
        buf.write(encode_scene(path))
        back = Image.open(io.BytesIO(buf.getvalue())).convert(im.mode)
        diff = ImageChops.difference(im.convert('RGB'), back.convert('RGB'))
        # 見えている所だけで色の差を測る
        mask = im.getchannel('A').point(lambda v: 255 if v else 0) if im.mode == 'RGBA' else None
        mean = sum(ImageStat.Stat(diff, mask).mean) / 3
        if im.mode == 'RGBA' and back.getchannel('A').tobytes() != im.getchannel('A').tobytes():
            return rel, a, a, '透明な所の形が変わるので残す'
        if mean > MAX_MEAN:
            return rel, a, a, f'色の差 {mean:.2f} が大きいので残す'
        note = f'色の差 {mean:.2f}'
    else:
        if im.mode != 'RGBA' or path.endswith('.png') or a <= TRIM_MIN:
            return None
        im.save(buf, 'WEBP', lossless=True, quality=100, method=4, **icc)
        if a - len(buf.getvalue()) < TRIM_MIN:
            return None
        back = Image.open(io.BytesIO(buf.getvalue())).convert('RGBA')
        black = Image.new('RGBA', im.size)
        seen = im.getchannel('A').point(lambda v: 255 if v else 0)
        if Image.composite(im, black, seen).tobytes() != Image.composite(back, black, seen).tobytes():
            return rel, a, a, '見える所が変わるので残す'
        note = '見えない所の色を捨てた'
    data = buf.getvalue()
    if len(data) >= a:
        return None
    if '--dry' not in sys.argv:
        with open(os.path.splitext(path)[0] + '.webp', 'wb') as f:
            f.write(data)
        if path.endswith('.png'):
            os.remove(path)
    return rel, a, len(data), note


def main():
    install_sharp()
    todo = []
    for d, _, fs in os.walk(ASSETS):
        for f in fs:
            p = os.path.join(d, f)
            if f.endswith(('.webp', '.png')) and os.path.getsize(p) > TRIM_MIN and lossless(p):
                todo.append(p)
    todo.sort(key=os.path.getsize, reverse=True)
    with ProcessPoolExecutor() as ex:
        rows = [r for r in ex.map(shrink, todo, chunksize=4) if r]
    for rel, a, b, note in rows:
        print(f'{a / 1e6:6.2f}MB → {b / 1e6:6.2f}MB  {rel}  {note}')
    print(f'{len(rows)} 枚：{sum(r[1] for r in rows) / 1e6:.1f}MB → {sum(r[2] for r in rows) / 1e6:.1f}MB')


if __name__ == '__main__':
    main()
