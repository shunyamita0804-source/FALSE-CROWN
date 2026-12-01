#!/usr/bin/env python3
"""ゲームホールの会議室 A・B・C の扉の「開いた絵」（建物担当 個人用の依頼、2026-12-01 納品 FALSE_CROWN_Meeting_Doors_Open）を部品にする。
使い方: python3 -I scripts/import-hall-meeting-doors.py <A_open.png と BC_open.png のあるフォルダ>
- 依頼では、今の背景（maps/1f/game_hall）の切り出し A=(0,250)-(300,700)、BC=(3696,250)-(4096,850) を 1024×1536 に拡大して渡し、扉の所だけ描き替えてもらった
- 納品を元の大きさに縮め、元の切り出しと比べて変わった所（扉の枠の中）だけを開いた絵にする。閉じた絵は同じ形で背景から切り出す
- 部品は props/hall/door_meeting_{a,b,c}_{open,closed}.png。位置は furniture.json に書く値として出力する
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CROPS = {'A': ((0, 250, 300, 700), {'a': (0, 300, 92, 600)}),
         'BC': ((3696, 250, 4096, 850), {'b': (4010, 280, 4096, 555), 'c': (4040, 540, 4096, 815)})}


def main():
    d = sys.argv[1]
    bg = Image.open(os.path.join(ROOT, 'public/assets/maps/1f/game_hall.png')).convert('RGB')
    out = os.path.join(ROOT, 'public/assets/props/hall')
    placed = {}
    for name, (box, doors) in CROPS.items():
        src = bg.crop(box)
        ed = Image.open(os.path.join(d, f'{name}_open.png')).convert('RGB')
        if ed.size != (1024, 1536):
            sys.exit(f'{name}_open.png が 1024×1536 ではありません')
        ed = ed.resize(src.size, Image.LANCZOS)
        diff = np.abs(np.asarray(ed).astype(int) - np.asarray(src).astype(int)).max(2)
        for k, (x0, y0, x1, y1) in doors.items():
            lx0, ly0, lx1, ly1 = x0 - box[0] - 8, y0 - box[1] - 8, x1 - box[0] + 8, y1 - box[1] + 8
            lx0, ly0 = max(lx0, 0), max(ly0, 0)
            lx1, ly1 = min(lx1, src.width), min(ly1, src.height)
            m = np.zeros(diff.shape, bool)
            m[ly0:ly1, lx0:lx1] = diff[ly0:ly1, lx0:lx1] > 22
            mi = Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(3))
            # 中の穴を埋める（行ごとに左右の端の間）
            a = np.asarray(mi) > 0
            f = a.copy()
            for y in range(a.shape[0]):
                xs = np.where(a[y])[0]
                if len(xs):
                    f[y, xs.min():xs.max() + 1] = True
            alpha = Image.fromarray((f * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.2))
            ys, xs = np.where(f)
            bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
            for state, im in [('open', ed), ('closed', src)]:
                p = im.convert('RGBA'); p.putalpha(alpha)
                p.crop((bx0, by0, bx1, by1)).save(os.path.join(out, f'door_meeting_{k}_{state}.png'), optimize=True)
            placed[k] = (int(box[0] + bx0), int(box[1] + by0), int(bx1 - bx0), int(by1 - by0))
            print(k, placed[k])
    # 壁の一部なので人より奥（床の少し上）。B の下の端は C の上の枠に重なるので B を C より手前に
    depth = {'a': 2, 'b': 2.1, 'c': 2}
    path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    furn = json.load(open(path, encoding='utf-8'))
    r = furn['rooms']['main_arena']
    r['props'] = [q for q in r['props'] if not q['id'].startswith('door_meeting_')]
    for k, (x, y, w, h) in placed.items():
        P = f'props/hall/door_meeting_{k}'
        r['props'].append({'id': f'door_meeting_{k}', 'x': x, 'y': y, 'w': w, 'h': h, 'img': P + '_closed', 'depth': depth[k],
                           'door': {'open': P + '_open', 'closed': P + '_closed', 'initial': 'closed', 'closedPoly': [], 'pass': f'to_meeting_{k}'}})
    open(path, 'w', encoding='utf-8').write(json.dumps(furn, ensure_ascii=False, indent=1) + '\n')


if __name__ == '__main__':
    main()
