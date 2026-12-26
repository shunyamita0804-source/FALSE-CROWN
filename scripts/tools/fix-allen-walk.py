"""アレンの歩き（昼・部屋着A・B）を直す（2026-12-26 本人「アレンの歩き方が気になる」）。

walk@2x（4 列 × 4 行、1 コマ 192×256、行は 下・上・左・右、列 0/2 が踏み出し・1/3 が足の交わるコマ）の元の絵には、
次の崩れがあった。
1. 横の行：交わるコマの上半身が 2 つとも列 0 の写しで、同じ腕が 4 コマのうち 3 コマ前に出たまま（振れて見えない）。
   → 交わるコマの胴と腕を、待機（stand@2x）の「腕を下ろした胴」に替える。腕は 前 → 下 → 後ろ → 下 と振れる。
2. 横の行：交わるコマの脚が列 1 と 3 で逆。手前の脚で踏み出した次のコマで、手前の脚が後ろに残っていた（脚が入れ替わる）。
   → 列 1 と 3 の脚を入れ替える。
3. 上の行：列 3 だけ靴の裏が大きく跳ね上がり、片足を引きずるように見える。下の行も左右の足の上がり方が違う。
   → 列 3 の首から下は、列 1 の左右反転にする。
4. 正面・背中の首から下が待機より横に太い → 幅を NARROW 倍。
5. 昼の右向きは頭が縦に長く、待機より 8px 高い／部屋着A の正面・背中は待機より頭が低い → 待機の高さにそろえる。

元の絵は resources/characters_original/allen_walk_1226/ に取っておき、毎回そこから作り直す（重ねがけにならない）。
待機の絵を変えたら流し直す。
使い方: python3 -I scripts/tools/fix-allen-walk.py [--apply] [--out 確かめ用の保存先]
"""
import os
import shutil
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CH = os.path.join(ROOT, 'public/assets/characters/npc_17_allen')
ORIG = os.path.join(ROOT, 'resources/characters_original/allen_walk_1226')
FW, FH, FOOT = 192, 256, 240

# 襟の線（後ろの端・前の端）と裾の高さ。stand＝待機、walk＝歩きの交わるコマ。hand は待機の裾より下に出る手の範囲（x0, x1, y1）
SIDE = {
    '': {
        2: dict(stand=((99.5, 96), (83, 100)), walk=((104, 91.5), (88, 96.5)), hem=(156, 151), hand=(80, 98, 169)),
        3: dict(stand=((90, 95.5), (107, 100)), walk=((87, 90.5), (106, 95.5)), hem=(155, 149), hand=(92, 111, 169)),
    },
    'night_a': {
        2: dict(stand=((99, 97.5), (83, 102)), walk=((105, 98.5), (87, 104)), hem=(159, 159), hand=(80, 100, 170)),
        3: dict(stand=((92, 97), (107, 102)), walk=((89, 98), (106, 102.5)), hem=(159, 159), hand=(92, 112, 170)),
    },
    'night_b': {
        2: dict(stand=((103, 97), (84, 102)), walk=((106, 95.5), (87, 101)), hem=(154, 156), hand=(78, 98, 169), tuck=9),
        3: dict(stand=((86, 97), (106, 102)), walk=((86, 95.5), (105, 101)), hem=(154, 156), hand=(92, 113, 169), tuck=9),
    },
}
NARROW = 0.92
NECK = {'': 98, 'night_a': 108, 'night_b': 99}  # 正面・背中で首から下を分ける高さ


def pre(a):
    a = a.astype(np.float32)
    a[..., :3] *= a[..., 3:] / 255
    return a


def unpre(a):
    al = np.clip(a[..., 3:], 0, 255)
    rgb = np.where(al > 0, a[..., :3] * 255 / np.maximum(al, 1e-3), 0)
    return np.clip(np.concatenate([rgb, al], -1) + 0.5, 0, 255).astype(np.uint8)


def sample(a, sx, sy):
    """a（乗算済み）を座標 sx, sy（同じ大きさの配列）で双線形に読む"""
    h, w = a.shape[:2]
    x0, y0 = np.floor(sx).astype(int), np.floor(sy).astype(int)
    fx, fy = (sx - x0)[..., None], (sy - y0)[..., None]

    def g(y, x):
        ok = (x >= 0) & (x < w) & (y >= 0) & (y < h)
        return a[np.clip(y, 0, h - 1), np.clip(x, 0, w - 1)] * ok[..., None]
    return (g(y0, x0) * (1 - fx) + g(y0, x0 + 1) * fx) * (1 - fy) + (g(y0 + 1, x0) * (1 - fx) + g(y0 + 1, x0 + 1) * fx) * fy


