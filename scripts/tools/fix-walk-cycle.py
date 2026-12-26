"""人物の歩き（walk@2x・walk_diag@2x）の運びを直す（2026-12-26 本人「他のNPCも主人公も全て確認し直して」）。

1 コマ 192×256、4 列 × 4 行。直す内容は docs/walk_cycle_1226_plan.json に 1 枚ずつ書く。
- wide：頭ごと横に縮んだコマを横に伸ばす。
- join：1 コマの上と下を別のコマから取って継ぐ（flip は左右反転）。継ぐ高さとずれは、いちばん食い違わない所を探す。
  例）正面で同じ脚ばかり前に出る → 片方の脚を、反対のコマの脚の左右反転にする。
- rest：横向きの交わるコマの胴を、待機の「腕を下ろした胴」に替える（腕が振れて見えない人）。
- fit：頭の位置を待機に合わせ、待機より短い体は首〜足首を縦に伸ばす。k は首から下の横幅の倍率。
  dx は頭のずれを手で決める時だけ書く。
- sole：足の裏の高さを待機にそろえる（行ごと）。
- tone：ズボンの色のむらを消し、待機のズボンの色に合わせる（濃い色のズボンだけ）。
- hair：銀髪の色を待機に合わせてずらす（人気アイドル歌手・男。斜めの待機と座りも）。
wide → hair → tone → join → fit → sole → rest の順に効く。

元の絵は resources/characters_original/walk_cycle_1226/ に取っておき、毎回そこから作り直す（重ねがけにならない）。
待機（stand / stand_diag）の絵を変えたら流し直す。
直した後に lock-walk-head.py を流す（頭を 4 コマとも同じ 1 枚にそろえる。流さないと顔の上下が別々に動く）。
主人公の night_a を作り直した時は、その後に clean-night-fringe.py も流す（流さないと髪のふちの赤紫と緑が戻る）。
使い方: python3 -I scripts/tools/fix-walk-cycle.py [--apply] [--out 確かめ用の保存先] [人物のフォルダ名の一部 ...]
"""
import json
import os
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CH = os.path.join(ROOT, 'public/assets/characters')
ORIG = os.path.join(ROOT, 'resources/characters_original/walk_cycle_1226')
PLAN = os.path.join(ROOT, 'docs/walk_cycle_1226_plan.json')
FW, FH = 192, 256
METHOD = 6 if '--apply' in sys.argv else 0
YY, XX = np.mgrid[0:FH, 0:FW].astype(np.float32)


def load(path):
    a = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    a[..., :3] *= a[..., 3:] / 255
    return a


def save(a, path):
    al = np.clip(a[..., 3:], 0, 255)
    rgb = np.where(al > 0, a[..., :3] * 255 / np.maximum(al, 1e-3), 0)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out = np.clip(np.concatenate([rgb, al], -1) + 0.5, 0, 255).astype(np.uint8)
    out[out[..., 3] == 0] = 0
    Image.fromarray(out).save(path, 'WEBP', quality=92, method=METHOD)


def cell(s, r, c, flip=False):
    a = s[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]
    return a[:, ::-1].copy() if flip else a.copy()


def put(s, r, c, x):
    s[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW] = x


def shift(a, dx, dy=0):
    o = np.zeros_like(a)
    h, w = a.shape[:2]
    o[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = a[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)]
    return o


def lanczos(t):
    t = np.abs(t)
    return np.where(t < 3, np.sinc(t) * np.sinc(t / 3), 0)


def remap(a, sx, sy):
    """a（乗算済み）を座標 sx, sy で Lanczos に読む"""
    x0, y0 = np.floor(sx).astype(int), np.floor(sy).astype(int)
    fx, fy = sx - x0, sy - y0
    ks = range(-2, 4)
    wx, wy = [lanczos(fx - i) for i in ks], [lanczos(fy - j) for j in ks]
    o = np.zeros(sx.shape + (4,), np.float32)
    for j, vy in zip(ks, wy):
        for i, vx in zip(ks, wx):
            x, y = x0 + i, y0 + j
            ok = (x >= 0) & (x < a.shape[1]) & (y >= 0) & (y < a.shape[0])
            o += a[np.clip(y, 0, a.shape[0] - 1), np.clip(x, 0, a.shape[1] - 1)] * (ok * vx * vy)[..., None]
    o = np.clip(o / (sum(wx) * sum(wy))[..., None], 0, 255)
    o[..., :3] = np.minimum(o[..., :3], o[..., 3:])
    return o


