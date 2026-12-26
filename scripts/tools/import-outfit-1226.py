#!/usr/bin/env python3
"""石油王の娘・人気アイドル歌手（女）の服の描き直し（W1・W2、2026-12-26 納品）を、ゲームの絵に切り分けて入れる。
本人「特に課金キャラはしっかりしていないと大変です」。止まる・歩く・座るでドレスの形が違っていたのを、6 枚とも描き直してもらった物。

納品は赤紫の背景で、歩く絵は全体に赤紫がかぶり、位置も 1〜32px ずれていた。ここで直すこと：
1. 赤紫を抜く（ふちに混ざった色は、内側の近い色を手がかりに引く）
2. コマごとに、元の絵（合格済みの歩き）の輪郭といちばん重なる位置へ合わせる（SH）
3. 元の絵の同じ場所の色と比べて、赤紫かぶりを戻す
4. 髪の先・裾の裏に染みた赤紫を、近くの普通の色へ寄せる
元の絵と納品：resources/characters_original/outfit_1226/<人>/（ref_*.webp・delivered_*.png）。要 numpy・Pillow・scipy。
入れた後に lock-walk-head.py で頭を 1 つにそろえる（4 枚の歩く絵）。
使い方: python3 scripts/tools/import-outfit-1226.py [--apply]（付けなければ /tmp/outfit_1226 に書くだけ）
"""
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ni

SRC = 'resources/characters_original/outfit_1226/'
OUT = 'public/assets/characters/'
P = {'W1': 'hero_f_oilheir', 'W2': 'hero_f_artist'}
KINDS = ('stand', 'stand_diag', 'walk', 'walk_diag', 'sit', 'sit_diag')
RAW = {}
def rgb2lab(a):
    a=np.clip(a,0,255)/255; l=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
    x=l@np.array([[.4124,.3576,.1805],[.2126,.7152,.0722],[.0193,.1192,.9505]]).T/np.array([.95047,1,1.08883])
    f=np.where(x>.008856,np.cbrt(np.maximum(x,0)),7.787*x+16/116)
    return np.stack([116*f[...,1]-16,500*(f[...,0]-f[...,1]),200*(f[...,1]-f[...,2])],-1)
def lab2rgb(L):
    y=(L[...,0]+16)/116; f=np.stack([y+L[...,1]/500,y,y-L[...,2]/200],-1)
    x=np.where(f>.2068966,f**3,(f-16/116)/7.787)*np.array([.95047,1,1.08883])
    l=np.clip(x@np.array([[3.2406,-1.5372,-.4986],[-.9689,1.8758,.0415],[.0557,-.2040,1.0570]]).T,0,1)
    return 255*np.where(l<=.0031308,l*12.92,1.055*l**(1/2.4)-.055)
def key(path,s):
    """赤紫の背景を抜く。s＝絵の倍率。ふち（背景から s*2 画素）は、内側の近い色を手がかりに混ざった赤紫を引く"""
    a=np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    m=np.minimum(a[...,0],a[...,2])-a[...,1]; M=np.median(a[m>225],axis=0); mb=min(M[0],M[2])-M[1]
    bg=m>mb*.8; d=ni.distance_transform_edt(~bg); w=2.0*s
    core=(d>w)&(m<45)
    _,ix=ni.distance_transform_edt(~core,return_indices=True); near=a[ix[0],ix[1]]
    near=np.where(core[...,None],a,near)
    nd=ni.distance_transform_edt(~core)
    v=near-M; al=np.clip(((a-M)*v).sum(-1)/np.maximum((v*v).sum(-1),1),0,1)
    mn=np.minimum(near[...,0],near[...,2])-near[...,1]
    # 赤紫らしさだけから見た濃さも使い、線の黒などで薄くならないようにする
    al2=1-np.clip((m-np.maximum(mn,0))/(mb-np.maximum(mn,0)),0,1)
    al=np.where(core,1,np.minimum(1,np.maximum(al*.5+al2*.5,al2*.9))); al=np.where(bg,0,al); al=np.clip((al-.06)/.88,0,1); al=al*np.clip((1-m/mb)/.5,0,1)
    F=(a-(1-al[...,None])*M)/np.maximum(al[...,None],.15); F=np.where((al<.25)[...,None],near,F); F=np.clip(F,0,255)
    lf,ln=rgb2lab(F),rgb2lab(near); band=(~core)
    k=np.clip(1-(d-0.8*s)/(1.4*s),.0,1)*.85*band
    lf[...,1:]=lf[...,1:]*(1-k[...,None])+ln[...,1:]*k[...,None]
    F=np.where(band[...,None],lab2rgb(lf),F)
    mm=np.minimum(F[...,0],F[...,2])-F[...,1]; ex=np.clip(mm-np.maximum(mn,0)-4,0,None)*band
    F[...,0]-=ex; F[...,2]-=ex
    lab,n=ni.label(al>.3); sz=np.bincount(lab.ravel()); keep=ni.binary_dilation((lab>0)&(sz[lab]>40*s*s),iterations=2)
    return np.dstack([np.clip(F,0,255),al*keep*255]).astype(np.float32)
