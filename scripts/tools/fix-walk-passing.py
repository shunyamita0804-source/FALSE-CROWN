"""横歩きの「足がすれ違うコマ」（列 1・3）の脚を作り直す（2026-12-30 本人「エミリーの歩き方がやばい」）。

生成した歩きの多くは、すれ違うコマでも後ろの足が後ろの床に残り、開いて閉じるだけ（コンパス歩き）に見えていた。
待機の横向きの脚 1 本を、軸足（まっすぐ）と、ひざを曲げて体の下を通る脚の 2 本に使って描き直す。上半身と手は今の歩きの絵のまま。
contact の付いた服は、足が着くコマ（列 0・2）の脚も待機の脚から作る（歩く時だけズボンが太い・靴が違う人）。
narrow の付いた服は、正面と背中のズボンの幅も待機に合わせてせばめる。

1 着ずつの数字は docs/walk_passing_1230_plan.json。
- hem：上着やスカートの裾の高さ（ここから下が脚）。shem は待機の裾（書かなければ hem と同じ）。
- hand：裾より下に手が出ている（既定 true）。
- copy：列 1 の脚はよいが列 3 だけおかしい人。列 3 の脚を列 1 と同じにする。
- keep：裾より下まで垂れている髪の色（pink / green）。髪を消さない。
- roll：列を 1 つずらす（足が着くコマが列 1・3 に入っている絵。足音は列 0・2 で鳴る）。
- open：格子柄など、手と間違えやすい柄の人。fold：付け根の柄の折り返しの行数。
- head：歩くと髪の色が待機と変わる人。髪の色を待機に寄せる（brown / green）。

元の絵は resources/characters_original/walk_passing_1230/ に取っておき、毎回そこから作り直す。待機の絵を変えたら流し直す。
順番：fix-walk-cycle.py → lock-walk-head.py → これ。前の 2 つを流し直した時は、上の元の絵の該当の 1 枚を消してから流す。
点検は check-walk-passing.py。
使い方: python3 -I scripts/tools/fix-walk-passing.py [--apply] [--out 確かめ用の保存先] [人物のフォルダ名の一部 ...]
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
ORIG = os.path.join(ROOT, 'resources/characters_original/walk_passing_1230')
PLAN = os.path.join(ROOT, 'docs/walk_passing_1230_plan.json')
FW, FH = 192, 256
HIP, KNEE, ANKLE = 158, 191, 217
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
    Image.fromarray(out).save(path, 'WEBP', quality=92, method=6 if '--apply' in sys.argv else 0)


def cell(s, r, c):
    return s[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW].copy()


def put(s, r, c, x):
    s[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW] = x


def sample(a, sx, sy):
    """a（乗算済み）を座標 sx, sy で Catmull-Rom に読む"""
    x0, y0 = np.floor(sx).astype(int), np.floor(sy).astype(int)
    fx, fy = sx - x0, sy - y0

    def w(f):
        return [((-f + 2) * f - 1) * f / 2, ((3 * f - 5) * f * f + 2) / 2, ((-3 * f + 4) * f + 1) * f / 2, (f - 1) * f * f / 2]
    o = np.zeros(sx.shape + (4,), np.float32)
    for j, vy in enumerate(w(fy)):
        for i, vx in enumerate(w(fx)):
            x, y = x0 + i - 1, y0 + j - 1
            ok = (x >= 0) & (x < a.shape[1]) & (y >= 0) & (y < a.shape[0])
            o += a[np.clip(y, 0, a.shape[0] - 1), np.clip(x, 0, a.shape[1] - 1)] * (ok * vx * vy)[..., None]
    o = np.clip(o, 0, 255)
    o[..., :3] = np.minimum(o[..., :3], o[..., 3:])
    return o


def over(top, bot):
    return top + bot * (1 - top[..., 3:] / 255)


def grow(m, n=1):
    for _ in range(n):
        q = m.copy()
        q[1:] |= m[:-1]
        q[:-1] |= m[1:]
        q[:, 1:] |= m[:, :-1]
        q[:, :-1] |= m[:, 1:]
        m = q
    return m


def flood(seed, m):
    cur = seed & m
    while True:
        n = grow(cur) & m
        if (n == cur).all():
            return cur
        cur = n


SKIN = [22, None, 0]  # 肌とみなす赤−青の下限と、肌と間違えやすいズボンの色（run で 1 着ごとに決める）


def skin(c):
    r, g, b, a = (c[..., i] for i in range(4))
    far = True if SKIN[1] is None else np.abs(c[..., :3] - SKIN[1]).sum(-1) > 75
    return far & (a > 170) & (r > 150) & (r - b > SKIN[0]) & (r - g > 8) & (r - g < 95)


def hands(c, hem):
    """裾の下に出ている手（輪郭線つき）"""
    m = skin(c) & (YY > hem - 8) & (YY < hem + 27)
    if SKIN[2]:  # 格子柄の明るいマスを手と間違えない：細い所を落とす
        e = m
        for _ in range(SKIN[2]):
            e = ~grow(~e)
        m = grow(e, SKIN[2] + 1) & m
    cur = flood(m & (YY < hem + 8), m)
    if cur.sum() < 8:
        return np.zeros_like(cur)
    # 丸めた手のひらの影（肌の色から外れる所）を、手の形の内側として埋める
    if not SKIN[2]:
        cur = ~grow(~grow(cur, 5), 5) & (c[..., 3] > 60) & (YY < hem + 27) | cur
    # 輪郭線：手のとなりの暗い画素
    ring = grow(cur, 2) & ~cur
    v = c[..., :3].max(-1)
    return cur | (ring & (v < np.median(v[cur]) * 0.92)) | grow(cur)


def blur(a, n=1):
    for ax in (0, 1):
        a = (np.roll(a, n, ax) + 2 * a + np.roll(a, -n, ax)) / 4
    return a


def stand_leg(t, hem, hand, fold=12):
    """待機の裾から下（手をどけて、下のズボンの色で埋める）。戻り値は脚の絵と、中心線 x(y)・幅"""
    leg = t * (YY >= hem)[..., None]
    base = hem + 3
    if hand:
        ys = np.where((hands(t, hem) & (YY >= hem)).any(1))[0]
        if len(ys):
            base = int(ys.max()) + 3
    rows = np.arange(base, ANKLE)
    lo, hi = [], []
    for y in rows:
        x = np.where(leg[y, :, 3] > 128)[0]
        lo.append(x[0]); hi.append(x[-1])
    c = np.polyfit(rows, (np.array(lo) + np.array(hi)) / 2, 1)
    # 裾と手のかかる所は、すぐ下の 12 行を折り返して上へ伸ばす（付け根は上着の下に隠れる）
    top = np.arange(130, base)
    k = (base - top) % max(1, 2 * fold)
    src = base + np.where(k > fold, 2 * fold - k, k)  # fold が 0 なら同じ 1 行をまっすぐ伸ばす
    for y, q in zip(top, src):
        dx = c[0] * (y - q)
        leg[y] = sample(leg[int(q)][None].repeat(5, 0), np.arange(FW)[None] - dx, np.full((1, FW), 2.0))[0]
    leg[:130] = 0
    return leg, c, float(np.median(np.array(hi) - np.array(lo) + 1))


def pose(leg, line, hem, hip, a1, a2, a3, k=1.0):
    """脚を曲げる。hip は付け根の (x, y)、a1=もも a2=すね（前が正、度）、a3=足首から先の回り（つま先上がりが正）"""
    a1, a2, a3 = (np.deg2rad(v) for v in (a1, a2, a3))
    # ひざは丸くつなぐ：角度を長さに沿ってなめらかに変える
    n = 480
    total = ANKLE - (HIP - 12)
    s = np.linspace(0, total, n)
    kn = KNEE - (HIP - 12)
    u = np.clip((s - (kn - 9)) / 18, 0, 1)
    ang = a1 + (a2 - a1) * (u * u * (3 - 2 * u))
    ds = s[1] - s[0]
    px = hip[0] - np.cumsum(np.sin(ang)) * ds
    py = np.cumsum(np.cos(ang)) * ds
    i0 = np.argmin(abs(s - 12))
    px, py = px - px[i0] + hip[0], py - py[i0] + hip[1]
    d = np.full((FH, FW), 1e9, np.float32)
    idx = np.zeros((FH, FW), int)
    X, Y, D, I = XX[136:], YY[136:], d[136:], idx[136:]
    for i in range(0, n, 3):
        q = (X - px[i]) ** 2 + (Y - py[i]) ** 2
        m = q < D
        D[m] = q[m]
        I[m] = i
    tx, ty = -np.sin(ang[idx]), np.cos(ang[idx])
    off = (XX - px[idx]) * ty - (YY - py[idx]) * tx
    along = (XX - px[idx]) * tx + (YY - py[idx]) * ty
    sy = s[idx] + (HIP - 12)
    sy2 = sy + np.clip(along, -2, 0)
    sx = np.polyval(line, sy2) + off / k
    o = sample(leg * (YY < ANKLE + 1.5)[..., None], sx, sy2)
    o *= ((idx > 0) & (idx < n - 4) | (abs(along) < 1.5))[..., None]
    # 足首から先は形を変えずに回す
    ex, ey = px[-1], py[-1]
    ax = np.polyval(line, ANKLE)
    # 足首は、すねの傾き a2 のまわりに a3 だけ
    c, sn = np.cos(a3), np.sin(a3)
    dx, dy = XX - ex, YY - ey
    fx, fy = c * dx + sn * dy, -sn * dx + c * dy
    f = sample(leg * (YY >= ANKLE - 2)[..., None], ax + fx, ANKLE + fy)
    return over(o, f)


def match(leg, ref, hem):
    """脚の色を今の歩きの脚に合わせる（ズボンと靴を別々に、平均だけ）"""
    ks = []
    for a, b in ((hem + 8, ANKLE - 4), (ANKLE + 6, 240)):
        m, q = ((x[..., 3] > 240) & (YY >= a) & (YY < b) & (x[..., :3].max(-1) > 34) for x in (leg, ref))
        ok = m.sum() >= 60 and q.sum() >= 60
        ks.append(np.clip(np.median(ref[q][:, :3], 0) / np.maximum(np.median(leg[m][:, :3], 0), 1), 0.72, 1.35) if ok else np.ones(3))
    ks = [k * 0.4 + k.mean() * 0.6 for k in ks]  # 色みより明るさを合わせる（暗い服で色が転ばないように）
    w = np.clip((YY - (ANKLE - 2)) / 5, 0, 1)[..., None]
    out = leg.copy()
    out[..., :3] = np.minimum(out[..., :3] * (ks[0] * (1 - w) + ks[1] * w), out[..., 3:])
    return out


def heal(a):
    """ひざの内側などにできる細いすき間を、両どなりの色で埋める"""
    o = a.copy()
    for n in (1, 2):
        for ax in (0, 1):
            u, v = np.roll(a, n, ax), np.roll(a, -n, ax)
            m = (o[..., 3] < 225) & (u[..., 3] > 235) & (v[..., 3] > 235)
            o[m] = ((u + v) / 2)[m]
    return o


def pinholes(a):
    """ひざの裏の縁に残る、抜けた点を、まわりの色で埋める"""
    o = a.copy()
    for _ in range(3):
        near = np.stack([np.roll(np.roll(o, i, 0), j, 1) for i in (-1, 0, 1) for j in (-1, 0, 1) if i or j])
        full = near[..., 3] > 90
        m = (o[..., 3] < 90) & (full.sum(0) >= 5)
        o[m] = ((near * full[..., None]).sum(0) / np.maximum(full.sum(0), 1)[..., None])[m]
    return o


def shade(a, k):
    o = a.copy()
    o[..., :3] *= k
    return o


def front_edge(c, ys=(186, 206)):
    """軸足の前の縁（左向き）"""
    return float(np.median([np.where(c[y, :, 3] > 128)[0][0] for y in range(*ys)]))


def hips(body, x, hem, hand, wide):
    """付け根の幅を、今の歩きの絵の腰（裾のすぐ下）におさめる。裾から 26px かけて元の幅へ戻す"""
    a = x[..., 3] > 128
    if hand:
        a &= ~hands(x, hem)
    q = np.where(body[hem + 6, :, 3] > 128)[0]
    mid, half = (q[0] + q[-1]) / 2, (q[-1] - q[0]) / 2
    a &= abs(XX - mid) < half + 14
    ends = [np.where(a[y])[0][[0, -1]] for y in range(hem + 3, hem + 8) if a[y].sum() > 8]
    if not ends:
        return body
    lo, hi = np.median(np.array(ends), 0)
    need = max(0, wide * 0.92 - (hi - lo))  # 手にかくれて腰が見えない時
    h = hands(x, hem)[hem + 3:hem + 8] if hand else np.zeros((5, FW), bool)
    lh, rh = h[:, max(0, int(lo) - 6):int(lo) + 3].any(), h[:, int(hi) - 2:int(hi) + 7].any()
    k = 1 if lh and not rh else 0 if rh and not lh else 0.5
    lo, hi = lo - need * k, hi + need * (1 - k)
    sx = XX.copy()
    for y in range(hem - 3, hem + 26):
        q = np.where(body[y, :, 3] > 128)[0]
        t = np.clip((y - hem) / 26, 0, 1)
        t = 1 - t * t * (3 - 2 * t)
        l, r = float(q[0]), float(q[-1])
        nl, nr = l + max(0, lo - l) * t, r - max(0, r - hi) * t
        sx[y] = l + (XX[y] - nl) * (r - l) / (nr - nl)
    return sample(body, sx, YY)


KEEP = {'pink': lambda r, g, b: (r - g > 34) & (b - g > -6), 'green': lambda r, g, b: (g - r > 4)}


def upper(x, hem, hand, keep=None):
    f = np.clip((hem - YY) + 0.5, 0, 1)
    if hand:
        h = hands(x, hem) & (YY >= hem - 1)
        f = np.maximum(f, blur(h.astype(np.float32)) * h)
    if keep:  # 裾より下まで垂れている髪
        m = KEEP[keep](*(x[..., i] for i in range(3))) & (x[..., 3] > 60) & (YY > hem - 6) & (YY < hem + 24)
        m = grow(flood(m & (YY < hem), m), 2) & (YY >= hem)
        f = np.maximum(f, m)
    return x * f[..., None]


def side(x, legs, p, col, contact):
    """左向きの 1 コマ。legs=(脚の絵, 中心線, 幅)"""
    hem, hand, shem = p['hem'], p.get('hand', True), p.get('shem', p['hem'])
    leg, line, wide = legs[:3]
    up = upper(x, hem, hand, p.get('keep'))
    near = col == 1  # 列 1 は手前の脚が軸、列 3 は奥の脚が軸
    if p.get('swap'):
        near = not near
    k = p.get('k', 1.0)
    base = p.get('dx', 0)
    if col in (1, 3):
        ed = front_edge(x)
        cx = np.polyval(line, 196)
        lf = np.median([np.where(leg[y, :, 3] > 128)[0][0] for y in range(186, 206)])
        dx = ed - lf + base
        hipx = np.polyval(line, HIP) + dx
        hs = np.rad2deg(np.arctan(-line[0]))
        sup = pose(leg, line, shem, (hipx, HIP), hs, hs, 0, k)
        # 腰の後ろの縁にそろえて、上げた脚の付け根を置く
        rows = range(hem - 5, hem - 1)
        back = np.median([np.where(up[y, :, 3] > 128)[0][-1] for y in rows]) if p.get('fitback') else hipx + wide / 2 + 5
        off = np.clip(back - 2 - (hipx + wide / 2), 0, 9)
        a = p.get('lift', [10, -62, -44])
        lift = pose(leg, line, shem, (hipx + off, HIP), *a, k)
        far = p.get('far', legs[3])
        body = over(sup, shade(lift, far)) if near else over(lift, shade(sup, far))
    else:
        cx = np.polyval(line, HIP) + contact.get('dx', 0)
        a, b = contact.get('front', [25, 19, 15]), contact.get('back', [-17, -33, -27])
        y = HIP + contact.get('dy', 3)
        f = pose(leg, line, shem, (cx - 2, y), *a, k)
        bk = pose(leg, line, shem, (cx + 3, y), *b, k)
        far = p.get('far', legs[3])
        body = over(f, shade(bk, far)) if col == 0 else over(bk, shade(f, far))
    body = pinholes(heal(body))
    # 裾より上にはみ出した付け根を落とす
    if col in (1, 3):
        body = hips(body, x, hem, hand, wide)
    body = body * np.clip(YY - (hem - 2), 0, 1)[..., None]
    return over(up, body)


def narrow(c, t, hem, ankle=214):
    """正面・背中：左右の脚それぞれの幅を待機に合わせてせばめる（裾から徐々に）"""
    m = c[..., 3] > 128
    out = c.copy()
    def width(a, y):
        x = np.where(a[y, :, 3] > 128)[0]
        return x[0], x[-1]
    for_y = range(hem, FH)
    ref = [width(t, y) for y in range(hem + 14, 200)]
    cur = [width(c, y) for y in range(hem + 14, 200)]
    k = np.median([b - a for a, b in ref]) / np.median([b - a for a, b in cur])
    k = float(np.clip(k, 0.78, 1))
    mid = np.median([(a + b) / 2 for a, b in cur])
    w = 1 + (k - 1) * np.clip((YY - hem) / 14, 0, 1)
    return sample(c, mid + (XX - mid) / w, YY)


def hair_of(x, kind):
    """髪の画素の重み（肌・目・服を除く）"""
    r, g, b = (x[..., i] * 255 / np.maximum(x[..., 3], 1) for i in range(3))
    if kind == 'green':
        return np.clip((g - r + 2) / 8, 0, 1)
    v = np.clip((170 - np.maximum(r, g)) / 20, 0, 1) * np.clip((r - b - 10) / 15, 0, 1)
    return np.maximum(np.clip((r - b - 58) / 18, 0, 1), v) * np.clip((104 - YY) / 6, 0, 1)


def head_tone(o, st, kind):
    """髪の明るさと色を、向きごとに待機へ寄せる（歩き出すと髪の色が変わって見える人）"""
    for r in range(4):
        t, u = cell(st, 0, r), cell(o, r, 0)
        a, b = (x[14:84][(hair_of(x, kind)[14:84] > 0.9) & (x[14:84, :, 3] > 240)][:, :3].mean(0) for x in (t, u))
        k = np.clip(a / b, 0.85, 1.22)
        for c in range(4):
            x = cell(o, r, c)
            x[..., :3] = np.minimum(x[..., :3] * (1 + (k - 1) * hair_of(x, kind)[..., None]), x[..., 3:])
            put(o, r, c, x)


def run(job):
    path, p, dest = job
    s = load(os.path.join(ORIG, path + '@2x.webp'))
    st = load(os.path.join(CH, os.path.dirname(path), 'stand@2x.webp'))
    if p.get('roll'):
        s = np.roll(s, -FW, 1)
    o = s.copy()
    if 'hem' in p:
        for r in (2, 3):
            m = r == 3
            t = cell(st, 0, r)
            t = t[:, ::-1] if m else t
            cs = [cell(s, r, c)[:, ::-1] if m else cell(s, r, c) for c in range(4)]
            shem = p.get('shem', p['hem'])
            v = t[186:206][t[186:206, :, 3] > 240]
            v = np.median(v, 0)
            red = v[0] - v[2]
            SKIN[:] = [max(22, red + 13) if v[:3].mean() > 150 and red < 55 else 22, v[:3] if red >= 55 else None, p.get('open', 0)]
            leg, line, wide = stand_leg(t, shem, p.get('hand', True), p.get('fold', 12))
            contact = p.get('contact')
            if contact is None:
                leg = match(leg, cs[0], p['hem'])
                if p.get('soft', True):
                    leg = leg * 0.45 + blur(leg) * 0.55
            v = leg[(leg[..., 3] > 240) & (YY > shem + 20) & (YY < ANKLE)][:, :3].mean()
            far = 0.92 if v > 150 else 0.84
            if p.get('copy'):  # 列 3 の脚を列 1 と同じにする
                b = cs[1] * (YY >= p['hem'])[..., None] * ~hands(cs[1], p['hem'])[..., None]
                b *= flood((YY > 215) & (b[..., 3] > 60), b[..., 3] > 60)[..., None]
                x = over(upper(cs[3], p['hem'], True), b)
                put(o, r, 3, x[:, ::-1] if m else x)
                continue
            q = {**p, **p.get('r' + str(r), {})}
            for c in range(4):
                if c in (0, 2) and contact is None:
                    continue
                x = side(cs[c], (leg, line, wide, far), q, c, contact or {})
                put(o, r, c, x[:, ::-1] if m else x)
    if p.get('narrow'):
        for r in (0, 1):
            t = cell(st, 0, r)
            for c in range(4):
                put(o, r, c, narrow(cell(o, r, c), t, p['narrow']))
    if p.get('head'):
        head_tone(o, st, p['head'])
    save(o, os.path.join(dest, path + '@2x.webp'))
    return path


def main():
    args = sys.argv[1:]
    apply = '--apply' in args
    dest = CH if apply else args[args.index('--out') + 1] if '--out' in args else sys.exit(__doc__)
    names = [a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--out')]
    plan = json.load(open(PLAN, encoding='utf-8'))
    jobs = []
    for path, p in plan.items():
        if names and not any(n in path for n in names):
            continue
        keep = os.path.join(ORIG, path + '@2x.webp')
        if not os.path.exists(keep):
            os.makedirs(os.path.dirname(keep), exist_ok=True)
            shutil.copyfile(os.path.join(CH, path + '@2x.webp'), keep)
        jobs.append((path, p, dest))
    with ProcessPoolExecutor() as ex:
        for path in ex.map(run, jobs):
            print(path)


if __name__ == '__main__':
    main()
