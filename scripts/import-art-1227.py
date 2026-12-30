"""12-27 の納品（FALSE_CROWN_1227_art.zip：G1・G2・S1〜S3・P1・P2）を取り込む。
使い方: python3 -I scripts/import-art-1227.py <納品フォルダ>
- G：遊戯室の卓 2 台と椅子。マゼンタを抜き、前と同じ大きさ・場所に置く。床の影は別の絵（set_shadow_l・r）に分ける（調べる時の光が床まで光らないように）
- S：大学生（student）・有名大学の学生（elite）・会社役員（exec）の個室の私物。上の段が男性、下の段が女性
- P：クラウン・ホールデムの全画面の幕の背景（ui/stage/pk・pk_talk）
"""
import json, os, sys
import numpy as np
FX, FY = 356, 290  # 荷物の足元の中心（import-belongings.py の FOOT と同じ）
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSET = os.path.join(ROOT, 'public/assets')
SRC = sys.argv[1]

def key(im, glass=None):
    """マゼンタを抜いて、透過の色を逆算する。ピンクの物を薄くしないよう、逆算は背景から 4px の内だけ。glass の四角の中は全部（透明なガラス）"""
    c = np.asarray(im.convert('RGB')).astype(float)
    m = (np.minimum(c[..., 0], c[..., 2]) - c[..., 1]) / 248
    near = np.asarray(Image.fromarray(((m > .5) * 255).astype('uint8')).filter(ImageFilter.MaxFilter(9))) > 0
    if glass:
        near[glass[1]:glass[3], glass[0]:glass[2]] = True
    a = np.where(near, 1 - np.clip((m - .03) / .92, 0, 1), 1)
    bg = np.array([253., 1., 252.])
    rgb = np.clip((c - (1 - a[..., None]) * bg) / np.maximum(a, .02)[..., None], 0, 255)
    spill = np.where(near, np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1] - 6, 0, 255), 0)
    rgb[..., 0] -= spill; rgb[..., 2] -= spill
    a[a < .03] = 0
    return np.dstack([rgb, a * 255])

def fit(arr, w, h):
    """透過の色をにじませずに縮める"""
    a = arr[..., 3:] / 255
    pm = [Image.fromarray((arr[..., i] * a[..., 0]).astype('float32')).resize((w, h), Image.LANCZOS) for i in range(3)]
    al = np.clip(np.asarray(Image.fromarray(a[..., 0].astype('float32')).resize((w, h), Image.LANCZOS)), 0, 1)
    rgb = np.dstack([np.asarray(p) for p in pm]) / np.maximum(al, .01)[..., None]
    al[al < .02] = 0
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).round().astype('uint8'), 'RGBA')

def trim(arr):
    on = arr[..., 3] > 40
    on = np.asarray(Image.fromarray((on * 255).astype('uint8')).filter(ImageFilter.MedianFilter(3))) > 0  # 点のごみは数えない
    ys, xs = np.where(on)
    return arr[ys.min():ys.max() + 1, xs.min():xs.max() + 1]

def save(im, rel):
    p = os.path.join(ASSET, rel + '.webp'); os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p, lossless=True, quality=100, method=6)

# ---------- 遊戯室 ----------
fpath = os.path.join(ROOT, 'src/data/furniture.json')
F = json.load(open(fpath, encoding='utf-8'))
props = F['rooms']['game_room']['props']
g1, g2 = key(Image.open(f'{SRC}/G1.png')), key(Image.open(f'{SRC}/G2.png'))
tables = {'l': trim(g1[:, :768]), 'r': trim(g1[:, 768:])}
front, side, back = trim(g2[:, :500]), trim(g2[:, 500:1020]), trim(g2[:, 1020:])
TW, CH = 272, .352  # 卓の横幅、椅子の縮め方（前の絵の背もたれの幅に合わせた）
CX = {'l': 804.5, 'r': 1468}  # 卓の中心
def put(pid, arr, w, cx=None, left=None, right=None, top=None, foot=None):
    h = round(arr.shape[0] * w / arr.shape[1])
    x = round(cx - w / 2) if cx is not None else left if left is not None else right - w
    y = top if top is not None else foot - h
    save(fit(arr, w, h), f'props/gameroom/{pid}')
    p = next(q for q in props if q['id'] == pid)
    p.update(x=x, y=y, w=w, h=h)
    return p
for s in 'lr':
    cx, size = CX[s], lambda a: round(a.shape[1] * CH)
    t = put(f'table_{s}', tables[s], TW, cx=cx, top=551)
    n = put(f'chair_n_{s}', front, size(front), cx=cx, top=466)
    w = put(f'chair_w_{s}', side, size(side), right=round(cx - 121), foot=778)
    e = put(f'chair_e_{s}', side[:, ::-1], size(side), left=round(cx + 121), foot=778)
    b = put(f'chair_s_{s}', back, size(back), cx=cx, foot=884)
    # 床の影：足元に薄い楕円。ふちはぼかす
    X0, Y0, W, H = round(cx) - 270, 640, 540, 280
    m = Image.new('L', (W, H), 0); d = ImageDraw.Draw(m)
    for p, x0, x1, y0, y1 in [(t, 4, 4, 712, 814), (w, 8, 0, 742, 786), (e, 0, 8, 742, 786), (b, 0, 0, 846, 892)]:
        d.ellipse([p['x'] + x0 - X0, y0 - Y0, p['x'] + p['w'] - x1 - X0, y1 - Y0], fill=255)
    a = m.filter(ImageFilter.GaussianBlur(9)).point(lambda v: round(v * .30))
    sh = Image.new('RGBA', (W, H), (70, 28, 10, 0)); sh.putalpha(a)
    pid = f'set_shadow_{s}'; save(sh, f'props/gameroom/{pid}')
    props[:] = [q for q in props if q['id'] != pid]
    props.insert(0, {'id': pid, 'x': X0, 'y': Y0, 'w': W, 'h': H, 'depth': 10, 'img': f'props/gameroom/{pid}'})
