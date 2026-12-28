#!/usr/bin/env python3
"""12-27 夜に届いた部屋着のアップ絵17枚（1枚に2つ）を取り込む。
使い方: python3 -I scripts/import-night-1227b.py <展開したフォルダ（P Q S T X Z が入る）> <書き出すフォルダ> [流す納品の頭文字 例 PZ]
緑の背景を抜き、色味をそろえる。形は変えない。横へ寄って描かれた絵は、ずらすだけ（空いた端は、肩と髪の先を広げて埋める）。
"""
import importlib.util
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('art1227c', f'{HERE}/import-art-1227c.py')
art = importlib.util.module_from_spec(spec)
spec.loader.exec_module(art)
ART = f'{HERE}/../public/assets/characters'
RO, MO, RE, WA, CO = 'npc_11_kisaragi', 'npc_26_monica', 'npc_25_rex', 'npc_24_watt', 'npc_03_kurose'
TW = ('npc_21_noir', 'npc_22_niveal')
# (納品, 左の人, 左の絵, 右の人, 右の絵)
SHEETS = [
    ('Q/Q1', RO, 'a', RO, 'b'), ('Q/Q2', RO, 'a_smile', RO, 'b_smile'), ('Q/Q3', RO, 'a_sad', RO, 'b_sad'),
    ('S/S1', MO, 'a_cry', MO, 'b_cry'), ('S/S2', MO, 'a_sp_rage', MO, 'b_sp_rage'),
    ('T/T1', RE, 'a_anger', RE, 'b_anger'),
    ('X/B', WA, 'a_cry', WA, 'b_cry'), ('X/A', WA, 'a_sp_rage', WA, 'b_sp_rage'),
    ('Z/Z1', CO, 'a', CO, 'b'), ('Z/Z2', CO, 'a_smile', CO, 'b_smile'), ('Z/Z3', CO, 'a_sad', CO, 'b_sad'),
    ('Z/Z4', CO, 'a_cry', CO, 'b_cry'), ('Z/Z5', CO, 'c_cry', CO, 'd_sp_crysmile'),
    ('P/P1', TW[0], 'b', TW[1], 'b'), ('P/P2', TW[0], 'b_smile', TW[1], 'b_smile'), ('P/P3', TW[0], 'b_sad', TW[1], 'b_sad'),
    ('P/P4', TW[0], 'a_sad', TW[1], 'a_sad'),
]
# ふだんの絵と頭が重なるように、右へずらす数（px）
SHIFT = {(MO, 'b_cry'): 32, (WA, 'b_cry'): 33, (TW[0], 'a_sad'): -5}
# 服ごと3表情を新しくした絵。ココは髪と肌を昼の色に、ほかは納品の色のまま（ここに無い絵は同じ服のふだんの絵に合わせる）
NEW = {(RO, 'a'), (RO, 'b'), (CO, 'a'), (CO, 'b'), (TW[0], 'b'), (TW[1], 'b')}


def load(path):
    return np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)


def shift(c, al, dx):
    """dx だけ横へずらす。空いた端は、いちばん外の 160px（肩と髪の先）をなだらかに広げて埋める。顔は動かすだけ"""
    p = np.dstack([c * al[..., None], al * 255])
    n = p.shape[1]
    x = np.arange(n, dtype=np.float32)
    w = 160
    if dx > 0:
        src = np.where(x < w, x * (w - dx) / w, x - dx)
    else:
        src = np.where(x > n - w, n - 1 - (n - 1 - x) * (w + dx) / w, x - dx)
    src = np.clip(src, 0, n - 1)
    i = np.minimum(src.astype(int), n - 2)
    f = (src - i)[None, :, None]
    out = p[:, i] * (1 - f) + p[:, i + 1] * f
    a = out[..., 3] / 255
    return np.clip(out[..., :3] / np.maximum(a, 1e-3)[..., None], 0, 255), a


def tone(c, al, base):
    """同じ服のふだんの絵との色の差を、暗い所・中間・明るい所に分けて足す（色の混ぜ替えはしない）"""
    ok = (al > .995) & (base[..., 3] > 250)
    lum = c @ np.array([.3, .59, .11], np.float32)
    near = ok & (np.abs(c - base[..., :3]).max(-1) < 32)
    xs, ds = [], []
    for lo, hi in ((0, 50), (50, 100), (100, 150), (150, 200), (200, 256)):
        m = near & (lum >= lo) & (lum < hi)
        if m.sum() > 3000:
            xs.append((lo + hi) / 2)
            ds.append(np.median(base[m][:, :3] - c[m], axis=0))
    ds = np.array(ds)
    print('   色の差', ds.round(1).tolist())
    return np.clip(c + np.dstack([np.interp(lum, xs, ds[:, k]) for k in range(3)]), 0, 255)


