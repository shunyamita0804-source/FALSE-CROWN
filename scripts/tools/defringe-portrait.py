"""Remove white matte fringe from cut-out portraits.
usage: defringe.py in out [--report]"""
import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
B=3
def run(src, dst=None):
    im=Image.open(src).convert('RGBA')
    a=np.array(im).astype(np.float32)
    al=a[...,3]; rgb=a[...,:3]
    transp=al<8
    dist=nd.distance_transform_edt(~transp)
    band=(dist<=B)&~transp
    core=(dist>B)&(dist<=B+6)&(al>=250)
    # normalized convolution of core colours
    w=nd.gaussian_filter(core.astype(np.float32),2.5)
    f=np.stack([nd.gaussian_filter(rgb[...,i]*core,2.5) for i in range(3)],-1)/np.maximum(w,1e-6)[...,None]
    _,idx=nd.distance_transform_edt(~core,return_indices=True)
    near=rgb[idx[0],idx[1]]
    f=np.where((w>0.05)[...,None],f,near)
    W=255.0
    fw=f-W; cw=rgb-W
    n2=(fw*fw).sum(-1)
    t=np.clip((cw*fw).sum(-1)/np.maximum(n2,1),0,1)
    resid=np.linalg.norm(cw-t[...,None]*fw,axis=-1)
    lum=lambda x:x@np.array([.299,.587,.114])
    fr=band&(n2>60**2)&(lum(rgb)>lum(f)+12)&(resid<40)&(t<0.97)
    out=a.copy()
    if fr.any():
        tt=t[fr]
        un=np.clip((rgb[fr]-(1-tt)[:,None]*W)/np.maximum(tt,0.05)[:,None],0,255)
        un=np.where((tt<0.4)[:,None],f[fr],un)
        out[...,:3][fr]=un
        out[...,3][fr]=al[fr]*np.clip(tt*1.1,0,1)
    # specks: small components detached from the body
    lab,n=nd.label(out[...,3]>=8)
    sp=0
    if n>1:
        sizes=nd.sum(np.ones_like(al),lab,range(1,n+1))
        big=sizes.max()
        for i,s in enumerate(sizes,1):
            if s<min(150,big*0.01):
                m=lab==i; out[...,3][m]=0; sp+=int(s)
    out[...,3][out[...,3]<8]=0
    if dst:
        o=Image.fromarray(np.clip(out,0,255).round().astype(np.uint8),'RGBA')
        if dst.endswith('.webp'): o.save(dst,'WEBP',quality=90,method=6)
        else: o.save(dst,optimize=True)
    return int(fr.sum()), sp, int(band.sum())
if __name__=='__main__':
    src=sys.argv[1]; dst=sys.argv[2] if len(sys.argv)>2 and sys.argv[2]!='-' else None
    fr,sp,b=run(src,dst)
    print(f"{src}\tfringe={fr}\tband={b}\tpct={100*fr/max(b,1):.1f}\tspeck={sp}")
