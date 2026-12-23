#!/usr/bin/env python3
"""人物のアップ絵の直し（2026-12-23）。元の絵は git の BASE から取り出すので、何度走らせても同じ。要：opencv-python-headless
使い方: python3 scripts/fix-eyes-1223.py [watt] [julius] [hero_pale]

watt   … ワットのデレ顔（portrait_sp_dere）は白目ばかりで黒目が上に隠れていた。照れ顔（portrait_blush）の目を移す（本人 2026-12-23 OK）。
julius … ユリウスの青ざめ顔（portrait_pale）のおでこの青が濃すぎた。青を薄め、普段の顔の色を混ぜる（青ざめはおでこだけ軽く）。
hero_pale … 主人公の青ざめ顔 23 枚は顔と首の全部が灰色だった（本人の決まり 2026-12-10「おでこあたりだけ軽く青く」。NPC は直っていた）。
         肌をふだんの顔の色へ戻し、おでこだけを軽く青くする。
"""
import io, os, subprocess, sys
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CHARS = 'public/assets/characters/'
BASE = '2a6981fc'


def load(rel):
    data = subprocess.run(['git', '-C', ROOT, 'show', f'{BASE}:{CHARS}{rel}.webp'], check=True, capture_output=True).stdout
    return np.asarray(Image.open(io.BytesIO(data)).convert('RGBA')).copy()


def save(a, rel):
    Image.fromarray(a).save(os.path.join(ROOT, CHARS, rel + '.webp'), 'WEBP', lossless=True, method=6)
    print(rel)


