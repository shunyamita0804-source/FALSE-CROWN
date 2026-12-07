"""Unapproved ARK layout proposal B. Does not change playable geometry."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
root=Path(__file__).resolve().parents[1]
W,H=1700,2820;T=18;ox,oy=80,170
im=Image.new('RGB',(W,H),'#f4f6f9');d=ImageDraw.Draw(im)
font='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';bold='/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
def txt(p,s,z=25,c='#25394e',anchor='mm',b=False):d.text(p,s,font=ImageFont.truetype(bold if b else font,z),fill=c,anchor=anchor)
def pt(p):return (ox+p[0]*T,oy+p[1]*T)
def path(ps,color='#bbd6e7',width=4):
 points=[pt(p) for p in ps];d.line(points,fill=color,width=width*T,joint='curve')
 for x,y in points:d.ellipse((x-width*T/2,y-width*T/2,x+width*T/2,y+width*T/2),fill=color)
def box(r,fill='#82909c',label=None):
 x,y=pt(r[:2]);X,Y=pt(r[2:]);d.rounded_rectangle((x,y,X,Y),8,fill=fill,outline='#667582',width=2)
 if label:txt(((x+X)/2,(y+Y)/2),label,20,c='white')
def mark(p,k):
 x,y=pt(p);colors={'1':'#3975a3','2':'#dc9028','3':'#bb5b48','長':'#8466ad'};c=colors[k]
 if k=='1':d.polygon([(x,y-14),(x+14,y),(x,y+14),(x-14,y)],fill=c,outline='white',width=2)
 else:d.ellipse((x-22,y-22,x+22,y+22),fill=c,outline='white',width=3);txt((x,y-1),k,28,c='white',b=True)
def dashed(ps):
 for a,b in zip(ps,ps[1:]):
  ax,ay=pt(a);bx,by=pt(b);dist=((bx-ax)**2+(by-ay)**2)**.5
  for i in range(0,int(dist),22):
   f=i/dist;g=min(i+12,dist)/dist;d.line((ax+(bx-ax)*f,ay+(by-ay)*f,ax+(bx-ax)*g,ay+(by-ay)*g),fill='#9465aa',width=6)
 for p in ps[::len(ps)-1]:
  x,y=pt(p);d.ellipse((x-10,y-10,x+10,y+10),fill='white',outline='#9465aa',width=4)
def hide(p):
 x,y=pt(p);d.rounded_rectangle((x-19,y-16,x+19,y+16),4,fill='#36485b');txt((x,y-1),'隠',23,c='white',b=True)
txt((80,47),'PANDEMIC ARK',42,anchor='lm',b=True)
txt((80,97),'パンデミック・アーク｜動線ラフ B案',29,anchor='lm')
txt((1620,54),'配置・数値は相談用',24,anchor='rm')
txt((1620,99),'奥行き追加／大小の異形7室／秘密通路',22,anchor='rm',c='#627286')
d.rounded_rectangle((55,155,1640,2430),22,fill='#e0e5ec')
# Walkable corridors: a winding spine plus loops through multiple room entrances.
public=[[(41,7),(41,36),(34,36),(34,68),(41,68),(41,101),(51,101),(51,118)],[(38,10),(45,10)],[(28,32),(28,36),(34,36)],[(11,32),(11,37),(24,37),(24,40)],[(27,47),(34,47)],[(10,64),(10,73),(34,73),(34,68)],[(14,73),(14,79)],[(34,39),(66,39),(66,34)],[(60,39),(60,42)],[(34,58),(47,58)],[(73,62),(73,70),(43,70),(43,81),(46,81)],[(38,94),(41,94)],[(64,98),(64,101),(51,101)],[(51,107),(58,107)],[(30,115),(30,118),(51,118)],[(43,123),(43,118),(51,118)]]
for ps in public:path(ps)
rooms=[('ラウンジ',[(3,3),(38,3),(38,16),(33,16),(33,32),(3,32)],'#efe4d3',(18,6),'段差のあるソファ広場'),('図書館',[(49,3),(73,3),(77,7),(77,30),(73,34),(61,34),(61,29),(45,29),(45,7)],'#e6e4f3',(60,6),'高い本棚・書架の迷路'),('医務室',[(3,40),(27,40),(27,52),(20,52),(20,64),(3,64)],'#dceef0',(14,43),'白いベッド・L字の奥室'),('保管室',[(47,42),(77,42),(77,62),(65,62),(65,66),(47,66)],'#f3e4ca',(61,45),'木箱と背の高い保管棚'),('温室',[(3,85),(9,79),(29,79),(29,83),(35,83),(40,89),(40,107),(33,115),(9,115),(3,109)],'#deeddd',(17,82),'大きな樹木・曲がる植栽路'),('研究室',[(46,73),(66,73),(66,78),(77,78),(77,98),(46,98)],'#dfe9f5',(56,76),'青い水槽・実験台'),('動力室',[(58,105),(77,105),(77,115),(54,115),(54,110),(58,110)],'#efe8ce',(67,106.5),'小さな発電機室')]
for name,poly,c,p,sub in rooms:d.polygon([pt(v) for v in poly],fill=c,outline='#566b7e',width=4)
# Door gaps, always visible in the operator plan.
for p,axis in [((38,10),'v'),((45,10),'v'),((28,32),'h'),((11,32),'h'),((24,40),'h'),((27,47),'v'),((10,64),'h'),((14,79),'h'),((66,34),'h'),((60,42),'h'),((47,58),'v'),((73,62),'h'),((46,81),'v'),((40,94),'v'),((64,98),'h'),((58,107),'v'),((30,115),'h')]:
 x,y=pt(p);d.line((x-23 if axis=='h' else x,y-23 if axis=='v' else y,x+23 if axis=='h' else x,y+23 if axis=='v' else y),fill='#bbd6e7',width=10)
# Characteristic furnishings, intentionally different room by room.
box((7,14,17,17),label='ソファ');box((23,19,29,25),label='卓');box((6,25,13,28),label='ソファ')
for r in [(48,14,51,23),(56,13,59,25),(64,16,67,28),(71,11,74,20)]:box(r,label='本棚')
for r in [(6,48,10,51),(15,47,19,50),(6,55,10,58)]:box(r,fill='#9fb7bd',label='床')
box((55,51,59,60),label='棚');box((64,47,72,50),label='木箱');box((64,59,69,62),label='棚')
for r in [(7,94,15,98),(21,88,25,100),(13,105,26,109)]:
 x,y=pt(r[:2]);X,Y=pt(r[2:]);d.rounded_rectangle((x,y,X,Y),22,fill='#7aa187',outline='#54816b',width=3)
 txt(((x+X)/2,(y+Y)/2),'植栽',21,c='white')
box((51,81,56,84),fill='#7d9cac',label='水槽');box((63,84,68,93),label='実験台')
box((61,109,68,112),fill='#a69a73',label='発電機')
# Task sites vary in location, required people, and time.
for p,k in [((8,10),'1'),((29,10),'2'),((18,28),'長'),((49,10),'1'),((60,11),'3'),((72,25),'長'),((8,46.5),'1'),((14,59),'2'),((51,49),'2'),((71,55),'3'),((51,62),'長'),((9,88),'2'),((25,85),'1'),((31,109),'長'),((58,88),'3'),((72,91),'1'),((49,94),'長'),((73,112),'2')]:mark(p,k)
for p in [(29,27),(76,31),(18,61),(36,111),(75,96)]:hide(p)
# Two secret route families: all roles may use them. Purple is operator-only notation.
dashed([(75,24),(80,24),(80,84),(74,84)])
dashed([(80,58),(74,58)])
dashed([(5,61),(1,61),(1,88),(6,88)])
for p,label in [((79,38),'書庫裏の連絡路'),((2,75),'植栽裏の通路')]:
 x,y=pt(p)
 for k,c in enumerate(label):txt((x,y+k*25),c,21,c='#77508e',b=True)
# Titles drawn last, in clear areas.
for name,poly,c,p,sub in rooms:
 x,y=pt(p);txt((x,y),name,29,b=True);txt((x,y+34),sub,19,c='#5c6d7d')
for p,label in [((41,31),'北の連絡廊下'),((34,54),'西の曲がり廊下'),((55,70),'東の連絡廊下'),((41,96),'温室側廊下')]:
 x,y=pt(p)
 if '西' in label:
  for k,c in enumerate(label):txt((x,y+k*23),c,20,b=True)
 else:txt((x,y),label,21,b=True)
# Entrance and a comparison bar, not a promise about movement time.
x,y=pt((43,123));d.polygon([(x,y-20),(x-12,y),(x+12,y)],fill='#35678b');txt((x,y+31),'受付から入場',24,b=True)
x,y=pt((7,118));d.line((x,y,x+20*T,y),fill='#5a6c7f',width=4);txt((x+10*T,y+28),'20マス（歩行時間は試遊で調整）',19)
# Proposal legend.
y=2470
for x,k,label in [(95,'1','1人：3秒／1個'),(510,'長','1人：12秒／2個'),(975,'2','2人：5秒／各2個')]:
 col={'1':'#3975a3','長':'#8466ad','2':'#dc9028'}[k];d.ellipse((x-18,y-18,x+18,y+18),fill=col);txt((x,y-1),k,23,c='white',b=True);txt((x+30,y),label,26,anchor='lm')
txt((95,2525),'3人：7秒／各2個　｜　隠：短時間の隠れ場所　｜　紫点線：秘密通路（管理用の表示）',26,anchor='lm')
txt((80,2600),'狙い：大きな部屋の中にも「入口・奥・家具の裏」を作り、場所の証言に個性を出す。',28,anchor='lm',b=True)
txt((80,2652),'地形は覚えられるよう固定。各ラウンドの物資の重点配置・協力作業を変える案。',26,anchor='lm')
txt((80,2704),'秘密通路・隠れ場所は全役職が利用可能にする案。使っただけで感染者確定にはしない。',26,anchor='lm')
txt((80,2760),'現行に約3部屋分の奥行きを足す想定。ゲーム内の配置・勝利必要数は、まだ変更していません。',23,anchor='lm',c='#637589')
out=root/'docs/ark_design/layout_b_v1.png';out.parent.mkdir(parents=True,exist_ok=True);im.save(out,optimize=True);print(out)
