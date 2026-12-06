"""Reproducible, original facility board. Coordinates follow ark_layout.ts; no AI image coordinates."""
from pathlib import Path
import re
from PIL import Image, ImageDraw
src=Path('src/matches/ark_layout.ts').read_text()
areas={m[0]:[int(n) for n in m[1].split(',')] for m in re.findall(r'(\w+):\s*\{\s*rect:\s*\[([^]]+)\]',src)}
assert len(areas)==6, 'Layout must contain exactly six areas'
S=64; im=Image.new('RGB',(40*S,28*S),'#07131c');d=ImageDraw.Draw(im)
colors={'monitor':'#659cbc','medical':'#6bb8a3','control':'#c2a472','shelter':'#9c8cbd','pod':'#7ca787','isolation':'#ba8689'}
def box(r,fill,edge=None,radius=0):
 if radius:d.rounded_rectangle(r,fill=fill,outline=edge,radius=radius,width=3)
 else:d.rectangle(r,fill=fill,outline=edge,width=3)
def tile(r):return (r[0]*S,r[1]*S,(r[2]+1)*S-1,(r[3]+1)*S-1)
# Main observation corridor and south airlock.
box(tile([1,11,38,16]),'#142733','#3e5968',18)
box(tile([2,12,37,15]),'#263945')
box(tile([12,15,15,27]),'#152a37','#46606d',12)
box(tile([13,16,14,26]),'#304b59')
for x in range(2,38):
 for y in range(12,16):d.rectangle([x*S,y*S,(x+1)*S,(y+1)*S],outline='#314955')
for i,(key,r) in enumerate(areas.items()):
 col=colors[key];outer=[r[0]*S-25,r[1]*S-25,(r[2]+1)*S+25,(r[3]+1)*S+25]
 box(outer,'#0d1b25','#7895a0',20)
 box(tile(r),'#263945',col,9)
 for y in range(r[1],r[3]+1):
  for x in range(r[0],r[2]+1):
   d.rectangle([x*S,y*S,(x+1)*S,(y+1)*S],outline='#2f4450')
 # Bevels, broad light bands and a wall console.
 d.line([outer[0]+16,outer[1]+14,outer[2]-16,outer[1]+14],fill=col,width=5)
 cx=(r[0]+r[2]+1)*S//2; top=r[1]*S
 box([cx-145,top+20,cx+145,top+78],'#152d3b','#536f7d',12)
 box([cx-95,top+32,cx+95,top+62],col,None,5)
 for fx in [r[0]+1,r[2]-3]:
  x=fx*S;box([x,top+12,x+170,top+125],'#172b38','#526b77',12);box([x+12,top+28,x+158,top+70],'#365365',col,5)
 # All decoration matches the collision-free floor; benches occupy the two top collider blocks.
 if key=='medical':
  for x in [r[0]+1,r[2]-3]:
   px=x*S;box([px+8,top+16,px+154,top+112],'#9cbcb9','#d0e1db',12);box([px+20,top+27,px+142,top+50],'#dbe8df',None,7)
 elif key=='shelter':
  d.arc([cx-110,top+200,cx+110,top+420],180,360,fill=col,width=5);d.ellipse([cx-70,top+270,cx+70,top+410],outline='#57787c',width=4)
 elif key=='pod':
  for xx in [cx-200,cx,cx+200]:
   d.ellipse([xx-65,top+180,xx+65,top+360],fill='#1b3441',outline=col,width=5);d.ellipse([xx-44,top+200,xx+44,top+275],fill='#4d6f70')
 elif key=='isolation':
  for xx in [cx-190,cx+190]:box([xx-55,top+220,xx+55,top+390],'#374d58','#69828b',20)
 gx=[7,19,32][i%3]; gy=11 if i<3 else 16
 box([gx*S-8,gy*S-5,(gx+2)*S+8,(gy+1)*S+5],'#0b1721',col,8)
 d.line([gx*S+10,gy*S+10,(gx+2)*S-10,gy*S+10],fill=col,width=5)
# Glass strips show portions of adjoining rooms without opening a path.
for x in [13,26]:
 for y in ([5] if x==13 else [5,20]):
  box([x*S-10,y*S,(x+2)*S+10,(y+3)*S],'#264657','#7199aa',4)
  for off in [18,53,88]:d.line([x*S+off,y*S+4,x*S+off,(y+3)*S-4],fill='#8bacb7',width=2)
out=Path('public/assets/maps/1f/ark_facility.png');out.parent.mkdir(parents=True,exist_ok=True);im.save(out,optimize=True)
print(out,im.size,out.stat().st_size)
