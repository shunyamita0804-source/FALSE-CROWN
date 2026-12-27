"""12-27 の納品 A（FALSE_CROWN_1227_A_abyss.zip、奈落棟の部屋）を取り込む。使い方: python3 -I scripts/import-art-1227a.py <A のフォルダ>
- A1〜A5 は部屋の全体の絵。個室の中・灯り・手前の低い壁まで 1 枚に描いてあるので、床と壁の絵はそのまま背景にし、
  前からある部品（灯り・個室の前の壁・便器・低い壁など）は、同じ場所を今の背景から切り抜いて作り直す（重なっても継ぎ目が出ず、人との前後は変わらない）
- A6 扉と道具、A7 会場の柵、A8 門と横の柵。furniture.json・prison_arena_lift.json の門と横の柵の大きさも書く
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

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
for n, x, y in (('t_lamp_left_on', 144, 148), ('t_lamp_center_on', 624, 148), ('t_lamp_right_on', 984, 148), ('t_exit_wall_foreground', 0, 632),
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
for k, n in (('t', 2), ('s', 3)):
    leaf = fit(cell(n), 174, 228)
    for c in (1, 2):
        for st in ('closed', 'open'):
            p = f'props/{W}{k}_cubicle_{c}_door_{st}'; o = Image.open(os.path.join(A, p + '.webp')).convert('RGBA')
            b = o.getchannel('A').getbbox(); im = Image.new('RGBA', o.size); im.paste(leaf, b[:2]); save(im, p)
rp = os.path.join(A, f'props/{W}cubicle_door_rail.webp'); rail = np.asarray(Image.open(rp).convert('RGBA')).astype(float)
gray = rail[..., :3].mean(axis=2, keepdims=True); rail[..., :3] = np.clip(gray * np.array([.98, 1., 1.07]), 0, 255)  # 新しい扉と同じ青みの鉄に
save(Image.fromarray(rail.round().astype('uint8')), f'props/{W}cubicle_door_rail')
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
