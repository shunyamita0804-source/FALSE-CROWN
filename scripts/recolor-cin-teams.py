"""インサイトのチームの紋章・くじの札の色を外す（2026-12-06 本人：答え 3 つを赤・青・緑で呼ぶので、チームは色で分けず A・B・C の文字で）。
3 枚とも同じ紺の鋼色にそろえる。
元の絵（A 青・B 青緑・C 紫）は resources/ui_original/cin_team_colors_1206/。金の縁（色相 30〜60°）は触らない。
リポジトリの根で python3 scripts/recolor-cin-teams.py"""
import colorsys, os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'resources/ui_original/cin_team_colors_1206')
DST = os.path.join(ROOT, 'public/assets/ui/v11/cin')
# 元の色相 → 新しい色相（度）と彩度の倍率
JOBS = {'a': (215, 220, 0.22), 'b': (165, 220, 0.22), 'c': (280, 220, 0.22)}

def hue_dist(a, b):
    d = abs(a - b) % 360
    return min(d, 360 - d)

for t, (src_h, dst_h, sat) in JOBS.items():
    for kind in ('cn_team', 'cn_lot'):
        im = Image.open(os.path.join(SRC, f'{kind}_{t}.png')).convert('RGBA')
        px = im.load()
        w, h = im.size
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                hh, ss, vv = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
                if ss < 0.18 or hue_dist(hh * 360, src_h) > 45:
                    continue
                nh = ((hh * 360 - src_h) + dst_h) % 360 / 360
                # 赤・緑は同じ明るさでも暗く見えるので少し持ち上げる
                nv = min(1.0, vv * {'a': 1.0, 'b': 1.12, 'c': 0.98}[t])
                nr, ng, nb = colorsys.hsv_to_rgb(nh, min(1.0, ss * sat), nv)
                px[x, y] = (round(nr * 255), round(ng * 255), round(nb * 255), a)
        im.save(os.path.join(DST, f'{kind}_{t}.png'))
print('ok')
