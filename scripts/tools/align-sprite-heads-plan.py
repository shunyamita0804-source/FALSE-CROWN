"""align-sprite-heads.py に渡す plan.json を作る（2026-12-17、待機・歩き・座りの頭と足元をそろえる）。

使い方:
  python3 scripts/tools/align-sprite-heads-plan.py <out.json> <folder>...
  folder は public/assets/characters/ からの相対（例 npc_03_kurose、npc_19_celine/night_c）。

決まり（本人 12-17「全員、待機・歩き・座りで大きさが目立たない程度にそろう」、A＝歩きを待機に合わせる）:
- 頭の大きさは、待機の頭（髪の上から背丈の 36%）を倍率を変えながら相手のコマに重ね、一番合う倍率で測る（元の絵から）。
- 歩き（walk / walk_diag）の各行は、同じ向きの待機（stand / stand_diag）に頭を合わせる。行ごとに 4 コマの中央値。差が 4% 未満なら触らない。
- STAND_SIDE に入れた組（セリーヌの部屋着）は逆に、待機の頭を歩きに合わせる（昼の待機と比べて待機だけが小さかった）。
- CROSS は向きごとの追加の倍率（同じ人の正面と比べて横・斜めの頭だけが大きい／小さい主人公。全員の中央値に寄せる）。
- 座り（sit / sit_diag）は、正面の待機の頭と比べ、全員の中央値（sit 0.97・sit_diag 0.94）から sit は 6%・sit_diag は 10% 以上ずれる時だけ全コマに同じ倍率。
- 足元は、待機は各コマ、歩きは行の中央値で y239 から 3px 以上ずれた時だけ上下に動かす（座りは触らない）。
"""
import json
import os
import statistics as st
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHAR = os.path.join(ROOT, 'public', 'assets', 'characters')
ORIG = os.path.join(ROOT, 'resources', 'characters_original', 'scale_1217')
FW, FH = 192, 256
TH = 128
FOOT = 239
STAND_SIDE = {'npc_19_celine/night_a', 'npc_19_celine/night_b', 'npc_19_celine/night_c'}
# 正面の待機に対する向きの頭の面積比が全員の中央値（横 1.05・右下左下 1.01・右上左上 1.02）から大きく外れた主人公（線の倍率）
CROSS = {
    'hero_m': {'left': 0.97, 'right': 0.97,
               # 斜めは 12-17 に描き直し（髪型を正面に合わせた）。頭が正面より約 12% 小さく届いたので 1.06 倍（本人は前の斜めの頭が大きいと感じていたので中央値まで戻さない）
               'SE': 1.06, 'SW': 1.06, 'NE': 1.06, 'NW': 1.06},
    'hero_m_stylist': {'SE': 0.93, 'SW': 0.93, 'NE': 0.93, 'NW': 0.93},
    # 12-18：フリーター男は待機の頭が男性主人公でいちばん小さく（頭の帯の面積 3941、男性の中央値 約 4680）、歩き・座りだけ大きかった。
    # 縮める方を歩き・座りに寄せず、待機（正面・横・斜め）を 5% 大きくし、歩きと座りはそれに合わせる
    'hero_m_freeter': {d: 1.05 for d in ('down', 'up', 'left', 'right', 'SE', 'SW', 'NE', 'NW')},
    'hero_m_neet': {'SE': 0.96, 'SW': 0.96, 'NE': 0.96, 'NW': 0.96},
    'hero_m_neet2': {'SE': 1.05, 'SW': 1.05, 'NE': 1.05, 'NW': 1.05},
    'hero_f_stylist2': {'left': 0.93, 'right': 0.93, 'SE': 0.91, 'SW': 0.91, 'NE': 0.91, 'NW': 0.91},
}
SIT_MED = {'sit': 0.97, 'sit_diag': 0.94}
# 斜め座りは正面の待機と向きが違うので測りがぶれやすい（全員で 0.85〜1.05）。大きくずれた時だけ直す
SIT_TH = {'sit': 0.06, 'sit_diag': 0.10}
DIRS = ['down', 'up', 'left', 'right']
DIAGS = ['SE', 'SW', 'NE', 'NW']


def load(folder, name):
    for base in (ORIG, CHAR):
        p = os.path.join(base, folder, name + '@2x.webp')
        if os.path.exists(p):
            return np.asarray(Image.open(p).convert('RGBA'))
    return None


def frame(sh, r, c):
    return sh[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]


def bbox(m):
    ys = np.where(m.any(1))[0]
    return (int(ys[0]), int(ys[-1])) if len(ys) else None


