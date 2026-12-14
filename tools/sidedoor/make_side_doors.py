#!/usr/bin/env python3
"""
横の壁の扉を「扉の厚みの板（閉）／部屋の側へ斜めに開いた板（開）」の絵にする（2026-12-13 本人ルール、全棟共通）。
python3 tools/sidedoor/make_side_doors.py   （リポジトリの一番上で。もう一度走らせても同じ結果）

- 扉の面は、同じ部屋の正面向きの扉の絵から板の部分を切り出して貼る（新しい絵は頼まない）。
- 出力：public/assets/props/sidedoor/<id>_{closed,open}.webp（閉と開は同じ大きさ・同じ位置）。
  ラスト・サバイバルの共用部屋だけは public/assets/ui/ls/field/common/door_{wc_lside,bed_rside}_{closed,open}.webp（2 倍の画素）。
- 置く位置（x, y, w, h）は furniture.json に書き込み、画面にも出す。共用部屋（lshall.ts）の数字は手で合わせる。
- リビングの左の壁の背景に描かれていた扉の穴は、右の壁（左の壁を反転して作った薄い壁）を反転して埋め、左右の壁の線をまっすぐにする（本人「壁を自然にまっすぐに」）。
"""
import json
import sys
from pathlib import Path
from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from sidedoor import render, bounds  # noqa: E402

A = ROOT / 'public/assets'
OPEN_DEG = 30  # 開いた角（0＝壁ぞい、90＝正面向き）。本人のスケッチ「左下へ斜めに」。歩いて通る人に重ならない角度


def save(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, 'WEBP', lossless=True, quality=100, method=6, exact=True)


def leaf(path, box, flip=False):
    """正面向きの扉の絵から扉の板を切り出す。返す絵は「右の端が蝶番」の向き。"""
    im = Image.open(A / path).convert('RGBA').crop(box)
    return im.transpose(Image.FLIP_LEFT_RIGHT) if flip else im


# 部屋ごとの扉。hinge＝蝶番の床の点（開口部の奥の端・壁の内側の線）。W・H・Lf・t は画面の画素（部屋の原寸）
DOORS = [
    # 12-14 本人「キッチンの隣にトイレ、部屋の右に寝室。リビングからトイレやシャワーへ行く扉と同じ形に」：
    # トイレは左の壁のキッチンの下（開口部 y 752〜852。扉の上の端がキッチンの台の下の端 552 より下）、寝室は右の壁（前のトイレの所）。論理 1280×896、絵は 2 倍
    dict(id='ls_wc_left', out='ui/ls/field/common/door_wc_lside', scale=2,
         face=('ui/ls/field/common/door_food_closed.webp', (36, 26, 250, 384), True),
         side='left', hinge=(14, 752), W=100, Lf=100, H=196, t=14),
    dict(id='ls_bed_right', out='ui/ls/field/common/door_bed_rside', scale=2,
         face=('ui/ls/field/common/door_supply_closed.webp', (36, 26, 250, 384), False),
         side='right', hinge=(1266, 432), W=100, Lf=100, H=196, t=14),
    # 生活棟 3F リビング（3584×1152）。壁の線は patch_living でまっすぐにした x＝3518（左は 66）。扉の面はゲームホールへの両開きの左の板
    dict(id='living_toilet', out='props/sidedoor/living_toilet', scale=1,
         face=('props/living/door_game_hall_closed.webp', (10, 4, 150, 252), True),
         side='right', hinge=(3518, 436), W=104, Lf=104, H=210, t=12),
    dict(id='living_shower', out='props/sidedoor/living_shower', scale=1,
         face=('props/living/door_game_hall_closed.webp', (10, 4, 150, 252), True),
         side='right', hinge=(3518, 756), W=104, Lf=104, H=210, t=12),
    # 左の壁（生活棟 廊下へ）
    dict(id='living_corridor', out='props/sidedoor/living_corridor', scale=1,
         face=('props/living/door_game_hall_closed.webp', (10, 4, 150, 252), True),
         side='left', hinge=(66, 540), W=104, Lf=104, H=210, t=12),
    # 1F ゲームホールの右の壁（2240×1152）。会議室 B・C。壁の線は x≈2200＋0.068×(y−285)。扉の面は会議室 A の両開きの左の板
    dict(id='hall_meeting_b', out='props/sidedoor/hall_meeting_b', scale=1,
         face=('props/hall/door_meeting_a_top_closed.webp', (6, 4, 128, 210), True),
         side='right', hinge=(2206, 378), W=108, Lf=108, H=205, t=12),
    dict(id='hall_meeting_c', out='props/sidedoor/hall_meeting_c', scale=1,
         face=('props/hall/door_meeting_a_top_closed.webp', (6, 4, 128, 210), True),
         side='right', hinge=(2224, 634), W=108, Lf=108, H=205, t=12),
]