def join(top, bot, y0, y1, dxr=8, dyr=2, fade=4):
    """top の上と bot の下を、y0〜y1 の中でいちばん食い違わない高さ・ずれで継ぐ"""
    best = None
    ya, yb = y0 - 3, y1 + 4
    wide = np.maximum(1, (top[..., 3] > 128).sum(1))
    for dy in range(-dyr, dyr + 1):
        for dx in range(-dxr, dxr + 1):
            a, b = top[ya:yb, max(0, dx):FW + min(0, dx)], bot[ya - dy:yb - dy, max(0, -dx):FW - max(0, dx)]
            row = np.abs(a - b).sum((1, 2))
            for y in range(y0, y1):
                e = row[y - 3 - ya:y + 4 - ya].mean() / wide[y] + abs(dy) * 0.6
                if best is None or e < best[0]:
                    best = (e, y, dx, dy)
    e, y, dx, dy = best
    t = np.clip((np.arange(FH) - (y - fade / 2)) / fade, 0, 1)[:, None, None]
    return top * (1 - t) + shift(bot, dx, dy) * t, (round(float(e)), y, dx, dy)


def head_offset(st, w):
    """待機の頭（y 10〜84）が、歩きのコマではどれだけずれているか"""
    a = st[10:84]
    padded = np.pad(w, ((0, 0), (18, 18), (0, 0)))
    best = None
    a = a[::2, ::2]
    for dy in range(-10, 26):
        for dx in range(-18, 19):
            b = padded[10 + dy:84 + dy:2, 18 + dx:18 + dx + FW:2]
            e = np.abs(a - b).mean()
            if best is None or e < best[0]:
                best = (e, dx, dy)
    return best[1], best[2]


def top_of(c):
    return int(np.argmax((c[..., 3] > 128).sum(1) >= 6))


def middle(c):
    """頭（y 24〜76）の左右の端の真ん中"""
    x = np.where((c[24:76, :, 3] > 128).sum(0) >= 4)[0]
    return (x[0] + x[-1]) / 2


def warp(c, dx, h, neck, ankle, k, cx):
    """頭を (-dx, -h) 動かし、neck〜ankle を縦に伸ばし、首から下を cx を中心に横 k 倍"""
    if h == 0 and k == 1:
        return shift(c, -dx)
    sy = np.where(YY < neck - h, YY + h, np.where(YY < ankle, neck + (YY - neck + h) * (ankle - neck) / (ankle - neck + h), YY))
    kk = 1 + (k - 1) * np.clip((sy - neck) / 14, 0, 1)
    return remap(c, cx + (XX + dx - cx) / kk, sy)


def fit(o, st, r, k=1, neck=98, ankle=222, h=None, dx=None):
    t = cell(st, 0, r)
    cs = [cell(o, r, c) for c in range(4)]
    off = [head_offset(t, c) for c in cs]
    # 髪型の描き方が待機と違って頭が合わない時は、コマどうしのずれだけ直し、全体は頭の輪郭の真ん中で合わせる
    jit = [head_offset(cs[1], c)[0] for c in cs]
    base, mid = np.median([p[0] - q for p, q in zip(off, jit)]), middle(cs[1]) - middle(t)
    if abs(base - mid) > 4 or max(abs(p[0] - q - base) for p, q in zip(off, jit)) > 3:
        off = [(int(round(mid)) + q, p[1]) for p, q in zip(off, jit)]
    if dx is not None:
        off = [(dx + q, p[1]) for p, q in zip(off, jit)]
    if h is None:
        h = int(round(np.median([(p[1] + top_of(c) - top_of(t)) / 2 for p, c in zip(off, cs)])))
        h = 0 if abs(h) < 4 else h
    m = t[40:84, :, 3].sum(0)
    cx = float((m * np.arange(FW)).sum() / m.sum())
    for i, c in enumerate(cs):
        put(o, r, i, warp(c, off[i][0], h, neck + h, ankle, k, cx + off[i][0]))
    return h, [p[0] for p in off]