def head_fit(S, W):
    """S の頭の帯を倍率 s で W に重ねた時、一番重なる s"""
    mS = S[..., 3] > TH; mW = W[..., 3] > TH
    bS, bW = bbox(mS), bbox(mW)
    if not bS or not bW:
        return None
    tS, fS = bS; tW = bW[0]
    hh = int((fS - tS) * 0.36)
    crop = S[tS:tS + hh]
    cx = np.where((crop[..., 3] > TH).any(0))[0]
    crop = crop[:, cx[0]:cx[-1] + 1]
    band = mW[tW:tW + hh]
    bx = np.where(band.any(0))[0]
    cxW = (bx[0] + bx[-1] + 1) / 2
    img = Image.fromarray(crop)
    best = (-1, 1.0)
    for s in np.arange(0.70, 1.36, 0.01):
        w = max(1, round(crop.shape[1] * s)); h = max(1, round(crop.shape[0] * s))
        smk = np.asarray(img.resize((w, h), Image.BILINEAR))[..., 3] > TH
        for dy in (-3, -2, -1, 0, 1, 2, 3):
            for dx in (-4, -2, 0, 2, 4):
                X = int(round(cxW - w / 2 + dx)); Y = tW + dy
                if X < 0 or Y < 0 or X + w > FW or Y + h > FH:
                    continue
                wm = mW[Y:Y + h, X:X + w]
                iou = (wm & smk).sum() / max((wm | smk).sum(), 1)
                if iou > best[0]:
                    best = (iou, float(s))
    return best[1]


def neck_of(fr, sit=False):
    b = bbox(fr[..., 3] > TH)
    top, foot = b
    return int(round(top + (foot - top) * (0.40 if sit else 0.37)))


def foot_of(fr):
    return bbox(fr[..., 3] > TH)[1]


def plan_folder(folder):
    out = []
    stand = load(folder, 'stand'); walk = load(folder, 'walk')
    sd = load(folder, 'stand_diag'); wd = load(folder, 'walk_diag')
    sit = load(folder, 'sit'); sitd = load(folder, 'sit_diag')
    cross = CROSS.get(folder, {})
    stand_side = folder in STAND_SIDE
    k_front = 1.0

    def do_pair(S_sheet, W_sheet, names, sname, wname):
        nonlocal k_front
        sf, wf = [], []
        for r, dn in enumerate(names):
            S = frame(S_sheet, 0, r)
            ss = [head_fit(S, frame(W_sheet, r, c)) for c in range(4)]
            s = st.median([x for x in ss if x])
            c_d = cross.get(dn, 1.0)
            if stand_side:
                ks, kw = (s if abs(s - 1) >= 0.04 else 1.0) * c_d, c_d
            else:
                ks, kw = c_d, (1 / s if abs(s - 1) >= 0.04 else 1.0) * c_d
            if dn == 'down':
                k_front = ks
            # 待機
            fS = foot_of(S)
            dyS = FOOT - fS if abs(FOOT - fS) >= 3 else 0
            if abs(ks - 1) >= 0.03 or dyS:
                sf.append({'r': 0, 'c': r, 'k': round(ks, 3) if abs(ks - 1) >= 0.03 else 1.0, 'neck': neck_of(S), 'dy': dyS})
            # 歩き（行の足元は中央値）
            fw = st.median([foot_of(frame(W_sheet, r, c)) for c in range(4)])
            dyW = int(round(FOOT - fw)) if abs(FOOT - fw) >= 3 else 0
            if abs(kw - 1) >= 0.03 or dyW:
                for c in range(4):
                    W = frame(W_sheet, r, c)
                    wf.append({'r': r, 'c': c, 'k': round(kw, 3) if abs(kw - 1) >= 0.03 else 1.0, 'neck': neck_of(W), 'dy': dyW})
        if sf:
            out.append({'file': f'{folder}/{sname}@2x.webp', 'frames': sf})
        if wf:
            out.append({'file': f'{folder}/{wname}@2x.webp', 'frames': wf})

    if stand is not None and walk is not None:
        do_pair(stand, walk, DIRS, 'stand', 'walk')
    if sd is not None and wd is not None:
        do_pair(sd, wd, DIAGS, 'stand_diag', 'walk_diag')
    # 座り：正面の待機（直した後の大きさ）と比べる
    if stand is not None:
        S = frame(stand, 0, 0)
        for name, sh in (('sit', sit), ('sit_diag', sitd)):
            if sh is None:
                continue
            s = head_fit(S, frame(sh, 0, 0))
            if not s:
                continue
            k = k_front * SIT_MED[name] / s
            if abs(k - 1) >= SIT_TH[name]:
                out.append({'file': f'{folder}/{name}@2x.webp', 'frames': [
                    {'r': 0, 'c': c, 'k': round(k, 3), 'neck': neck_of(frame(sh, 0, c), sit=True), 'dy': 0} for c in range(4)]})
    return out


def main():
    dst = sys.argv[1]
    sheets = []
    for folder in sys.argv[2:]:
        p = plan_folder(folder.strip('/'))
        sheets += p
        print(folder, len(p), file=sys.stderr)
    json.dump({'sheets': sheets}, open(dst, 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