def hall_edge(y):
    return 2200 + 0.068 * (y - 285)


def patch_hall_right():
    """ゲームホールの右の壁に描かれていた会議室 B・C の扉（正面を向いた大きな板）を消す。
    床は 2 マス（128px）左の床を写し、壁の線より右は扉のすぐ上の壁の帯を、その高さの幅に縮めて並べる。"""
    p = A / 'maps/1f/game_hall.webp'
    g = np.array(Image.open(p).convert('RGB')).astype(float)
    if float(g[400:500, 2150:2190].mean()) > 95:   # 扉が消えていれば床の明るさ（もう済んでいる）
        print('hall right wall: already patched')
        return
    W = g.shape[1]
    y0, y1, fy = 282, 812, 10
    fyb = 40  # 下の継ぎ目は床の明るさが違うので長くぼかす
    yref = 278
    ref = g[yref, int(round(hall_edge(yref))):W].copy()
    out = g.copy()
    for y in range(y0 - fy, y1 + fyb):
        ay = 1.0 if y0 <= y <= y1 else max(0.0, 1 - ((y0 - y) / fy if y < y0 else (y - y1) / fyb))
        xe = hall_edge(y)
        row = out[y].copy()
        for x in range(2100, W):
            if x < xe - 1:
                src = g[y, x - 128]
                a = ay * min(1.0, (x - 2100) / 20)
            else:
                bw = max(1.0, W - xe)
                u = (x - xe) / bw
                src = ref[min(len(ref) - 1, int(u * len(ref)))]
                a = ay
            row[x] = row[x] * (1 - a) + src * a
        out[y] = row
    save(Image.fromarray(out.round().astype('uint8')), p)


LIVING_WALL_X = 3518  # リビングの右の壁の内側の線（まっすぐにした後）。左の壁は 3584−3518＝66


def _living_edge(y):
    """リビングの右の壁の内側の線（元の絵は遠近で少し斜め）"""
    return 3519 + 0.06 * (y - 400)


def _straighten(arr, y_img0, side, A, T, ystart=390):
    """壁の内側の線を x＝T のまっすぐな線にする。床は A〜線のあいだで、壁の帯は線〜絵の端のあいだで横に伸び縮みさせる（行ごと）。"""
    out = arr.copy()
    Wd = arr.shape[1]
    grid = np.arange(Wd)
    for r in range(arr.shape[0]):
        y = r + y_img0
        if y < ystart:
            continue
        k = min(1.0, (y - ystart) / 20)
        e = _living_edge(y) if side == 'right' else Wd - _living_edge(y)
        t = e + (T - e) * k
        if side == 'right':
            xs = np.arange(A, Wd).astype(float)
            src = np.where(xs <= t, A + (xs - A) * (e - A) / (t - A), e + (xs - t) * (Wd - 1 - e) / (Wd - 1 - t))
            for c in range(arr.shape[2]):
                out[r, A:Wd, c] = np.interp(src, grid, arr[r, :, c])
        else:
            xs = np.arange(0, A).astype(float)
            src = np.where(xs >= t, A - (A - xs) * (A - e) / (A - t), xs * e / max(t, 1e-6))
            for c in range(arr.shape[2]):
                out[r, 0:A, c] = np.interp(src, grid, arr[r, :, c])
    return out


