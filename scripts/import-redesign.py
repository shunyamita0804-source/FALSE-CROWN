#!/usr/bin/env python3
"""建物改修の納品物（第1〜3部）を取り込み、1 つの形にそろえる。
使い方: python3 -I scripts/import-redesign.py <第1部のフォルダ> <第2部のフォルダ> <第3部のフォルダ> [追加の納品のフォルダ…]
      python3 -I scripts/import-redesign.py --add <追加の納品のフォルダ…>
      python3 -I scripts/import-redesign.py --living <リビング完成素材のフォルダ>
      python3 -I scripts/import-redesign.py --hall <ゲームホール完成素材の hall_complete フォルダ>
      python3 -I scripts/import-redesign.py --meeting <会議室・受付室完成素材のフォルダ>
      python3 -I scripts/import-redesign.py --talkstudy <談話室・書斎 完成素材のフォルダ>
- --living は、リビング完成素材（FALSE_CROWN_living_complete_v2。schema_version 1.0 の placement.json）を部屋 dining として取り込む
  （背景は public/assets/maps/3f/living.png、家具は public/assets/props/living/。docs/living.md）
- --hall は、ゲームホール完成素材（FALSE_CROWN_hall_complete v1 の hall_complete/。map_id game_hall_v1）を部屋 main_arena として取り込む
  （背景は public/assets/maps/1f/game_hall.png、ベンチと鉄格子は public/assets/props/hall/。docs/hall.md）
- --meeting は、会議室 A・B・C と受付室の完成素材（FALSE_CROWN_meeting_reception_complete_v1）を部屋 meeting_a／meeting_b／meeting_c／reception として取り込む
  （背景は public/assets/maps/1f/、机・椅子・受付台・室名札は public/assets/props/meeting/。docs/meeting.md）
- --talkstudy は、談話室・書斎 完成素材（FALSE_CROWN_talk_study_complete_v1）を部屋 talk_room と study として取り込む
  （背景は public/assets/maps/3f/talk_room.png・study.png、家具と隠し本棚は public/assets/props/talkstudy/。docs/talk_study.md）
- --add は、いまの src/data/furniture.json に追加の納品だけを足す（同じ mapId の部屋は置き換える。第1〜3部の元のフォルダが手元に無くてよい）
- 追加の納品（生活棟の個室など）は、第3部と同じ形の placement.json で受け取る（docs/private_room_spec.md）
- 背景（家具を外した絵）を public/assets/maps/ の同じ名前へ複写する（絵は加工しない）
- 家具の絵を public/assets/props/redesign/ へ複写する（加工しない）
- 配置、席、当たり判定、房を src/data/furniture.json に書く（座標はマップの原寸ピクセル、左上が原点）

座標の基準をそろえる（第1・2部と第3部で違う）:
- 席の位置 hip は「腰（座面）」の位置。第1・2部は sitX/sitY が腰、第3部は seatSurfaceX/Y が座面（sitX/sitY は足元）
- 立つ位置 ax/ay は、立ち姿の足元
- 家具は、分けた絵（後ろ rear と前 fg）があれば必ずそれを使う（1 枚の絵と同時には使わない）
"""
import hashlib, json, os, shutil, sys
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PROPS_DIR = 'props/redesign'
FACING = {'north': 'N', 'south': 'S', 'east': 'E', 'west': 'W', 'northeast': 'NE', 'northwest': 'NW', 'southeast': 'SE', 'southwest': 'SW',
          'north_east': 'NE', 'north_west': 'NW', 'south_east': 'SE', 'south_west': 'SW'}


def facing(v):
    v = str(v or 'S').strip().lower()
    return FACING.get(v, v.upper())


def copy_prop(src_dir, rel, copied):
    """家具の絵を複写して、assets 内のパス（拡張子なし）を返す"""
    if not rel:
        return None
    src = os.path.join(src_dir, rel)
    if not os.path.exists(src):
        sys.exit(f'家具の絵がありません: {src}')
    name = os.path.basename(rel)
    dst = os.path.join(ROOT, 'public', 'assets', PROPS_DIR, name)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if name not in copied:
        shutil.copyfile(src, dst)
        copied.add(name)
    return f'{PROPS_DIR}/{name[:-4]}'


def copy_bg(src_dir, rel):
    sub = rel.split('revised/maps/')[1]
    dst = os.path.join(ROOT, 'public', 'assets', 'maps', sub)
    if not os.path.exists(dst):
        sys.exit(f'元の背景がありません（名前が違う）: {dst}')
    shutil.copyfile(os.path.join(src_dir, rel), dst)
    return 'maps/' + sub[:-4]


def poly(p):
    return [[round(float(x), 1), round(float(y), 1)] for x, y in p]


def room(out, mid):
    return out.setdefault(mid, {'bg': None, 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []})


