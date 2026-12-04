# シルエットの、チームごとに見せる部分を選ぶ（scripts/cin_sil_crops_team.json を書く）。
# 使い方: python3 scripts/gen-cin-sil-crops.py
# 1 段階目（3 倍）・2 段階目（1.7 倍）とも、枠 0 は前に目で確認した位置（cin_sil_crops.json）、枠 1・2 は形の縁がよく入る所を、互いに離して選ぶ。
import json, os
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
base = json.load(open(os.path.join(HERE, 'cin_sil_crops.json'), encoding='utf-8'))
N = 64
out = {}
for nm, cr in base.items():
  im = Image.open(os.path.join(ROOT, 'public/assets/cin/sil', f'sil_{nm}.png')).convert('RGBA').resize((N, N))
  a = [[im.getpixel((x, y))[3] / 255 for x in range(N)] for y in range(N)]
  def cover(cx, cy, z):
    w = 1 / z
    x0, y0 = int((cx - w / 2) * N), int((cy - w / 2) * N)
    x1, y1 = int((cx + w / 2) * N), int((cy + w / 2) * N)
    xs = [a[y][x] for y in range(max(0, y0), min(N, y1)) for x in range(max(0, x0), min(N, x1))]
    return sum(xs) / max(1, len(xs))
  stages = []
  for k, z in enumerate((3.0, 1.7)):
    lo, hi = 1 / (2 * z), 1 - 1 / (2 * z)
    first = cr[k]
    pts = []
    for i in range(21):
      for j in range(21):
        cx, cy = lo + (hi - lo) * i / 20, lo + (hi - lo) * j / 20
        c = cover(cx, cy, z)
        if 0.18 <= c <= 0.7: pts.append((abs(c - 0.42), cx, cy))
    pts.sort()
    chosen = [first]
    md = 0.3 if z >= 3 else 0.16
    for (_, cx, cy) in pts:
      if all(((cx - p['x']) ** 2 + (cy - p['y']) ** 2) ** 0.5 >= md for p in chosen):
        chosen.append({'x': round(cx, 3), 'y': round(cy, 3), 'z': z})
      if len(chosen) == 3: break
    while len(chosen) < 3: chosen.append(first)
    stages.append(chosen)
  out[nm] = stages
json.dump(out, open(os.path.join(HERE, 'cin_sil_crops_team.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), 'pictures')
