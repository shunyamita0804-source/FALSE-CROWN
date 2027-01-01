# 座り絵（ひざ下で切れた大きい絵）に、歩き回る絵の座り姿から、すねと靴をつなぐ（2027-01-01）。大きい絵＝public/assets/ui/pk/seat（ポーカー用、卓に隠れる前提でひざ下まで）
# 実行：python3 tools/cbank_chair/seats.py . public/assets/cbank/seat
import sys,re,glob,os
from PIL import Image,ImageFilter
import numpy as np
R=sys.argv[1]; OUT=sys.argv[2]; os.makedirs(OUT,exist_ok=True)
ts=open(R+'/src/ui/games/pkstage.ts').read(); CUT={m[0]:float(m[1]) for m in re.findall(r"(npc_\w+): \{ sit: \[[^\]]*\], diag: \[[\d.]+, ([\d.]+)\]",ts)}
def pre(i): a=np.asarray(i.convert('RGBA')).astype(np.float64)/255; a[...,:3]*=a[...,3:]; return a
for id,c in CUT.items():
    A=f'{R}/public/assets/'; hi=pre(Image.open(f'{A}ui/pk/seat/{id}_sit_diag.webp')); lo=Image.open(f'{A}characters/{id}/sit_diag@2x.webp').convert('RGBA').crop((0,0,192,256)).convert('RGBa').resize((499,666),Image.LANCZOS).filter(ImageFilter.UnsharpMask(2.2,70,0)).convert('RGBA'); lo=pre(lo)
    y=c*2.6; h=hi.shape[0]
    # 実際の切れ目（不透明な所の下の端）
    rows=np.where((hi[...,3]>.5).sum(1)>6)[0]; y=min(y,rows.max()+1)
    b0,b1=int(y-22),int(y-7); w=np.clip((np.arange(h)-b0)/(b1-b0),0,1)[:,None,None]
    # すねの幅と位置のずれを、つなぎ目で合わせて、靴へ向けて元に戻す
    def edge(a): r=a[b0-4:b0+8,:,3]>.5; e=[(np.where(q)[0].min(),np.where(q)[0].max()) for q in r if q.any()]; return np.median(e,0)
    (hl,hr),(ll,lr)=edge(hi),edge(lo); X=np.arange(499)
    # 髪や裾が片側だけに写っている時は、そちらの端は見ず、反対の端のずれで動かす
    if abs(hl-ll)>30: hl=ll+(hr-lr)
    if abs(hr-lr)>30: hr=lr+(hl-ll)
    wl=lo.copy()
    for yy in range(b0-4,h):
        f=max(0,min(1,1-(yy-b1)/62)); f=f*f*(3-2*f); tl,tr=ll+(hl-ll)*f,lr+(hr-lr)*f; src=ll+(X-tl)*(lr-ll)/(tr-tl)
        for q in range(4): wl[yy,:,q]=np.interp(src,X,lo[yy,:,q],left=0,right=0)
    lo=wl
    # すねの色の差を、つなぐ帯の平均でそろえる（差は下へ行くほど消して、靴の色は変えない）
    H,L=hi[b0:b1],lo[b0:b1]; m=(H[...,3]>.95)&(L[...,3]>.95); d=(np.median(H[m],0)-np.median(L[m],0))[:3] if m.sum()>50 else np.zeros(3)
    k=np.clip(1-(np.arange(h)-b1)/40,0,1)[:,None,None]; lo2=lo.copy(); lo2[...,:3]=np.clip(lo[...,:3]+d*k*lo[...,3:],0,lo[...,3:])
    o=hi*(1-w)+lo2*w; u=o.copy(); u[...,:3]/=np.maximum(o[...,3:],1e-4)
    im=Image.fromarray((np.clip(u,0,1)*255).round().astype('uint8')).crop((66,20,446,666)); im=im.convert('RGBa').resize((304,517),Image.LANCZOS).convert('RGBA')
    im.save(f'{OUT}/{id}.webp',quality=88); print(id,round(y),'ずれ',round(hl-ll),round(hr-lr),[round(x,2) for x in d],im.getchannel('A').getbbox())