def part1(d, out, copied):
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    assets = {a['propId']: a for a in j['assets']}
    for m in j['maps']:
        r = room(out, m['mapId'])
        r['bg'] = copy_bg(d, m['background'])
        seat_by_inst = {}
        for s in m.get('seats', []):
            seat_by_inst.setdefault(s['instanceId'], []).append(s)
        for p in m['props']:
            a = assets.get(p['propId'], {})
            e = {'id': p['instanceId'], 'x': p['x'], 'y': p['y'], 'w': p['width'], 'h': p['height'], 'depth': p['depthY']}
            if p.get('interactionType') == 'door':
                e['door'] = {'cell': p.get('cellId'), 'open': copy_prop(d, p['openFile'], copied), 'closed': copy_prop(d, p['closedFile'], copied),
                             'initial': p.get('state', 'closed'), 'closedPoly': poly(p.get('collisionWhenClosed', []))}
                e['img'] = e['door']['open' if e['door']['initial'] == 'open' else 'closed']
            elif a.get('baseFile') and a.get('foregroundFile'):
                e['img'] = copy_prop(d, a['baseFile'], copied)
                e['fg'] = {'img': copy_prop(d, a['foregroundFile'], copied), 'depth': p.get('foregroundDepthY', p['depthY'] + 4)}
            else:
                e['img'] = copy_prop(d, a.get('file') or f"assets/props/{p['propId']}.png", copied)
            if p.get('cellId'):
                e['cell'] = p['cellId']
            if p.get('collisionPolygon'):
                r['colliders'].append({'id': p['instanceId'], 'poly': poly(p['collisionPolygon'])})
            if p.get('interactionType') == 'rest' and 'restX' in p:
                r['anchors'].append({'id': p['instanceId'], 'kind': 'lie', 'x': p['restX'], 'y': p['restY'], 'ax': p['approachX'], 'ay': p['approachY'], 'cell': p.get('cellId')})
            r['props'].append(e)
        for s in m.get('seats', []):
            r['seats'].append({'id': s['seatId'], 'prop': s['instanceId'], 'hip': [s['sitX'], s['sitY']], 'facing': facing(s['facing']),
                               'a': [s['approachX'], s['approachY']], 'depth': s.get('npcDepthY', s.get('depthY')), **({'cell': s['cellId']} if s.get('cellId') else {})})
        for c in m.get('staticCollisionRecommendations', []):
            r['colliders'].append({'id': c['id'], 'poly': poly(c['polygon'])})
        for c in m.get('cells', []):
            r['cells'].append({'id': c['cellId'], 'row': c['row'], 'door': c['doorInstanceId'], 'enabled': bool(c.get('enabledByProvisionalPreset')),
                               'inside': c['insideApproach'], 'outside': c['outsideApproach'], 'floor': poly(c['floorPolygon'])})
        for x in m.get('exits', []):
            r['exits'].append({'id': x['exitId'], 'poly': poly(x['polygon']), 'a': [x['approachX'], x['approachY']]})
    # 開放差分（原本と同じ絵。念のため同じ名前で置き直す）
    for sub in ('3f/library_unlocked_overlay.png', 'b1/prison_cells_unlocked_overlay.png'):
        src = os.path.join(d, 'revised', 'maps', sub)
        if os.path.exists(src):
            shutil.copyfile(src, os.path.join(ROOT, 'public', 'assets', 'maps', sub))


def part2(d, out, copied):
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    bgs = {}
    for root_, _, files in os.walk(os.path.join(d, 'revised', 'maps')):
        for f in files:
            bgs[f[:-4]] = os.path.relpath(os.path.join(root_, f), d)
    for p in j['placements']:
        r = room(out, p['mapId'])
        if r['bg'] is None:
            r['bg'] = copy_bg(d, bgs[p['mapId']])
        e = {'id': p['propId'], 'x': p['x'], 'y': p['y'], 'w': p['width'], 'h': p['height'], 'depth': p['depthY']}
        lp = p.get('layerPair')
        if lp:
            e['img'] = copy_prop(d, lp['rear'], copied)
            e['fg'] = {'img': copy_prop(d, lp['foreground'], copied), 'depth': p['depthY'] + 4}
        else:
            e['img'] = copy_prop(d, p['file'], copied)
        r['props'].append(e)
    for mid in bgs:
        r = room(out, mid)
        if r['bg'] is None:
            r['bg'] = copy_bg(d, bgs[mid])
    for s in j['seats']:
        r = room(out, s['mapId'])
        role = 'player' if '_player_' in s['seatId'] else None
        r['seats'].append({'id': s['seatId'], 'prop': s['propId'], 'hip': [s['sitX'], s['sitY']], 'facing': facing(s['facing']),
                           'a': [s['approachX'], s['approachY']], **({'role': role} if role else {})})
    for c in j['staticCollisions']:
        room(out, c['mapId'])['colliders'].append({'id': c['colliderId'], 'poly': poly(c['collisionPolygon'])})
    for a in j['interactionAnchors']:
        room(out, a['mapId'])['anchors'].append({'id': a['anchorId'], 'kind': a['interactionType'], 'x': a['x'], 'y': a['y'], 'facing': facing(a.get('facing')),
                                                 'ax': a.get('approachX', a['x']), 'ay': a.get('approachY', a['y'])})
    for x in j['exitCandidates']:
        X, Y, W, H = x['x'], x['y'], x['width'], x['height']
        room(out, x['mapId'])['exits'].append({'id': x['exitId'], 'poly': [[X, Y], [X + W, Y], [X + W, Y + H], [X, Y + H]]})
    for x in j.get('mapExtras', []):
        if 'boardOverlay' in x:
            room(out, x['mapId'])['board'] = {k: x['boardOverlay'][k] for k in ('x', 'y', 'width', 'height')}