def watt():
    dere, blush = load('npc_24_watt/portrait_sp_dere'), load('npc_24_watt/portrait_blush')
    h, w = dere.shape[:2]
    out = dere[..., :3].copy()
    # 目ごとに、照れ顔の目の外の端・内の端をデレ顔の目の端へ合わせる（大きさはそのまま、少しだけ回す）。型はめがねの縁と髪の房をよける
    for src, dst, deg, shape in [
        ((415, 304), (419, 306), 3, [(371, 309), (374, 292), (396, 279), (430, 272), (455, 277), (464, 290), (467, 303), (464, 314), (452, 318), (430, 319), (400, 323), (384, 328), (373, 322)]),
        ((550, 300), (566, 296), 2, [(533, 300), (535, 288), (545, 279), (565, 273), (584, 273), (590, 283), (599, 290), (600, 304), (575, 307), (556, 310), (540, 316), (534, 311)]),
    ]:
        m = cv2.getRotationMatrix2D(src, deg, 1)
        m[:, 2] += np.array(dst) - np.array(src)
        warped = cv2.warpAffine(blush[..., :3], m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        mask = np.zeros((h, w), np.uint8)
        cv2.fillPoly(mask, [np.array(shape, np.int32)], 255)
        # 縁の肌の色の差（中央値）だけ色を合わせ、縁を少しぼかして重ねる
        rim = (cv2.dilate(mask, None, iterations=2) > 0) & (cv2.erode(mask, None, iterations=3) == 0)
        diff = np.median(out[rim].astype(np.float32) - warped[rim].astype(np.float32), axis=0)
        t = (cv2.GaussianBlur(cv2.erode(mask, None, iterations=2), (0, 0), 1.6).astype(np.float32) / 255)[..., None]
        out = np.clip(out * (1 - t) + (warped + diff) * t, 0, 255).round().astype(np.uint8)
    dere[..., :3] = out
    save(dere, 'npc_24_watt/portrait_sp_dere')


def julius():
    a = load('npc_02_julius/portrait_pale')
    h, w = a.shape[:2]
    rgb = a[..., :3].astype(np.float32)
    skin, blue = np.array([232, 190, 180], np.float32), np.array([158, 158, 197], np.float32)
    d = blue - skin
    t = ((rgb - skin) @ d) / (d @ d)
    off = np.abs(rgb - (skin + t[..., None] * d)).max(-1)
    # おでこの中の、肌〜青の色の所だけ。髪とまゆは色の線から外れるので変わらない
    area = Image.new('L', (w, h), 0)
    ImageDraw.Draw(area).polygon([(455, 240), (585, 240), (585, 356), (500, 356), (490, 372), (455, 340)], fill=255)
    ImageDraw.Draw(area).polygon([(350, 336), (372, 312), (408, 262), (418, 262), (440, 350), (380, 336)], fill=255)
    k = np.asarray(area.filter(ImageFilter.GaussianBlur(3))).astype(np.float32) / 255
    # 影・髪の際の青（赤より青が強い所）も同じだけ薄める
    near = np.maximum(np.exp(-(off / 16) ** 2), np.clip((rgb[..., 2] - rgb[..., 0] + 6) / 12, 0, 1))
    # 髪の線に近い暗い所は控えめに（橙色の線が出ないように）
    amount = .58 * np.clip(t, 0, 1.1) * near * k * np.clip((rgb.mean(-1) - 95) / 65, 0, 1)
    a[..., :3] = np.clip(rgb - amount[..., None] * d, 0, 255).round().astype(np.uint8)
    save(a, 'npc_02_julius/portrait_pale')


# 主人公の青ざめ顔の目の高さ（768×1024 の絵の中の y）。フリーター男女とアイドル男は初めから決まりどおりなので触らない
HERO_EYE = {
    'hero_f': 339, 'hero_f_actor': 328, 'hero_f_artist': 311, 'hero_f_elite': 339, 'hero_f_exec': 370, 'hero_f_host': 325, 'hero_f_neet': 334,
    'hero_f_neet2': 339, 'hero_f_oilheir': 241, 'hero_f_student': 339, 'hero_f_stylist': 317, 'hero_f_stylist2': 306,
    'hero_m': 345, 'hero_m_actor': 328, 'hero_m_elite': 328, 'hero_m_exec': 350, 'hero_m_host': 311, 'hero_m_neet': 303, 'hero_m_neet2': 325,
    'hero_m_oilheir': 261, 'hero_m_student': 353, 'hero_m_stylist': 317, 'hero_m_stylist2': 297,
}

# ほおと線で切れていて自動では拾えない首・おでこ（肌に数える点）と、肌と色が近くて拾ってしまう髪の房（よける形）
HERO_SEED = {'hero_f_exec': [(503, 640), (470, 700)], 'hero_f_oilheir': [(410, 520), (440, 590)], 'hero_m_neet': [(470, 230)]}
HERO_HAIR = {'hero_f_host': [(345, 94), (391, 138), (429, 194), (449, 265), (451, 293), (513, 293), (513, 94)]}


def hero_pale():
    lum = lambda v: v @ np.array([.3, .59, .11], np.float32)
    for name, eye in HERO_EYE.items():
        a, n = load(f'{name}/portrait_pale'), load(f'{name}/portrait_normal')
        rgb, ref = a[..., :3].astype(np.float32), n[..., :3].astype(np.float32)
        h, w = rgb.shape[:2]
        # ふだんの顔の肌：目の下〜あごの、いちばん多い明るい肌色
        box = np.zeros((h, w), bool)
        box[eye + 25:eye + 190, 260:600] = True
        warm = box & (n[..., 3] > 250) & (ref[..., 0] > 195) & (ref[..., 0] - ref[..., 2] > 22) & (ref[..., 0] - ref[..., 2] < 95)
        skin_n = np.median(ref[warm], axis=0)
        warm &= np.abs(ref - skin_n).max(-1) < 14
        skin_p = np.median(rgb[cv2.erode(warm.astype(np.uint8), None, iterations=2) > 0], axis=0)
        # 青ざめ顔の肌：その色と色合いが同じで、ほおからつながっている所（白目・歯・髪は線で切れているので入らない）
        tone = lambda v: np.stack([np.log((v[..., 0] + 8) / (v[..., 1] + 8)), np.log((v[..., 2] + 8) / (v[..., 1] + 8))], -1)
        dist = np.abs(tone(rgb) - tone(skin_p)).max(-1)
        level = lum(rgb) / lum(skin_p)
        like = ((dist < .11) & (level > .5) & (level < 1.3) & (a[..., 3] > 128)).astype(np.uint8)
        _, lab, stat, _ = cv2.connectedComponentsWithStats(like, connectivity=4)
        hit = np.bincount(lab[warm], minlength=len(stat))
        hit[0] = 0
        near = cv2.dilate(warm.astype(np.uint8), None, iterations=60)
        keep = [i for i in range(1, len(stat)) if hit[i] > 150 or (stat[i, cv2.CC_STAT_AREA] > 260 and near[lab == i].mean() > .6 and np.median(level[lab == i]) < 1.04)]
        keep += [lab[y, x] for x, y in HERO_SEED.get(name, []) if lab[y, x]]
        mask = np.isin(lab, keep).astype(np.uint8)
        # 服：ふだんの顔の絵で肌の色でない所（白いえり・ドレスの袖）は外す
        flat = cv2.blur(ref, (7, 7))
        cloth = (flat[..., 0] - flat[..., 2]) / (flat[..., 0] + 1) < .55 * (skin_n[0] - skin_n[2]) / skin_n[0]
        cloth = cv2.dilate(cv2.morphologyEx(cloth.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((13, 13), np.uint8)), np.ones((5, 5), np.uint8))
        cloth[:eye + 170] = 0
        mask[cloth > 0] = 0
        if name in HERO_HAIR:
            cv2.fillPoly(mask, [np.array(HERO_HAIR[name], np.int32)], 0)
        soft = cv2.GaussianBlur(cv2.dilate(mask, None).astype(np.float32), (0, 0), 1.1)[..., None]
        out = rgb * (1 + soft * (skin_n / skin_p - 1))
        # おでこだけ：髪の生え際へ向かって軽く青く
        t = np.clip((eye - 30 - np.arange(h, dtype=np.float32)) / 95, 0, 1)
        t = (t * t * (3 - 2 * t))[:, None, None] * .62 * soft
        blue = np.array([150, 170, 214], np.float32) * (lum(out) / lum(skin_n))[..., None]
        out = out * (1 - t) + blue * t
        a[..., :3] = np.clip(out, 0, 255).round().astype(np.uint8)
        save(a, f'{name}/portrait_pale')


if __name__ == '__main__':
    for n in sys.argv[1:] or ['watt', 'julius', 'hero_pale']:
        globals()[n]()
