#!/usr/bin/env python3
"""
public/assets/ の PNG を、見た目の変わらない WebP（無劣化・透明な所の色も元のまま）に置き換える（2026-12-10、公開データの 1GB 上限と端末の通信量の対策）。

- 変換した WebP を読み戻し、全画素が元の PNG と同じ時だけ置き換える（違えば PNG のまま）。WebP の方が大きい時も PNG のまま。
- コードは拡張子を選ばない（assets/registry.ts の assetFile が png → webp → jpg の順に探す）ので、参照の書き換えは要らない。
  ただし、ファイル名を拡張子つきで直接書いている所（src・index.html・vite.config.ts に「名前.png」が出てくる物）は変換しない。
- 外す物：アップ絵（characters/*/portrait_*、別の作業で WebP 化）、PANDEMIC ARK の絵（ui/ark、作り直し中）。
- 新しく届いた PNG を入れた後にもう一度走らせる：python3 -I scripts/to-webp.py  （--dry で一覧だけ）
- 部屋や画面の大きい背景は、続けて python3 -I scripts/shrink-scenes.py も走らせる（無劣化のままだと 1 枚 2〜3MB になる）
"""
import io, os, re, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ASSETS = os.path.join(ROOT, 'public', 'assets')
SKIP = [re.compile(p) for p in (r'^characters/[^/]+/portrait_', r'^ui/ark/', r'^ui/logo/app_icon\.png$')]


def referenced_names():
    """拡張子つきで直接書かれている PNG の名前"""
    names = set()
    targets = [os.path.join(ROOT, 'index.html'), os.path.join(ROOT, 'vite.config.ts')]
    for d, _, fs in os.walk(os.path.join(ROOT, 'src')):
        targets += [os.path.join(d, f) for f in fs]
    for t in targets:
        try:
            txt = open(t, encoding='utf-8', errors='ignore').read()
        except OSError:
            continue
        names.update(re.findall(r'([A-Za-z0-9_\-@.]+\.png)\b', txt))
    return names


def convert(path):
    rel = os.path.relpath(path, ASSETS).replace(os.sep, '/')
    try:
        im = Image.open(path)
        icc = im.info.get('icc_profile')
        im.load()
        if im.mode not in ('RGB', 'RGBA'):
            im = im.convert('RGBA' if ('transparency' in im.info or im.mode in ('LA', 'PA', 'P')) else 'RGB')
        buf = io.BytesIO()
        kw = dict(lossless=True, quality=100, method=4, exact=True)
        if icc:
            kw['icc_profile'] = icc
        im.save(buf, 'WEBP', **kw)
        data = buf.getvalue()
        back = Image.open(io.BytesIO(data))
        back.load()
        if back.convert(im.mode).tobytes() != im.tobytes():
            return rel, 'diff', 0, 0
        a = os.path.getsize(path)
        if len(data) >= a:
            return rel, 'bigger', a, len(data)
        with open(path[:-4] + '.webp', 'wb') as f:
            f.write(data)
        os.remove(path)
        return rel, 'ok', a, len(data)
    except Exception as e:  # noqa: BLE001
        return rel, f'error {e}', 0, 0


def main():
    dry = '--dry' in sys.argv
    refs = referenced_names()
    todo, kept = [], []
    for d, _, fs in os.walk(ASSETS):
        for f in fs:
            if not f.endswith('.png'):
                continue
            p = os.path.join(d, f)
            rel = os.path.relpath(p, ASSETS).replace(os.sep, '/')
            if any(r.search(rel) for r in SKIP) or f in refs:
                kept.append(rel)
                continue
            if os.path.exists(p[:-4] + '.webp'):
                kept.append(rel + ' (同じ名前の webp あり)')
                continue
            todo.append(p)
    print(f'変換する PNG {len(todo)} 枚、変換しない PNG {len(kept)} 枚')
    if dry:
        for k in kept:
            print('  keep', k)
        return
    a = b = 0
    bad = []
    with ProcessPoolExecutor() as ex:
        for rel, st, x, y in ex.map(convert, todo, chunksize=4):
            if st == 'ok':
                a += x; b += y
            else:
                bad.append((rel, st))
    print(f'置き換え {len(todo) - len(bad)} 枚：{a / 1e6:.1f}MB → {b / 1e6:.1f}MB')
    for rel, st in bad:
        print('  そのまま', rel, st)


if __name__ == '__main__':
    main()
