"""12-27 の納品 A（FALSE_CROWN_1227_A_abyss.zip、奈落棟の部屋）を取り込む。使い方: python3 -I scripts/import-art-1227a.py <A のフォルダ>
- A1〜A5 は部屋の全体の絵。個室の中・灯り・手前の低い壁まで 1 枚に描いてあるので、床と壁の絵はそのまま背景にし、
  前からある部品（灯り・個室の前の壁・便器・低い壁など）は、同じ場所を今の背景から切り抜いて作り直す（重なっても継ぎ目が出ず、人との前後は変わらない）
- A6 扉と道具、A7 会場の柵、A8 門と横の柵。furniture.json・prison_arena_lift.json の門と横の柵の大きさも書く
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, 'public/assets')
SRC = sys.argv[1]
LZ = Image.LANCZOS
def op(n): return Image.open(f'{SRC}/{n}.png').convert('RGB')
def save(im, rel, **k): im.save(os.path.join(A, rel + '.webp'), **(k or dict(lossless=True, quality=100, method=4)))

# ---------- 部屋の全体 ----------
wc = lambda n: op(n).crop((0, 80, 1536, 944)).resize((1280, 720), LZ)
VEST, TOI, SHO = wc('A1'), wc('A2'), wc('A3')
def align(im, pts, wall=282):
    """奥の壁だけを横に少し伸び縮みさせ、個室の入口を扉の位置に合わせる。pts は（今の場所, 絵の場所）"""
    c = np.asarray(im).astype(float); d, s = zip(*pts)
    x = np.interp(np.arange(1280), d, s); i = np.clip(x.astype(int), 0, 1278); f = (x - i)[None, :, None]
    c[:wall] = c[:wall, i] * (1 - f) + c[:wall, i + 1] * f
    return Image.fromarray(c.round().astype('uint8'))
TOI = align(TOI, [(0, 0), (240, 240), (382, 381), (552, 552), (622, 622), (658, 658), (732, 728), (902, 900), (975, 975), (1279, 1279)])
SHO = align(SHO, [(0, 0), (240, 240), (377, 380), (539, 550), (622, 622), (658, 658), (742, 729), (904, 899), (975, 975), (1279, 1279)])
def unlamp(im, x0, x1, wall=286, off=-385):
    """まん中の灯りを消す（開いた引き戸がその場所に来るため）。明かりだまりを灯りの無い所の明るさまでならし、灯りの体は左の壁の石で埋める"""
    c = np.asarray(im).astype(float); h = 480
    ramp = lambda n, a, b, f: np.clip(np.minimum((np.arange(n) - a) / f, (b - np.arange(n)) / f), 0, 1)
    f32 = lambda v, r: np.asarray(Image.fromarray(v.astype('uint8')).filter(ImageFilter.GaussianBlur(r))).astype(float)
    def low(part, use, r=16):
        """ならした明るさ。use が 0 の所（灯りの体）は数えない"""
        p = lambda v: np.pad(v, ((50, 50), (50, 50)) + ((0, 0),) * (v.ndim - 2), 'edge')
        return f32(p(part * use[..., None]), r)[50:-50, 50:-50] / np.maximum(f32(p(use * 255), r)[50:-50, 50:-50, None] / 255, .02)
    tone = c[60:wall, 1050:1150].mean(axis=(0, 1)) * [1.14, 1.10, 1.05]
    here = c[:wall, x0:x1]; use = np.ones(here.shape[:2]); use[138:244, 612 - x0:668 - x0] = 0
    flat = here / np.maximum(low(here, use), 1) * tone
    src = c[:wall, x0 + off:x1 + off]; patch = src / np.maximum(low(src, np.ones(src.shape[:2])), 1) * tone
    body = (ramp(wall, 132, 250, 7)[:, None] * ramp(x1 - x0, 606 - x0, 674 - x0, 7)[None])[..., None]
    edge = np.minimum(ramp(x1 - x0, -1, x1 - x0, 14)[None], np.minimum((wall - np.arange(wall)) / 8, 1)[:, None])[..., None]
    c[:wall, x0:x1] = here * (1 - edge) + (flat * (1 - body) + patch * body) * edge
    floor = c[wall + 1:h, 500:780]; n = len(floor)
    want = low(c[wall + 1:h, 420:470], np.ones((n, 50))).mean(axis=1, keepdims=True)
    k = np.minimum(want / np.maximum(low(floor, np.ones(floor.shape[:2])), 1), 1)
    c[wall + 1:h, 500:780] = floor * (1 - (1 - k) * ramp(280, 0, 280, 40)[None, :, None] * np.clip((n - np.arange(n)) / 40, 0, 1)[:, None, None])
    return Image.fromarray(c.round().clip(0, 255).astype('uint8'))
TOI, SHO = unlamp(TOI, 555, 729), unlamp(SHO, 542, 739)
ARENA = op('A4').resize((1536, 1152), LZ, box=(85, 0, 85 + 1536 * 8 / 9, 1024))
ZERO = op('A5').resize((1152, 896), LZ, box=(110, 0, 110 + 1152 * 8 / 7, 1024))
for im, n in ((VEST, 'prison_wc_vestibule'), (TOI, 'prison_toilet_interior'), (SHO, 'prison_shower_interior'), (ARENA, 'prison_arena_v1'), (ZERO, 'cell_zero_v1')):
    save(im, f'maps/b1/{n}', quality=92, method=6)

def recut(bg, rel, x, y):
    """前の部品の形のまま、中身を今の背景の同じ場所に替える"""
    p = os.path.join(A, 'props', rel + '.webp')
    a = Image.open(p).convert('RGBA').getchannel('A')
    im = Image.new('RGBA', a.size)
    im.paste(bg.convert('RGBA').crop((x, y, x + a.width, y + a.height)))
    im.putalpha(a); save(im, 'props/' + rel)
W = 'prison_wc/'
for n, x, y in (('v_lamp_left_on', 144, 148), ('v_lamp_right_on', 1104, 148)): recut(VEST, W + n, x, y)
for n, x, y in (('t_lamp_left_on', 144, 148), ('t_lamp_right_on', 984, 148), ('t_exit_wall_foreground', 0, 632),
                ('t_toilet_1_shadow', 433, 186), ('t_toilet_2_shadow', 783, 186), ('t_toilet_1', 439, 78), ('t_toilet_2', 789, 78),
                ('t_cubicle_side_foreground', 375, 0), ('t_cubicle_front_foreground', 0, 0)): recut(TOI, W + n, x, y)
for n, x, y in (('s_splash_partition_1_shadow', 514, 199), ('s_splash_partition_2_shadow', 879, 199), ('s_changing_bench_1_shadow', 370, 259), ('s_changing_bench_2_shadow', 735, 259),
                ('s_drain_1', 445, 172), ('s_drain_2', 810, 172), ('s_shower_fixture_1', 450, 0), ('s_shower_fixture_2', 815, 0), ('s_splash_partition_1', 524, 0), ('s_splash_partition_2', 889, 0),
                ('s_changing_bench_1_rear', 379, 177), ('s_changing_bench_1_foreground', 379, 177), ('s_changing_bench_2_rear', 744, 177), ('s_changing_bench_2_foreground', 744, 177),
                ('s_cubicle_side_foreground', 370, 0), ('s_cubicle_front_foreground', 0, 0)): recut(SHO, W + n, x, y)
FP = os.path.join(ROOT, 'src/data/furniture.json')
raw = open(FP, encoding='utf-8').read(); F = json.loads(raw)
for room, bg in (('prison_arena', ARENA), ('cell_zero', ZERO)):
    for p in F['rooms'][room]['props']:
        if p['id'].startswith(('lamp_', 'front_wall_')): recut(bg, p['img'][6:], p['x'], p['y'])

# ---------- 切り抜く物 ----------
def key(im):
    c = np.asarray(im).astype(float)
    bg = np.median(c[:12].reshape(-1, 3), axis=0)
    m = np.clip((np.minimum(c[..., 0], c[..., 2]) - c[..., 1]) / (min(bg[0], bg[2]) - bg[1]), 0, 1)
    a = 1 - np.clip((m - .04) / .9, 0, 1)
    rgb = np.clip((c - (1 - a[..., None]) * bg) / np.maximum(a, .02)[..., None], 0, 255)
    sp = np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1] - 4, 0, 255)
    rgb[..., 0] -= sp; rgb[..., 2] -= sp
    a[a < .04] = 0
    return np.dstack([rgb, a * 255])
def iron(arr, r=1.22, b=.95):
    """細い棒に残るマゼンタのかぶりを、鉄の色（緑に対する赤み r・青み b まで）に戻す"""
    g = arr[..., 1]; arr[..., 0] = np.minimum(arr[..., 0], g * r + 3); arr[..., 2] = np.minimum(arr[..., 2], g * b + 2)
    return arr
def trim(arr):
    on = np.asarray(Image.fromarray(((arr[..., 3] > 60) * 255).astype('uint8')).filter(ImageFilter.MedianFilter(3))) > 0
    ys, xs = np.where(on); return arr[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
def fit(arr, w, h):
    a = arr[..., 3] / 255
    f = lambda x: np.asarray(Image.fromarray(x.astype('float32')).resize((w, h), LZ))
    al = np.clip(f(a), 0, 1); rgb = np.dstack([f(arr[..., i] * a) for i in range(3)]) / np.maximum(al, .01)[..., None]
    al[al < .02] = 0
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 255), al * 255]).round().astype('uint8'), 'RGBA')

k6 = key(op('A6')); cell = lambda n: trim(k6[n // 4 * 512:n // 4 * 512 + 512, n % 4 * 384:n % 4 * 384 + 384])
shut, swung = fit(cell(0), 184, 230), fit(cell(1), 184, 230)
for i in range(3): save(shut, f'props/{W}v_entry_{i}_closed'); save(swung, f'props/{W}v_entry_{i}_open')
# 個室の引き戸：壁の手前のレールに吊る。どれも表示の2倍の大きさで作る（tests/prison_wc.test.ts が大きさを見る）
def bar(d, box, base, r=2):
    """鉄の角材：上が明るく下が暗い帯に、細い光の線"""
    x0, y0, x1, y1 = box
    d.rounded_rectangle((x0 - 1, y0 - 1, x1 + 1, y1 + 1), r + 1, fill=(14, 12, 12, 255))
    for y in range(y0, y1 + 1):
        t = (y - y0) / max(1, y1 - y0); f = 1.35 - .8 * t
        d.line((x0, y, x1, y), fill=tuple(int(min(255, v * f)) for v in base) + (255,))
    d.line((x0 + 1, y0, x1 - 1, y0), fill=tuple(int(min(255, v * 1.9)) for v in base) + (255,))
def bolt(d, x, y, r):
    d.ellipse((x - r, y - r, x + r, y + r), fill=(18, 15, 14, 255)); d.ellipse((x - r + 1, y - r + 1, x + r - 1, y + r - 1), fill=(112, 96, 84, 255))
    d.ellipse((x - r // 2 - 1, y - r // 2 - 1, x, y), fill=(178, 158, 140, 255))
IRON = (104, 91, 82)
def grain(im, seed):
    a = np.asarray(im).astype(float); g = np.random.default_rng(seed).normal(0, 1, a.shape[:2])
    g = np.asarray(Image.fromarray((g * 30 + 128).clip(0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.2))).astype(float) - 128
    a[..., :3] += g[..., None] * .9; return Image.fromarray(a.clip(0, 255).astype('uint8'))
def hung(n, S=4):
    """扉の板（表示 180×226）と、滑車・吊り金具・厚み・壁への影。絵の大きさは表示 204×262、板の左上は (8, 26)"""
    w, h = 204, 262; im = Image.new('RGBA', (w * S, h * S)); x, y, dw, dh = 8, 26, 180, 226
    sh = Image.new('L', im.size); ImageDraw.Draw(sh).rectangle(((x + 6) * S, (y + 10) * S, (x + dw + 9) * S, (y + dh + 4) * S), fill=190)
    im.putalpha(sh.filter(ImageFilter.GaussianBlur(5 * S)))
    d = ImageDraw.Draw(im)
    d.rectangle((x * S, y * S, (x + dw) * S, (y + dh) * S), fill=(12, 12, 14, 255))
    d.rectangle((x * S + 2, y * S + 2, (x + dw) * S - 2, (y + 4) * S), fill=(104, 108, 120, 255))            # 上から見える板の厚み
    d.rectangle(((x + dw - 5) * S, (y + 4) * S, (x + dw) * S - 2, (y + dh) * S - 2), fill=(38, 39, 46, 255))   # 右の厚み
    face = fit(cell(n), (dw - 5) * S, (dh - 5) * S); im.alpha_composite(face, (x * S, (y + 5) * S))
    for cx in (x + 34, x + dw - 39):
        bar(d, ((cx - 6) * S, 12 * S, (cx + 6) * S, (y + 24) * S), IRON, S)                                    # 吊り金具
        d.ellipse(((cx - 10) * S, 1 * S, (cx + 10) * S, 21 * S), fill=(14, 12, 12, 255)); d.ellipse(((cx - 9) * S, 2 * S, (cx + 9) * S, 20 * S), fill=(134, 118, 106, 255))
        d.ellipse(((cx - 6) * S, 5 * S, (cx + 6) * S, 17 * S), fill=(66, 58, 53, 255)); bolt(d, cx * S, 11 * S, 3 * S)
        for by in (y + 10, y + 19): bolt(d, cx * S, by * S, 2 * S + 2)
    return im.resize((w * 2, h * 2), LZ)
def rail(w, S=4):
    im = Image.new('RGBA', (w * S, 22 * S)); sh = Image.new('L', im.size)
    ImageDraw.Draw(sh).rectangle((6 * S, 9 * S, (w - 4) * S, 15 * S), fill=170); im.putalpha(sh.filter(ImageFilter.GaussianBlur(2 * S))); d = ImageDraw.Draw(im)
    bar(d, (4 * S, 4 * S, (w - 5) * S, 12 * S), IRON, S)
    for x in [round(3 + (w - 17) * i / 6) for i in range(7)]:
        bar(d, (x * S, 2 * S, (x + 10) * S, 14 * S), (84, 73, 66), S); bolt(d, (x + 5) * S, 8 * S, 2 * S + 2)
    return im.resize((w * 2, 44), LZ)
for k, n in (('t', 2), ('s', 3)): save(hung(n), f'props/{W}{k}_cubicle_door')
for k, w in (('t', 704), ('s', 722)): save(grain(rail(w), 3), f'props/{W}{k}_cubicle_door_rail')
save(fit(iron(cell(4), 1.6, 1), 80, 120), f'props/{W}p_return_basket')
for g in ('male', 'female', 'service'): save(fit(iron(cell(5), 1.3, 1), 108, 36), f'props/{W}v_sign_{g}_blank')
save(fit(iron(cell(6), 1.2, 1), 100, 170), f'props/{W}p_washstand')
save(fit(iron(cell(7), 1.35, .97), 116, 236), f'props/{W}p_towel_shelf')

# ---------- 会場の柵 ----------
k7 = iron(key(op('A7'))); D = 'props/prison_arena/'
save(fit(trim(k7[:470]), 846, 238), D + 'arena_back')
save(fit(trim(k7[500:, :765]), 382, 238), D + 'arena_front_left')
save(fit(trim(k7[500:, 780:1320]), 286, 238), D + 'arena_front_right')

# ---------- 門（枠・閉じた扉・開いた扉）と横の柵 ----------
k8 = iron(key(op('A8'))); GW, GH = 208, 283
def gate(x0, x1): return np.asarray(fit(trim(k8[:, x0:x1]), GW, GH)).copy()
closed, opened = gate(40, 680), gate(690, 1320)
S = GW / 551
px0, px1, top, low = round(71 * S), round(481 * S), round(112 * GH / 750), round(700 * GH / 750)
frame = opened.copy(); frame[top:, px0:px1] = 0   # 柱と上の横木だけ。足元の横木は、人が通るので抜く
cl = closed.copy(); cl[:, :round(50 * S)] = 0; cl[:, round(492 * S):] = 0; cl[:top - 2] = 0
lx = round(150 * S); ol = opened.copy(); ol[:, lx:] = 0; ol[:, :round(50 * S)] = 0; ol[:top - 2] = 0; ol[round(704 * GH / 750):] = 0
side = k8[:, 1330:1536]; side = side[290:870]; side = trim(side)
strip = fit(side, 20, 698)
save(strip, D + 'arena_west'); save(strip.transpose(Image.FLIP_LEFT_RIGHT), D + 'arena_east')
def leaf(arr, w, h, dx, dy):
    im = Image.new('RGBA', (w, h)); im.paste(Image.fromarray(arr), (dx, dy)); return im
rooms = F['rooms']; LP = os.path.join(ROOT, 'src/data/prison_arena_lift.json'); L = json.load(open(LP, encoding='utf-8'))
for room, d in (('prison_arena', D), ('cell_zero', 'props/cell_zero/')):
    P = {p['id']: p for p in rooms[room]['props']}
    fr, dr = P['exit_gate_frame'], P['exit_gate']
    if fr['h'] != GH: fr['y'] += fr['h'] - GH; fr['h'] = GH
    save(Image.fromarray(frame), d + 'exit_gate_frame')
    for arr, n in ((cl, 'closed'), (ol, 'open')): save(leaf(arr, dr['w'], dr['h'], fr['x'] - dr['x'], fr['y'] - dr['y']), d + 'exit_gate_' + n)
    # 開いた扉の影：ちょうつがいが左になったので、左右を返す
    sp = os.path.join(A, d + 'exit_gate_open_shadow.webp'); sh = Image.open(sp).convert('RGBA')
    if sh.getchannel('A').getbbox()[0] > 100: save(sh.transpose(Image.FLIP_LEFT_RIGHT), d + 'exit_gate_open_shadow')
P = {p['id']: p for p in rooms['prison_arena']['props']}
save(Image.fromarray(frame), D + 'contest_gate_frame')
cf = P['contest_gate_frame']
if cf['h'] != GH:
    cf['y'] += cf['h'] - GH; L['props']['contest_gate_frame']['y'] += cf['h'] - GH; cf['h'] = GH
P['arena_west'].update(x=353, w=20); P['arena_east'].update(x=1163, w=20)
ind = 1 if raw.startswith('{\n ') else None
open(FP, 'w', encoding='utf-8').write(json.dumps(F, ensure_ascii=False, indent=ind, separators=None if ind else ((', ', ': ') if '": ' in raw[:300] else (',', ':'))) + ('\n' if raw.endswith('\n') else ''))
open(LP, 'w', encoding='utf-8').write(json.dumps(L, ensure_ascii=False, indent=1) + '\n')
