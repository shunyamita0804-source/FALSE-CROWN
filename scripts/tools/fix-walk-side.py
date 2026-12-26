"""横歩きのスキップ・カクカクを直す（2026-12-18 本人の実機「アレン・ユリア・リチャードの横歩きがスキップしているみたい、
前に出ている足が伸びきらず曲がったまま動く」「モニカはカクカク」）。

walk@2x（4 列 × 4 行、1 コマ 192×256、行は 下・上・左・右、列 0/2 が踏み出し・1/3 が足が交わるコマ）の
左右の行（2・3）だけを直す。絵は描き直さず、同じ人の絵の中のコマを入れ替える・横にずらすだけ。

1. スキップ：足が交わるコマ（1・3）で、浮いた足が「軸足より前」にあると、前の足がいつも曲がって浮いたまま進んで
   スキップに見える。浮いた足の重心が軸足より進む向きに LIFT_BAD px 以上前なら悪いコマ。
   - 同じ行のもう一方の交わるコマが良ければ、それを写す（例：リチャードの 1 → 3 のコマ）。
   - 両方悪ければ、その人の待機（stand@2x）の同じ向きの絵を、頭と胴を合わせて置く（足をそろえて立つコマ）。
2. カクカク：頭と胴の横の位置がコマごとに JITTER px 以上ずれる行は、4 コマの平均の位置にそろえる（モニカは ±10px）。

元の絵は resources/characters_original/walk_side_1218/ に取っておき、毎回そこから作り直す（重ねがけにならない）。
scripts/tools/align-sprite-heads.py（12-17、scale_1217 の元の絵から作り直す）を後で流すとこの直しが消えるので、
流したら必ずこの道具も流し直す。
12-26 に運びごと直した絵（docs/walk_cycle_1226_plan.json と、アレン＝fix-allen-walk.py）は対象から外す。
使い方: python3 -I scripts/tools/fix-walk-side.py [--apply] [--only 部分一致]
"""
import os, sys, shutil, json
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CH = os.path.join(ROOT, 'public/assets/characters')
ORIG = os.path.join(ROOT, 'resources/characters_original/walk_side_1218')
FW, FH = 192, 256
LIFT_BAD = 20   # 浮いた足が軸足より前（px、@2x）
LIFT_OK = 12
JITTER = 4      # 頭と胴の横のずれ（px、@2x）
STAND_COLOR_MAX = 5  # 待機を足の交わるコマに使ってよい頭の色の差（0〜255 の平均）
SIDE = {2: -1, 3: 1}  # 行 → 進む向き（左 -1・右 +1）


def lift_score(alpha, dirn):
    """足が交わるコマの「浮いた足が軸足より前に何 px あるか」（+ が前）。浮いた足が無ければ 0"""
    m = alpha > 60
    ys = np.where(m.any(1))[0]
    g = ys.max()
    low = np.full(FW, -999)
    band = m[g - 80:g + 1]
    for x in range(FW):
        w = np.where(band[:, x])[0]
        if len(w):
            low[x] = g - 80 + w.max()
    gc = np.where(low >= g - 4)[0]
    rc = np.where((low < g - 6) & (low > g - 70))[0]
    if not len(gc) or not len(rc):
        return 0
    lift = g - low[rc]
    return float(((rc * lift).sum() / lift.sum() - gc.mean()) * dirn)


def head_color_diff(a, b):
    """頭の帯（上 110px）の平均の色の差。待機と歩きで髪や服の色が違う絵（夜の部屋着の一部）は混ぜない"""
    ca = a[:110][a[:110, :, 3] > 128][:, :3].mean(0)
    cb = b[:110][b[:110, :, 3] > 128][:, :3].mean(0)
    return float(np.abs(ca.astype(float) - cb).mean())


def ground(alpha):
    return int(np.where((alpha > 60).any(1))[0].max())


def gray(f):
    f = f.astype(np.float32)
    return f[..., :3].mean(-1) * (f[..., 3] / 255)


def best_shift(ref, f, y0=20, y1=150, rng=20, vy=6, fix_dy=None):
    a = gray(ref)[y0:y1]
    g = gray(f)
    best = (1e18, 0, 0)
    for dy in ([fix_dy] if fix_dy is not None else range(-vy, vy + 1)):
        for dx in range(-rng, rng + 1):
            e = np.abs(a - np.roll(np.roll(g, dy, 0), dx, 1)[y0:y1]).mean()
            if e < best[0]:
                best = (e, dy, dx)
    return best[1], best[2]


