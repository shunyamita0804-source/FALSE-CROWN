#!/usr/bin/env python3
"""NPC の頭と体の大きさをそろえる（2026-12-19）。

人物ごと・服ごと（フォルダごと）に、頭（首から上）を head 倍、体（首から下）を body 倍にする。
同じフォルダの stand / walk / sit / sit_diag 全部に同じ倍率を掛けるので、待機と歩きと座りの差は増えない。

  plan: docs/npc_proportion_1219_plan.json
    {"outfits": {"npc_16_yulia": {"head": 1.15, "body": 0.92, "neck": 23}, ...}}
    head … 顔の大きさの倍率（首から上）
    body … 体の大きさの倍率（首から下。縦も横も同じ倍率なので細さは変わらない）
    neck … コマの絵の一番上（髪の上）から首までの高さ（px、@2x、立ちの絵で測った値）。各コマの首の位置はこれで決める
           座りの絵では、座りの絵の大きさ（腰から上の高さ ÷ 140）に合わせて伸び縮みさせる
    sit / sit_diag … （あれば）座りの絵だけに掛ける全体の倍率。座りの絵が立ちの絵より大きく・小さく描かれている時に使う

  固定する点：立ち・歩きは足元（y=240、CHAR_FOOT）、座りは腰（y=180、SIT_HIP_Y）。
  ゲームの中で足元・腰の位置が変わらないので、床や椅子からずれない。

  元の絵は resources/characters_original/proportion_1219/ に初回だけ写し、毎回そこから作り直す。
  使い方: python3 scripts/tools/normalize-npc-proportions.py docs/npc_proportion_1219_plan.json [--apply]
  注意: align-sprite-heads.py や fix-walk-side.py で絵を作り直した時は、そのフォルダの
  proportion_1219 の元の絵を消してからこれを流し直す（でないと古い絵に戻る）。
"""
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHAR = os.path.join(ROOT, 'public', 'assets', 'characters')
ORIG = os.path.join(ROOT, 'resources', 'characters_original', 'proportion_1219')
FW, FH = 192, 256
BAND = 10
SIT_HIP = 180      # 座りの絵の腰（FieldScene の SIT_HIP_Y × 2）
SIT_UPPER = 140    # ふつうの大きさの座りの絵の、髪の上から腰までの高さ
SHEETS = {'stand@2x.webp': 240, 'walk@2x.webp': 240, 'sit@2x.webp': 180, 'sit_diag@2x.webp': 180}


def sample(pm, sy, sx):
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


def warp(fr, kh, kb, neck, anchor):
    """neck より上を kh 倍、下を kb 倍（縦横とも）。anchor の高さは動かさない"""
    if abs(kh - 1) < 1e-3 and abs(kb - 1) < 1e-3:
        return fr
    a = fr[..., 3] > 128
    band = a[max(0, neck - 25):neck + 5]
    cols = np.where(band.any(0))[0]
    cx = (cols[0] + cols[-1] + 1) / 2 if len(cols) else FW / 2
    ys = np.arange(FH, dtype=np.float32)
    s = np.where(ys < neck - BAND, kh, np.where(ys > neck + BAND, kb, kh + (kb - kh) * (ys - (neck - BAND)) / (2 * BAND))).astype(np.float32)
    cum = np.concatenate([[0.0], np.cumsum(s[:-1])]).astype(np.float32)
    F = anchor + (cum - np.interp(anchor, ys, cum))
    src_y = np.interp(ys, F, ys, left=-10, right=FH + 10).astype(np.float32)
    s_src = np.interp(src_y, ys, s).astype(np.float32)
    xo = np.arange(FW, dtype=np.float32)
    SY = np.repeat(src_y[:, None], FW, 1)
    SX = cx + (xo[None, :] - cx) / s_src[:, None]
    f = fr.astype(np.float32)
    pm = f.copy(); pm[..., :3] *= f[..., 3:4] / 255.0
    o = sample(pm, SY, SX)
    al = o[..., 3:4]
    rgb = np.where(al > 0.5, o[..., :3] * 255.0 / np.maximum(al, 1e-3), 0)
    return np.clip(np.concatenate([rgb, al], -1) + 0.5, 0, 255).astype(np.uint8)


def top_of(fr):
    rows = np.where((fr[..., 3] > 128).any(1))[0]
    return int(rows[0]) if len(rows) else None


def process(folder, o, apply):
    done = []
    for name, anchor in SHEETS.items():
        rel = os.path.join(folder, name)
        dst = os.path.join(CHAR, rel)
        if not os.path.exists(dst):
            continue
        sheet = name.split('@')[0]
        # 描き直しで今の大きさのまま届いた絵（plan の skip）は倍率をかけない
        if sheet in o.get('skip', ()):
            continue
        u = float(o.get(sheet, 1.0)) if anchor == SIT_HIP else 1.0
        kh, kb = o['head'] * u, o['body'] * u
        if abs(kh - 1) < 1e-3 and abs(kb - 1) < 1e-3:
            continue
        org = os.path.join(ORIG, rel)
        if apply and not os.path.exists(org):
            os.makedirs(os.path.dirname(org), exist_ok=True)
            shutil.copy2(dst, org)
        src = org if os.path.exists(org) else dst
        img = np.asarray(Image.open(src).convert('RGBA')).copy()
        H, W = img.shape[:2]
        for r in range(H // FH):
            for c in range(W // FW):
                fr = img[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW]
                t = top_of(fr)
                if t is None:
                    continue
                neck = t + int(o['neck']) if anchor == 240 else t + int(round(o['neck'] * (SIT_HIP - t) / SIT_UPPER))
                img[r * FH:(r + 1) * FH, c * FW:(c + 1) * FW] = warp(fr, kh, kb, neck, anchor)
        if apply:
            Image.fromarray(img).save(dst, 'WEBP', quality=92, method=6)
        done.append(name.split('@')[0])
    return done


def main():
    plan = json.load(open(sys.argv[1]))
    apply = '--apply' in sys.argv
    only = [a for a in sys.argv[2:] if not a.startswith('--')]
    for folder, o in plan['outfits'].items():
        if only and folder not in only:
            continue
        done = process(folder, o, apply)
        extra = ''.join(f" {k} x{o[k]:.3f}" for k in ('sit', 'sit_diag') if k in o)
        print(f"{folder} | head x{o['head']:.3f} body x{o['body']:.3f} neck {o['neck']}{extra} | {' '.join(done)}")


if __name__ == '__main__':
    main()
