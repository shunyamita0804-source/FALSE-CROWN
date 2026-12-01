#!/usr/bin/env python3
"""受付室・会議室 A・会議室 BC の「照明を消した絵」（個人用 3、FALSE_CROWN_Lights_Off_v1、2026-12-01）を取り込む。

納品は今の背景（1280×720）の左 (0..1080) と右 (200..1280) を 1536×1024 に拡大して編集した絵 6 枚。
縮めて元と比べ、照明とそのにじみ（差の大きい所）だけを納品の画素、それ以外は元の画素にして 1 枚の消した背景にする
（左右の重なり 200..1080 は真ん中 640 を境に左右を使い、境の前後 40px は混ぜる）。
横長の絵（中央 1280 が背景と同じ画素）があれば、同じ差を中央へ当てた横長の消した絵も作る。

使い方: python3 scripts/import-lights-off.py <納品フォルダ> [横長の絵のフォルダ（*_wide.png）]
出力: public/assets/maps/1f/<部屋>_off.png（と <部屋>_wide_off.png）
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]); WIDE = Path(sys.argv[2]) if len(sys.argv) > 2 else None
MAPS = ROOT / 'public/assets/maps/1f'
ROOMS = [('reception', 1, 2), ('meeting_a', 3, 4), ('meeting_bc', 5, 6)]

for room, li, ri in ROOMS:
    base = np.asarray(Image.open(MAPS / f'{room}.png').convert('RGB')).astype(np.float32)
    def half(i, side):
        f = next(SRC.glob(f'{i}_*_{side}_off.png'))
        return np.asarray(Image.open(f).convert('RGB').resize((1080, 720), Image.LANCZOS)).astype(np.float32)
    L, R = half(li, 'L'), half(ri, 'R')
    gen = base.copy()
    w = np.clip((np.arange(1280) - 600) / 80, 0, 1)[None, :, None]  # 0 = 左、1 = 右
    left = np.zeros_like(base); left[:, :1080] = L
    right = np.zeros_like(base); right[:, 200:] = R
    wl = 1 - w; wl[:, 1080:] = 0; wr = w.copy(); wr[:, :200] = 0
    gen = (left * wl + right * wr) / np.maximum(wl + wr, 1e-6)
    diff = np.abs(gen - base).max(2) > 24
    m = Image.fromarray((diff * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3))
    a = np.asarray(m).astype(np.float32)[..., None] / 255
    out = gen * a + base * (1 - a)
    Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(MAPS / f'{room}_off.png')
    print(room, 'changed px', int(diff.sum()))
    if WIDE and (WIDE / f'{room}_wide.png').exists():
        wide = np.asarray(Image.open(WIDE / f'{room}_wide.png').convert('RGB')).astype(np.float32)
        c = wide[:, 200:1480]
        wide[:, 200:1480] = out * a + c * (1 - a)
        Image.fromarray(wide.clip(0, 255).astype(np.uint8)).save(MAPS / f'{room}_wide_off.png')
        print(' wide', room)