def patch_living():
    """リビングの左右の壁（2026-12-13 本人「壁が少し斜め、できれば壁を自然にまっすぐに」）。
    ①左の壁に描かれていた扉の穴と下の細い帯を、右の壁（左の壁を反転して作った薄い壁）の反転で埋める
    ②左右とも壁の内側の線をまっすぐに（背景と手前の壁の前景の両方）。"""
    p = A / 'maps/3f/living.webp'
    pf = A / 'props/living/front_wall_foreground.webp'
    l = np.array(Image.open(p).convert('RGB')).astype(float)
    W = l.shape[1]
    row = l[900, 3400:W].sum(1)
    dark = [i for i in range(len(row)) if row[i] < row[:40].mean() * 0.55]
    if dark and 3400 + dark[0] < LIVING_WALL_X + 6:
        print('living walls: already straight')
        return
    R = l[:, W - 120:W][:, ::-1]
    y0, y1, xw, fy, fx = 440, 1000, 84, 24, 14
    out = l.copy()
    for y in range(y0 - fy, min(l.shape[0], y1 + fy)):
        ay = 1.0 if y0 <= y <= y1 else max(0.0, 1 - ((y0 - y) if y < y0 else (y - y1)) / fy)
        ax = np.clip((xw - np.arange(xw)) / fx, 0, 1)
        a = (ay * ax)[:, None]
        out[y, :xw] = out[y, :xw] * (1 - a) + R[y, :xw] * a
    out = _straighten(out, 0, 'right', 3150, LIVING_WALL_X)
    out = _straighten(out, 0, 'left', 434, W - LIVING_WALL_X)
    save(Image.fromarray(out.round().astype('uint8')), p)
    f = np.array(Image.open(pf).convert('RGBA')).astype(float)
    f = _straighten(f, 943, 'right', 3150, LIVING_WALL_X)
    f = _straighten(f, 943, 'left', 434, W - LIVING_WALL_X)
    save(Image.fromarray(f.round().astype('uint8'), 'RGBA'), pf)


# furniture.json の扉（部屋, 部品の id）。位置・大きさ・絵・並びの深さ（開口部の手前の y）をここから書く
FURN = {
    'living_toilet': ('dining', 'door_toilet'),
    'living_shower': ('dining', 'door_shower'),
    'living_corridor': ('dining', 'door_private_corridor'),
    'hall_meeting_b': ('main_arena', 'door_meeting_b'),
    'hall_meeting_c': ('main_arena', 'door_meeting_c'),
}


def write_furniture(placed):
    p = ROOT / 'src/data/furniture.json'
    d = json.loads(p.read_text())
    for k, (room, pid) in FURN.items():
        g = placed[k]
        for pr in d['rooms'][room]['props']:
            if pr.get('id') == pid:
                pr.update(x=g['x'], y=g['y'], w=g['w'], h=g['h'], img=f'props/sidedoor/{k}_closed', depth=g['front'])
                pr['door']['open'] = f'props/sidedoor/{k}_open'
                pr['door']['closed'] = f'props/sidedoor/{k}_closed'
    p.write_text(json.dumps(d, indent=1, ensure_ascii=False))


def main():
    placed = {}
    for d in DOORS:
        face = leaf(*d['face'])
        geo = dict(side=d['side'], W=d['W'], Lf=d['Lf'], H=d['H'], t=d['t'], hinge=d['hinge'])
        box = bounds(thetas=[0, OPEN_DEG], **geo)
        for state, theta in (('closed', 0), ('open', OPEN_DEG)):
            im = render(face, theta=theta, box=box, gap=theta > 0, out_scale=d['scale'], **geo)
            save(im, A / f"{d['out']}_{state}.webp")
        x0, y0, x1, y1 = box
        placed[d['id']] = dict(x=x0, y=y0, w=x1 - x0, h=y1 - y0, front=d['hinge'][1] + d['Lf'])
    write_furniture(placed)
    if '--no-bg' not in sys.argv:
        patch_living()
        patch_hall_right()
    print(json.dumps(placed, indent=1))


if __name__ == '__main__':
    main()