def over(top, bot):
    return top + bot * (1 - top[..., 3:] / 255)


YY, XX = np.mgrid[0:FH, 0:FW].astype(np.float32)


def above(line):
    """襟の線より上（1）・下（0）。線の外側は端の高さのまま"""
    (bx, by), (fx, fy) = line
    if bx > fx:
        bx, by, fx, fy = fx, fy, bx, by
    y = np.interp(XX[0], [bx, fx], [by, fy])
    return np.clip(y[None] - YY + 0.5, 0, 1)[..., None]


def component(mask, seeds):
    """seeds とつながる範囲"""
    cur = seeds & mask
    while True:
        n = cur.copy()
        n[1:] |= cur[:-1]
        n[:-1] |= cur[1:]
        n[:, 1:] |= cur[:, :-1]
        n[:, :-1] |= cur[:, 1:]
        n &= mask
        if (n == cur).all():
            return cur
        cur = n


def legs_of(f, hem):
    """裾から下の脚だけ（横に離れた手は含めない）"""
    m = (f[..., 3] > 24) & (YY >= hem - 1)
    c = component(m, m & (YY > 225))
    g = c.copy()
    g[:, 1:] |= c[:, :-1]
    g[:, :-1] |= c[:, 1:]
    return f * (g & (YY >= hem - 1))[..., None]


def torso_of(st, p):
    """待機の胴と下ろした腕（裾の下は手だけ）"""
    keep = (1 - above(tuple((x, y - 0.5) for x, y in p['stand'])))[..., 0]
    hem = p['hem'][0]
    x0, x1, y1 = p['hand']
    rgb = st[..., :3]
    skin = (rgb[..., 0] - rgb[..., 2] > 32) & (rgb[..., 0] > 120) & (st[..., 3] > 200)
    skin &= (XX >= x0) & (XX <= x1) & (YY >= hem - 6) & (YY <= y1)
    hand = skin.copy()
    for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
        hand |= np.roll(skin, s, ax)  # 手の輪郭線
    keep = np.where(YY >= hem, np.maximum(hand & (YY >= hem), 0), keep)
    return st * keep[..., None]


def cloth_of(f):
    """服の画素（肌・髪・輪郭線を除く）"""
    rgb = f[..., :3]
    return (f[..., 3] > 240) & (rgb.max(-1) > 55) & (rgb[..., 0] < 175)


def match_cloth(torso, ref, p):
    """待機の服の色を、同じ行の歩きの服の色（中央値）へ寄せる"""
    y0, y1 = int(p['walk'][1][1]) + 8, int(p['hem'][1]) - 6
    a = torso[int(p['stand'][1][1]) + 8:p['hem'][0] - 6]
    b = ref[y0:y1]
    d = np.median(b[cloth_of(b)][:, :3], 0) - np.median(a[cloth_of(a)][:, :3], 0)
    rgb = torso[..., :3]
    skin = (rgb[..., 0] - rgb[..., 2] > 60) & (rgb[..., 0] > 150)
    w = np.where(skin, 0, np.clip(rgb.max(-1) / 80, 0, 1)) * torso[..., 3] / 255
    out = torso.copy()
    out[..., :3] = np.clip(rgb + d * w[..., None], 0, torso[..., 3:])
    return out


def xrange(f, y):
    xs = np.where((f[y - 1:y + 2, :, 3] > 128).any(0))[0]
    return float(xs[0]), float(xs[-1])


def tuck(legs, dirn, s):
    """部屋着B（短いズボン）：後ろに残る足を軸足へ s px 寄せる。裾の線から短いズボンの下の端までで少しずつ"""
    if not s:
        return legs
    row = np.where(legs[195, :, 3] > 128)[0]
    cut = int(np.argmax(np.diff(row)))
    e0, e1 = float(row[cut]), float(row[cut + 1])  # 2 本のすねの間のすき間
    t = np.clip((YY - 158) / 26, 0, 1)
    if dirn < 0:  # 左向き：後ろの足は右
        u = np.clip((XX - (e0 - 8)) / (e1 - e0 + 8 - s), 0, 1)
        return sample(legs, XX + s * t * u, YY)
    u = np.clip(((e1 + 8) - XX) / (e1 - e0 + 8 - s), 0, 1)
    return sample(legs, XX - s * t * u, YY)