def part3(d, out, copied):
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    for m in j['maps']:
        r = room(out, m['mapId'])
        r['bg'] = copy_bg(d, m['background'])
        for p in m.get('props', []):
            e = {'id': p['propId'], 'x': p['x'], 'y': p['y'], 'w': p['width'], 'h': p['height'], 'depth': p['depthY']}
            if p.get('rearImage') and p.get('foregroundImage'):
                e['img'] = copy_prop(d, p['rearImage'], copied)
                e['fg'] = {'img': copy_prop(d, p['foregroundImage'], copied), 'depth': p['depthY'] + 4}
            else:
                e['img'] = copy_prop(d, p['image'], copied)
            if p.get('collisionPolygon'):
                r['colliders'].append({'id': p['propId'], 'poly': poly(p['collisionPolygon']), **({'when': p['enabledWhen']} if p.get('enabledWhen') else {})})
            r['props'].append(e)
            if p.get('seatId'):
                # 第3部の sitX/sitY は足元。腰（座面）は seatSurfaceX/Y にそろえる
                r['seats'].append({'id': p['seatId'], 'prop': p['propId'], 'hip': [p['seatSurfaceX'], p['seatSurfaceY']], 'foot': [p['sitX'], p['sitY']],
                                   'facing': facing(p['facing']), 'a': [p['approachX'], p['approachY']], 'depth': p['depthY'] - 1})
        for c in m.get('staticObstacles', []) + m.get('wallCollisions', []):
            pg = c.get('polygon') or c.get('collisionPolygon')
            if pg:
                r['colliders'].append({'id': c.get('objectId') or c.get('wallId') or c.get('id'), 'poly': poly(pg), **({'when': c['enabledWhen']} if c.get('enabledWhen') else {})})
        for it in m.get('interactions', []):
            r['anchors'].append({'id': it['interactionId'], 'kind': {'rest': 'lie', 'bed': 'lie'}.get(it.get('interactionType'), it.get('interactionType')), 'x': it['x'], 'y': it['y'],
                                 'ax': it.get('approachX', it['x']), 'ay': it.get('approachY', it['y']), **({'facing': facing(it['facing'])} if it.get('facing') else {})})
        for w in m.get('walkableRegions', []):
            pg = w.get('polygon') if isinstance(w, dict) else w
            if pg:
                r['walkable'].append(poly(pg))
        for x in m.get('exits', []):
            pg = x.get('triggerPolygon') or x.get('polygon')
            if pg:
                r['exits'].append({'id': x.get('exitId') or x.get('id'), 'poly': poly(pg)})


LIVING_ROOM = 'dining'
LIVING_BG = 'maps/3f/living'
LIVING_PROPS = 'props/living'
FACING_EN = {'north': 'N', 'south': 'S', 'east': 'E', 'west': 'W'}


def rect_poly(r):
    x, y, w, h = r['x'], r['y'], r['width'], r['height']
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]


# 納品の接近位置を直す席（本人の指示 2026-11-29）。
# 手前の列の 4 番目 dining_S4 の接近位置 (1255,918) は書斎の入口の前（apron 1145〜1370 × 878〜974）に入る。
# 椅子の手前の通路は 1 マス幅で、椅子の間（54px）は人が通れないので、左隣のマスへずらす。
# 左隣の dining_S3 は、さらに左のマスへ（立つマスを席ごとに分ける）。腰の位置と椅子はそのまま
LIVING_APPROACH = {'dining_S4': (1120, 918), 'dining_S3': (1056, 918)}


