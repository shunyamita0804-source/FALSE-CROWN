"""新しい人の丸い顔アイコン face_icon.webp をアップ絵 portrait_normal から作る（2026-12-10、既存の人の顔の大きさにそろえる）。
使い方: python3 scripts/tools/portrait-to-face-icon.py <倍率> <アップ絵の目の高さ> <出力> <portrait_normal> <背景のグラデを借りるアイコン>
12-10 の値: ユリア 0.53/372・アレン 0.55/380・ランス 0.52/375・セリーヌ 0.53/372・マレーネ 0.55/330（rescale-portrait.py を掛けた後の絵に対して）。
12-18 職業つき主人公 24 種（それまでは hero_m/hero_f の切り抜きの箱を流用していて顔が丸からはみ出していた）：倍率 男 0.60・女 0.58、背景は hero_m/hero_f の face_icon。
目の高さ：男 actor345 artist355 elite350 exec355 freeter300 host300 neet305 neet2 335 oilheir290 student345 stylist315 stylist2 310／
女 actor345 artist340 elite350 exec390 freeter310 host300 neet320 neet2 320 oilheir300 student350 stylist350 stylist2 345。
目はアイコンの y=262、左右の端は 28px でぼかして背景に溶かす（肩の切り口が丸の中に見えないように）。"""
import sys, numpy as np
from PIL import Image
# usage: mkicon.py k eye_y out portrait bg_icon
k=float(sys.argv[1]); ey=float(sys.argv[2]); out=sys.argv[3]; src=sys.argv[4]; bgsrc=sys.argv[5]
bgi=np.array(Image.open(bgsrc).convert('RGB')).astype(np.float32)
col=bgi[:, :3, :].mean(axis=1)  # 縦グラデ（左端の列）
bg=np.repeat(col[:,None,:],512,axis=1)
im=Image.open(src).convert('RGBa')
W,H=im.size; nw,nh=round(W*k),round(H*k)
sm=np.array(im.resize((nw,nh),Image.LANCZOS).convert('RGBA')).astype(np.float32)
# 左右の端を柔らかく消す（切り口が丸の中に見えないように）
F=28; ramp=np.ones(nw,np.float32); r=np.linspace(0,1,F); ramp[:F]=r; ramp[-F:]=r[::-1]
sm[...,3]*=ramp[None,:]
ox=round(256-W/2*k); oy=round(262-ey*k)
canvas=np.zeros((512,512,4),np.float32)
x0,y0=max(ox,0),max(oy,0); x1,y1=min(ox+nw,512),min(oy+nh,512)
canvas[y0:y1,x0:x1]=sm[y0-oy:y1-oy,x0-ox:x1-ox]
a=canvas[...,3:4]/255
res=canvas[...,:3]*a+bg*(1-a)
Image.fromarray(res.clip(0,255).astype(np.uint8)).save(out,'WEBP',quality=92,method=6)
