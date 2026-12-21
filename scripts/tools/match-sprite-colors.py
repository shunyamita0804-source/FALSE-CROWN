#!/usr/bin/env python3
"""歩き（など）の絵の服・髪の色を、待機の絵の色へ寄せる（2026-12-20）。

同じ人の待機と歩きで、髪や服の色が別の色で描かれている絵を直す。形は変えず、選んだ部分の色だけを
Lab で「歩きのその部分の色の中央値・散らばり」→「待機の同じ部分の中央値・散らばり」に移す。
陰の濃淡は残す（明るさの散らばりの比は 0.75〜1.33 倍に留める）。

  plan: docs/sprite_color_1220_plan.json
    {"fixes": [
      {"dir": "hero_f_freeter", "sheet": "walk@2x.webp", "ref": "stand@2x.webp",
       "parts": [{"name": "hair", "band": [0.0, 0.42], "L": [8, 45], "a": [2, 99], "b": [0, 16]}, ...]}
    ]}
    dir   … public/assets/characters/ の下のフォルダ
    sheet … 直す絵。ref … 色の見本の絵（ふつうは待機）。どちらも向きの並び（行）は同じとみなす
            （1行の絵＝待機は4コマが下・上・左・右、4行の絵＝歩きは行が下・上・左・右）
    rows  … （あれば）直す向き。省くと4向き全部
    parts … 直す部分。band はその人の絵の上端〜下端を 0〜1 とした縦の範囲。L/a/b はその部分の色を
            選ぶ Lab の範囲（直す絵の側）。ref_L/ref_a/ref_b があれば見本の側はそちらで選ぶ
            （待機と歩きで別の色に塗られている時に使う）

  元の絵は resources/characters_original/color_1220/ に初回だけ写し、毎回そこから作り直す。
  使い方: python3 scripts/tools/match-sprite-colors.py docs/sprite_color_1220_plan.json [--apply]
  （--apply なしは数字だけ出す。数字は帯ごとの待機との色の差 ΔE（直す前 → 直した後）。お手本の主人公は 1〜2）
  注意: normalize-npc-proportions.py などで同じ絵を作り直したら、color_1220 の元の絵を消してからこれを流し直す。
"""
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHAR = os.path.join(ROOT, 'public', 'assets', 'characters')
ORIG = os.path.join(ROOT, 'resources', 'characters_original', 'color_1220')
FW, FH = 192, 256
BANDS = [('hair', 0, .20), ('upper', .20, .50), ('thigh', .50, .75), ('shin', .75, 1.0)]
FEATHER = 6     # 範囲の上下の端をぼかす幅（px）
T1, T2 = 2.0, 3.0  # 選んだ色からの離れ（散らばりの何倍か）。T1 まで全部、T2 で 0 になる


def srgb2lab(rgb):
    c = rgb.astype(np.float32) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], np.float32)
    xyz = (c @ m.T) / np.array([0.95047, 1.0, 1.08883], np.float32)
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def lab2srgb(lab):
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200

    def finv(t):
        return np.where(t ** 3 > 0.008856, t ** 3, (t - 16 / 116) / 7.787)
    xyz = np.stack([finv(fx) * 0.95047, finv(fy), finv(fz) * 1.08883], -1)
    m = np.array([[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]], np.float32)
    c = np.clip(xyz @ m.T, 0, 1)
    c = np.where(c > 0.0031308, 1.055 * c ** (1 / 2.4) - 0.055, 12.92 * c)
    return np.clip(np.round(c * 255), 0, 255).astype(np.uint8)


def groups(img):
    """向きごとのコマの組（[[コマ, ...] × 4向き]）と、各コマの位置"""
    rows = img.shape[0] // FH
    if rows == 1:
        return [[(0, i)] for i in range(4)]
    return [[(r, c) for c in range(4)] for r in range(4)]


def cell(img, rc):
    r, c = rc
    return img[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]


def band_rows(a, f0, f1):
    ys = np.nonzero((a[..., 3] > 128).any(1))[0]
    top, bot = ys.min(), ys.max()
    return int(top + (bot - top) * f0), int(top + (bot - top) * f1)


