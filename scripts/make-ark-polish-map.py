"""Walkable prototype B from the exact tile geometry; production backgrounds come later."""
import json,subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[1]
js="import('./src/matches/ark_deduction_layout.ts').then(m=>console.log(JSON.stringify({size:m.ARK2_SIZE,areas:m.ARK2_AREAS,routes:m.ARK2_CORRIDOR_ROUTES,blocks:m.ARK2_BLOCKS,tasks:m.ARK2_TASKS,passages:m.ARK2_PASSAGES,floor:Array.from({length:m.ARK2_SIZE.h},(_,y)=>Array.from({length:m.ARK2_SIZE.w},(_,x)=>+m.ark2Floor({x,y})))})))"
g=json.loads(subprocess.check_output(['node','--experimental-strip-types','-e',js],cwd=root))
T=32;im=Image.new('RGB',(g['size']['w']*T,g['size']['h']*T),'#111a26');d=ImageDraw.Draw(im)
font=ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',25)
# Rooms are visibly irregular; walls exactly follow the collision tile grid.
for y,row in enumerate(g['floor']):
 for x,on in enumerate(row):
  if not on:continue
  a=next((a for a in g['areas'] if a['rect'][0]<=x<=a['rect'][2] and a['rect'][1]<=y<=a['rect'][3]),None)
  c=('#2c3c4d' if a is None else {'lounge':'#554b43','library':'#403f54','medical':'#3a545b','storage':'#544d40','garden':'#344f43','lab':'#384b61','power':'#55513b'}[a['id']])
  d.rectangle((x*T,y*T,(x+1)*T,(y+1)*T),fill=c,outline='#ffffff0a' if False else '#46515d',width=1)
  for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)]:
   X,Y=x+dx,y+dy
   if not(0<=Y<len(g['floor']) and 0<=X<len(row) and g['floor'][Y][X]):
    if dx:d.line(((x+(dx>0))*T,y*T,(x+(dx>0))*T,(y+1)*T),fill='#b5a27c',width=4)
    else:d.line((x*T,(y+(dy>0))*T,(x+1)*T,(y+(dy>0))*T),fill='#b5a27c',width=4)
# Secret routes are dark service floors, revealed through personal movement and fog.
for p in g['passages']:
 trunk=80 if len(p['exits'])==3 else 1
 top=min(e['y'] for e in p['exits']);bottom=max(e['y'] for e in p['exits'])
 d.line(((trunk+.5)*T,(top+.5)*T,(trunk+.5)*T,(bottom+.5)*T),fill='#252b38',width=22)
 for e in p['exits']:d.line(((trunk+.5)*T,(e['y']+.5)*T,(e['x']+.5)*T,(e['y']+.5)*T),fill='#252b38',width=22)
for i,b in enumerate(g['blocks']):
 x,y,X,Y=b;a=next(a for a in g['areas'] if a['rect'][0]<=x<=a['rect'][2] and a['rect'][1]<=y<=a['rect'][3])
 fill={'library':'#795d48','garden':'#588868','medical':'#b5c8cc','lounge':'#8b6c56','power':'#8b8156'}.get(a['id'],'#657888')
 d.rounded_rectangle((x*T,y*T,(X+1)*T,(Y+1)*T),12,fill=fill,outline=a['color'],width=3)
 if a['id']=='library':
  for yy in range(y*T+10,(Y+1)*T-5,20):
   for xx in range(x*T+7,(X+1)*T-6,11):d.rectangle((xx,yy,xx+6,yy+13),fill=['#e3c485','#8ca9a2','#aa6c64'][xx%3])
for a in g['areas']:
 x,y,X,Y=a['rect'];cx=(x+X+1)*T/2
 d.rounded_rectangle((cx-160,y*T+10,cx+160,y*T+55),6,fill='#162332',outline=a['color'],width=2)
 d.text((cx,y*T+32),a['name'],font=font,anchor='mm',fill=a['color'])
im.save(root/'public/assets/maps/1f/ark_exploration.png',optimize=True);print('Prototype B background',im.size)