def hand_of(st, y0, y1=171):
    """待機の下ろした手のうち、裾 y0 より下に出ている所（輪郭線 1px つき）"""
    rgb = st[..., :3]
    skin = (rgb[..., 0] - rgb[..., 2] > 24) & (rgb[..., 0] > 150) & (st[..., 3] > 200) & (YY <= y1)
    cur = skin & (YY >= y0) & (YY < y0 + 5)
    for _ in range(40):
        n = cur.copy()
        n[1:] |= cur[:-1]
        n[:-1] |= cur[1:]
        n[:, 1:] |= cur[:, :-1]
        n[:, :-1] |= cur[:, 1:]
        cur = n & skin
    n = cur.copy()
    for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
        n |= np.roll(cur, d, ax)
    return st * (n & (YY >= y0 - 1))[..., None]


def spread(c, y0, y1, d0, d1):
    """x の範囲 d0（左, 右）を d1 へ広げる／せばめる。y0 で 0、y1 で全部効き、y1 より先はそのまま効く"""
    t = np.clip((YY - y0) / (y1 - y0), 0, 1)
    t = t * t * (3 - 2 * t)
    k = 1 + ((d1[1] - d1[0]) / (d0[1] - d0[0]) - 1) * t
    a, b = (d0[0] + d0[1]) / 2, (d1[0] + d1[1]) / 2
    return remap(c, a + (XX - a - (b - a) * t) / k, YY)


def leg_part(c, y):
    """y より下で、足とつながっている所だけ（離れた手を除く）"""
    m = (c[..., 3] > 24) & (YY >= y)
    cur = m & (YY > 225)
    while True:
        n = cur.copy()
        n[1:] |= cur[:-1]
        n[:-1] |= cur[1:]
        n[:, 1:] |= cur[:, :-1]
        n[:, :-1] |= cur[:, 1:]
        n &= m
        if (n == cur).all():
            return c * cur[..., None]
        cur = n


def ends(c, y):
    x = np.where((c[y - 1:y + 2, :, 3] > 128).any(0))[0]
    return float(x[0]), float(x[-1])


def rest(o, legs, st, j):
    """歩きの頭＋待機の胴と下ろした腕＋歩きの脚。腰の幅は、胴を裾へ向けて広げ（1.12 倍まで）、残りは脚の付け根をせばめて合わせる"""
    r, c = j['to']
    t = cell(st, 0, r)
    x, e = join(cell(o, r, c), t, *j['neck'], dxr=6)
    src = cell(legs, r, j.get('legs', c))
    y, e2 = join(x, src, *j['hem'], dxr=6)
    cut = e2[1]
    leg = leg_part(shift(src, e2[2], e2[3]), cut - 4)
    a, b = ends(x, cut - 1), ends(leg, cut + 2)
    wide = min(1.12, max(1, (b[1] - b[0]) / (a[1] - a[0])))
    # 後ろの端は脚に、前の端は胴に寄せて、段差を半分ずつ受け持つ
    half, mid = (a[1] - a[0]) * wide / 2, (a[0] + a[1] + b[0] + b[1]) / 4
    want = (mid - half, mid + half)
    body = spread(x, e[1] + 4, cut - 2, a, want)
    leg = spread(leg[::-1], FH - 1 - cut - 34, FH - 1 - cut - 2, b, want)[::-1]
    f = np.clip((np.arange(FH) - (cut - 2)) / 4, 0, 1)[:, None, None]
    y = body * (1 - f) + leg * f
    if j.get('hand', True):
        h = shift(hand_of(t, cut - e[3]), e[2], e[3])
        h = spread(h, e[1] + 4, cut - 2, a, want)
        y = h + y * (1 - h[..., 3:] / 255)
    put(o, r, c, y)
    return e, e2, [round(v) for v in (*a, *b)]


def blur(a, n=3):
    for ax in (0, 1):
        for _ in range(3):
            a = sum(np.roll(a, i, ax) for i in range(-n, n + 1)) / (2 * n + 1)
    return a


def pants(c, y0):
    """濃い色のズボンの画素（肌・明るい服・靴・輪郭線を除く）"""
    v = c[..., :3].max(-1)
    return (c[..., 3] > 230) & (YY >= y0) & (YY < 226) & (v > 30) & (v < 112) & (c[..., 0] - c[..., 2] < 32)


