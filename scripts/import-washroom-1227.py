"""生活棟のトイレ・シャワー 4 部屋の、左右の壁がまっすぐな絵（2026-12-27 納品 FALSE_CROWN_1227_M2_washroom.zip）を取り込む。

    python3 -I scripts/import-washroom-1227.py <M1.png〜M4.png のフォルダ>

納品は 1536×1024。部屋は 1280×720 を 1.2 倍にして、上下に 80px の黒い余白を付けた形（X=x*1.2、Y=y*1.2+80）で描いてもらった。
縮めて切り出すだけで、絵そのものは直さない。人より手前に描く前景（個室の前の壁・出口の低い壁）は、背景と同じ絵から同じ位置で切り抜くので、
人がいない時の見た目は背景 1 枚と同じ。奈落棟の水回りの左右の石の壁の帯も、ここで作る。
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
A = Path(__file__).resolve().parent.parent / 'public/assets'
ROOMS = ['toilet_vestibule', 'shower_vestibule', 'toilet_interior', 'shower_interior']
# 納品の絵の座標での、個室の入口（左右の x。上は 152）と、出口の低い壁（左上・右下）
MOUTH = {'toilet': ((457, 664), (877, 1084)), 'shower': ((452, 648), (889, 1086))}
EXIT = {
    'toilet': ((22, 795, 88, 944), (86, 847, 556, 944), (551, 839, 606, 944), (928, 839, 984, 944), (980, 847, 1452, 944), (1448, 795, 1513, 944)),
    'shower': ((22, 795, 88, 944), (86, 830, 546, 944), (541, 822, 595, 944), (938, 822, 993, 944), (988, 830, 1454, 944), (1450, 795, 1513, 944)),
}


def save(a, name, **k):
    a = np.asarray(a).clip(0, 255).round().astype('uint8')
    Image.fromarray(a, 'RGBA' if a.shape[2] == 4 else 'RGB').save(A / f'{name}.webp', method=6, **k)


def to_room(im):
    """納品の座標の絵を、部屋の 1280×720 に縮める"""
    return np.asarray(im.crop((0, 80, 1536, 944)).resize((1280, 720), Image.LANCZOS)).astype(np.float32)


def mask(keep, holes=()):
    m = Image.new('L', (1536, 1024), 0)
    d = ImageDraw.Draw(m)
    for x0, y0, x1, y1 in keep: d.rectangle((x0, y0, x1 - 1, y1 - 1), fill=255)
    for x0, y0, x1, y1 in holes: d.rectangle((x0, y0, x1 - 1, y1 - 1), fill=0)
    return to_room(m)


if __name__ == '__main__':
    src = Path(sys.argv[1])
    for i, k in enumerate(ROOMS, 1):
        im = Image.open(src / f'M{i}.png').convert('RGB')
        assert im.size == (1536, 1024), im.size
        o = to_room(im)
        o[:, :16] = o[:, 1264:] = (5, 6, 12)  # 部屋の外は画面の地の色（ゲームでは写さない所。maps.ts の closeUp）
        save(o, f'maps/3f/{k}', quality=92)
        if not k.endswith('interior'): continue
        n = k.split('_')[0]
        (a, b), (c, d) = MOUTH[n]
        wall = mask([(400, 80, 1128, 424)], [(a, 152, b, 1024), (c, 152, d, 1024)])
        save(np.dstack([o, wall]), f'props/{n}/cubicle_wall_foreground', quality=92)
        save(np.dstack([o, mask(EXIT[n])]), f'props/{n}/exit_wall_foreground', quality=92)

    # 奈落棟の水回り：左右のはしに、手前の低い壁の上の面と同じ石で、まっすぐな壁の帯 1 本（部屋の外の引き伸ばしをやめるため）
    im=Image.open(A/'maps/b1/prison_toilet_interior.webp').convert('RGB')
    cap=np.asarray(im.crop((0,634,440,646)).rotate(90,expand=True).resize((24,880),Image.LANCZOS)).astype(np.float32)[:720]
    band=np.zeros((720,32,4),np.float32); band[...,3]=255; band[...,:3]=(20,16,13)
    band[:,1:25,:3]=cap*.86; band[:,1:3,:3]*=.72; band[:,22:25,:3]*=1.12       # 上の面
    band[:,25:31,:3]=cap[:,18:24]*np.linspace(.42,.25,6)[None,:,None]         # 部屋の側の細い面
    save(band,'props/prison_wc/side_wall_l',lossless=True); save(band[:,::-1],'props/prison_wc/side_wall_r',lossless=True)
