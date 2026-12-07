"""Generate a discussion diagram from the current ARK geometry, not production art."""
import json, subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
root=Path(__file__).resolve().parents[1]
g=json.loads((root/'docs/ark_design/layout_a_geometry.json').read_text())
T=20; ox=80; oy=160; W=1700; H=1400
im=Image.new('RGB',(W,H),'#f4f6f9');d=ImageDraw.Draw(im)
reg='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';bold='/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
def text(p,s,size=25,fill='#243548',anchor='mm',b=False):d.text(p,s,font=ImageFont.truetype(bold if b else reg,size),fill=fill,anchor=anchor)
def xy(x,y):return ox+x*T,oy+y*T
def rect(r):x,y,X,Y=r;return (*xy(x,y),*xy(X+1,Y+1))
text((80,45),'PANDEMIC ARK',42,anchor='lm',b=True)
text((80,93),'パンデミック・アーク｜動線ラフ A案',28,anchor='lm')
text((1620,55),'配置相談用・未確定',24,anchor='rm')
text((1620,94),'既存の仮マップを図解／正式背景ではありません',19,anchor='rm',fill='#627286')
d.rounded_rectangle((60,145,1640,1170),20,fill='#d9e0e8')
for a in g['halls']:d.rectangle(rect(a['rect']),fill='#b8d2e6')
for a in g['gates']:d.rectangle(rect(a),fill='#b8d2e6')
colors=['#f0e6d4','#f8e8cb','#dceff1','#e2e9f7','#e1efdf','#f3ecca']
for i,a in enumerate(g['rooms']):
 r=rect(a['rect']);d.rectangle(r,fill=colors[i],outline='#53677b',width=4)
 # Every doorway is an open walking connection; no room switching.
 for gate in g['gates']:
  gx,gy,GX,GY=gate; x,y,X,Y=a['rect']
  if GX==x-1 or gx==X+1:
   lo=max(gy,y);hi=min(GY,Y)
   if lo<=hi:
    xx=ox+(x if GX==x-1 else X+1)*T
    d.line((xx,oy+lo*T,xx,oy+(hi+1)*T),fill='#b8d2e6',width=8)
  if GY==y-1 or gy==Y+1:
   lo=max(gx,x);hi=min(GX,X)
   if lo<=hi:
    yy=oy+(y if GY==y-1 else Y+1)*T
    d.line((ox+lo*T,yy,ox+(hi+1)*T,yy),fill='#b8d2e6',width=8)
 for block in g['blocks'][i*2:i*2+2]:d.rounded_rectangle(rect(block),7,fill='#778492',outline='#596777',width=2)
 x,y,X,Y=a['rect'];cx=ox+(x+X+1)*T/2
 text((cx,oy+(y+1)*T),a['name'],27,b=True)
 # Normal supply nodes are diamonds. Cooperative nodes award one supply per person.
 for j,p in enumerate([(x+1,y+2),(x+10,y+2),(x+1,y+10)]):
  px,py=xy(p[0]+.5,p[1]+.5);coop=a['id'] in ['storage','lab'] and j==1
  if coop:
   d.ellipse((px-19,py-19,px+19,py+19),fill='#db8b25',outline='white',width=3);text((px,py-1),'2',26,fill='white',b=True)
  else:d.polygon([(px,py-12),(px+12,py),(px,py+12),(px-12,py)],fill='#326e99',outline='white',width=2)
 labels={'storage':'納品','medical':'納品＋予防','lab':'入室記録','power':'妨害復旧'}
 if a['id'] in labels:
  tx,ty=xy(a['terminal']['x']+.5,a['terminal']['y']+.5);lab=labels[a['id']];wide=65 if len(lab)>3 else 50
  d.rounded_rectangle((tx-wide,ty-19,tx+wide,ty+19),7,fill='#f9fbfd',outline='#3f7a85',width=2);text((tx,ty-1),lab,19,b=True)
text(xy(38,24.5),'中央廊下',25,b=True)
for x,name in [(25,'西廊下'),(51,'東廊下')]:
 for k,c in enumerate(name):text(xy(x,11.5+k*1.2),c,19,b=True)
# Facility entrance and tangible scale.
px,py=xy(38,48);d.line((px,py+42,px,py+9),fill='#36628a',width=5);d.polygon([(px,py),(px-9,py+15),(px+9,py+15)],fill='#36628a')
text((px,py+64),'受付から入場',23,b=True)
d.line((xy(3,48.7)[0],xy(3,48.7)[1],xy(13,48.7)[0],xy(13,48.7)[1]),fill='#53677b',width=3)
text(xy(8,49.7),'10マス',18)
# Compact legend and the behavioral purpose of the plan.
y=1210
for x,label,color,typ in [(90,'通常物資：1人で回収','#326e99','diamond'),(535,'協力物資：2人で回収','#db8b25','circle'),(1000,'家具：通行と視線を遮る','#778492','box')]:
 if typ=='diamond':d.polygon([(x,y-12),(x+12,y),(x,y+12),(x-12,y)],fill=color)
 elif typ=='circle':d.ellipse((x-15,y-15,x+15,y+15),fill=color);text((x,y-1),'2',20,fill='white',b=True)
 else:d.rounded_rectangle((x-14,y-10,x+14,y+10),3,fill=color)
 text((x+26,y),label,24,anchor='lm')
text((85,1270),'狙い：中央で目撃しやすく、家具の裏で見失う。複数の出入口から迂回できる。',27,anchor='lm',b=True)
text((85,1320),'要調整：物資の置き方の単調さ／廊下の長さと直線の見通し／入口の混雑。配置確定前に歩いて検証。',23,anchor='lm',fill='#596b7e')
path=root/'docs/ark_design/layout_a_v1.png';im.save(path,optimize=True)
print(path)
