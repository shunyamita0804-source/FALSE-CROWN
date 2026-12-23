# 立方体の3つの面に、はっきりした明暗を付ける（上＝明るい・左＝中・右＝暗い）。数えやすさのため
from PIL import Image
import numpy as np
def shade(f,o):
    a=np.asarray(Image.open(f).convert('RGBA')).astype(np.float32); H,W=a.shape[:2]; y,x=np.mgrid[0:H,0:W]; x=x-W/2+.5; y=y-H/2+.5
    top=y<-np.abs(x)*.577; left=(x<0)&~top; right=(x>=0)&~top
    v=np.where(top,1.04,np.where(left,.74,.47)); d=np.clip((y+np.abs(x)*.577)/100,0,1); v=v*np.where(top,1,1-.16*d)
    # 上の面は奥を少し暗く
    v=np.where(top,1.04-.10*np.clip((-y-40)/60,0,1),v)
    tint=np.where(top[...,None],(1,.985,.94),np.where(left[...,None],(1,.96,.9),(.88,.92,1.06)))
    a[...,:3]=np.clip(a[...,:3]*v[...,None]*tint,0,255); Image.fromarray(a.astype('uint8')).save(o)
for k in 'abc': shade(f'out/cube_{k}.png',f'out/cube_{k}2.png')
