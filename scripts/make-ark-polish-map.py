"""Prototype map, generated from the exact walk/sight geometry (no production illustration)."""
import json,subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[1]
js="import('./src/matches/ark_deduction_layout.ts').then(m=>console.log(JSON.stringify({size:m.ARK2_SIZE,areas:m.ARK2_AREAS,halls:m.ARK2_HALLS,gates:m.ARK2_GATES,blocks:m.ARK2_BLOCKS})))"
g=json.loads(subprocess.check_output(['node','--experimental-strip-types','-e',js],cwd=root))
T=32
im=Image.new('RGB',(g['size']['w']*T,g['size']['h']*T),'#0e1822');d=ImageDraw.Draw(im)
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13)
for a in g['halls']:
 x,y,X,Y=a['rect'];d.rectangle((x*T,y*T,(X+1)*T,(Y+1)*T),fill='#465465',outline='#718193',width=2)
for a in g['gates']:
 x,y,X,Y=a;d.rectangle((x*T,y*T,(X+1)*T,(Y+1)*T),fill='#6d7067');d.line((x*T,y*T,(X+1)*T,y*T),fill='#d9bc7a',width=3)
cs=['#46515a','#544a3b','#3c5861','#344861','#385847','#5b533c']
labels=['LOUNGE','STORAGE','MEDICAL','LABORATORY','GREENHOUSE','POWER ROOM']
for i,a in enumerate(g['areas']):
 x,y,X,Y=a['rect'];d.rectangle((x*T,y*T,(X+1)*T,(Y+1)*T),fill=cs[i],outline=a['color'],width=3)
 for xx in range(x,X+1):d.line((xx*T,y*T,xx*T,(Y+1)*T),fill='#51606a')
 for yy in range(y,Y+1):d.line((x*T,yy*T,(X+1)*T,yy*T),fill='#51606a')
 d.rounded_rectangle((x*T+9,y*T+6,(X+1)*T-9,y*T+36),6,fill='#172937',outline=a['color'])
 d.text(((x+X+1)*T/2,y*T+21),labels[i],font=font,anchor='mm',fill=a['color'])
 for j,b in enumerate(g['blocks'][i*2:i*2+2]):
  bx,by,bX,bY=b;d.rounded_rectangle((bx*T,by*T,(bX+1)*T,(bY+1)*T),8,fill='#17212c',outline=a['color'],width=3)
  if i==4:
   for cx in range(bx,bX+1):
    for cy in range(by,bY+1,2):d.ellipse((cx*T+4,cy*T+4,cx*T+T-4,cy*T+T-4),fill='#57896b',outline='#abd0a7')
  elif i==0:
   for cy in range(by,bY+1):d.rounded_rectangle((bx*T+6,cy*T+6,(bX+1)*T-6,(cy+1)*T-6),5,fill='#947a5c')
  elif i==2:
   for cx in range(bx,bX+1,2):d.rounded_rectangle((cx*T+5,by*T+5,(cx+1)*T+15,(bY+1)*T-5),5,fill='#bacdd1')
  else:
   for cy in range(by,bY+1):d.rectangle((bx*T+5,cy*T+6,(bX+1)*T-5,(cy+1)*T-6),fill='#5d6c7c',outline=a['color'])
 for px,py in [(x+1,y+2),(x+10,y+2),(x+1,y+10)]:d.rounded_rectangle((px*T-3,py*T-5,(px+1)*T+3,(py+1)*T-2),3,fill='#88734d',outline='#dfcb8e',width=2)
# The background is half the world resolution; Phaser scales smoothly, labels stay sharp overlays.
im.save(root/'public/assets/maps/1f/ark_exploration.png',optimize=True)
print(im.size)