def living(d, out):
    """リビング完成素材（1 室 4096×1152、placement.json の schema 1.0）。
    - 家具は layers だけを使う（rear と foreground、または body 1 枚）。全体の絵（image）は複写しない＝同時に描かない
    - 前後：rear は sort_y - 1、foreground は sort_y + 1、座った人はその間（furniture.ts の seatDepth）。body 1 枚は sort_y
    - layered: 前の絵を表示の時に上下へ分ける処理（FieldScene の backSeats）を使わない印。納品の rear／foreground をそのまま使う
    - 席の a は接近位置（approach、足元）。離席の位置 exit は x を残す（今の移動はマス単位なので、立つ位置は a のマス）
    """
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    if j.get('schema_version') != '1.0' or not j.get('map', {}).get('single_continuous_room'):
        sys.exit('リビング完成素材の placement.json ではありません')
    r = {'bg': LIVING_BG, 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []}
    dst = os.path.join(ROOT, 'public', 'assets', LIVING_BG + '.png')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copyfile(os.path.join(d, j['map']['background']), dst)
    pdir = os.path.join(ROOT, 'public', 'assets', LIVING_PROPS)
    os.makedirs(pdir, exist_ok=True)
    copied = set()

    def cp(rel):
        name = os.path.basename(rel)
        if name not in copied:
            shutil.copyfile(os.path.join(d, rel), os.path.join(pdir, name))
            copied.add(name)
        return f'{LIVING_PROPS}/{name[:-4]}'

    for f in j['furniture']:
        w, h = f['canvas']
        sy = f['draw']['sort_y']
        roles = {L['role']: L for L in f['layers']}
        for L in f['layers']:
            if L.get('local_origin', [0, 0]) != [0, 0]:
                sys.exit(f'層の原点が (0,0) ではありません: {f["id"]}')
        e = {'id': f['id'], 'x': f['position']['x'], 'y': f['position']['y'], 'w': w, 'h': h}
        if 'rear' in roles and 'foreground' in roles:
            e['img'] = cp(roles['rear']['image'])
            e['depth'] = sy - 1
            e['fg'] = {'img': cp(roles['foreground']['image']), 'depth': sy + 1}
            e['layered'] = True
        else:
            e['img'] = cp(roles['body']['image'])
            e['depth'] = sy
        r['props'].append(e)
        for i, sh in enumerate(f['collision']['shapes']):
            r['colliders'].append({'id': f['id'] if i == 0 else f'{f["id"]}_{i}', 'poly': poly(rect_poly(sh))})
    for s in j['seats']:
        ax, ay = LIVING_APPROACH.get(s['id'], (s['approach']['x'], s['approach']['y']))
        ex, ey = LIVING_APPROACH.get(s['id'], (s['exit']['x'], s['exit']['y']))
        r['seats'].append({'id': s['id'], 'prop': s['furniture_id'], 'hip': [s['waist']['x'], s['waist']['y']], 'facing': FACING_EN[s['facing']],
                           'a': [ax, ay], 'exit': [ex, ey]})
    # 固定の設備（配膳台と奥の壁、スクリーンの壁）は床の外。歩ける範囲は maps.ts の walk（マス）で持つので、当たり判定には入れない
    # （入れると、足元が設備の手前にある壁際のマス＝縦 6 まで塞いでしまう）。記録として残す
    r['fixed'] = [{'id': o['id'], 'poly': poly(rect_poly(o['shape']))} for o in j['navigation']['fixed_obstacles']]
    for pg in j['navigation']['walkable_polygons']:
        r['walkable'].append(poly(pg))
    for x in j['exits']:
        r['exits'].append({'id': x['id'], 'poly': poly(rect_poly(x['trigger'])), 'a': [x['approach']['x'], x['approach']['y']],
                           'apron': poly(rect_poly(x['apron'])), 'label': x['label'], 'destination': x['destination']})
    r['board'] = dict(j['screen']['display_rect'])
    # 着席はキネマティック（納品 README）：座っている人は立つ位置の通路をふさがない
    r['seatedOffPath'] = True
    r['noWait'] = [{'id': c['id'], 'poly': poly(rect_poly(c['rect']))} for c in j['navigation']['reserved_clear_corridors']]
    r['queues'] = [{'id': q['id'], 'poly': poly(rect_poly(q['waiting_region'])), 'points': [[p['x'], p['y']] for p in q['waiting_points']], 'capacity': q['capacity']}
                   for q in j.get('service_queues', [])]
    out[LIVING_ROOM] = r
    return len(copied)


HALL_ROOM = 'main_arena'
HALL_BG = 'maps/1f/game_hall'
HALL_PROPS = 'props/hall'
FOOT_Y = 54  # 人物の足はマスの下から 10 ピクセル（マスの上から 54）


def foot_tile_y(py):
    """足元の y（ピクセル）に一番近い足元を持つマスの縦の番号"""
    return round((py - FOOT_Y) / 64)


