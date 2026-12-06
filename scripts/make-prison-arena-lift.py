# 監獄マッチ会場の区画を奥へ上げる差分（src/data/prison_arena_lift.json）を作る。2026-12-06
# 使い方: python3 -I scripts/make-prison-arena-lift.py
import json
import os
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D=json.load(open(f'{root}/src/data/furniture.json'))['rooms']['prison_arena']
L=128
MOVE=['arena_back_shadow','arena_west_shadow','arena_east_shadow','arena_front_left_shadow','arena_front_right_shadow','table_shadow','bench_upper_shadow','bench_lower_shadow','arena_back','arena_west','arena_east','arena_front_left','arena_front_right','table','bench_upper','bench_lower','contest_gate_frame']
props={}
for p in D['props']:
    if p['id'] not in MOVE: continue
    q={'y':p['y']-L}
    if p['depth']>=1: q['depth']=p['depth']-L
    if 'fg' in p: q['fg']={**p['fg'],'depth':p['fg']['depth']-L}
    props[p['id']]=q
seats={}
for s in D['seats']:
    seats[s['id']]={k:[s[k][0],s[k][1]-L] for k in ('hip','a','aSrc','exit')}
tw=[]
for x0,y,x1 in D['tileWalk']:
    if 7<=y<=14: tw.append([x0,y-2,x1])
for y in (13,14,15,16): tw.append([1,y,22])
out={"room":"prison_arena",
 "note":"2026-12-06 本人の実機指摘「入口から会場が近すぎて動きにくい、机や会場をもう少し奥に」「赤枠の扉が机に貫通している」：鉄柵の区画・卓・長椅子・柵の扉の枠を 2 マス（128px）奥へ。開いた柵の扉の板（contest_gate、卓に刺さって見えた棒）は外し、枠だけの出入口に。歩けるマスはこの表で置き換える（replaceTileWalk）。納品の placement.json の座標から LIFT だけずらしている（tests/prison_rooms.test.ts）。scripts/make-prison-arena-lift.py が作る",
 "lift":L,
 "remove":["contest_gate","contest_gate_shadow"],
 "props":props,"seats":seats,"replaceTileWalk":True,"tileWalk":tw}
json.dump(out,open(f'{root}/src/data/prison_arena_lift.json','w'),ensure_ascii=False,indent=1)
print(json.dumps(tw))