def keep_cloth(c, al, raw):
    """ノワールの緑の服（a）は背景と一緒に薄く抜けるので、服の内側は納品のままにする"""
    g = raw[..., 1] - np.maximum(raw[..., 0], raw[..., 2])
    low = np.arange(1024)[:, None] > 640
    cloth = nd.binary_fill_holes(g < 60) & (g < 60) & low
    inside = nd.binary_erosion(cloth, iterations=4, border_value=1)
    # ふちの色は、いちばん近い服の内側の色から取る（髪が掛かる首もとは、肌・髪なので触らない）
    _, (iy, ix) = nd.distance_transform_edt(~inside, return_indices=True)
    green = (raw[iy, ix, 1] - raw[iy, ix, 0]) > 8
    edge = low & ~inside & green & (nd.distance_transform_edt(~inside) < 8)
    c = np.where(inside[..., None], raw, np.where(edge[..., None], raw[iy, ix], c))
    return c, np.where(inside, 1, np.where(edge, np.clip((60 + 40 - g) / 60, 0, 1), al))


def coco(c, al, day):
    """ココの服ごと新しい絵：髪と肌を昼の色へ。服・ヘアバンド・目・眼鏡は納品の色のまま"""
    fixed = art.match(c, al, day)
    r, g, b = (nd.gaussian_filter(c[..., i], 3) for i in range(3))
    hair = np.clip((r - g - 26) / 6, 0, 1) * np.clip((g - b - 1) / 3, 0, 1)
    face = np.clip((640 - np.arange(1024)) / 80, 0, 1)[:, None] * np.clip((g - b) / 3, 0, 1)
    light = np.clip((c @ np.array([.3, .59, .11], np.float32) - 70) / 60, 0, 1)
    k = (np.maximum(hair, face) * light)[..., None]
    out = fixed * k + c * (1 - k)
    # 胸から下の毛先は桃色が濃く描かれているので、頭の髪の色（明るさごとの色）へ寄せる
    lum = out @ np.array([.3, .59, .11], np.float32)
    top = (hair > .9) & (np.arange(1024)[:, None] < 330) & (al > .99)
    xs = np.arange(90, 240, 15)
    ys = np.array([np.median((out / lum[..., None].clip(1))[top & (np.abs(lum - x) < 9)], axis=0) if (top & (np.abs(lum - x) < 9)).sum() > 200 else [np.nan] * 3 for x in xs])
    good = ~np.isnan(ys[:, 0])
    want = np.dstack([np.interp(lum, xs[good], ys[good, i]) for i in range(3)]) * lum[..., None]
    k = (hair * light * np.clip((np.arange(1024)[:, None] - 420) / 160, 0, 1) * .85)[..., None]
    return np.clip(want * k + out * (1 - k), 0, 255)


def drop_scraps(al):
    """隣の人の絵のはみ出し（左右の端に付いた小さなかけら）を消す"""
    lab, n = nd.label(al > .04)
    size = nd.sum(np.ones_like(al), lab, range(n + 1))
    for i in set(np.unique(lab[:, :3])) | set(np.unique(lab[:, -3:])):
        if i and size[i] < 6000:
            al = np.where(lab == i, 0, al)
    return al


def main(src, dst, only=''):
    for file, *pair in SHEETS:
        if only and file[0] not in only:
            continue
        sheet = Image.open(f'{src}/{file}.png').convert('RGB')
        for s in (0, 1):
            who, name = pair[s * 2], pair[s * 2 + 1]
            part = sheet.crop((768 * s, 0, 768 * s + 768, 1024))
            c, al = art.cut(part)
            print(file, who, name)
            if (who, name) == (TW[0], 'a_sad'):
                c, al = keep_cloth(c, al, np.asarray(part).astype(np.float32))
            al = drop_scraps(al)
            if (who, name) in SHIFT:
                c, al = shift(c, al, SHIFT[who, name])
            if who == CO and name[0] in 'ab':
                day = load(f'{ART}/{who}/portrait_{name[2:] or "normal"}.webp')
                day[600:, :, 3] = 0
                c = coco(c, al, day)
            elif (who, name[0]) not in NEW:
                c = tone(c, al, load(f'{ART}/{who}/portrait_night_{name[0]}.webp'))
            os.makedirs(f'{dst}/{who}', exist_ok=True)
            Image.fromarray(np.dstack([c, al * 255]).round().astype(np.uint8), 'RGBA').save(f'{dst}/{who}/portrait_night_{name}.webp', quality=90, method=6)


if __name__ == '__main__':
    main(*sys.argv[1:4])