def pick(lab, part, ref=False):
    sel = np.ones(len(lab), bool)
    for i, ch in enumerate('Lab'):
        rng = part.get(('ref_' if ref else '') + ch) or part.get(ch)
        if rng:
            sel &= (lab[:, i] >= rng[0]) & (lab[:, i] <= rng[1])
    return sel


def part_stats(cells, part, ref=False):
    px = []
    for a in cells:
        y0, y1 = band_rows(a, *part['band'])
        sub = a[y0:y1]
        m = sub[..., 3] > 200
        lab = srgb2lab(sub[..., :3][m])
        px.append(lab[pick(lab, part, ref)])
    p = np.concatenate(px)
    if len(p) < 50:
        return None
    return np.median(p, 0), p.std(0) + 1e-3


def recolor(a, part, mw, sw, ms, ss):
    out = a.copy()
    lab = srgb2lab(a[..., :3])
    d = np.sqrt(((lab - mw) ** 2 / np.maximum(sw, 3) ** 2 * np.array([0.5, 1, 1])).sum(-1))
    w = np.clip((T2 - d) / (T2 - T1), 0, 1)
    y0, y1 = band_rows(a, *part['band'])
    yy = np.arange(a.shape[0])[:, None]
    w = w * np.clip(np.minimum(yy - (y0 - FEATHER), (y1 + FEATHER) - yy) / (2 * FEATHER), 0, 1)
    w = w * (a[..., 3] > 0)
    r = np.clip(ss / sw, 0.75, 1.33)
    new = (lab - mw) * r + ms
    out[..., :3] = lab2srgb(lab * (1 - w[..., None]) + new * w[..., None])
    return out


def band_de(st_cells, cells):
    """帯ごとの色の差（見本の組の中央値と、直す組の中央値）"""
    def med(a, f0, f1):
        y0, y1 = band_rows(a, f0, f1)
        sub = a[y0:y1 + 1]
        m = sub[..., 3] > 200
        return np.median(srgb2lab(sub[..., :3][m]), 0) if m.sum() >= 40 else None
    res = {}
    for name, f0, f1 in BANDS:
        s = [med(a, f0, f1) for a in st_cells]
        w = [med(a, f0, f1) for a in cells]
        s = [x for x in s if x is not None]
        w = [x for x in w if x is not None]
        if s and w:
            res[name] = round(float(np.linalg.norm(np.median(w, 0) - np.median(s, 0))), 1)
    return res


def main():
    plan = json.load(open(sys.argv[1]))
    apply = '--apply' in sys.argv
    for fx in plan['fixes']:
        src = os.path.join(CHAR, fx['dir'], fx['sheet'])
        orig = os.path.join(ORIG, fx['dir'], fx['sheet'])
        if apply and not os.path.exists(orig):
            os.makedirs(os.path.dirname(orig), exist_ok=True)
            shutil.copy2(src, orig)
        base = np.asarray(Image.open(orig if os.path.exists(orig) else src).convert('RGBA')).copy()
        ref = np.asarray(Image.open(os.path.join(CHAR, fx['dir'], fx['ref'])).convert('RGBA'))
        out = base.copy()
        tg, rg = groups(base), groups(ref)
        for row in fx.get('rows', range(4)):
            tcells = [cell(base, rc) for rc in tg[row]]
            rcells = [cell(ref, rc) for rc in rg[row]]
            work = [c.copy() for c in tcells]
            for part in fx['parts']:
                st_w = part_stats(work, part)
                st_r = part_stats(rcells, part, ref=True)
                if st_w is None or st_r is None:
                    print(f"  {fx['dir']} {fx['sheet']} row{row} {part['name']}: 色が選べない（範囲を見直す）")
                    continue
                work = [recolor(c, part, st_w[0], st_w[1], st_r[0], st_r[1]) for c in work]
            for rc, c in zip(tg[row], work):
                r, k = rc
                out[r * FH:(r + 1) * FH, k * FW:(k + 1) * FW] = c
            print(f"{fx['dir']}/{fx['sheet']} row{row}: {band_de(rcells, tcells)} -> {band_de(rcells, work)}")
        if apply:
            Image.fromarray(out).save(src, 'WEBP', quality=92, method=6)
    if not apply:
        print('（--apply なし：絵は書きかえていない）')


if __name__ == '__main__':
    main()
