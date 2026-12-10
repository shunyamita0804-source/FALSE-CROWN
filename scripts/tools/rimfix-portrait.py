import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
src,dst=sys.argv[1],sys.argv[2]
a=np.array(Image.open(src).convert('RGBA')).astype(np.float32)
al=a[...,3]; rgb=a[...,:3]
tr=al<8
lab,n=nd.label(tr); sizes=nd.sum(np.ones_like(al),lab,range(1,n+1))
outer_bg=np.isin(lab,1+np.where(sizes>=20)[0])
d=nd.distance_transform_edt(~outer_bg)
core=(d>3)&(d<=9)&(al>=250)
w=nd.gaussian_filter(core.astype(np.float32),2.0)
f=np.stack([nd.gaussian_filter(rgb[...,i]*core,2.0) for i in range(3)],-1)/np.maximum(w,1e-6)[...,None]
_,idx=nd.distance_transform_edt(~core,return_indices=True)
f=np.where((w>0.05)[...,None],f,rgb[idx[0],idx[1]])
L=lambda x:x@np.array([.299,.587,.114],np.float32)
sat=lambda x:x.max(-1)-x.min(-1)
rim=(~tr)&(d<=2.5)
light=rim&((L(rgb)>L(f)+6)|(sat(rgb)<sat(f)*0.7))
outer=light&(d<=1.5)
rgb[light]=f[light]; rgb[outer]=f[outer]*0.85
o=a[...,:3]
whiteish=(~tr)&(d<=4)&(sat(o)<45)&(L(o)>140)
dust=(~tr)&(al<160)&(sat(o)<25)&(d<=2.5)
al[whiteish|dust]=0
# remove now-isolated tiny bits
lab2,n2=nd.label(al>=8)
if n2>1:
    s2=nd.sum(np.ones_like(al),lab2,range(1,n2+1))
    small=np.isin(lab2,1+np.where(s2<30)[0]); al[small]=0
out=np.dstack([rgb,al]).clip(0,255).round().astype(np.uint8)
Image.fromarray(out,'RGBA').save(dst,optimize=True)
print(src,int(light.sum()),int(whiteish.sum()),int(dust.sum()))
