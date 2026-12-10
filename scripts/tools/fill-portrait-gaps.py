import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
R=int(sys.argv[1]); MAXS=int(sys.argv[2]); src=sys.argv[3]; dst=sys.argv[4]
a=np.array(Image.open(src).convert('RGBA')).astype(np.float32)
al=a[...,3]; op=al>=128
st=nd.generate_binary_structure(2,1)
st=nd.iterate_structure(st,R)
pad=R+2
opp=np.pad(op,pad)
cl=nd.binary_closing(opp,structure=st)[pad:-pad,pad:-pad]
diff=cl&~op
lab,n=nd.label(diff)
sizes=nd.sum(np.ones_like(al),lab,range(1,n+1)) if n else np.array([])
keep=np.zeros(n+1,bool); keep[1:]=sizes<=MAXS
m=keep[lab]
m=m|(nd.binary_dilation(m)&(al<250))
src_ok=(~m)&(al>=250)
w=nd.uniform_filter(src_ok.astype(np.float32),5)
for i in range(3):
    c=nd.uniform_filter(a[...,i]*src_ok,5)/np.maximum(w,1e-6)
    a[...,i]=np.where(m&(w>0.01),c,a[...,i])
a[...,3]=np.where(m,np.maximum(al,255*(w>0.01)),al)
out=Image.fromarray(a.clip(0,255).round().astype(np.uint8),'RGBA')
if dst.endswith('.webp'): out.save(dst,'WEBP',quality=90,method=6)
else: out.save(dst,optimize=True)
print(src,n,int(m.sum()))