def side(walk, st, p, row):
    out = [walk[row, c].copy() for c in range(4)]
    torso = match_cloth(torso_of(st[row], p), walk[row, 0], p)
    (sb, sf), (wb, wf) = p['stand'], p['walk']
    y_s, y_w = (sb[1] + sf[1]) / 2, (wb[1] + wf[1]) / 2
    y_h = p['hem'][1]
    k = (y_h - y_w) / (p['hem'][0] - y_s)
    sx0, sx1 = xrange(torso, p['hem'][0] - 2)
    for c, other in ((1, 3), (3, 1)):
        legs = tuck(legs_of(walk[row, other], y_h), -1 if row == 2 else 1, p.get('tuck', 0))
        lx0, lx1 = xrange(legs, y_h + 2)
        # 襟は歩きの首へ、裾はズボンの腰へ合わせる（間は斜めにつなぐ＝体の傾き）
        d0 = ((wb[0] - sb[0]) + (wf[0] - sf[0])) / 2
        d1 = (lx0 + lx1) / 2 - (sx0 + sx1) / 2
        wide = max(1.0, (lx1 - lx0 + 1.5) / (sx1 - sx0))
        t = np.clip((YY - y_w) / (y_h - y_w), 0, 1)
        cx = (sx0 + sx1) / 2
        kx = 1 + (wide - 1) * t
        tor = sample(torso, cx + (XX - cx - (d0 + (d1 - d0) * t)) / kx, y_s + (YY - y_w) / k)
        line = tuple((x, y + 1) for x, y in p['walk'])
        out[c] = over(walk[row, c] * above(line), over(tor, legs))
    return out


def narrow(f, neck):
    """首から下の幅だけ NARROW 倍（首の 8px でなめらかにつなぐ）"""
    t = np.clip((YY - neck) / 8, 0, 1)
    k = 1 - (1 - NARROW) * t
    xs = np.where((f[neck + 10:, :, 3] > 100).any(0))[0]
    cx = 96.0 if not len(xs) else 95.5
    return sample(f, cx + (XX - cx) / k, YY)


def front(walk, row, neck):
    out = [walk[row, c].copy() for c in range(4)]
    m = np.clip(YY - neck + 0.5, 0, 1)[..., None]
    body = walk[row, 1] * m
    a = body[neck:neck + 6, :, 3]
    # 反転の中心は首の真ん中（列 1 の首を列 3 の首へ重ねる）
    n1 = neck_x(walk[row, 1], neck)
    n3 = neck_x(walk[row, 3], neck)
    mir = sample(body, n1 + (n3 - XX), YY) if len(a) else body
    out[3] = walk[row, 3] * (1 - m) + mir
    return [narrow(f, neck) for f in out]


def neck_x(f, neck):
    a = f[neck - 2:neck + 2, :, 3].sum(0)
    return float((a * np.arange(FW)).sum() / a.sum())


def lift(f, k):
    """足元を固定して縦だけ k 倍"""
    return sample(f, XX, FOOT + (YY - FOOT) / k)


def squash_head(f, y0, k):
    """y0（襟）を固定して、それより上だけ縦に k 倍"""
    return sample(f, XX, np.where(YY < y0, y0 + (YY - y0) / k, YY))


def build(o):
    w = np.array(Image.open(os.path.join(ORIG, o, 'walk@2x.webp')).convert('RGBA'))
    s = np.array(Image.open(os.path.join(CH, o, 'stand@2x.webp')).convert('RGBA'))
    walk = np.stack([[pre(w[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]) for c in range(4)] for r in range(4)])
    st = [pre(s[:, r * FW:(r + 1) * FW]) for r in range(4)]
    rows = [front(walk, 0, NECK[o]), front(walk, 1, NECK[o]), side(walk, st, SIDE[o][2], 2), side(walk, st, SIDE[o][3], 3)]
    if o == '':
        rows[3] = [squash_head(f, 90, 0.92) for f in rows[3]]
    if o == 'night_a':
        rows[0] = [lift(f, 1.032) for f in rows[0]]
        rows[1] = [lift(f, 1.018) for f in rows[1]]
    return Image.fromarray(np.concatenate([np.concatenate([unpre(f) for f in r], 1) for r in rows], 0))


def main():
    apply = '--apply' in sys.argv
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else None
    for o in SIDE:
        src, bak = os.path.join(CH, o, 'walk@2x.webp'), os.path.join(ORIG, o, 'walk@2x.webp')
        if not os.path.exists(bak):
            os.makedirs(os.path.dirname(bak), exist_ok=True)
            shutil.copy2(src, bak)
        im = build(o)
        if out:
            d = os.path.join(out, 'npc_17_allen', o)
            os.makedirs(d, exist_ok=True)
            im.save(os.path.join(d, 'walk@2x.webp'), lossless=True)
            shutil.copy2(os.path.join(CH, o, 'stand@2x.webp'), d)
        if apply:
            im.save(src, quality=95, method=6, exact=False)
        print(o or 'day', 'applied' if apply else 'dry')


main()
