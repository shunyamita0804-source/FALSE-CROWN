#!/usr/bin/env python3
"""
個室の私物（建物②の納品 FALSE_CROWN_private_room_belongings_*）を取り込む。
  python3 -I scripts/import-belongings.py <納品フォルダ> [<納品フォルダ> ...]
- 絵は public/assets/props/belongings/<owner>/ へそのまま写す（加工しない。物の大きさに切った透過 PNG）
- 置き方は src/data/belongings.json（owner → props・colliders）。既にある owner の物は、同じ id なら置き換え、無ければ足す
- position は絵の左上、sort_y は描き順（足元の y）。床の物の collider は足元の小さな多角形
owner は hero_m・hero_f（主人公の男女）と npc_02_kanzaki〜npc_12_kuze。ゲームは個室 bedroom_<持ち主> ごとに出し分ける（world/furniture.ts）。
"""
import json, os, shutil, sys
from PIL import Image

def make_shadow(im, w):
    from PIL import ImageFilter
    a = im.getchannel('A').point(lambda v: 255 if v > 40 else 0)
    bw = int(w * 1.1)
    bh = max(8, int(w * 0.22))
    base = a.resize((bw, bh))
    pad = 10
    m = Image.new('L', (bw + pad * 2, bh + pad * 2), 0)
    m.paste(base, (pad, pad))
    m = m.filter(ImageFilter.GaussianBlur(5)).point(lambda v: int(v * 0.45))
    out = Image.new('RGBA', m.size, (20, 12, 6, 0))
    out.putalpha(m)
    return out

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_IMG = os.path.join(ROOT, 'public/assets/props/belongings')
OUT_JSON = os.path.join(ROOT, 'src/data/belongings.json')

# 納品の絵は人物（0.65 倍）と比べて大きすぎた（v1 のスーツケースは人の胸〜頭の高さ。2026-12-01 検収）。
# 担当が描き直すまで、表示だけ SCALE 倍に縮めて、衣装棚の前の床（足元の中心 FOOT）に置く。絵は加工しない
SCALE = {'baggage': 0.6}
FOOT = {'baggage': (1080, 270)}
# 小物を外した机の、後ろの絵と前の絵の境目（今の bedroom_desk_rear は y 3〜27、_foreground は y 28〜）
DESK_SPLIT = 28
# 家具の上に載せる物の描き順：家具の絵（前の絵があればそれ）の上。長椅子の上の服は、座った人より奥（長椅子の後ろの絵のすぐ上）
FURN = {p['id']: p for p in json.load(open(os.path.join(ROOT, 'src/data/furniture.json'), encoding='utf-8'))['rooms']['living_bedroom']['props']}
def on_furniture(pid):
    if pid.startswith('desk_'):
        return FURN['bedroom_desk']['fg']['depth'] + 1
    if pid.startswith('bench_'):
        return FURN['bedroom_bench']['depth'] + 1
    if pid.startswith('bed_'):
        return FURN['bedroom_bed']['fg']['depth'] + 1
    if pid.startswith('window_'):
        return FURN['bedroom_window_table']['depth'] + 1
    return None
