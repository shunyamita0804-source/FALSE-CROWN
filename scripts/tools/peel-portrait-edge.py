"""Peel the dirty outer edge of a cut-out: shrink alpha ~P px with a soft ramp, recolour the new rim from inside,
drop specks and white pockets."""
import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
src,dst=sys.argv[1],sys.argv[2]; P=float(sys.argv[3]) if len(sys.argv)>3 else 1.5
a=np.array(Image.open(src).convert('RGBA')).astype(np.float32)
al=a[...,3]; o=a[...,:3].copy()
L=lambda x:x@np.array([.299,.587,.114],np.float32); sat=lambda x:x.max(-1)-x.min(-1)
h,w=al.shape
# 1) whiteish background pockets glued to hair -> make transparent first
tr=al<8
whp=(sat(o)<50)&(L(o)>140)&~tr
wl,wn=nd.label(whp,structure=np.ones((3,3)))
if wn:
    ws=nd.sum(np.ones_like(al),wl,range(1,wn+1))
    dtr=nd.distance_transform_edt(~tr)
    mind=nd.minimum(dtr,wl,range(1,wn+1))
    ring=nd.binary_dilation(whp,iterations=2)&~whp
    rl=np.where(ring,nd.grey_dilation(wl,size=(5,5)),0)
    hair=((~tr)&((o[...,0]-o[...,2])>25)).astype(np.float32)
    rc=nd.sum(np.ones_like(al),rl,range(1,wn+1)); hc=nd.sum(hair,rl,range(1,wn+1))
    sel=np.zeros(wn+1,bool); sel[1:]=(ws<400)&(mind<=15)&(hc/np.maximum(rc,1)>0.3)
    al[sel[wl]]=0
# 2) mask of solid foreground; drop specks (<80px) not attached to body
fg=al>=128
lab,n=nd.label(fg,structure=np.ones((3,3)))
if n>1:
    s=nd.sum(np.ones_like(al),lab,range(1,n+1)); fg&=~np.isin(lab,1+np.where(s<80)[0])
# fill tiny holes (<=12px) in fg
hl,hn=nd.label(~fg)
if hn:
    hs=nd.sum(np.ones_like(al),hl,range(1,hn+1)); fg|=np.isin(hl,1+np.where(hs<=12)[0])
# image borders: treat outside as foreground where fg touches border (cut by frame) so we don't peel there
fgp=np.pad(fg,4,mode='edge')
d=nd.distance_transform_edt(fgp)[4:-4,4:-4]   # distance to background, inside fg
na=np.clip((d-P)/1.5,0,1)*255
# keep original partial alpha only inside
na=np.minimum(na,np.where(fg,255,0))
na=np.minimum(na,nd.gaussian_filter(na,0.7)*1.15)
# 3) recolour pixels within 4px of the new edge from the interior
core=(d>P+4)&(d<=P+10)
wc=nd.gaussian_filter(core.astype(np.float32),2)
f=np.stack([nd.gaussian_filter(o[...,i]*core,2) for i in range(3)],-1)/np.maximum(wc,1e-6)[...,None]
_,idx=nd.distance_transform_edt(~core,return_indices=True)
f=np.where((wc>0.05)[...,None],f,o[idx[0],idx[1]])
band=(na>0)&(d<=P+3.5)
bad=band&((L(o)>L(f)+4)|(sat(o)<sat(f)*0.75))
o[bad]=f[bad]
outer=(na>0)&(d<=P+1.5)
o[outer]=np.minimum(o[outer],f[outer]*0.9)
out=np.dstack([o,na]).clip(0,255).round().astype(np.uint8)
Image.fromarray(out,'RGBA').save(dst,optimize=True)
print(src,'specks/holes done; peeled',P)
