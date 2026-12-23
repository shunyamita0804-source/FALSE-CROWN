"""会議の画面（ui/games/cgmeet.ts）の相方の絵を作る：アップ絵 portrait_<表情>.webp の切れた肩を両端まで続け、meet_<表情>.webp に書き出す。
使い方：python3 tools/meet_portraits/make.py [npc_xx …]（numpy・scipy・Pillow が要る。省くと全員）"""
import sys,os
from shoulder import extend
from PIL import Image
from multiprocessing import Pool
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/assets/characters/')
IDS=[d for d in sorted(os.listdir(R)) if d.startswith('npc_') and os.path.exists(f'{R}{d}/portrait_normal.webp')]
EX=['normal','smile','think','surprise','smirk','wary','sad']
def go(i):
    n=Image.open(f'{R}{i}/portrait_normal.webp').convert('RGBA'); out=[]
    for e in EX:
        f=f'{R}{i}/portrait_{e}.webp'
        if not os.path.exists(f): out.append((i,e,'NONE')); continue
        im=Image.open(f).convert('RGBA')
        if im.size!=n.size or n.size!=(768,1024): out.append((i,e,im.size)); continue
        extend(im,n).resize((583,580),Image.LANCZOS).save(f'{R}{i}/meet_{e}.webp',quality=80,method=6)
    return out
if __name__=='__main__':
    ids=sys.argv[1:] or IDS
    with Pool(4) as p:
        for o in p.map(go,ids):
            if o: print(o)
