import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
src,dst,mk=sys.argv[1],sys.argv[2],sys.argv[3]
D=float(sys.argv[4]) if len(sys.argv)>4 else 15
a=np.array(Image.open(src).convert('RGBA')).astype(np.float32)
al=a[...,3]; o=a[...,:3]
tr=al<8
lab,n=nd.label(tr); sizes=nd.sum(np.ones_like(al),lab,range(1,n+1))
bg=np.isin(lab,1+np.where(sizes>=20)[0])
d=nd.distance_transform_edt(~bg)
L=o@np.array([.299,.587,.114],np.float32); sat=o.max(-1)-o.min(-1)
wh=(~tr)&(sat<50)&(L>140)
wl,wn=nd.label(wh,structure=np.ones((3,3)))
ws=nd.sum(np.ones_like(al),wl,range(1,wn+1))
mind=nd.minimum(d,wl,range(1,wn+1))
ring=nd.binary_dilation(wh,iterations=2)&~wh
hair=((~tr)&((o[...,0]-o[...,2])>25)).astype(np.float32)
rl=np.where(ring, nd.grey_dilation(wl,size=(5,5)),0)
rc=nd.sum(np.ones_like(al),rl,range(1,wn+1)); hc=nd.sum(hair,rl,range(1,wn+1))
hf=hc/np.maximum(rc,1)
sel=np.zeros(wn+1,bool); sel[1:]=(ws<400)&(mind<=D)&(hf>0.3)
m=sel[wl]
m=nd.binary_dilation(m)&(~tr)&(L>110)&(sat<70)|m
al[m]=0
Image.fromarray(np.dstack([o,al]).clip(0,255).round().astype(np.uint8),'RGBA').save(dst,optimize=True)
vis=Image.open(src).convert('RGBA'); bgi=Image.new('RGBA',vis.size,(18,24,60,255)); bgi.alpha_composite(vis); v=np.array(bgi.convert('RGB')); v[m]=[0,255,0]; Image.fromarray(v).save(mk)
print(src,int(m.sum()),int(sel.sum()))
