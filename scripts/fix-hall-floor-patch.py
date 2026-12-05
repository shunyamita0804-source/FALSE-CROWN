"""ゲームホールの手前の壁のすぐ上の床に残っていた、切り貼りの跡の四角（2026-12-05 本人「切って取られたような、四角形みたいな黒い薄いのがある」）を消す。
前の扉・壁を消した時に貼った床で、上の縁の線と色・継ぎ目のずれが見えていた所：
真ん中の低い壁の上（x 760〜1404）、監獄棟の門の枠の上の細い帯（x 1404〜1750、y 909 まで）、右の低い壁の上（x 1810〜2120）。
それぞれ真上の床（100px 上）で塗り直し、すぐ上の 24px は本物の床どうしを混ぜてなじませる（下の端は手前の壁の前景 y 989〜／門の枠に隠れる）。
右の端（x 2120〜）は右の壁の灯りの映り込みがある元の床で、そのまま残す（境目は前からある）。
python3 scripts/fix-hall-floor-patch.py（一度だけ。元の絵は git の履歴に残る）
"""
from pathlib import Path
from PIL import Image
import numpy as np

P = Path(__file__).resolve().parent.parent / 'public/assets/maps/1f/game_hall.png'
UP, FEATHER, TOP = 100, 24, 895
# (x の始め, x の終わり, y の終わり)
REGIONS = [(760, 1404, 1000), (1404, 1750, 909), (1810, 2120, 1000)]

im = Image.open(P)
mode = im.mode
a = np.asarray(im.convert('RGBA')).astype(np.float32)
out = a.copy()
for x0, x1, y1 in REGIONS:
    # 上の縁：本物の床どうし（その行と 100px 上の行）を混ぜてなじませる
    for y in range(TOP - FEATHER, TOP):
        k = (y - (TOP - FEATHER)) / FEATHER
        out[y, x0:x1] = a[y, x0:x1] * (1 - k) + a[y - UP, x0:x1] * k
    # 貼った床の所：100px 上の床
    for y in range(TOP, y1):
        out[y, x0:x1] = a[y - UP, x0:x1]
Image.fromarray(out.clip(0, 255).astype(np.uint8), 'RGBA').convert(mode).save(P, optimize=True)
print('ok', P)