def roll(f, dy, dx):
    out = np.zeros_like(f)
    h, w = f.shape[:2]
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = f[ys, xs]
    return out


def stand_frame(sheet_path, row):
    sp = os.path.join(os.path.dirname(sheet_path), 'stand@2x.webp')
    if not os.path.exists(sp):
        return None
    st = np.array(Image.open(sp).convert('RGBA'))
    if st.shape[1] < FW * 4:
        return None
    return st[0:FH, row * FW:(row + 1) * FW]


def fix_sheet(rel, apply):
    dst = os.path.join(CH, rel)
    src = os.path.join(ORIG, rel)
    base = src if os.path.exists(src) else dst
    im = np.array(Image.open(base).convert('RGBA'))
    if im.shape[:2] != (FH * 4, FW * 4):
        return None
    out = im.copy()
    notes = []
    for row, dirn in SIDE.items():
        fr = [out[row * FH:(row + 1) * FH, c * FW:(c + 1) * FW].copy() for c in range(4)]
        sc = {c: lift_score(fr[c][..., 3], dirn) for c in (1, 3)}
        bad = [c for c in (1, 3) if sc[c] >= LIFT_BAD]
        good = [c for c in (1, 3) if sc[c] < LIFT_OK]
        if bad and good:
            for c in bad:
                fr[c] = fr[good[0]].copy()
                notes.append(f'row{row} f{c}<-f{good[0]} (lift {sc[c]:+.0f})')
        elif bad:
            st = stand_frame(dst, row)
            cd = head_color_diff(fr[0], st) if st is not None else 999
            if st is not None and cd > STAND_COLOR_MAX:
                notes.append(f'row{row} bad lift {sc[1]:+.0f}/{sc[3]:+.0f}: stand の色が合わない（頭の色の差 {cd:.0f}）→ 直さず描き直し待ち')
            elif st is not None:
                for c in (1, 3):
                    # 足元は地面に置いたまま（縦は足の下端をそろえる）、横は頭と胴で合わせる
                    gy = ground(fr[c][..., 3]) - ground(st[..., 3])
                    dy, dx = best_shift(fr[c], st, fix_dy=gy)
                    fr[c] = roll(st, dy, dx)
                    notes.append(f'row{row} f{c}<-stand (lift {sc[c]:+.0f}, shift {dy:+d},{dx:+d})')
            else:
                notes.append(f'row{row} bad lift {sc} but no stand')
        # 横のずれ
        s = [0] + [best_shift(fr[0], fr[c])[1] for c in (1, 2, 3)]
        m = sum(s) / 4
        r = [round(v - m) for v in s]
        if max(abs(v) for v in r) >= JITTER:
            for c in range(4):
                fr[c] = roll(fr[c], 0, r[c])
            notes.append(f'row{row} align dx {r}')
        for c in range(4):
            out[row * FH:(row + 1) * FH, c * FW:(c + 1) * FW] = fr[c]
    changed = any('<-' in n or 'align' in n for n in notes)
    if apply and not changed and os.path.exists(src):
        shutil.copy2(src, dst)  # 前に直したが今は直さない絵は元に戻す
        os.remove(src)
    if changed and apply:
        if not os.path.exists(src):
            os.makedirs(os.path.dirname(src), exist_ok=True)
            shutil.copy2(dst, src)
        Image.fromarray(out).save(dst, 'WEBP', quality=92, method=6)
    return notes


def main():
    apply = '--apply' in sys.argv
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else ''
    report = {}
    done = json.load(open(os.path.join(ROOT, 'docs/walk_cycle_1226_plan.json'), encoding='utf-8'))
    for d, _, files in sorted(os.walk(CH)):
        if 'walk@2x.webp' in files:
            rel = os.path.relpath(os.path.join(d, 'walk@2x.webp'), CH)
            if only and only not in rel:
                continue
            if rel[:-len('@2x.webp')] in done or rel.startswith('npc_17_allen'):
                continue
            n = fix_sheet(rel, apply)
            if n:
                report[rel] = n
                print(rel, '\n  ' + '\n  '.join(n))
    print(f'{len(report)} sheets', 'written' if apply else '(dry run)')


if __name__ == '__main__':
    main()