def hall(d, out):
    """ゲームホール完成素材（1 室 4096×1152、placement.json の schema 1.0、map_id game_hall_v1）。
    - ベンチは layers（rear と foreground）だけを使う。全体の絵（bench_full）は複写しない＝同時に描かない
    - 鉄格子は左右 2 枚の端点（開・閉）と、途中の角度を作る原画（source）だけを写す。状態別の全体の絵（gate_*_full）は写さない
    - 席の a（立つ位置）は、マスの足元（マスの上から 54）が納品の接近位置に一番近いマスの足元へ寄せる（aSrc に納品の値を残す）
    """
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    if j.get('schema_version') != '1.0' or j.get('map_id') != 'game_hall_v1':
        sys.exit('ゲームホール完成素材の placement.json ではありません')
    r = {'bg': HALL_BG, 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []}
    dst = os.path.join(ROOT, 'public', 'assets', HALL_BG + '.png')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copyfile(os.path.join(d, j['map']['background']), dst)
    pdir = os.path.join(ROOT, 'public', 'assets', HALL_PROPS)
    os.makedirs(pdir, exist_ok=True)
    copied = set()

    def cp(rel):
        name = os.path.basename(rel)
        if name not in copied:
            shutil.copyfile(os.path.join(d, rel), os.path.join(pdir, name))
            copied.add(name)
        return f'{HALL_PROPS}/{name[:-4]}'

    for f in j['furniture']:
        w, h = f['canvas']
        sy = f['sort_y']
        roles = {L['role']: L for L in f['layers']}
        for L in f['layers']:
            if L.get('local_origin', [0, 0]) != [0, 0]:
                sys.exit(f'層の原点が (0,0) ではありません: {f["id"]}')
        e = {'id': f['id'], 'x': f['position']['x'], 'y': f['position']['y'], 'w': w, 'h': h,
             'img': cp(roles['rear']['image']), 'depth': sy - 1, 'fg': {'img': cp(roles['foreground']['image']), 'depth': sy + 1}, 'layered': True}
        r['props'].append(e)
        for i, sh in enumerate(f['collision']):
            r['colliders'].append({'id': f['id'] if i == 0 else f'{f["id"]}_{i}', 'poly': poly(rect_poly(sh))})
        for s in f['seats']:
            ax, ay = s['approach']['x'], s['approach']['y']
            a = [ax, foot_tile_y(ay) * 64 + FOOT_Y]
            r['seats'].append({'id': s['id'], 'prop': f['id'], 'hip': [s['waist']['x'], s['waist']['y']], 'facing': FACING_EN[s['facing']],
                               'a': a, 'aSrc': [ax, ay], 'exit': [s['exit']['x'], s['exit']['y']]})
    for pg in j['navigation']['walkable_polygons']:
        r['walkable'].append(poly(pg))
    for x in j['exits']:
        e = {'id': x['id'], 'poly': poly(rect_poly(x['trigger'])), 'a': [x['approach']['x'], x['approach']['y']],
             'apron': poly(rect_poly(x['apron'])), 'label': x['label'], 'destination': x['destination']}
        if x.get('requires_gate'):
            e['requiresGate'] = x['requires_gate']
        r['exits'].append(e)
    r['board'] = dict(j['screen']['display_rect'])
    r['screen'] = {'investigate': [j['screen']['investigate']['x'], j['screen']['investigate']['y']], 'approach': [j['screen']['approach']['x'], j['screen']['approach']['y']]}
    r['seatedOffPath'] = True
    r['noWait'] = [{'id': c['id'], 'poly': poly(rect_poly(c['region']))} for c in j['navigation']['npc_no_waiting']]
    r['assembly'] = [{'id': a['id'], 'at': [a['position']['x'], a['position']['y']], 'approach': [a['approach']['x'], a['approach']['y']]} for a in j['assembly']]
    r['stage'] = {'top': poly(j['stage']['walkable_polygon']), 'ramps': [poly(rect_poly(q)) for q in j['stage']['ramp_regions']]}
    r['devices'] = dict(j['competition_devices']['placement_area'])
    g = j['gate']
    st = g['states']
    r['gate'] = {
        'id': g['id'], 'x': g['position']['x'], 'y': g['position']['y'], 'w': g['canvas'][0], 'h': g['canvas'][1], 'initial': g['initial_state'],
        'depth': g['draw']['sort_y'], 'ms': g['animation']['duration_ms'], 'openDeg': g['open_angle_deg'],
        'open': {'left': cp(st['open']['leaf_images'][0]), 'right': cp(st['open']['leaf_images'][1]), 'colliders': [poly(rect_poly(q)) for q in st['open']['collision']]},
        'closed': {'left': cp(st['closed']['leaf_images'][0]), 'right': cp(st['closed']['leaf_images'][1]), 'colliders': [poly(rect_poly(q)) for q in st['closed']['collision']]},
        'source': {'left': cp(g['animation']['source_images'][0]), 'right': cp(g['animation']['source_images'][1]), 'w': g['animation']['source_leaf_canvas'][0], 'h': g['animation']['source_leaf_canvas'][1]},
    }
    out[HALL_ROOM] = r
    return len(copied)

MEETING_ROOMS = {'meeting_room_a': 'meeting_a', 'meeting_room_b': 'meeting_b', 'meeting_room_c': 'meeting_c', 'reception_room': 'reception'}
MEETING_PROPS = 'props/meeting'


def ellipse_poly(c, n=32):
    import math
    return [[round(c['cx'] + c['rx'] * math.cos(2 * math.pi * i / n), 1), round(c['cy'] + c['ry'] * math.sin(2 * math.pi * i / n), 1)] for i in range(n)]


def shape_poly(c):
    if c['type'] == 'rect':
        return poly(rect_poly(c))
    if c['type'] == 'ellipse':
        return ellipse_poly(c)
    sys.exit(f'知らない形: {c["type"]}')


