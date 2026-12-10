import sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
for p in sys.argv[1:]:
    a=np.array(Image.open(p).convert('RGBA')).astype(np.float32)
    al=a[...,3]; lum=a[...,:3]@np.array([.299,.587,.114],np.float32)
    tr=al<8
    # ignore image borders (cut at frame bottom/sides)
    tr[:, :2]=False; tr[:, -2:]=False; tr[-2:,:]=False
    d=nd.distance_transform_edt(~tr)
    h,w=al.shape
    yy,xx=np.mgrid[:h,:w]
    inner=(yy<h-12)&(xx>12)&(xx<w-12)
    r1=(d<=1.5)&~tr&inner&(al>=128); r2=(d>4)&(d<=7)&inner
    # local diff: compare rim lum with blurred interior lum
    wi=nd.gaussian_filter(r2.astype(np.float32),4); li=nd.gaussian_filter(lum*r2,4)/np.maximum(wi,1e-6)
    diff=(lum-li)[r1&(wi>0.05)]
    print(f"{p}\trim_minus_in={diff.mean():6.1f}\tlight_frac={(diff>40).mean()*100:5.1f}")