def down(p):
    h,w=p.shape[:2]; al=p[...,3:]/255; q=np.dstack([p[...,:3]*al,al*255]).astype(np.float32)
    o=np.dstack([np.asarray(Image.fromarray(q[...,i].copy()).resize((w//2,h//2),Image.LANCZOS)) for i in range(4)])
    A=np.clip(o[...,3:],0,255); return np.dstack([np.clip(o[...,:3]/np.maximum(A/255,.02),0,255),A])
def img(p): return Image.fromarray(np.clip(p+.5,0,255).astype(np.uint8),'RGBA')
def sheets(no):
    S={}; st=key(SRC+f'{P[no]}/delivered_1_stand.png',2)
    for r,k in enumerate(('stand','stand_diag')):
        o=np.zeros((256,768,4),np.float32); top=14+512*r; o[6:250]=down(st[top:top+488]); S[k]=o
    si=down(key(SRC+f'{P[no]}/delivered_3_sit.png',2)); S['sit'],S['sit_diag']=si[:256],si[256:]
    w=key(SRC+f'{P[no]}/delivered_2_walk.png',1); S['walk'],S['walk_diag']=w[:,:768],w[:,768:]
    return S

# 位置合わせ（右・下へずらす量）
SH={'W1':{},'W2':{('walk',r,c):(0,-1) for r in range(4) for c in range(4)}}
SH['W1'].update({('walk',0,1):(-1,0),('walk',2,1):(-1,0),('walk',2,3):(-1,0),('walk',0,0):(0,-1),('walk_diag',1,1):(1,0),('walk_diag',1,3):(1,1),('walk_diag',3,1):(-1,0)})
for k in ((2,1),(2,3)): SH['W2'][('walk',)+k]=(0,0)
for c in range(4): SH['W2'][('walk',0,c)]=(0,0)
SH['W2'][('walk',3,1)]=(-1,-1); SH['W2'][('sit_diag',0,3)]=(-1,0)
dg=[[-1,1,-1,1],[0,0,0,0],[-1,-1,0,-1],[-1,0,0,0]]
for r in range(4):
    for c in range(4): SH['W2'][('walk_diag',r,c)]=(-32 if (r,c)!=(2,3) else -31,dg[r][c])
def cells(no,k,wide=None):
    p=RAW[no][k]; full=p
    if k=='walk_diag':  # 左隣（まっすぐの列）にはみ出した分も拾う
        full=np.concatenate([RAW[no]['walk'],p],1)
    off=full.shape[1]-768; out={}
    for r in range(p.shape[0]//256):
        row=np.pad(full[r*256:r*256+256],((8,8),(64,64),(0,0)))
        lab,n=ni.label(row[...,3]>60)
        for c in range(4):
            dx,dy=SH[no].get((k,r,c),(0,0)); x=64+off+c*192+dx; y=8+dy
            cell=row[y:y+256,x:x+192].copy(); l=lab[y:y+256,x:x+192]
            ids=np.bincount(l.ravel(),minlength=n+1); ids[0]=0; main=ids.argmax()
            keep=ni.binary_dilation((l==main)|((l>0)&(ids[l]<ids[main]*.08)&(ids[l]>30)),iterations=2)
            cell[...,3]*=keep; out[r,c]=cell
    return out
def orig(f,k):
    o=np.asarray(Image.open(SRC+f'{f}/ref_{k}@2x.webp').convert('RGBA')).astype(np.float32)
    return {(r,c):o[r*256:r*256+256,c*192:c*192+192] for r in range(o.shape[0]//256) for c in range(4)}

def fit(no,k,verbose=1):
    """元の絵（合格済みの色）との同じ場所の画素どうしで、色のずれ（赤紫かぶり）を戻す式を求める"""
    f=P[no]; n,o=cells(no,k),orig(f,k); X=[];Y=[]
    for key_ in n:
        a,b=n[key_],o[key_]; w=ni.binary_erosion((a[...,3]>250)&(b[...,3]>250),iterations=2)
        A=np.dstack([ni.gaussian_filter(a[...,i],1.6) for i in range(3)]); B=np.dstack([ni.gaussian_filter(b[...,i],1.6) for i in range(3)])
        X.append(A[w][::3]);Y.append(B[w][::3])
    X=np.concatenate(X)/255;Y=np.concatenate(Y)/255
    def feat(x): return np.column_stack([np.ones(len(x)),x,x[:,0]*x[:,1],x[:,1]*x[:,2],x[:,0]*x[:,2],x**2])
    F=feat(X); w=np.ones(len(X))
    for _ in range(25):
        lam=np.eye(F.shape[1])*len(X)*1e-4; c=np.linalg.solve((F*w[:,None]).T@F+lam,(F*w[:,None]).T@Y+lam@np.vstack([np.zeros(3),np.eye(3),np.zeros((6,3))]))
        e=np.linalg.norm(F@c-Y,axis=1); w=1/(1+(e/.05)**2)
    if verbose: print(no,k,'直す前',round(np.median(np.linalg.norm(X-Y,axis=1))*255,1),'後',round(np.median(e)*255,1))
    return lambda p:np.dstack([np.clip((feat(p[...,:3].reshape(-1,3)/255)@c).reshape(p.shape[:2]+(3,))*255,0,255),p[...,3]])

def clean(p,no,k):
    p=p.copy(); A=p[...,3]; op=A>40; d=ni.distance_transform_edt(np.pad(op,1))[1:-1,1:-1]
    L=rgb2lab(p[...,:3]); l,a,b=L[...,0].copy(),L[...,1].copy(),L[...,2].copy()
    # 赤紫が染みた所（髪の先・裾の裏）：近くの普通の色へ寄せる。明暗はそのまま
    pink=op&(d<13)&(((l<74)&(a>11)&(b<a*1.0)&~((b<1)&(a<13)&(l>58)))|((l<50)&(a>3)&(b<a*.7)))
    soft=op&(d<13)&(l<74)&(a>12)&(b<a*1.35)&(np.hypot(a,b)>20)
    bad=pink|soft
    bad=ni.binary_dilation(bad,iterations=1)&op&(d<14)&(a>2)&(b<a*1.6)
    good=op&~ni.binary_dilation(bad)&(d>1.6)
    ix=ni.distance_transform_edt(~good,return_indices=True)[1]
    sm=[ni.gaussian_filter(np.where(good,c,0),1.2)/np.maximum(ni.gaussian_filter(good.astype(float),1.2),.05) for c in (a,b)]
    ta,tb=sm[0][ix[0],ix[1]],sm[1][ix[0],ix[1]]
    if no=='W2':  # 髪に染みた分は、リボンでなく髪の色から取る
        hair=good&(a>4)&(a<19)&(b>11)&(b<26)&(l<76); jx=ni.distance_transform_edt(~hair,return_indices=True)[1]
        yy=np.arange(p.shape[0])[:,None]; hz=yy<(175 if k.startswith('sit') else 152)
        ta,tb=np.where(hz,a[jx[0],jx[1]],ta),np.where(hz,b[jx[0],jx[1]],tb)
    g0=good; sx=ix; sk=(l[sx[0],sx[1]]>74)&(a[sx[0],sx[1]]>4.5)&(b[sx[0],sx[1]]>8)&(b[sx[0],sx[1]]<17.5)&(l>45)&(b>0)
    if no=='W2': bad=bad&~((l>68)&(b<7)&(a<16))  # リボン
    bad=bad&~sk  # 唇・ほおの赤みは残す
    cap=np.where((ta<-4)&(l>38),.25,1); L[...,1]=np.where(bad,ta*cap,a); L[...,2]=np.where(bad,tb*cap,b)
    # ふち1画素の色のにじみ
    inner=op&(d>2.4); ix=ni.distance_transform_edt(~inner,return_indices=True)[1]; na,nb=L[...,1][ix[0],ix[1]],L[...,2][ix[0],ix[1]]
    y=np.arange(p.shape[0])[:,None]; gold=(no=='W2')&(L[...,2]>14)&(L[...,1]>0)&(y>150)&(y<215)
    band=(A>0)&(d<=2.0)&~gold; dev=np.hypot(L[...,1]-na,L[...,2]-nb); t=np.clip((dev-5)/8,0,1)*band*~((na<-4)&(l>38))
    L[...,1]+=(na-L[...,1])*t; L[...,2]+=(nb-L[...,2])*t
    # 緑がかった髪の先（赤紫を引きすぎた所）は、髪の茶へ戻す
    hu=op&(L[...,2]>9)&(L[...,1]<.45*L[...,2])&((d<14) if no=='W2' else ((d<5)&(L[...,1]>-4)))&(L[...,0]<86)
    if k in('stand','stand_diag','sit','sit_diag') and no=='W1': hu=hu&False
    L[...,1]=np.where(hu,.45*L[...,2],L[...,1]); bad=bad|hu
    p[...,:3]=np.where((bad|band)[...,None],np.clip(lab2rgb(L),0,255),p[...,:3])
    # 脚のすき間に残った背景の色
    yy=np.arange(p.shape[0])[:,None]; low=yy>(206 if no=='W1' else 214)
    LL=rgb2lab(p[...,:3]); gap=low&(LL[...,2]<-7)&(no=='W1'); red=low&~gap&(LL[...,1]>13)&(LL[...,2]<LL[...,1]*.9)
    LL[...,1]=np.where(red,8,LL[...,1]); LL[...,2]=np.where(red,12,LL[...,2]); p[...,:3]=np.where(red[...,None],np.clip(lab2rgb(LL),0,255),p[...,:3])
    A=np.where(gap,0,A)
    p[...,3]=np.where(A<10,0,A); return p

# 石油王の娘の、奥の手のこぶしに残る赤と緑のむら（肌色にそろえる）：絵・行・列・範囲
FIST = {('walk', 2, 2): (55, 121, 82, 148), ('walk', 3, 0): (114, 121, 137, 148),
        ('walk_diag', 0, 0): (125, 133, 146, 158), ('walk_diag', 1, 0): (55, 133, 75, 158)}


def finish(p, no, k, q):
    """残った小さな色のむら。アイドルの髪先の赤紫と、石油王の娘のこぶし"""
    L = rgb2lab(p[..., :3])
    y, x = np.mgrid[0:p.shape[0], 0:p.shape[1]]
    if no == 'W2':
        t = (y > 100) & (y < (188 if k.startswith('sit') else 165)) & (L[..., 0] < 66) & (L[..., 1] > 9) & (L[..., 2] < L[..., 1] * 1.25)
        L[..., 1] = np.where(t, 9.5, L[..., 1])
        L[..., 2] = np.where(t, 14, L[..., 2])
    elif no == 'W1' and (k, *q) in FIST:
        x0, y0, x1, y1 = FIST[(k, *q)]
        t = (x >= x0) & (x < x1) & (y >= y0) & (y < y1) & (L[..., 0] > 52) & (L[..., 1] > -7)
        L[..., 1] = np.where(t, 8, L[..., 1])
        L[..., 2] = np.where(t, 12, L[..., 2])
    else:
        return p
    p[..., :3] = np.where(t[..., None], np.clip(lab2rgb(L), 0, 255), p[..., :3])
    return p


if __name__ == '__main__':
    root = OUT if '--apply' in sys.argv else '/tmp/outfit_1226/'
    for no, f in P.items():
        RAW[no] = sheets(no)
        for k in KINDS:
            g = fit(no, k)
            cs = {q: finish(clean(g(v), no, k), no, k, q) for q, v in cells(no, k).items()}
            rows = 1 + max(r for r, _ in cs)
            o = np.vstack([np.hstack([cs[r, c] for c in range(4)]) for r in range(rows)])
            os.makedirs(f'{root}{f}', exist_ok=True)
            img(o).save(f'{root}{f}/{k}@2x.webp', quality=92, alpha_quality=100, method=6, exact=False)