def meeting(d, out):
    """会議室 A・B・C と受付室の完成素材（各 1280×720、placement.json の schema 1.0）。
    - 背景は室ごと。B と C は同じ絵（SHA-256 一致）なので 1 枚（maps/1f/meeting_bc）を共有する
    - 椅子・受付台は layers（rear と foreground）だけを写す。全体の絵（*_full）は写さない＝同時に描かない。円卓は 1 枚（body）
    - 前後：rear は sort_y - 1、foreground は sort_y + 1、座った人と受付係はその間（sort_y）
    - 室名札は背景の飾り（人物より奥）。別の絵のまま、背景のすぐ上に置く
    - 席の a は接近位置、exit は離席の位置（足元）。立ち位置 2 つ（standing）、受付の待機 3 枠・受付位置・退出の道（service）
    """
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    if j.get('schema_version') != '1.0' or 'meetings' not in j or 'reception' not in j:
        sys.exit('会議室・受付室完成素材の placement.json ではありません')
    assets = j['assets']
    pdir = os.path.join(ROOT, 'public', 'assets', MEETING_PROPS)
    os.makedirs(pdir, exist_ok=True)
    copied = set()

    def cp(rel):
        name = os.path.basename(rel)
        if name.endswith('_full.png') and 'table' not in name:
            sys.exit(f'全体の絵は写さない: {name}')
        if name not in copied:
            shutil.copyfile(os.path.join(d, rel), os.path.join(pdir, name))
            copied.add(name)
        return f'{MEETING_PROPS}/{name[:-4]}'

    bg_done = {}

    def bg(rel, key):
        h = hashlib.sha256(open(os.path.join(d, rel), 'rb').read()).hexdigest()
        if h in bg_done:
            return bg_done[h]
        dst = os.path.join(ROOT, 'public', 'assets', key + '.png')
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(os.path.join(d, rel), dst)
        bg_done[h] = key
        return key

    def furn(r, room):
        for f in room['furniture']:
            a = assets[f['asset']]
            roles = {L['role']: L for L in a['layers']}
            for L in a['layers']:
                if L.get('local_origin', [0, 0]) != [0, 0]:
                    sys.exit(f'層の原点が (0,0) ではありません: {f["id"]}')
            w, h = a['canvas']
            sy = f['sort_y']
            e = {'id': f['id'], 'x': f['position']['x'], 'y': f['position']['y'], 'w': w, 'h': h}
            if 'rear' in roles and 'foreground' in roles:
                e['img'] = cp(roles['rear']['image'])
                e['depth'] = sy - 1
                e['fg'] = {'img': cp(roles['foreground']['image']), 'depth': sy + 1}
                e['layered'] = True
            else:
                e['img'] = cp(roles['body']['image'])
                e['depth'] = sy
            r['props'].append(e)
            for i, c in enumerate(f['collision']):
                r['colliders'].append({'id': f['id'] if i == 0 else f'{f["id"]}_{i}', 'poly': shape_poly(c)})

    def base(room, key):
        r = {'bg': bg(room['background'], key), 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []}
        en = room['entrance']
        r['exits'].append({'id': 'entrance', 'poly': poly(rect_poly(en['trigger'])), 'a': [en['approach']['x'], en['approach']['y']],
                           'apron': poly(rect_poly(en['apron'])), 'label': en['side'], 'destination': en['destination']})
        for pg in room['navigation']['walkable_polygons']:
            r['walkable'].append(poly(pg))
        r['noWait'] = [{'id': f'{key.split("/")[-1]}_nowait_{i}', 'poly': poly(rect_poly(c))} for i, c in enumerate(room['navigation']['npc_no_waiting'])]
        r['seatedOffPath'] = True
        r['px'] = list(room['size'])
        return r

    # 室名札は納品の位置より少し下（2026-12-10 本人：上の固定カメラに隠れて名前が読めない。world/wallcams.ts）
    NAMEPLATE_DY = 20
    n_bg = 0
    for m in j['meetings']:
        rid = MEETING_ROOMS[m['id']]
        key = 'maps/1f/meeting_a' if rid == 'meeting_a' else 'maps/1f/meeting_bc'
        r = base(m, key)
        np_ = m['nameplate']
        r['props'].append({'id': 'nameplate', 'img': cp(np_['image']), 'x': np_['position']['x'], 'y': np_['position']['y'] + NAMEPLATE_DY,
                           'w': Image.open(os.path.join(d, np_['image'])).size[0], 'h': Image.open(os.path.join(d, np_['image'])).size[1], 'depth': 0.4})
        r['accent'] = np_['accent']
        furn(r, m)
        for s in m['seats']:
            r['seats'].append({'id': s['id'], 'prop': s['furniture_id'], 'hip': [s['waist']['x'], s['waist']['y']], 'facing': FACING_EN[s['facing']],
                               'a': [s['approach']['x'], s['approach']['y']], 'exit': [s['exit']['x'], s['exit']['y']]})
        r['standing'] = [{'id': p['id'], 'at': [p['x'], p['y']], 'facing': FACING_EN[p['facing']]} for p in m['standing_positions']]
        r['capacity'] = dict(m['capacity'])
        out[rid] = r
    rc = j['reception']
    r = base(rc, 'maps/1f/reception')
    furn(r, rc)
    q = rc['queue']
    r['queues'] = [{'id': 'reception_queue', 'poly': poly(rect_poly(q['waiting_region'])), 'points': [[p['x'], p['y']] for p in q['positions']], 'capacity': q['capacity']}]
    sv = rc['service']
    r['service'] = {'at': [sv['position']['x'], sv['position']['y']], 'facing': FACING_EN[sv['facing']],
                    'exitVia': [[p['x'], p['y']] for p in sv['exit_via']], 'joinRoute': [[p['x'], p['y']] for p in q['join_route']],
                    'leaveQueueVia': [q['exit_from_queue_via']['x'], q['exit_from_queue_via']['y']],
                    'exitCorridor': poly(rect_poly(rc['navigation']['right_exit_corridor']))}
    npc = rc['npc']
    if not npc['sprite'].startswith('public/assets/') or not npc['sprite'].endswith('.png'):
        sys.exit('受付係の絵の場所が違う')
    # 受付係の専用の絵（2026-11-30）が届いたので、納品の sprite（host_observer の流用）の代わりに使う
    img = npc['sprite'][len('public/assets/'):-4]
    if os.path.exists('public/assets/characters/reception_clerk/stand@2x.png'):
        img = 'characters/reception_clerk/stand'
    r['staff'] = [{'id': npc['id'], 'img': img, 'feet': [npc['render_feet']['x'], npc['render_feet']['y']],
                   'depth': npc['z_override'], 'facing': FACING_EN[npc['facing']]}]
    r['board'] = dict((k, rc['display']['screen'][k]) for k in ('x', 'y', 'width', 'height'))
    r['status'] = dict((k, rc['display']['status'][k]) for k in ('x', 'y', 'width', 'height'))
    r['capacity'] = dict(rc['capacity'])
    out['reception'] = r
    return len(copied) + len(bg_done)


