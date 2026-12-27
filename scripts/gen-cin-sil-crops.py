# シルエットの、チームごとに見せる部分を選ぶ（scripts/cin_sil_crops_team.json を書く）。
# 使い方: python3 scripts/gen-cin-sil-crops.py
# 1 段階目（3 倍）・2 段階目（1.7 倍）とも、形の縁がよく入る所を、互いに離して 3 つ選ぶ。枠 0 は cin_sil_crops.json にも書く。
# 絵を描き直した（12-27）ので、枠 0 も今の絵から選び直す。塗りつぶしだけ・ほぼ空白の所は手がかりにならないので選ばない。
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
  def edge(cx, cy, z):
    w = 1 / z
    x0, y0 = max(0, int((cx - w / 2) * N)), max(0, int((cy - w / 2) * N))
    x1, y1 = min(N - 1, int((cx + w / 2) * N)), min(N - 1, int((cy + w / 2) * N))
    return sum(abs(a[y][x] - a[y][x + 1]) + abs(a[y][x] - a[y + 1][x]) for y in range(y0, y1) for x in range(x0, x1)) / (4 * N * w) / 4
  stages = []
  for k, z in enumerate((3.0, 1.7)):
    lo, hi = 1 / (2 * z), 1 - 1 / (2 * z)
    pts = []
    for i in range(21):
      for j in range(21):
        cx, cy = lo + (hi - lo) * i / 20, lo + (hi - lo) * j / 20
        c = cover(cx, cy, z)
        if 0.12 <= c <= 0.75: pts.append((abs(c - 0.42) - (0 if z >= 3 else 0.4) * edge(cx, cy, z), cx, cy))
    pts.sort()
    chosen = []
    md = 0.3 if z >= 3 else 0.16
    while len(chosen) < 3 and md > 0.05:  # 細長い絵で離して 3 つ取れない時は、少しずつ近づける
      chosen = []
      for (_, cx, cy) in pts:
        if all(((cx - p['x']) ** 2 + (cy - p['y']) ** 2) ** 0.5 >= md for p in chosen):
          chosen.append({'x': round(cx, 3), 'y': round(cy, 3), 'z': z})
        if len(chosen) == 3: break
      md *= 0.85
    while len(chosen) < 3: chosen.append(chosen[0])
    cr[k] = chosen[0]
    stages.append(chosen)
  out[nm] = stages
json.dump(base, open(os.path.join(HERE, 'cin_sil_crops.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(out, open(os.path.join(HERE, 'cin_sil_crops_team.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
# 問題の表の切り抜きだけを差し替える（ヒントと候補は変えない）
for f in ('cin_questions.json', 'cin_questions_en.json'):
  p = os.path.join(ROOT, 'src/data', f)
  raw = open(p, encoding='utf-8').read(); d = json.loads(raw)
  def walk(o):
    if isinstance(o, dict):
      if str(o.get('id', '')).startswith('sil_') and 'pic' in o:
        nm = o['pic']['src'][4:-4]
        o['pic']['crops'] = base[nm]
        if 'crops' in o: o['crops'] = out[nm]
      for v in o.values(): walk(v)
    elif isinstance(o, list):
      for v in o: walk(v)
  walk(d)
  ind = 1 if raw.startswith('{\n ') else None
  new = json.dumps(d, ensure_ascii=False, indent=ind, separators=None if ind else ((',', ':') if '": ' not in raw[:300] else (', ', ': ')))
  open(p, 'w', encoding='utf-8').write(new + ('\n' if raw.endswith('\n') else ''))
print(len(out), 'pictures')
