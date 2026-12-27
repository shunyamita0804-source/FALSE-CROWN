#!/usr/bin/env python3
"""
2026-12-27 納品の画面の部品（J 共通の部品・K 競技の部品・L ホールの大画面）を切り抜いて、ゲームの絵にする（D-3270）。

  python3 scripts/import-parts-1227.py <J・K・L の PNG を展開したフォルダ>

元の絵：共有フォルダ design_1227/FALSE_CROWN_1227_{J_parts,K_match_parts,L_hall_screen}.zip（J1〜J7・K1〜K4・L1・L2.png）。
どの部品も、今までの絵と同じ場所に書き出す。9-slice の切れ目は src/assets/registry.ts と style.css の値。
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1]
UI = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'ui')
WORLD = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'props', 'hall')


def load(p): return np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
def crop(a,x,y,w,h,m=8):
    H,W=a.shape[:2];return a[max(0,y-m):min(H,y+h+m),max(0,x-m):min(W,x+w+m)]
def dil(m,n):
    im=Image.fromarray((m*255).astype(np.uint8))
    for _ in range(n): im=im.filter(ImageFilter.MaxFilter(3))
    return np.asarray(im)>127
def spread(rgb,ok,n):
    """ok の画素の色を、外へ n 画素ひろげる"""
    c=np.where(ok[...,None],rgb,0).astype(np.float32);k=ok.astype(np.float32)
    for _ in range(n):
        p=np.pad(c,((1,1),(1,1),(0,0)));q=np.pad(k,1)
        s=sum(p[1+dy:p.shape[0]-1+dy,1+dx:p.shape[1]-1+dx] for dy in(-1,0,1) for dx in(-1,0,1))
        t=sum(q[1+dy:q.shape[0]-1+dy,1+dx:q.shape[1]-1+dx] for dy in(-1,0,1) for dx in(-1,0,1))
        new=(k==0)&(t>0)
        c[new]=s[new]/t[new][:,None];k[new]=1
    return c
def key(a,rim=2,near=70,line=True):
    """外から続く背景色だけを抜く。中の紫や桃は残す。縁は背景色を引いて元の色へ戻す"""
    edge=np.concatenate([a[:2].reshape(-1,3),a[-2:].reshape(-1,3),a[:,:2].reshape(-1,3),a[:,-2:].reshape(-1,3)])
    K=np.median(edge,0)
    d=np.sqrt(((a-K)**2).sum(-1))
    b=np.pad((d<near),2,constant_values=True)
    im=Image.fromarray((b*128).astype(np.uint8)).copy();ImageDraw.floodfill(im,(0,0),255)
    bg=np.asarray(im)[2:-2,2:-2]==255
    core=~dil(bg,rim)
    F=spread(a,core,rim+3)
    v=F-K;al=((a-K)*v).sum(-1)/np.maximum((v*v).sum(-1),1)
    al=np.clip(al,0,1);al[core]=1;al[bg]=np.where(al[bg]<.2,0,al[bg])
    # 縁の2画素は内側の色にして、背景色の混ざりを残さない
    rgb=np.where(core[...,None],a,F)
    # 細い金の線：縁の帯の色を、近くの金の画素の平均にそろえる（角の1画素ごとのむらを消す）
    band=dil(bg,rim+1)&(al>0)
    gold=band&(rgb[...,0]>rgb[...,2]+45)&(rgb[...,0]>120)&(rgb[...,1]>rgb[...,2]+15)
    if line and gold.sum()>.4*band.sum():
        r=4;S=np.cumsum(np.cumsum(np.pad(np.dstack([rgb*gold[...,None],gold]).astype(np.float64),((r+1,r),(r+1,r),(0,0))),0),1);d=2*r+1
        b4=S[d:,d:]-S[:-d,d:]-S[d:,:-d]+S[:-d,:-d]
        m=dil(bg,rim)&(al>0);rgb[m]=rgb[gold].mean(0);m&=b4[...,3]>2;rgb[m]=(b4[...,:3]/np.maximum(b4[...,3:],1))[m]
    out=np.dstack([rgb,al*255]);ys,xs=np.where(al>.5)
    out=out[ys.min():ys.max()+1,xs.min():xs.max()+1]
    return out
def toimg(o): return Image.fromarray(np.clip(o,0,255).round().astype(np.uint8),'RGBA')
def rs(o,w,h):
    o=o.astype(np.float32).copy();al=o[...,3:]/255;o[...,:3]*=al
    ch=[np.asarray(Image.fromarray(o[...,i],'F').resize((w,h),Image.LANCZOS)) for i in range(4)]
    r=np.dstack(ch);r[...,3]=np.clip(r[...,3],0,255);r[...,:3]/=np.maximum(r[...,3:]/255,1e-3)
    return np.clip(r,0,255)
def fit(o,W,H,capx,pad=0,capy=None):
    """高さを合わせ、左右の端（capx＝元の画素）は形のまま、中だけ横に伸び縮みさせる"""
    w,h=W-2*pad,H-2*pad;s=h/o.shape[0];c=max(1,round(capx*s))
    L=rs(o[:,:capx],c,h);R=rs(o[:,-capx:],c,h);M=rs(o[:,capx:-capx],w-2*c,h)
    r=np.concatenate([L,M,R],1);out=np.zeros((H,W,4),np.float32);out[pad:pad+h,pad:pad+w]=r
    return out
def sat(o,s,v=1.0):
    o=o.copy();g=(o[...,:3]*[.3,.59,.11]).sum(-1,keepdims=True);o[...,:3]=np.clip((g+(o[...,:3]-g)*s)*v,0,255);return o


def png(n):
    return load(os.path.join(SRC, n[0], n + '.png') if os.path.isdir(os.path.join(SRC, n[0])) else os.path.join(SRC, n + '.png'))


def save(name, o, base=UI, q=92):
    p = os.path.join(base, name + '.webp')
    os.makedirs(os.path.dirname(p), exist_ok=True)
    toimg(o).save(p, quality=q, method=6, exact=False)
    print(name, o.shape[1], o.shape[0])


def over(a, b, x, y):
    """a の上に b を重ねる"""
    im = toimg(a)
    im.alpha_composite(toimg(b), (int(x), int(y)))
    return np.asarray(im).astype(np.float32)


def corner(o, W, H, c, k=1.0, pad=0):
    """四すみを k 倍の大きさのまま置き、辺と中を伸び縮みさせる（大きな窓の板）"""
    w, h = W - 2 * pad, H - 2 * pad
    d = round(c * k)
    xs, ys = [(0, c, d), (c, o.shape[1] - c, w - 2 * d), (o.shape[1] - c, o.shape[1], d)], [(0, c, d), (c, o.shape[0] - c, h - 2 * d), (o.shape[0] - c, o.shape[0], d)]
    out = np.zeros((H, W, 4), np.float32)
    out[pad:pad + h, pad:pad + w] = np.concatenate([np.concatenate([rs(o[a:b, p:q], n, m) for p, q, n in xs], 1) for a, b, m in ys], 0)
    return out


def face(o, mul):
    """金の線は残して、面の明るさだけ変える"""
    line = np.clip((o[..., 1] - o[..., 2] - 10) / 30, 0, 1)[..., None]
    out = o.copy()
    out[..., :3] = np.clip(o[..., :3] * mul, 0, 255) * (1 - line) + o[..., :3] * line
    return out


def glyph(W, H, lines, color, width):
    """細い線の印（＋ と ›）。4 倍で描いて縮める"""
    im = Image.new('RGBA', (W * 4, H * 4), color + (0,))
    d = ImageDraw.Draw(im)
    for ln in lines:
        d.line([(x * 4, y * 4) for x, y in ln], fill=color + (255,), width=round(width * 4), joint='curve')
    return np.asarray(im.resize((W, H), Image.LANCZOS)).astype(np.float32)


# ---------- J1 横長のボタン ----------
a = png('J1')
B = {n: key(crop(a, [42, 810][i % 2], [41, 298, 553, 810][i // 2], 684, 176, 10)) for i, n in enumerate(['red', 'red_on', 'navy', 'navy_on', 'gold', 'gold_on', 'quiet', 'quiet_off'])}
# 押せないボタンは、納品の灰が明るくて浮くので、暗い紺の灰へ沈める
B['off'] = sat(B['quiet_off'], 0.6, 0.5) * [0.92, 0.96, 1.12, 0.9]
B['quiet_on'] = face(B['quiet'], [1.7, 1.7, 1.7])
btn = lambda n, W, H, pad: fit(B[n], W, H, 78, pad)
for name, n in [('primary_normal', 'navy'), ('primary_pressed', 'navy_on'), ('primary_disabled', 'off'), ('secondary_normal', 'quiet'), ('secondary_pressed', 'quiet_on'), ('secondary_disabled', 'off'), ('danger_normal', 'red'), ('danger_pressed', 'red_on'), ('danger_disabled', 'off')]:
    save('button/' + name, btn(n, 640, 144, 2))
for st, n in [('normal', 'quiet'), ('pressed', 'quiet_on'), ('disabled', 'off')]:
    save(f'v11/field/aux_button_{st}', btn(n, 248, 88, 1))
save('v11/day12/button_selected', btn('gold', 360, 96, 1))

# ---------- J2 小さい札・お知らせ・名札 ----------
a = png('J2')
Y = [31, 202, 368, 538, 707, 874]
T = {n: key(crop(a, 45, y, 677, 127, 10)) for n, y in zip(['navy', 'gold', 'crimson', 'blue', 'teal', 'gray'], Y)}
N = {n: key(crop(a, 816, y, 671, 127, 10)) for n, y in zip(['normal', 'good', 'bad', 'special', 'name', 'self'], Y)}
save('v11/match/tag_gold', fit(T['gold'], 220, 44, 62))
save('v11/match/tag_red', fit(T['crimson'], 240, 48, 62))
save('v11/common/pill_navy', fit(T['navy'], 240, 64, 62))
save('v11/common/pill_gold', fit(T['gold'], 240, 64, 62))
save('v11/common/pill_teal', fit(T['teal'], 240, 64, 62))
save('v11/common/pill_gray', fit(sat(T['gray'], 1, 0.7), 240, 64, 62))
# お知らせ：板と、左の石を分ける（字が2段の時に石がつぶれないように、石は CSS で重ねる）
for n in ['normal', 'good', 'bad', 'special']:
    o = N[n]
    # 石のまん中を、金の輪と石の明るさから測る
    box = o[30:92, 12:78]
    lum = np.abs(box[..., :3] - o[60, 110, :3]).sum(-1) > 90
    ys, xs = np.where(lum)
    gx, gy = 12 + round((np.percentile(xs, 1) + np.percentile(xs, 99)) / 2), 30 + round((np.percentile(ys, 1) + np.percentile(ys, 99)) / 2)
    r = 26
    gem = o[gy - r:gy + r, gx - r:gx + r].copy()
    yy, xx = np.mgrid[-r:r, -r:r] + 0.5
    gem[..., 3] = np.clip(24.5 - np.hypot(xx, yy), 0, 1) * 255
    if n == 'special':
        gem_gold = gem  # インサイトのお題の札に使う
    else:
        save(f'v11/field/gem_{n}', rs(gem, 48, 48))
pl = N['normal'].copy()
pl[:, 8:90] = pl[:, 90:92].mean(1, keepdims=True)
save('v11/field/toast_normal', fit(pl, 720, 144, 24))
save('v11/field/person_name_normal', fit(N['name'], 320, 52, 24))
save('v11/field/door_name_self', fit(N['self'], 360, 48, 24))
save('v11/field/door_name_away', fit(sat(N['name'], 0.8, 0.85), 360, 48, 24))
save('v11/field/door_name_vacant', fit(sat(N['name'], 0.35, 0.8), 360, 48, 24))
crown = key(png('L1'))
save('v11/field/person_name_self', over(fit(N['self'], 320, 52, 24), rs(crown, 28, round(28 * crown.shape[0] / crown.shape[1])), 15, 17))

# ---------- J6 スティック ----------
a = png('J6')
K = {n: key(crop(a, *b, 10)) for n, b in dict(base=(163, 34, 443, 446), base_on=(930, 33, 444, 448), knob=(223, 608, 322, 323), knob_on=(991, 608, 322, 323)).items()}
for st, s in [('normal', ''), ('pressed', '_on')]:
    o = np.zeros((500, 500, 4), np.float32)
    o[4:496, 4:496] = rs(K['base' + s], 492, 492)
    # 下にいる人が見えるように、皿の面は透かす（ふちの金の線は残す）
    line = np.clip((o[..., 0] - o[..., 2] - 10) / 30, 0, 1)
    o[..., 3] *= 0.5 + 0.5 * line
    save(f'v11/field/move_base_{st}', o)
    o = np.zeros((212, 212, 4), np.float32)
    o[2:210, 2:210] = rs(sat(K['knob' + s], 0.72, 0.95), 208, 208)
    save(f'v11/field/move_knob_{st}', o)
# 数を選ぶ所の － ＋（スティックの玉に、金の細い印）と、数の入るくぼみ
def step_btn(ball, dim, lines, color):
    o = np.zeros((192, 192, 4), np.float32)
    o[4:188, 4:188] = rs(ball, 184, 184)
    if dim:
        o = sat(o, 0.12, 0.62)
    return over(over(o, glyph(192, 192, [[(x, y + 3) for x, y in ln] for ln in lines], (2, 5, 16), 15), 0, 0), glyph(192, 192, lines, color, 11), 0, 0)
BAR, UP = [(66, 96), (126, 96)], [(96, 66), (96, 126)]
for n, lines in [('minus', [BAR]), ('plus', [BAR, UP])]:
    for st, ball, dim, c in [('normal', K['knob'], 0, (244, 222, 160)), ('pressed', K['knob_on'], 0, (255, 240, 196)), ('disabled', K['knob'], 1, (128, 126, 120))]:
        save(f'v11/day12/stepper_{n}_{st}', step_btn(ball, dim, lines, c))
save('v11/common/num_well', fit(face(T['navy'], [0.42, 0.42, 0.5]), 360, 127, 62))
# 行動の言葉の札：左の丸（中にゲームのアイコン）は台座の絵
cap = fit(T['navy'], 480, 88, 62)
save('v11/field/action_caption', over(cap, rs(K['base_on'], 60, 60), 18, 14))

# ---------- J3 窓の板 ----------
win = key(crop(png('J3'), 66, 60, 1404, 904, 10))
# 面の青を少し抑えて、上の字とボタンを引き立てる
dim = sat(win, 0.68, 0.92)
line = np.clip((win[..., 0] - win[..., 2] - 10) / 30, 0, 1)[..., None]
win = dim * (1 - line) + win * line
save('panel/window', corner(win, 960, 640, 40, 1.15, 1))
chat = corner(win, 800, 900, 40, 0.8, 1)
save('v11/cin/cn_chat_panel', chat)

# インサイトの相談の板：白い二重の太い枠をやめて、同じ窓の板にそろえる
save('v11/cin/cn_board_frame', corner(win, 1600, 560, 40, 1.4, 1))

# ---------- J4 順位表の行 ----------
a = png('J4')
R = {n: key(crop(a, 48, y, 1440, 131, 9)) for n, y in zip(['normal', 'mine', 'first', 'fall', 'head'], [20, 191, 361, 532, 704])}
R['mine'][..., :3] = np.clip(R['mine'][..., :3] * [1.5, 1.35, 1.0], 0, 255)  # 自分の行は、うすい金の光をもう少し強く
for n, s in [('', 'normal'), ('_me', 'mine'), ('_danger', 'fall')]:
    save('v11/match/rank_row' + n, fit(R[s], 460, 64, 22))
board = corner(win, 460, 600, 40, 1.0, 1)
save('v11/match/side_board', over(board, fit(R['head'], 440, 96, 22), 10, 12))

save('v11/cin/ci_cand_panel', over(corner(win, 836, 1040, 40, 1.0, 1), fit(R['head'], 820, 100, 22), 8, 8))
save('v11/cin/ci_topic_plate', over(fit(R['normal'], 600, 88, 22), rs(gem_gold, 44, 44), 18, 22))

# ---------- J5 ゲージ ----------
a = png('J5')
G = {n: key(crop(a, 67, y, 1403, 86, 9), line=False) for n, y in zip(['tube', 'gold', 'blue', 'teal', 'red', 'orange', 'purple'], [31, 177, 323, 470, 616, 762, 908])}
# 青・青緑・だいだい・紫は、画面の中で浮くほど色が強いので、落ち着かせる
for n, s, v in [('blue', 0.62, 1.15), ('teal', 0.6, 1.0), ('orange', 0.66, 0.98), ('purple', 0.55, 1.05), ('red', 0.85, 1.05)]:
    G[n] = sat(G[n], s, v)
G['tube'] = key(crop(a, 67, 31, 1403, 86, 9))
save('panel/progress_track', fit(G['tube'], 640, 40, 45))
for n, s in [('progress_fill', 'gold'), ('progress_fill_low', 'red')]:
    save('panel/' + n, rs(G[s][:, 600:760], 80, 40))
save('v11/day12/meter_track', fit(G['tube'], 240, 24, 45))
save('v11/day12/meter_fill_friend', fit(G['orange'], 240, 24, 45, 3))
save('v11/day12/meter_fill_respect', fit(G['teal'], 240, 24, 45, 3))
for n in ['gold', 'teal', 'red']:
    save('v11/common/bar_' + n, fit(G[n], 240, 24, 45))
# サバイバルの体力の3本（水・食べ物・体温）。色の役目は今までと同じ
for n, o in [('w', sat(G['blue'], 0.8, 1.5) * [0.9, 1.35, 1, 1]), ('f', sat(G['gold'], 1.1, 0.92)), ('t', sat(G['orange'], 1.15, 1) * [1, 0.72, 0.8, 1])]:
    save('ls/hud/ls_gauge_fill_' + n, np.pad(fit(o, 264, 16, 45), ((4, 4), (4, 4), (0, 0))))
save('ls/hud/ls_gauge_frame', fit(G['tube'], 272, 24, 45))
save('v11/common/bar_tube', fit(G['tube'], 240, 24, 45))

# ---------- J7 吹き出し ----------
a = png('J7')
P, TL = {}, {}
for i, n in enumerate(['cream', 'navy', 'blue', 'green', 'gold', 'gray']):
    P[n] = key(crop(a, [42, 811][i % 2], [40, 296, 552][i // 2], 683, 178, 10))
    TL[n] = key(crop(a, [77, 331, 585, 839, 1093, 1347][i], 808, 113, 88, 10))
P['rose'], TL['rose'] = [o * [1.0, 0.86, 0.86, 1] for o in (P['cream'], TL['cream'])]


def bubble(n, side):
    """しっぽつきの吹き出し（360×120）。しっぽは下のすみから横へ出る"""
    o = np.zeros((120, 360, 4), np.float32)
    o[2:118, 24:358] = corner(P[n], 334, 116, 62, 0.42)
    t = np.rot90(TL[n], 3)  # 左を指す
    t = rs(t, 30, 28)[:, :26]
    o2 = np.zeros_like(o)
    o2[88:116, 3:29] = t
    o = np.asarray(Image.alpha_composite(toimg(o), toimg(o2))).astype(np.float32)
    return o if side == 'l' else o[:, ::-1]


for f, n, s in [('other', 'cream', 'l'), ('me', 'gold', 'r'), ('object', 'rose', 'l'), ('report', 'gold', 'l')]:
    save('v11/cin/cn_bubble_' + f, bubble(n, s))
for n in ['cream', 'navy', 'green', 'gold', 'gray']:
    save('v11/common/say_' + n, corner(P[n], 240, 96, 62, 0.5))
save('v11/field/bubble_cream', corner(P['cream'], 240, 96, 62, 0.5))
o = np.zeros((104, 240, 4), np.float32)
for f, n, s in [('in', 'navy', 1), ('out', 'blue', -1)]:
    o = np.zeros((104, 240, 4), np.float32)
    o[2:102, 10:238] = corner(sat(P[n], 0.85 if n == 'blue' else 1, 0.85 if n == 'blue' else 1.1), 228, 100, 62, 0.45)
    t = np.zeros_like(o)
    t[68:94, 0:16] = rs(np.rot90(TL[n], 3), 26, 26)[:, :16]
    o = np.asarray(Image.alpha_composite(toimg(o), toimg(t))).astype(np.float32)[:, ::s]
    save('v11/cin/pm_bubble_' + f, o)
o = np.zeros((72, 88, 4), np.float32)
o[:58, :] = corner(P['cream'], 88, 58, 62, 0.3)
t = np.zeros_like(o)
t[53:71, 26:48] = rs(TL['cream'][8:], 22, 18)
im = Image.alpha_composite(toimg(o), toimg(t))
dots = Image.new('RGBA', (352, 288), (58, 42, 30, 0))
for x in (27, 44, 61):
    ImageDraw.Draw(dots).ellipse([x * 4 - 19, 29 * 4 - 19, x * 4 + 19, 29 * 4 + 19], fill=(58, 42, 30, 255))
im.alpha_composite(dots.resize((88, 72), Image.LANCZOS))
save('v11/field/conversation_bubble_light', np.asarray(im).astype(np.float32))

# ---------- インサイト相談の板のボタン ----------
GOLD = (243, 222, 160)
for st, n in [('', 'quiet_on'), ('_pressed', 'navy_on'), ('_disabled', 'off')]:
    save('v11/cin/ci_cmd_btn' + st, btn(n, 536, 116, 1))
for st, n in [('', 'navy'), ('_pressed', 'navy_on')]:
    save('v11/cin/ci_cmd_btn_hi' + st, over(btn(n, 836, 116, 1), glyph(116, 116, [[(40, 44), (56, 58), (40, 72)]], GOLD, 5), 0, 0))
for st, n in [('', 'navy'), ('_pressed', 'navy_on'), ('_disabled', 'off')]:
    save('v11/cin/ci_propose_btn' + st, over(btn(n, 780, 112, 1), glyph(112, 112, [[(54, 36), (54, 76)], [(34, 56), (74, 56)]], GOLD if st != '_disabled' else (150, 146, 132), 5), 0, 0))
cr = rs(crown, 66, round(66 * crown.shape[0] / crown.shape[1]))
for st, n in [('', 'red'), ('_pressed', 'red_on'), ('_disabled', 'off')]:
    c = cr if st != '_disabled' else sat(cr, 0.3, 0.6)
    save('v11/cin/ci_final_btn' + st, over(btn(n, 836, 116, 1), c, 44, 58 - cr.shape[0] // 2))
ring = rs(K['base_on'], 108, 108)
green = R['normal'][..., [0, 2, 1, 3]] * [1, 0.95, 1.6, 1]
line = np.clip((R['normal'][..., 0] - R['normal'][..., 2] - 10) / 30, 0, 1)[..., None]
R['ok'] = green * (1 - line) + R['normal'] * line
for st, o in [('', R['normal']), ('_sel', face(R['normal'], [1.8, 1.8, 1.8])), ('_ok', R['ok']), ('_ng', face(sat(R['fall'], 0.7, 1), [0.75, 0.75, 0.75]))]:
    save('v11/cin/ci_lane_tab' + st, over(fit(o, 1000, 152, 22), ring, 11, 22))

# ---------- K1 ゲートの玉 ----------
a = png('K1')
for i, (c, st) in enumerate([(c, st) for st in ('normal', 'selected') for c in ('red', 'blue', 'white')]):
    o = key(a[i // 3 * 512 + 3:i // 3 * 512 + 509, i % 3 * 512 + 3:i % 3 * 512 + 509])
    if c != 'white':  # 描かれた玉は深い色なので、小さく出しても色が分かる明るさにする
        o = face(o, {'red': [1.7, 1.9, 1.7], 'blue': [2.2, 1.75, 1.45]}[c] if st == 'normal' else [1.25, 1.25, 1.2])
    save(f'v11/day12/gate_ball_{c}_{st}', rs(o, 128, 128))
for n, mul in [('red', [0.42, 0.13, 0.17]), ('navy', [0.12, 0.2, 0.42]), ('gray', [0.42, 0.42, 0.44])]:
    # ゲートで色を決める大きなボタン（玉の下の板）。玉が沈まないよう、板は同じ灰から作った暗い色にする
    save('v11/day12/gate_round_' + n, fit(face(T['gray'], mul), 440, 192, 62))
save('v11/day12/gate_plate_normal', btn('quiet_on', 300, 108, 1))
save('v11/day12/gate_plate_selected', btn('navy', 300, 108, 1))
# ---------- K2 封蝋の印 ----------
a = png('K2')
for i, n in enumerate(['infected']):  # ほかの3つ（生存・封鎖・不明）は、使う場面ができたら足す
    o = key(a[i // 2 * 512 + 3:i // 2 * 512 + 509, i % 2 * 768 + 3:i % 2 * 768 + 765], line=False)
    save('v11/common/seal_' + n, rs(o, round(o.shape[1] / o.shape[0] * 200), 200))

# ---------- K3・K4 DAY7 の卓（今までの卓と同じ場所・同じ大きさに置く） ----------
for n, src, (W, H), (x0, y0, x1, y1) in [('tb_table_hall', 'K3', (1024, 512), (14, 93, 1009, 410)), ('tb_table_screen', 'K4', (1600, 900), (0, 14, 1600, 888))]:
    o = np.zeros((H, W, 4), np.float32)
    o[y0:y1, x0:x1] = rs(key(png(src), line=False), x1 - x0, y1 - y0)
    save('tb/' + n, o)

# ---------- L ホールの大画面 ----------
f = png('L2')[289:737, 48:1489].copy()
# 描かれた枠は今までより太いので、辺だけ細くする（艶の並びはそのまま）
bar, thin = 38, 24
h, w = f.shape[:2]
g = np.empty((h, w, 4), np.float32)
f = np.dstack([f, np.full((h, w), 255, np.float32)])
for y0, y1, v0, v1 in [(0, bar, 0, thin), (bar, h - bar, thin, h - thin), (h - bar, h, h - thin, h)]:
    for x0, x1, u0, u1 in [(0, bar, 0, thin), (bar, w - bar, thin, w - thin), (w - bar, w, w - thin, w)]:
        g[v0:v1, u0:u1] = rs(f[y0:y1, x0:x1], u1 - u0, v1 - v0)
f = g[..., :3]
# 下の辺の内側のふちに小さな欠けがあるので、横にならしてまっすぐにする
row = slice(h - thin - 4, h - thin + 3)
win = np.lib.stride_tricks.sliding_window_view(np.pad(f[row, 26:-26], ((0, 0), (30, 30), (0, 0)), 'edge'), 61, 1)
f[row, 26:-26] = np.median(win, -1)
al = 1 - np.clip(1.5 - np.abs(f - [255, 0, 255]).sum(-1) / 160, 0, 1)
ys, xs = np.mgrid[0:f.shape[0], 0:f.shape[1]]
inner = (xs > 18) & (xs < f.shape[1] - 18) & (ys > 18) & (ys < f.shape[0] - 18)
# 画面の面は、今までと同じ暗い灰。枠のきわだけ、奥まって見えるように暗くする
dist = np.minimum.reduce([xs - 22, f.shape[1] - 23 - xs, ys - 22, f.shape[0] - 23 - ys])
glass = np.array([32, 33, 36], np.float32) * (0.25 + 0.75 * np.clip(dist / 16, 0, 1))[..., None]
solid = np.asarray(Image.fromarray((al > 0.98).astype(np.uint8) * 255).filter(ImageFilter.MinFilter(3))) > 0
col = spread(f, solid, 4)
rgb = np.where(solid[..., None], f, col)
rgb = np.clip(rgb, 0, 255)
lum = rgb.mean(-1, keepdims=True) / 255
rgb = rgb * np.clip(1.32 * lum ** 0.75, 0, 1.05)  # 暗いホールになじむ濃い金。艶の明るい点は残る
rgb = np.where(inner[..., None], rgb * al[..., None] + glass * (1 - al[..., None]), rgb)
al = np.where(inner, 1, al)
save('screen_frame', rs(np.dstack([rgb, al * 255]), 1408, 438), WORLD)
save('screen_crown', rs(crown, 252, round(252 * crown.shape[0] / crown.shape[1])), WORLD)