json.dump(F, open(fpath, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# ---------- 個室の私物 ----------
bpath = os.path.join(ROOT, 'src/data/belongings.json')
B = json.load(open(bpath, encoding='utf-8'))
def shadow(im, w):  # import-belongings.py の make_shadow と同じ濃さ
    m = Image.new('L', (w, 18), 0)
    ImageDraw.Draw(m).ellipse([4, 4, w - 5, 13], fill=255)
    a = m.filter(ImageFilter.GaussianBlur(2.5)).point(lambda v: round(v * .38))
    out = Image.new('RGBA', (w, 18), (20, 12, 6, 0)); out.putalpha(a); return out
# 名前と、入れる四角（横・縦）。形はくずさない
DESK = [(971, 544), (1014, 548), (1055, 545)]
SETS = {
    ('S1', 'student'): [[('bag', 60, 82), ('laptop', 40, 32), ('textbook', 32, 33), ('bottle', 18, 34), ('hoodie', 66, 58)],
                        [('bag', 58, 80), ('notebook', 34, 34), ('pencase', 36, 30), ('cafe', 32, 32), ('cardigan', 66, 58)]],
    ('S2', 'elite'): [[('bag', 62, 78), ('oldbook', 36, 34), ('geometry', 40, 32), ('glasses', 34, 30), ('pajama', 66, 60)],
                      [('bag', 62, 78), ('oldbooks', 38, 34), ('compass', 34, 32), ('sphere', 26, 34), ('pajama', 66, 60)]],
    ('S3', 'exec'): [[('bag', 74, 78), ('folio', 38, 32), ('necktie', 32, 32), ('award', 26, 34), ('jacket', 68, 60)],
                     [('bag', 58, 84), ('tablet', 40, 32), ('pearls', 34, 34), ('watch', 24, 34), ('jacket', 68, 60)]],
}
for (f, job), rows in SETS.items():
    # 会社役員のガラスのたてだけは、中まで背景が透けているので全部逆算する
    arr = key(Image.open(f'{SRC}/{f}.png'), (925, 90, 1175, 440) if f == 'S3' else None)
    if f == 'S3':  # 透け過ぎて机の上で消えるので、たての面にうすい青白を残す
        box = arr[90:440, 925:1175]; al = box[..., 3:] / 255
        poly = Image.new('L', (250, 350), 0); ImageDraw.Draw(poly).polygon([(56, 98), (201, 27), (223, 45), (202, 284), (60, 272)], fill=255)
        base = np.asarray(poly)[..., None] / 255 * .42
        out = al + base * (1 - al)
        box[..., :3] = (box[..., :3] * al + np.array([205., 222., 236.]) * base * (1 - al)) / np.maximum(out, .01)
        box[..., 3:] = out * 255
    for g, names, y0 in zip('mf', rows, (0, 512)):
        owner, tail, items = f'hero_{g}_{job}', f'{job}_{g}', []
        # マスの境目の近くで、物が一番少ない列で切る
        cols = (arr[y0:y0 + 512, :, 3] > 40).sum(0)
        cut = [0] + [min(range(c - 45, c + 46), key=lambda x: (cols[max(0, x - 3):x + 4].sum(), abs(x - c))) for c in (307, 614, 922, 1229)] + [1536]
        for i, (name, bw, bh) in enumerate(names):
            a = trim(arr[y0:y0 + 512, cut[i]:cut[i + 1]])
            k = min(bw / a.shape[1], bh / a.shape[0]); w, h = round(a.shape[1] * k), round(a.shape[0] * k)
            if i == 0:
                pid, x, y, dep = f'baggage_{tail}', round(FX - w / 2), FY - h, FY
                sw = w - 6; sh = f'baggage_{tail}_shadow'
                save(shadow(None, sw), f'props/belongings/{owner}/{sh}')
                items.append({'id': sh, 'x': round(FX - sw / 2), 'y': FY - 12, 'w': sw, 'h': 18, 'depth': 10, 'img': f'props/belongings/{owner}/{sh}'})
                col = [[FX - w / 2 + 6, FY - 14], [FX + w / 2 - 6, FY - 14], [FX + w / 2 - 6, FY], [FX - w / 2 + 6, FY]]
            elif i < 4:
                pid, (x, y), dep = f'desk_{name}_{tail}', DESK[i - 1], 635
            else:
                pid, x, y, dep = f'bed_{name}_{tail}', 180, 391, 585
            save(fit(a, w * 2, h * 2), f'props/belongings/{owner}/{pid}')  # ゲームが 1.3〜1.4 倍で見せるので、絵は 2 倍の細かさ
            items.append({'id': pid, 'x': x, 'y': y, 'w': w, 'h': h, 'depth': dep, 'img': f'props/belongings/{owner}/{pid}'})
        B['owners'][owner] = {'props': items, 'colliders': [{'id': f'baggage_{tail}', 'poly': col}]}
B['owners'] = dict(sorted(B['owners'].items()))
json.dump(B, open(bpath, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# ---------- ポーカーの幕 ----------
for f, n in (('P1', 'pk'), ('P2', 'pk_talk')):
    Image.open(f'{SRC}/{f}.png').convert('RGB').save(f'{ASSET}/ui/stage/{n}.webp', quality=86, method=6)
