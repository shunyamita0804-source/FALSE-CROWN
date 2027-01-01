# クラウン・バンクの会議の椅子：切れていない1脚の全体（背・座面・脚）と、人の手前に重ねる側だけの絵を書き出す
# 2027-01-01。元の部品（卓・椅子・光・カメラ）は共有フォルダ poker_1222/table_v2/src の pk.py と base.py。
# 実行：mkdir -p /tmp/pk && cp -r /mnt/project-files/poker_1222/table_v2/src /tmp/pk/s && pip install bpy==5.1.2 && mkdir -p /tmp/w/r && python chair.py 2 32
# → /tmp/w/r の left_all・left_near・front_all・front_near を、all の中身の枠で切り、横 360px の webp にして public/assets/cbank の ch_l・ch_l_near・ch_b・ch_b_near へ
import sys; sys.path.insert(0,'/tmp/pk/s'); sys.argv=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv
from pk import *
import bpy
K=int(sys.argv[1]) if len(sys.argv)>1 and sys.argv[1].isdigit() else 2; SPP=int(sys.argv[2]) if len(sys.argv)>2 else 24
OUT='/tmp/w/r/'
fl,T,CH=build()
# 手前の椅子（主人公）は、腰の切れ目が隠れる高さの背にする
base.M['leather'].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.72
base.M['leather'].node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value=0
# 横の椅子：画面の端だと遠近で傾いて見え、まっすぐ座る人と合わないので、真ん中寄りで描いて向きだけ合わせる
for o in CH.pop('left'): bpy.data.objects.remove(o)
CH['left']=chair(-1.5,.35,math.radians(90-TURN-8),SC,.50,near=(44,100))
for o in CH.pop('front'): bpy.data.objects.remove(o)
CH['front']=chair(0,-HD-GAP-.05,math.pi,SC,.46,near=(-100,100))
for o in bpy.data.objects:
    if o.type=='MESH': o.hide_render=True
camera(); W,H=1688*K,1400*K; setup(W,H,SPP,True); bpy.context.scene.render.threads_mode='AUTO'
s=bpy.context.scene; s.render.use_border=True; s.render.use_crop_to_border=True
def ext(obs):
    bpy.context.view_layer.update(); P=[w2c(s,bpy.data.objects['cam'],o.matrix_world@v.co) for o in obs for v in o.data.vertices]
    return min(p.x for p in P),max(p.x for p in P),min(p.y for p in P),max(p.y for p in P)
for k in('left','front'):
    x0,x1,y0,y1=ext(CH[k]); m=6/W; r=s.render; r.border_min_x,r.border_max_x,r.border_min_y,r.border_max_y=x0-m,x1+m,y0-m*W/H,y1+m*W/H
    print('EXT',k,[round(v,4) for v in(x0*1688,x1*1688,(1-y1)*1400,(1-y0)*1400)])
    for name,vis in(('all',CH[k]),('near',CH[k][1:]),('rear',CH[k][:1])):
        for o in CH[k]: o.hide_render=o not in vis
        render(f'{OUT}{k}_{name}.png')
    for o in CH[k]: o.hide_render=True
