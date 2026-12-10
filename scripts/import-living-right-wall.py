#!/usr/bin/env python3
"""
リビングの右の壁を「薄い壁＋扉 1 枚ずつ」に差し替える（2026-12-11、建物② 納品 リビングの右の壁_薄い壁と扉_1210 v2）。
本人「左の壁の廊下の扉と同じ形にして」。納品物は resources/living_right_1210/（placement.json つき）。

- 背景 maps/3f/living の x3072〜3584 を living_right_v2.png に置き換える（左 228 列は元と同じ画素）。
- 手前の壁 props/living/front_wall_foreground の x3072〜3584 を front_wall_foreground_right_v2.png に置き換える（重ねずに入れ替え）。
- トイレ・シャワーの扉（props/living/door_{toilet,shower}_{closed,open}）を 64×234 の新しい絵に。位置は furniture.json（手で直す）。
どれも無劣化 WebP。もう一度走らせても同じ結果（元の絵は git の履歴）。
"""
import io
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
A = ROOT / 'public/assets'
SRC = ROOT / 'resources/living_right_1210/assets'


def save(im: Image.Image, path: Path) -> None:
    im.save(path, 'WEBP', lossless=True, quality=100, method=6, exact=True)
    print('wrote', path.relative_to(ROOT), path.stat().st_size)


bg = Image.open(A / 'maps/3f/living.webp').convert('RGB')
bg.paste(Image.open(SRC / 'living_right_v2.png').convert('RGB'), (3072, 0))
save(bg, A / 'maps/3f/living.webp')

fg = Image.open(A / 'props/living/front_wall_foreground.webp').convert('RGBA')
fg.paste(Image.open(SRC / 'foreground/front_wall_foreground_right_v2.png').convert('RGBA'), (3072, 0))
save(fg, A / 'props/living/front_wall_foreground.webp')

for n in ('door_toilet_closed', 'door_toilet_open', 'door_shower_closed', 'door_shower_open'):
    save(Image.open(SRC / f'parts/{n}.png').convert('RGBA'), A / f'props/living/{n}.webp')
