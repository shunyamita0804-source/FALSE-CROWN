#!/usr/bin/env python3
"""
個室の私物（建物②の納品 FALSE_CROWN_private_room_belongings_*）を取り込む。
  python3 -I scripts/import-belongings.py <納品フォルダ> [<納品フォルダ> ...]
- 絵は public/assets/props/belongings/<owner>/ へそのまま写す（加工しない。物の大きさに切った透過 PNG）
- 置き方は src/data/belongings.json（owner → props・colliders）。既にある owner の物は、同じ id なら置き換え、無ければ足す
- position は絵の左上、sort_y は描き順（足元の y）。床の物の collider は足元の小さな多角形
owner は hero_m・hero_f（主人公の男女）、hero_<性別>_<職業>（職業ごとの一式、12-15〜）と npc_02_kanzaki〜npc_20_marlene（12-15 v4 で追加5人）。ゲームは個室 bedroom_<持ち主> ごとに出し分ける（world/furniture.ts）。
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
FOOT = {'baggage': (356, 290)}  # 左の奥の植木の左下。クローゼットの前（1080, 270）では、クローゼットを調べにくかった（2026-12-30 本人）
# 小物を外した机の、後ろの絵と前の絵の境目（今の bedroom_desk_rear は y 3〜27、_foreground は y 28〜）
DESK_SPLIT = 28
# 共通の机のランプを納品の位置から天板の内側へ寄せる量（v2 納品は台座が左の縁に掛かっていた）
LAMP_NUDGE = (12, 6)
# 検収で不合格にした物（置かない。既に置いてあれば外す）。bed_plush_coco はベッドの上にもう 1 台の小さなベッドが載って見える（12-01、直し依頼中）
SKIP = {('provisional_v2', 'bed_plush_coco')}
# 持ち主が入れ替わった部屋：v3 で 302（npc_02_kanzaki）がユリウスからレオンに。前の人の物（id の末尾）を外し、絵は resources/second_round/belongings/ へ保管
RETIRE = {'npc_02_kanzaki': ('_julius', 'npc_02_julius')}
# 机のランプのにじみ（desk_lamp_glow）は縁の丸がはっきり見えて光の玉に見えたので置かない（12-01、直し依頼中）。True で置く
LAMP_GLOW = True
# v3 で光は届き直したが、外周が段差の平らな楕円（不透明度 86 一定）のままだったので、取り込みの時にぼかして縁をなめらかに消す（半径 px）
GLOW_BLUR = 7

def clean_marks(im):
    # 納品の机（v3）の左の縁に残っていた作業用の印（純粋な赤 255,0,0・黄 255,255,0 の点）を、周りの印でない画素の平均で埋める
    px = im.load(); W, H = im.size
    marks = [(x, y) for y in range(H) for x in range(W) if px[x, y][:3] in ((255, 0, 0), (255, 255, 0))]
    ms = set(marks)
    for x, y in marks:
        nb = [px[i, j] for i in range(max(0, x - 2), min(W, x + 3)) for j in range(max(0, y - 2), min(H, y + 3)) if (i, j) not in ms and px[i, j][3] > 0]
        px[x, y] = tuple(sum(c[k] for c in nb) // len(nb) for k in range(4)) if nb else (0, 0, 0, 0)
    return len(marks)
# 取り込みの時の不透明度の直し（12-15 v4 から）：物の中身の 245 以上は 255 に、荷物の影の濃さの上限は 100（前の 13 組と同じ）に
SOLID_ALPHA = 245
SHADOW_ALPHA_MAX = 100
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
        owner = o.get('owner') or pl['owner']  # 1 人分の納品（ヘレナ 12-02）は上の owner だけ
        name = os.path.splitext(os.path.basename(o.get('image') or o['glow']))[0]
        if (pl.get('status'), o['id']) in SKIP:
            for v in table['owners'].values():
                v['props'] = [p for p in v['props'] if p['id'] != o['id']]
                v['colliders'] = [c for c in v['colliders'] if c['id'] != o['id']]
            continue
        if owner == 'common' and o.get('kind') == 'prop':
            # 共通の机の小物（花・下敷き・小箱）は enabled_by_default false。置かない（絵も写さない）
            continue
        os.makedirs(os.path.join(OUT_IMG, owner), exist_ok=True)
        if o.get('kind') != 'lamp':
            im = Image.open(os.path.join(src, o['image']))
            assert im.mode == 'RGBA', (o['image'], im.mode)
        x, y = (round(v) for v in o['position'])  # 幅が奇数の荷物は x が .5 で届く（12-15 v4 artist_actor）
        if o.get('kind') == 'lamp':
            # 机のランプ（共通）。小物を外した机には焼き込まれていないので、机を差し替えた部屋にだけ足す（replace の extras）。
            # 納品の位置だと台座が天板の左の縁に掛かるので、LAMP_NUDGE だけ天板の内側へ寄せる。机は納品 x 920、ゲーム x 918
            # v3 からは、こちらが伝えたゲームの座標（寄せた後）で届く
            dx, dy = (LAMP_NUDGE[0] - 2, LAMP_NUDGE[1]) if pl.get('status') == 'provisional_v2' else (0, 0)
            for rel in (o['images']['on'], o['images']['off']):
                shutil.copyfile(os.path.join(src, rel), os.path.join(OUT_IMG, owner, os.path.basename(rel)))
            if LAMP_GLOW:
                from PIL import ImageFilter
                g = Image.open(os.path.join(src, o['glow'])).convert('RGBA')
                a = g.getchannel('A').filter(ImageFilter.GaussianBlur(GLOW_BLUR))
                rgb = Image.new('RGBA', g.size, max((c for c in g.getdata() if c[3]), key=lambda c: c[3]))
                rgb.putalpha(a)
                rgb.save(os.path.join(OUT_IMG, owner, os.path.basename(o['glow'])))
            stem = lambda rel: f'props/belongings/{owner}/' + os.path.splitext(os.path.basename(rel))[0]
            lamp = Image.open(os.path.join(src, o['images']['on']))
            d = on_furniture('desk_')
            extras = [{'id': 'desk_lamp', 'x': x + dx, 'y': y + dy, 'w': lamp.width, 'h': lamp.height, 'depth': d + 1, 'img': stem(o['images']['on'])}]
            if LAMP_GLOW:
                gx, gy = o['glow_position']
                extras.append({'id': 'desk_lamp_glow', 'x': gx + dx, 'y': gy + dy, 'w': g.width, 'h': g.height, 'depth': d + 2, 'img': stem(o['glow']), 'blend': 'add'})
            table.setdefault('replace', {}).setdefault('bedroom_desk', {})['extras'] = extras
            continue
        if o.get('kind') == 'furniture':
            # 家具の差し替え（小物を外した机 bedroom_desk_bare）。今の机と同じ画布・同じ位置で、後ろの絵と前の絵の境目（DESK_SPLIT）で 2 枚に分ける
            assert o['id'] == 'bedroom_desk_bare' and im.size == (198, 132), (o['id'], im.size)
            print('desk marks cleaned', clean_marks(im))
            im.crop((0, 0, 198, DESK_SPLIT)).save(os.path.join(OUT_IMG, owner, name + '_rear_part.png'))
            for part, box in (('rear', (0, 0, 198, DESK_SPLIT)), ('foreground', (0, DESK_SPLIT, 198, 132))):
                out = Image.new('RGBA', im.size, (0, 0, 0, 0))
                out.paste(im.crop(box), box[:2])
                out.save(os.path.join(OUT_IMG, owner, f'{name}_{part}.png'))
            os.remove(os.path.join(OUT_IMG, owner, name + '_rear_part.png'))
            table.setdefault('replace', {}).setdefault('bedroom_desk', {}).update({'img': f'props/belongings/{owner}/{name}_rear', 'fg': f'props/belongings/{owner}/{name}_foreground', 'when': 'desk_'})
            continue
        if o.get('kind') == 'shadow' and SHADOW_ALPHA_MAX:
            # v4（12-15）の影は濃さの上限が 49 で、前の 13 組（100）の半分の薄さだった。上限を前の組にそろえる
            a = im.getchannel('A'); top = a.getextrema()[1]
            if 0 < top < SHADOW_ALPHA_MAX:
                im.putalpha(a.point(lambda v: min(255, round(v * SHADOW_ALPHA_MAX / top))))
            im.save(os.path.join(OUT_IMG, owner, name + '.png'))
        elif SOLID_ALPHA:
            # v4（12-15）の物は中身の不透明度が 250〜253 で、床や机の模様がうっすら透けた。ほぼ不透明（SOLID_ALPHA 以上）は 255 にする（縁のぼかしは残す）
            im.putalpha(im.getchannel('A').point(lambda v: 255 if v >= SOLID_ALPHA else v))
            im.save(os.path.join(OUT_IMG, owner, name + '.png'))
        else:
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
for owner, (suffix, keep) in RETIRE.items():
    ent = table['owners'].get(owner)
    if not ent or not any(p['id'].endswith(suffix.lstrip('_')) and p['id'].endswith(suffix) for p in ent['props']):
        continue
    if not any(not p['id'].endswith(suffix) and not p['id'].endswith(suffix + '_shadow') for p in ent['props'] if p['id'].startswith('baggage_')):
        continue  # 新しい人の一式がまだ無い
    dst = os.path.join(ROOT, 'resources/second_round/belongings', keep)
    os.makedirs(dst, exist_ok=True)
    gone = [p for p in ent['props'] if p['id'].endswith(suffix) or p['id'].endswith(suffix + '_shadow')]
    for p in gone:
        f = os.path.join(ROOT, 'public/assets', p['img'] + '.png')
        if os.path.exists(f):
            shutil.move(f, os.path.join(dst, os.path.basename(f)))
    ids = {p['id'] for p in gone}
    ent['props'] = [p for p in ent['props'] if p['id'] not in ids]
    ent['colliders'] = [c for c in ent['colliders'] if c['id'] not in ids]
    print('retired', owner, sorted(ids))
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
