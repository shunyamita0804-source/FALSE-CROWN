"""Original, replaceable prototype art. Geometry matches ark_deduction_layout.ts."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import math
root = Path(__file__).resolve().parents[1]
out = root / 'public/assets/ui/v11/quest'
out.mkdir(parents=True, exist_ok=True)
colors = {'citizen':'#7fc5ba','inspector':'#80b9ed','spreader':'#e28b8b','insider':'#c4a0dd'}
for role, color in colors.items():
    motif = {'citizen':'<path d="M150 234v70m-28-28 28 28 28-28"/>', 'inspector':'<circle cx="145" cy="260" r="28"/><path d="m165 280 26 27"/>', 'spreader':'<circle cx="150" cy="268" r="25"/>'+''.join(f'<path d="M{150+math.cos(i)*28:.1f} {268+math.sin(i)*28:.1f}l{math.cos(i)*15:.1f} {math.sin(i)*15:.1f}"/>' for i in range(8)), 'insider':'<path d="M110 250q40-30 80 0v30q-40 34-80 0z"/><path d="m124 261 14 4m24 0 14-4"/>'}[role]
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400"><defs><radialGradient id="bg"><stop stop-color="{color}" stop-opacity=".5"/><stop offset="1" stop-color="#10202c"/></radialGradient><linearGradient id="coat" x2="1" y2="1"><stop stop-color="{color}"/><stop offset="1" stop-color="#172738"/></linearGradient></defs><rect width="300" height="400" fill="url(#bg)"/><g fill="none" stroke="{color}" opacity=".16"><circle cx="150" cy="180" r="125"/><circle cx="150" cy="180" r="105"/><path d="M20 180h260M150 25v330"/></g><path d="M45 400V296q8-76 105-81 98 5 105 81v104" fill="url(#coat)"/><path d="m111 223 39 45 39-45-39 112z" fill="#112231"/><path d="M130 193h40v42l-20 24-20-24" fill="#c7ac94"/><ellipse cx="150" cy="143" rx="57" ry="73" fill="#d8c0a5"/><path d="M92 146q-14-104 59-104 77 5 58 105l-23-50q-33 24-72 4z" fill="#252d35"/><path d="m113 145 24-3m26 0 23 3" fill="none" stroke="#27313a" stroke-width="5"/><path d="M140 183q10 5 21 0" fill="none" stroke="#8a6c61" stroke-width="3"/><g stroke="{color}" stroke-width="5" fill="none" stroke-linecap="round">{motif}</g><path d="M17 20h45M17 20v45m266-45h-45m45 0v45M17 380h45m-45 0v-45m266 45h-45m45 0v-45" fill="none" stroke="#bda16f" stroke-width="2"/></svg>'''
    (out / f'ark2_{role}.svg').write_text(svg)
T=64
im=Image.new('RGB',(43*T,29*T),'#101b25'); d=ImageDraw.Draw(im)
fontpath='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
font=ImageFont.truetype(fontpath,21)
names=['LOUNGE','STORAGE','MEDICAL','LABORATORY','GREENHOUSE','POWER ROOM']
cs=['#c7a775','#dbb477','#88c9ce','#86a9e1','#8bbc91','#d6b85b']
for i in range(6):
    x=1+i%3*14;y=1+i//3*14;c=cs[i]
    # Room floor, fine tile grid, broad wall headers, distinct furnishings.
    d.rectangle((x*T,y*T,(x+13)*T,(y+13)*T),fill=['#35424b','#494039','#344952','#303f54','#344b41','#494638'][i])
    for xx in range(x,x+14): d.line((xx*T,y*T,xx*T,(y+13)*T),fill='#ffffff0c' if False else '#46505a',width=1)
    for yy in range(y,y+14): d.line((x*T,yy*T,(x+13)*T,yy*T),fill='#46505a',width=1)
    d.rounded_rectangle((x*T+14,y*T+8,(x+13)*T-14,y*T+57),10,fill='#142330',outline=c,width=2)
    d.text(((x+6.5)*T,y*T+33),names[i],font=font,fill=c,anchor='mm')
    for bx,by,bw,bh in [(x+3,y+4,3,2),(x+8,y+7,2,3)]:
        d.rounded_rectangle((bx*T,by*T,(bx+bw)*T,(by+bh)*T),12,fill='#121e28',outline=c,width=3)
        for j in range(3):
            if i==4:
                d.ellipse((bx*T+12+j*35,by*T+12,bx*T+49+j*35,by*T+55),fill='#4c7759',outline='#85a87d')
            elif i==2:
                d.rounded_rectangle((bx*T+10,by*T+12+j*25,(bx+bw)*T-10,by*T+30+j*25),5,fill='#b1c5c9')
            elif i==0:
                d.rounded_rectangle((bx*T+12,by*T+10+j*27,(bx+bw)*T-12,by*T+32+j*27),8,fill='#806554')
            else:
                d.rectangle((bx*T+12,by*T+12+j*28,(bx+bw)*T-12,by*T+30+j*28),fill='#53606a',outline=c,width=1)
    for px,py in [(x+1,y+2),(x+10,y+2),(x+1,y+10)]:
        d.rounded_rectangle((px*T-4,py*T-15,px*T+T+4,py*T+T-3),7,fill='#78644a',outline='#d4b778',width=2)
# Separating walls with direct two-tile doorways.
for xx in [14,28]:
    for yy in range(1,28):
        if yy not in [6,7,10,11,20,21,24,25]:
            d.rectangle((xx*T,yy*T,(xx+1)*T,(yy+1)*T),fill='#15232f',outline='#66737c',width=2)
        else: d.line((xx*T+10,yy*T+8,(xx+1)*T-10,yy*T+8),fill='#d2bc87',width=4)
for xx in range(1,42):
    if xx not in [6,7,20,21,34,35]: d.rectangle((xx*T,14*T,(xx+1)*T,15*T),fill='#15232f',outline='#66737c',width=2)
# Entrance threshold in greenhouse.
d.rectangle((20*T,27*T,22*T,28*T),fill='#b6a171');d.text((21*T,27*T+32),'ENTRY',font=font,fill='#13232c',anchor='mm')
path=root/'public/assets/maps/1f/ark_exploration.png';path.parent.mkdir(parents=True,exist_ok=True);im.save(path,optimize=True)
print('4 provisional role illustrations and map:', im.size)
