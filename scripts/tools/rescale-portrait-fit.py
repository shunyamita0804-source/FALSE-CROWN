"""新5人のアップ絵を、頭のてっぺんが切れないように拡大し直す（2026-12-10 本人「セリーヌが全部頭がちょん切れてる」）。
#368 の rescale-portrait.py（目の高さを固定して拡大）では髪の上が枠の外に出た。拡大前の絵から1回で作り直す（重ねがけ禁止）。
使い方: python3 scripts/tools/rescale-portrait-fit.py <倍率> <今のずれoy> <拡大前フォルダ> <出力フォルダ>
  y' = 倍率*y + oy。キャラごとの基準 oy を、髪の上端の中央値が約10px になる位置まで下げ（顔の大きさは変えない）、
  髪が高い表情だけは上端が10px になるまでさらに下げる（最大 +55px。自己紹介の枠は上 2% を切るので余白は 10px（切れ目は約8px））。出力は WebP（quality 92）。
"""
import sys, glob, os
import numpy as np
from PIL import Image
s=float(sys.argv[1]); cur=int(sys.argv[2]); src=sys.argv[3]; dst=sys.argv[4]
M=10; CAP=55
files=sorted(glob.glob(src+'/portrait_*'))
def top(im): return int(np.where((np.array(im.convert('RGBA'))[:,:,3]>40).any(1))[0][0])
ims={p:Image.open(p).convert('RGBA') for p in files}
tops={p:top(im) for p,im in ims.items()}
med=sorted(tops.values())[len(tops)//2]
base=max(cur, round(M-s*med))
for p,im in ims.items():
    oy=min(max(base, round(M-s*tops[p])), cur+CAP)
    W,H=im.size
    big=im.convert('RGBa').resize((round(W*s),round(H*s)),Image.LANCZOS).convert('RGBA')
    ox=round(W/2-W/2*s)
    out=big.crop((-ox,-oy,-ox+W,-oy+H))
    name=os.path.splitext(os.path.basename(p))[0]+'.webp'
    out.save(os.path.join(dst,name),'WEBP',quality=92,method=6)
    print(name,'oy',oy,'top',round(oy+s*tops[p]))
