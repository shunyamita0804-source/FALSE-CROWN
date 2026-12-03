#!/usr/bin/env python3
"""家具の絵から、各マスに立つ人の足が家具に当たるかを表にする（絵は読むだけで、書きかえない）。
使い方: python3 -I scripts/furniture-mask.py
- src/data/furniture.json の配置どおりに家具の絵を並べ、不透明な所から「床に接している範囲」を作る
- 1 マス 64 ピクセル。値は 0〜100 で、50 以上のマスは歩けない（world/furnitureGrid.ts の COVER_MASK）。0 のマスは書かない
- 接地範囲の決め方（2026-11-30 本人の指示「当たり判定は物の絵ちょうどかギリギリに」）
  * 納品の接地範囲（colliders）がある家具は、ここでは数えない（furnitureGrid.ts が colliders を足に当てて決める）
  * ほかの家具の上に載る小物（花びん・時計・本など）は数えない
  * 家具（寝台・机・長椅子・棚・台など）：絵の各列の下から、その列の高さの 60% を床に接する範囲とする
    （斜め上から見た絵なので、上の方は高さで、床ではない）。人の足の範囲（横 18〜46、縦 48〜58）を 25% おおうと 50 になる（furnitureGrid.ts の COVER_FEET と同じ）
  * 壁・柱・格子・枠など（STRUCTURE）：絵の全体を、広めの足元（横 14〜50、縦 36〜62）で数える（前と同じ。すき間を作らない）
- 監獄の部屋（tileWalk を持つ。scripts/import-prison.py・import-prison-rooms.py が決める）は書かない
- 房の扉（開閉する物）は入れない。扉は world/furnitureGrid.ts が開閉に合わせてふさぐ
家具の絵や配置（furniture.json）が変わったら、これを動かし直す。
"""
import json, os, re
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
T = 64
FEET = (18, 48, 46, 58)
FOOT_WIDE = (14, 36, 50, 62)
ALPHA = 160  # これより薄い所（影）は家具に数えない
BASE = 0.6  # 列の高さのうち、床に接する範囲とする割合
MIN_BASE = 16  # 床に接する範囲の最小の高さ（ピクセル）
STRUCTURE = re.compile(r'wall|plinth|fixed|post|header|corner|exterior|frame|arena_(back|west|east|front)|exit_hall|exit_match|sign_')
SKIP = re.compile(r'lamp|nameplate|art$|sign|rug')  # 敷物は床（上を歩ける）


def silhouette(p):
    a = Image.open(os.path.join(ROOT, 'public', 'assets', p['img'] + '.png')).convert('RGBA').getchannel('A')
    if a.size != (p['w'], p['h']):
        a = a.resize((p['w'], p['h']))  # 計算の中だけの拡縮
    return a.point(lambda v: 255 if v >= ALPHA else 0)


def base_of(solid):
    """各列の下から、その列の高さの BASE 割合だけを残す"""
    w, h = solid.size
    px = solid.load()
    out = Image.new('L', (w, h), 0)
    po = out.load()
    for x in range(w):
        ys = [y for y in range(h) if px[x, y]]
        if not ys:
            continue
        top, bot = ys[0], ys[-1]
        band = max(MIN_BASE, round((bot - top + 1) * BASE))
        for y in range(max(top, bot - band + 1), bot + 1):
            if px[x, y]:
                po[x, y] = 255
    return out


def on_top(p, props):
    """ほかの家具の上に載る小物か（横幅の 8 割以上がもっと大きい家具の絵の横の範囲に入り、絵の下の端がその家具の絵の中にある）"""
    sb = silhouette(p).getbbox()
    if not sb:
        return True
    x0, x1, bottom = p['x'] + sb[0], p['x'] + sb[2], p['y'] + sb[3]
    for q in props:
        if q is p or q['w'] * q['h'] <= p['w'] * p['h']:
            continue
        ix = max(0, min(x1, q['x'] + q['w']) - max(x0, q['x']))
        if ix >= 0.8 * (x1 - x0) and q['y'] < bottom < q['y'] + q['h'] - 8:
            return True
    return False


def pct(mask, tx, ty, box):
    b = (tx * T + box[0], ty * T + box[1], tx * T + box[2], ty * T + box[3])
    n = (b[2] - b[0]) * (b[3] - b[1])
    return 100 * mask.crop(b).histogram()[255] / n


def main():
    furn = json.load(open(os.path.join(ROOT, 'src', 'data', 'furniture.json'), encoding='utf-8'))['rooms']
    out = {}
    for rid, f in sorted(furn.items()):
        cids = [c['id'] for c in f['colliders']]
        has_col = lambda pid: any(c == pid or c.startswith(pid + '_') for c in cids)
        props = [p for p in f['props'] if not p.get('door')]
        # 監獄の部屋（tileWalk を持つ）は、取り込みの道具が納品の当たり判定から歩けるマスを決めている
        if not props or f.get('tileWalk'):
            continue
        bg = Image.open(os.path.join(ROOT, 'public', 'assets', f['bg'] + '.png'))
        W, H = bg.size
        wall = Image.new('L', (W, H), 0)
        base = Image.new('L', (W, H), 0)
        for p in props:
            if has_col(p['id']) or SKIP.search(p['id']):
                continue
            s = silhouette(p)
            if STRUCTURE.search(p['id']):
                wall.paste(255, (int(p['x']), int(p['y'])), s)
                if p.get('fg'):
                    wall.paste(255, (int(p['x']), int(p['y'])), silhouette({**p, 'img': p['fg']['img']}))
            elif not on_top(p, props):
                base.paste(255, (int(p['x']), int(p['y'])), base_of(s))
        tiles = {}
        for ty in range(H // T):
            for tx in range(W // T):
                v = max(pct(wall, tx, ty, FOOT_WIDE), min(100, pct(base, tx, ty, FEET) * 2))
                if round(v) > 0:
                    tiles[f'{tx},{ty}'] = round(v)
        out[rid] = tiles
    data = {'note': '家具の絵の接地範囲が、各マスの足をおおう度合い（50 以上で歩けない）。scripts/furniture-mask.py が作る。手で直さない。', 'rooms': out}
    path = os.path.join(ROOT, 'src', 'data', 'furniture_mask.json')
    with open(path, 'w', encoding='utf-8') as fp:
        fp.write('{\n "note": ' + json.dumps(data['note'], ensure_ascii=False) + ',\n "rooms": {\n')
        fp.write(',\n'.join(f'  {json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in out.items()))
        fp.write('\n }\n}\n')
    print({k: len(v) for k, v in out.items()})


if __name__ == '__main__':
    main()