TS_PROPS = 'props/talkstudy'
TS_BG = {'talk': ('talk_room', 'maps/3f/talk_room'), 'study': ('study', 'maps/3f/study')}
# 納品の腰の位置を直す席（docs/talk_study.md）。
# 談話室の手前の 2 席：腰 y=515 だとソファの前の縁（前の絵の y=540 から下）に脚と靴が隠れる。手前のクッションの上の y=480 へ
# 書斎の 2 席：腰 y=490 だと背もたれ（前の絵）に肩まで隠れ、頭だけが机の前に浮いて見える。y=470 へ（背もたれの上に肩が出る）
# 書斎の机の接地範囲：納品は y220〜470 で机の奥（後ろの本棚との間）まで通れなかった（2026-12-02 本人の指摘）。
# 絵の天板の奥の縁は y332、脚の床の位置は y400〜485 なので、床に着く所だけにする
TS_COLLIDER = {'desk': (690, 390, 1100, 478)}
TS_HIP = {'talk_L2': (390, 480), 'talk_R2': (890, 480), 'reading_1': (800, 470), 'reading_2': (1010, 470)}


def talkstudy(d, out):
    """談話室・書斎 完成素材 v1（各室 1280×720、placement.json の schema 1.0、talk と study）。
    - 家具は layers だけを使う（rear と foreground、または body 1 枚）。全体の絵は複写しない＝同時に描かない
    - 席の a（立つ位置）は、マスの足元（マスの上から 54）が納品の接近位置に一番近いマスの足元へ寄せる（aSrc に納品の値）
    - 書斎の隠し本棚：通路・固定棚・可動棚（3 枚とも 1280×720 の画布）と、閉じた時の当たり判定、開いた位置を shelf に書く
    """
    j = json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))
    if j.get('schema_version') != '1.0' or 'talk' not in j or 'study' not in j:
        sys.exit('談話室・書斎 完成素材の placement.json ではありません')
    pdir = os.path.join(ROOT, 'public', 'assets', TS_PROPS)
    os.makedirs(pdir, exist_ok=True)
    copied = set()

    def cp(rel):
        name = os.path.basename(rel)
        if name not in copied:
            shutil.copyfile(os.path.join(d, rel), os.path.join(pdir, name))
            copied.add(name)
        return f'{TS_PROPS}/{name[:-4]}'

    for key, (rid, bgname) in TS_BG.items():
        src = j[key]
        dst = os.path.join(ROOT, 'public', 'assets', bgname + '.png')
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(os.path.join(d, src['background']), dst)
        r = {'bg': bgname, 'props': [], 'seats': [], 'colliders': [], 'cells': [], 'anchors': [], 'exits': [], 'walkable': []}
        for f in src['furniture']:
            a = j['assets'][f['asset']]
            w, h = a['canvas']
            sy = f['sort_y']
            roles = {L['role']: L for L in a['layers']}
            for L in a['layers']:
                if L.get('local_origin', [0, 0]) != [0, 0]:
                    sys.exit(f'層の原点が (0,0) ではありません: {f["id"]}')
            e = {'id': f['id'], 'x': f['position']['x'], 'y': f['position']['y'], 'w': w, 'h': h}
            if 'rear' in roles and 'foreground' in roles:
                e['img'] = cp(roles['rear']['image'])
                e['depth'] = sy - 1
                e['fg'] = {'img': cp(roles['foreground']['image']), 'depth': sy + 1}
                e['layered'] = True
            else:
                e['img'] = cp(roles['body']['image'])
                e['depth'] = sy
            r['props'].append(e)
            for i, sh in enumerate(f['collision']):
                if i == 0 and key == 'study' and f['id'] in TS_COLLIDER:
                    x0, y0, x1, y1 = TS_COLLIDER[f['id']]
                    r['colliders'].append({'id': f['id'], 'poly': [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]})
                    continue
                r['colliders'].append({'id': f['id'] if i == 0 else f'{f["id"]}_{i}', 'poly': poly(rect_poly(sh))})
        for s in src['seats']:
            ax, ay = s['approach']['x'], s['approach']['y']
            hx, hy = TS_HIP.get(s['id'], (s['waist']['x'], s['waist']['y']))
            e = {'id': s['id'], 'prop': s['furniture_id'], 'hip': [hx, hy], 'facing': FACING_EN[s['facing']],
                 'a': [ax, foot_tile_y(ay) * 64 + FOOT_Y], 'aSrc': [ax, ay], 'exit': [s['exit']['x'], s['exit']['y']]}
            if s['id'] in TS_HIP:
                e['hipSrc'] = [s['waist']['x'], s['waist']['y']]
            r['seats'].append(e)
        for pg in src['walkable_polygons']:
            r['walkable'].append(poly(pg))
        x = src['entrance']
        r['exits'].append({'id': 'to_living', 'poly': poly(rect_poly(x['trigger'])), 'a': [x['approach']['x'], x['approach']['y']],
                           'apron': poly(rect_poly(x['apron'])), 'label': 'リビング', 'destination': 'dining'})
        r['seatedOffPath'] = True
        r['noWait'] = [{'id': f'{rid}_nowait_{i}', 'poly': poly(rect_poly(c))} for i, c in enumerate(src['npc_no_waiting'])]
        r['explore'] = [{'id': e['id'], 'a': [e['approach']['x'], e['approach']['y']]} for e in src.get('exploration', [])]
        if key == 'study':
            hd = src['hidden']
            r['fixed'] = [{'id': f'study_fixed_{i}', 'poly': poly(rect_poly(o))} for i, o in enumerate(src.get('fixed_obstacles', []))]
            r['shelf'] = {
                'passage': cp(hd['passage_image']), 'frame': cp(hd['fixed_image']), 'moving': cp(hd['moving_image']),
                'w': hd['canvas'][0], 'h': hd['canvas'][1],
                'closed': [hd['closed_position']['x'], hd['closed_position']['y']], 'open': [hd['open_position']['x'], hd['open_position']['y']],
                'closedColliders': [poly(rect_poly(q)) for q in hd['closed_collision']],
                'floor': poly(rect_poly(hd['clear_floor_range'])), 'opening': poly(hd['opening_polygon']),
                'approach': [hd['approach']['x'], hd['approach']['y']], 'threshold': [hd['threshold']['x'], hd['threshold']['y']],
                'ms': 1400,
            }
        out[rid] = r
    return len(copied)


