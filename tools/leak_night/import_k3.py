#!/usr/bin/env python3
"""水漏れの夜の絵の取り込み：python3 import_k3.py <K1.png K2.png K3.png のあるフォルダ>（2026-12-28 納品の FALSE_CROWN_1228_K_leak）"""
import os, sys
from PIL import Image
src = sys.argv[1]
pub = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/')
for a, b in (('K1', 'leak_room'), ('K2', 'leak_stay')):
    Image.open(f'{src}/{a}.png').convert('RGB').save(f'{pub}cg/night/{b}.webp', quality=86, method=6)
sheet = Image.open(f'{src}/K3.png').convert('RGBA')
# 3×2 のコマ → 名前と、ゲームで見せる幅（保存は 2 倍）
for i, (n, w) in enumerate((('futon', 250), ('futon_folded', 120), ('bucket', 76), ('basin', 96), ('puddle_l', 230), ('puddle_s', 130))):
    c = sheet.crop((i % 3 * 512, i // 3 * 512, i % 3 * 512 + 512, i // 3 * 512 + 512))
    # 背景に残ったごく薄い色を消してから、絵の範囲で切る
    c.putalpha(c.getchannel('A').point(lambda v: 0 if v < 14 else v))
    c = c.crop(c.getchannel('A').getbbox())
    k = min(1, w * 2 / c.width)
    c = c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)
    # 水たまりは、床の模様が透ける濃さにする
    if n.startswith('puddle'): c.putalpha(c.getchannel('A').point(lambda v: v * 62 // 100))
    c.save(f'{pub}props/leak/{n}.webp', quality=92, method=6)
    print(n, c.size, 'game', w, round(w * c.height / c.width))
