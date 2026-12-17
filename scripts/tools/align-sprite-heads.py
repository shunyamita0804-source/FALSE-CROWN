"""小さい絵（stand / walk / sit / *_diag の @2x）の頭の大きさと足元を、コマごとにそろえる。

使い方:
  python3 scripts/tools/align-sprite-heads.py <plan.json> [--apply]

plan.json は scripts/tools/align-sprite-heads-plan.py が作る。形:
  {"sheets": [{"file": "npc_03_kurose/walk@2x.webp", "frames": [
      {"r": 0, "c": 0, "k": 0.95, "neck": 98, "dy": 0}, ...]}]}
  r, c   … シートの行と列（1 コマ 192×256）
  k      … 頭の倍率（首から上だけを、首の点を動かさずに k 倍する。首の前後 10px でなめらかに 1 へ戻す）
  neck   … 首の高さ（コマの中の y）
  dy     … 足元を合わせるための上下の移動（+ で下へ）

- 元の絵は resources/characters_original/scale_1217/ に初回だけ写して残し、毎回そこから作り直す（重ねがけしない）。
- --apply を付けない時は、何を変えるかを表示するだけ。
- 2026-12-17 本人「待機・歩き・座りで頭と体の大きさが変わらないように（目立たない程度に）」。
"""
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHAR = os.path.join(ROOT, 'public', 'assets', 'characters')
ORIG = os.path.join(ROOT, 'resources', 'characters_original', 'scale_1217')
FW, FH = 192, 256
BAND = 10


def sample(pm, sy, sx):
    """premultiplied の RGBA（float32）を (sy, sx) で双線形に読む。外は透明"""
    h, w = pm.shape[:2]
    y0 = np.floor(sy).astype(np.int32); x0 = np.floor(sx).astype(np.int32)
    fy = (sy - y0)[..., None]; fx = (sx - x0)[..., None]
    out = np.zeros(sy.shape + (4,), np.float32)
    for dy, wy in ((0, 1 - fy), (1, fy)):
        for dx, wx in ((0, 1 - fx), (1, fx)):
            yy = y0 + dy; xx = x0 + dx
            ok = (yy >= 0) & (yy < h) & (xx >= 0) & (xx < w)
            v = np.zeros(sy.shape + (4,), np.float32)
            v[ok] = pm[yy[ok], xx[ok]]
            out += v * wy * wx
    return out


def warp_head(fr, k, neck):
    """首（neck）から上を k 倍。首の点と、首から下はそのまま"""
    if abs(k - 1) < 1e-3:
        return fr
    a = fr[..., 3] > 128
    band = a[max(0, neck - 90):neck]
    cols = np.where(band.any(0))[0]
    cx = (cols[0] + cols[-1] + 1) / 2 if len(cols) else FW / 2
    ys = np.arange(FH, dtype=np.float32)
    s = np.where(ys < neck - BAND, k, np.where(ys > neck + BAND, 1.0, k + (1 - k) * (ys - (neck - BAND)) / (2 * BAND))).astype(np.float32)
    cum = np.concatenate([[0.0], np.cumsum(s[:-1])]).astype(np.float32)
    F = neck + (cum - np.interp(neck, ys, cum))
    yo = ys
    src_y = np.interp(yo, F, ys, left=-10, right=FH + 10).astype(np.float32)
    s_src = np.interp(src_y, ys, s).astype(np.float32)
    xo = np.arange(FW, dtype=np.float32)
    SY = np.repeat(src_y[:, None], FW, 1)
    SX = cx + (xo[None, :] - cx) / s_src[:, None]
    f = fr.astype(np.float32)
    pm = f.copy(); pm[..., :3] *= f[..., 3:4] / 255.0
    o = sample(pm, SY, SX)
    al = o[..., 3:4]
    rgb = np.where(al > 0.5, o[..., :3] * 255.0 / np.maximum(al, 1e-3), 0)
    out = np.concatenate([rgb, al], -1)
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


def shift(fr, dy):
    if not dy:
        return fr
    out = np.zeros_like(fr)
    if dy > 0:
        out[dy:] = fr[:-dy]
    else:
        out[:dy] = fr[-dy:]
    return out


def main():
    plan = json.load(open(sys.argv[1]))
    apply = '--apply' in sys.argv
    for sh in plan['sheets']:
        rel = sh['file']
        dst = os.path.join(CHAR, rel)
        org = os.path.join(ORIG, rel)
        if apply and not os.path.exists(org):
            os.makedirs(os.path.dirname(org), exist_ok=True)
            shutil.copy2(dst, org)
        src = org if os.path.exists(org) else dst
        img = np.asarray(Image.open(src).convert('RGBA')).copy()
        for f in sh['frames']:
            r, c = f['r'], f['c']
            fr = img[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]
            fr = warp_head(fr, f['k'], int(f['neck']))
            fr = shift(fr, int(f.get('dy', 0)))
            img[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW] = fr
        desc = ', '.join(f"r{f['r']}c{f['c']} k{f['k']:.3f} dy{f.get('dy', 0):+d}" for f in sh['frames'])
        print(rel, '|', desc)
        if apply:
            Image.fromarray(img).save(dst, 'WEBP', quality=92, method=6)


if __name__ == '__main__':
    main()