def main():
    path = os.path.join(ROOT, 'src', 'data', 'furniture.json')
    copied = set()
    if len(sys.argv) == 3 and sys.argv[1] == '--living':
        out = json.load(open(path, encoding='utf-8'))['rooms']
        n = living(sys.argv[2], out)
        copied = {f'living:{i}' for i in range(n)}
    elif len(sys.argv) == 3 and sys.argv[1] == '--hall':
        out = json.load(open(path, encoding='utf-8'))['rooms']
        n = hall(sys.argv[2], out)
        copied = {f'hall:{i}' for i in range(n)}
    elif len(sys.argv) == 3 and sys.argv[1] == '--meeting':
        out = json.load(open(path, encoding='utf-8'))['rooms']
        n = meeting(sys.argv[2], out)
        copied = {f'meeting:{i}' for i in range(n)}
    elif len(sys.argv) == 3 and sys.argv[1] == '--talkstudy':
        out = json.load(open(path, encoding='utf-8'))['rooms']
        n = talkstudy(sys.argv[2], out)
        copied = {f'ts:{i}' for i in range(n)}
    elif len(sys.argv) >= 3 and sys.argv[1] == '--add':
        out = json.load(open(path, encoding='utf-8'))['rooms']
        for d in sys.argv[2:]:
            for m in json.load(open(os.path.join(d, 'placement.json'), encoding='utf-8'))['maps']:
                out.pop(m['mapId'], None)
            part3(d, out, copied)
    elif len(sys.argv) >= 4:
        out = {}
        part1(sys.argv[1], out, copied)
        part2(sys.argv[2], out, copied)
        for d in sys.argv[3:]:
            part3(d, out, copied)
        # 監獄の部屋は別の取り込み（scripts/import-prison.py・import-prison-rooms.py）が書く。作り直しで古い絵に戻さない
        old = json.load(open(path, encoding='utf-8'))['rooms']
        for k in ('prison_cells', 'prison_arena', 'cell_zero', 'prison_toilet', 'prison_shower'):
            if k in old:
                out[k] = old[k]
    else:
        sys.exit(__doc__)
    data = {
        'note': '建物改修の家具、席、当たり判定（scripts/import-redesign.py が作る。手で直さない）。座標はマップの原寸ピクセル。hip は席の腰の位置、a は立つ位置（足元）。',
        'rooms': dict(sorted(out.items())),
    }
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    n = sum(len(r['seats']) for r in out.values())
    print(f'{len(out)} 部屋、家具の絵 {len(copied)} 点、席 {n}')


if __name__ == '__main__':
    main()