table = json.load(open(OUT_JSON, encoding='utf-8')) if os.path.exists(OUT_JSON) else {'owners': {}}
for src in sys.argv[1:]:
    pl = json.load(open(os.path.join(src, 'placement.json'), encoding='utf-8'))
    assert pl.get('size') == [1280, 896], pl.get('size')
    v1 = pl.get('status') == 'partial_baggage_only'
    for o in pl['objects']:
        owner = o['owner']
        name = os.path.splitext(os.path.basename(o['image']))[0]
        im = Image.open(os.path.join(src, o['image']))
        assert im.mode == 'RGBA', (o['image'], im.mode)
        os.makedirs(os.path.join(OUT_IMG, owner), exist_ok=True)
        x, y = o['position']
        if o.get('kind') == 'furniture':
            # 家具の差し替え（小物を外した机 bedroom_desk_bare）。今の机と同じ画布・同じ位置で、後ろの絵と前の絵の境目（DESK_SPLIT）で 2 枚に分ける
            assert o['id'] == 'bedroom_desk_bare' and im.size == (198, 132), (o['id'], im.size)
            im.crop((0, 0, 198, DESK_SPLIT)).save(os.path.join(OUT_IMG, owner, name + '_rear_part.png'))
            for part, box in (('rear', (0, 0, 198, DESK_SPLIT)), ('foreground', (0, DESK_SPLIT, 198, 132))):
                out = Image.new('RGBA', im.size, (0, 0, 0, 0))
                out.paste(im.crop(box), box[:2])
                out.save(os.path.join(OUT_IMG, owner, f'{name}_{part}.png'))
            os.remove(os.path.join(OUT_IMG, owner, name + '_rear_part.png'))
            table.setdefault('replace', {})['bedroom_desk'] = {'img': f'props/belongings/{owner}/{name}_rear', 'fg': f'props/belongings/{owner}/{name}_foreground', 'when': 'desk_'}
            continue
        shutil.copyfile(os.path.join(src, o['image']), os.path.join(OUT_IMG, owner, name + '.png'))
        w, h = im.width, im.height
        kind = next((k for k in SCALE if o['id'].startswith(k)), None) if v1 else None
        collider = o.get('collider')
        ent = table['owners'].setdefault(owner, {'props': [], 'colliders': []})
        if kind:
            w, h = round(im.width * SCALE[kind]), round(im.height * SCALE[kind])
            fx, fy = FOOT[kind]
            x, y = fx - w // 2, fy - h
            # 足元の当たり判定：絵の下の縁から 14px、幅は絵の 8 割
            collider = [[fx - round(w * 0.4), fy - 14], [fx + round(w * 0.4), fy - 14], [fx + round(w * 0.4), fy], [fx - round(w * 0.4), fy]]
            # 仮の接地影（担当の _shadow.png が届くまで。絵の形を縦につぶしてぼかした物。届いた影は同じ id で置き換わる）
            sh = make_shadow(im, w)
            sh.save(os.path.join(OUT_IMG, owner, name + '_shadow_tmp.png'))
            sid = o['id'] + '_shadow'
            ent['props'] = [p for p in ent['props'] if p['id'] != sid] + [{'id': sid, 'x': fx - sh.width // 2, 'y': fy - sh.height // 2 - 2, 'w': sh.width, 'h': sh.height, 'depth': 10, 'img': f'props/belongings/{owner}/{name}_shadow_tmp'}]
            depth = fy
        elif o.get('kind') == 'shadow':
            depth = 10
        else:
            depth = on_furniture(o['id']) or o.get('sort_y', y + h)
        prop = {'id': o['id'], 'x': x, 'y': y, 'w': w, 'h': h, 'depth': depth, 'img': f'props/belongings/{owner}/{name}'}
        ent['props'] = [p for p in ent['props'] if p['id'] != o['id']] + [prop]
        ent['colliders'] = [c for c in ent['colliders'] if c['id'] != o['id']]
        if collider:
            ent['colliders'].append({'id': o['id'], 'poly': collider})
# 使われなくなった仮の影の絵を消す
used = {p['img'] for v in table['owners'].values() for p in v['props']}
for owner in os.listdir(OUT_IMG):
    for f in os.listdir(os.path.join(OUT_IMG, owner)):
        if f.endswith('_shadow_tmp.png') and f'props/belongings/{owner}/{f[:-4]}' not in used:
            os.remove(os.path.join(OUT_IMG, owner, f))
table['owners'] = dict(sorted(table['owners'].items()))
with open(OUT_JSON, 'w', encoding='utf-8') as f:
    json.dump(table, f, ensure_ascii=False, indent=1)
    f.write('\n')
print('owners', len(table['owners']), 'props', sum(len(v['props']) for v in table['owners'].values()))
