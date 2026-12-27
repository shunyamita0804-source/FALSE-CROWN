#!/usr/bin/env python3
"""部屋の物の絵の「見える範囲」を測り、src/data/mark_boxes.json に書く。

調べる印（▽）は、物の絵の見える範囲の中央に出す（src/world/maps.ts の inspectMark）。
絵の枠には影や透明な余白があり、枠の中央と見た目の中央がずれるため、絵そのものから測る。

使い方：python3 scripts/make-mark-boxes.py
部屋の物の絵を足した・差し替えた時に流す（tests/mark_center.test.ts が、流し忘れを教える）。

値は [左, 上, 右, 下, ファイルの大きさ]。左〜下は絵の幅・高さを 1000 とした位置。
"""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/data/mark_boxes.json'
TABLES = ['furniture.json', 'belongings.json', 'prison_table4.json', 'prison_arena_lift.json']
SOLID = 160  # これより薄い所は影・にじみとして数えない


def images() -> list[str]:
    """部屋に置く物の絵の一覧：家具と私物の表（src/data）と、部屋に重ねる絵（maps.ts）。影と光の絵は除く"""
    out: set[str] = set()
    for f in TABLES:
        out |= set(re.findall(r'"img": ?"(props/[^"]+)"', (ROOT / 'src/data' / f).read_text()))
    maps = (ROOT / 'src/world/maps.ts').read_text().replace('${P}', 'props/prison_wc/')
    out |= set(re.findall(r"image: ?['`](props/[^'`$]+)['`]", maps))
    return sorted(i for i in out if not re.search(r'shadow|glow|light|lamp', i) and (ROOT / f'public/assets/{i}.webp').exists())


def measure(img: str) -> list[int] | None:
    path = ROOT / f'public/assets/{img}.webp'
    with Image.open(path) as im:
        box = im.convert('RGBA').getchannel('A').point(lambda a: 255 if a >= SOLID else 0).getbbox()
        if not box:
            return None
        w, h = im.size
    return [round(box[0] / w * 1000), round(box[1] / h * 1000), round(box[2] / w * 1000), round(box[3] / h * 1000), path.stat().st_size]


def main() -> None:
    names = images()
    with ThreadPoolExecutor() as ex:
        found = {n: b for n, b in zip(names, ex.map(measure, names)) if b}
    lines = ',\n'.join(f'  {json.dumps(n)}: {json.dumps(b, separators=(",", ":"))}' for n, b in found.items())
    OUT.write_text('{\n' + lines + '\n}\n')
    print(f'{len(found)} 枚を測って {OUT.relative_to(ROOT)} に書きました')


if __name__ == '__main__':
    main()
