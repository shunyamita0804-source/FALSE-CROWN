"""手前の壁の前景（2026-11-30 建物担当の納品）が背景と同じ画素か、歩けるマスの人物がどれだけ隠れるかを確かめる。
使い方: python3 -I scripts/check-front-wall.py
"""
import sys
from PIL import Image
import numpy as np

CASES = [
    ('リビング', 'public/assets/maps/3f/living.png', 'public/assets/props/living/front_wall_foreground.png', 943),
    ('ゲームホール', 'public/assets/maps/1f/game_hall.png', 'public/assets/props/hall/front_wall_foreground.png', 896),
    # 2026-12-01 scripts/fore-cut.py で作った前景（床を外した）
    ('遊戯室', 'public/assets/maps/3f/game_room.png', 'public/assets/props/gameroom/front_wall_foreground.png', 900),
    ('玄関側', 'public/assets/maps/3f/entrance_side.png', 'public/assets/props/entrance_side/front_wall_foreground.png', 880),
]
bad = 0
for name, bgp, fgp, y0 in CASES:
    bg = np.asarray(Image.open(bgp).convert('RGBA')).astype(int)
    fg = np.asarray(Image.open(fgp).convert('RGBA')).astype(int)
    h = fg.shape[0]
    region = bg[y0:y0 + h]
    m = fg[..., 3] > 0
    diff = np.abs(region[..., :3] - fg[..., :3]).max(-1)[m].max() if m.any() else 0
    alpha = sorted(set(np.unique(fg[..., 3]).tolist()))
    ok = diff == 0 and y0 + h == bg.shape[0] and fg.shape[1] == bg.shape[1]
    bad += not ok
    print(f'{name}: 前景 {fg.shape[1]}x{h} を y={y0} に置く。不透明 {int(m.sum())} 画素、背景との最大差 {diff}、透明度の値 {alpha[:3]}… {"OK" if ok else "NG"}')
sys.exit(1 if bad else 0)