def tone(s, st, y0):
    """ズボンの大きなむらを消し、待機のズボンの色に合わせる（しわと輪郭線は残す）"""
    for r in range(4):
        t = cell(st, 0, r)
        want = np.median(t[pants(t, y0)][:, :3], 0)
        for i in range(4):
            c = cell(s, r, i)
            m = pants(c, y0).astype(np.float32)
            low = blur(c[..., :3] * m[..., None]) / np.maximum(blur(m), 1e-3)[..., None]
            w = np.clip(blur(m, 1) * 1.5, 0, 1) * np.clip(c[..., :3].max(-1) / 50, 0, 1)
            w *= (YY >= y0) & (c[..., :3].max(-1) < 125)
            c[..., :3] = np.clip(c[..., :3] + (want - low) * w[..., None], 0, c[..., 3:])
            put(s, r, i, c)


def sole(o, r, foot, neck=98):
    """足の裏の高さがコマや待機とずれる行を、首〜足を縦に伸び縮みさせて foot にそろえる"""
    for i in range(4):
        c = cell(o, r, i)
        y = int(np.where((c[..., 3] > 128).sum(1) >= 4)[0].max())
        if abs(y - foot) >= 3:
            put(o, r, i, remap(c, XX, np.where(YY < neck, YY, neck + (YY - neck) * (y - neck) / (foot - neck))))


def hair(s, d):
    """明るい銀髪の色をずらす（待機とほかの絵の髪の色の差を消す）。肌と、首より下の服は除く"""
    rgb, al = s[..., :3], s[..., 3:]
    dif = rgb[..., 0] - rgb[..., 2]
    w = np.clip((52 - dif) / 14, 0, 1) * np.clip((rgb.max(-1) - 60) / 90, 0, 1)
    y = np.arange(s.shape[0]) % FH
    w *= np.clip((96 - y) / 8, 0, 1)[:, None]
    s[..., :3] = np.clip(rgb + np.array(d, np.float32) * (w * al[..., 0] / 255)[..., None], 0, al)


def run(job):
    path, p, dest = job
    d, name = os.path.split(path)
    s = load(os.path.join(ORIG, path + '@2x.webp'))
    st = load(os.path.join(CH, d, name.replace('walk', 'stand') + '@2x.webp'))
    log = []
    for r, c, k in p.get('wide', []):
        x = cell(s, r, c)
        put(s, r, c, remap(x, FW / 2 + (XX - FW / 2) / k, YY))
    if 'hair' in p:
        hair(s, p['hair'])
    if 'tone' in p:
        tone(s, st, p['tone'])
    o = s.copy()
    for j in p.get('join', []):
        r, c = j['to']
        # 先頭が 'o' なら、ここまでに直したコマから取る
        top, bot = [cell(o, *q[1:]) if q[0] == 'o' else cell(s, *q) for q in (j['top'], j['bot'])]
        x, e = join(top, bot, *j['y'], **j.get('opt', {}))
        put(o, r, c, x)
        log.append((r, c) + e)
    for r in range(s.shape[0] // FH):
        f = p.get('fit', {}).get(str(r), p.get('fit', {}).get('all'))
        if f is not None:
            log.append(('fit', r) + fit(o, st, r, **f))
    for r, y in p.get('sole', {}).items():
        sole(o, int(r), y)
    fitted = o.copy()
    for j in p.get('rest', []):
        log.append(('rest', *j['to']) + rest(o, fitted, st, j))
    save(o, os.path.join(dest, path + '@2x.webp'))
    return path, log


def main():
    args = sys.argv[1:]
    apply = '--apply' in args
    dest = args[args.index('--out') + 1] if '--out' in args else None
    names = [a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--out')]
    if apply:
        dest = CH
    if not dest:
        sys.exit(__doc__)
    plan = json.load(open(PLAN, encoding='utf-8'))
    jobs = []
    for path, p in plan.items():
        if names and not any(n in path for n in names):
            continue
        keep = os.path.join(ORIG, path + '@2x.webp')
        if not os.path.exists(keep):
            os.makedirs(os.path.dirname(keep), exist_ok=True)
            shutil.copy2(os.path.join(CH, path + '@2x.webp'), keep)
        jobs.append((path, p, dest))
    with ProcessPoolExecutor() as ex:
        for path, log in ex.map(run, jobs):
            print(path, *log)


if __name__ == '__main__':
    main()
