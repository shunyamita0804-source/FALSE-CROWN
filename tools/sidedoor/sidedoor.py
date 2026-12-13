#!/usr/bin/env python3
"""
横の壁の扉（2026-12-13 本人ルール）：閉じた時は壁ぞいの「扉の厚みの板」1枚、開く時はその板が蝶番を軸に部屋の側へ斜めに回る。
正面向きの扉の絵（扉の板の部分）を貼る面にして、厚みの板・開いた形・足元の影をコードで描く。新しい絵は頼まない。

座標は画面（x 右、y 下）。右の壁なら部屋は左（-x）、左の壁なら部屋は右（+x）。
蝶番は開口部の奥（y の小さい側）の床の点 hinge。開口部は床の上で y 方向に Lf、扉の幅（正面から見た時）は W、高さ H、厚み t。
開く角 theta（度）：0 で壁ぞい、90 で正面向き。
"""
import math
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageStat


def _affine_face(face: Image.Image, origin, ax, ay, size, ss):
    """face（幅 fw・高さ fh）を、origin＋a*ax＋b*ay（a,b∈[0,1]）の平行四辺形へ貼る。出力は size（ss 倍の画布）。"""
    fw, fh = face.size
    ox, oy = origin
    # 出力 (X,Y) = o + a*ax + b*ay を a,b について解く（2×2 の逆行列）
    det = ax[0] * ay[1] - ax[1] * ay[0]
    if abs(det) < 1e-6:
        return None
    i00, i01 = ay[1] / det, -ay[0] / det
    i10, i11 = -ax[1] / det, ax[0] / det
    # a = i00*(X-ox) + i01*(Y-oy) ; b = i10*(X-ox) + i11*(Y-oy) ; 入力 tx = a*fw, ty = b*fh
    c = (fw * i00, fw * i01, -fw * (i00 * ox + i01 * oy),
         fh * i10, fh * i11, -fh * (i10 * ox + i11 * oy))
    return face.transform(size, Image.AFFINE, c, resample=Image.BICUBIC)


def _poly(size, pts, fill):
    im = Image.new('RGBA', size, (0, 0, 0, 0))
    ImageDraw.Draw(im).polygon([tuple(p) for p in pts], fill=fill)
    return im


def _mask_poly(size, pts):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).polygon([tuple(p) for p in pts], fill=255)
    return m


def tone(face: Image.Image):
    """面の平均の色（不透明な所だけ）。厚みの面の色に使う。"""
    rgb = face.convert('RGB')
    st = ImageStat.Stat(rgb, mask=face.getchannel('A'))
    return tuple(int(v) for v in st.mean[:3])


def shade(rgb, k):
    return tuple(max(0, min(255, int(c * k))) for c in rgb)


def render(face: Image.Image, *, side: str, W: float, Lf: float, H: float, t: float, theta: float,
           box, hinge, ss: int = 4, out_scale: float = 1.0, gap: bool = False, shadow: bool = True,
           edge_rgb=None, face_dark: float = 0.92):
    """box＝出力の範囲 (x0, y0, x1, y1)（画面座標）。hinge＝蝶番の床の点（画面座標）。
    戻り値は box の大きさ×out_scale の RGBA。"""
    x0, y0, x1, y1 = box
    S = ss * out_scale
    size = (int(round((x1 - x0) * S)), int(round((y1 - y0) * S)))
    sx = -1 if side == 'right' else 1          # 部屋の向き（x）
    th = math.radians(theta)

    def P(x, y):  # 画面座標 → 画布
        return ((x - x0) * S, (y - y0) * S)

    hx, hy = hinge
    # 扉の向き（床の上、蝶番→先端）と厚みの向き（壁の奥へ向かう側を 0、部屋の側へ t）
    ux, uy = sx * W * math.sin(th), Lf * math.cos(th)
    # 厚み：閉じた時は壁の中（部屋と反対）へ t。回ると扉と直角のまま回り、手前（+y）を向く
    nx, ny = -sx * t * math.cos(th), t * (Lf / W) * math.sin(th)
    rgb = edge_rgb or tone(face)
    canvas = Image.new('RGBA', size, (0, 0, 0, 0))

    # 開口部の暗い隙間（開いた時だけ）：閉じた板があった所
    if gap:
        g = [P(hx, hy - H), P(hx - sx * t, hy - H), P(hx - sx * t, hy + Lf), P(hx, hy + Lf)]
        canvas.alpha_composite(_poly(size, g, (12, 10, 9, 235)))

    # 足元の影（床に落ちる、ぼかし）
    if shadow:
        k = 0.5 + 0.5 * math.sin(th)
        sh = [P(hx, hy), P(hx + ux, hy + uy), P(hx + ux + sx * 6 * k, hy + uy + 12 * k),
              P(hx + sx * 2 * k, hy + 8 * k)]
        s = _poly(size, sh, (0, 0, 0, int(110 * (0.4 + 0.6 * k))))
        s = s.filter(ImageFilter.GaussianBlur(5 * S))
        canvas.alpha_composite(s)

    # 4 つの縦の角（床）：蝶番 h0、先端 h1、厚み側 h0n・h1n
    h0 = (hx, hy); h1 = (hx + ux, hy + uy)
    h0n = (hx + nx, hy + ny); h1n = (hx + ux + nx, hy + uy + ny)
    up = lambda p: (p[0], p[1] - H)

    # 見える大きな面：手前（+y）を向く、厚みの側（n だけずらした面）
    if theta > 1:
        f = face.convert('RGBA')
        # 扉の絵の蝶番側を蝶番に合わせる：右の壁は絵の右端が蝶番（手前を向いた面は廊下側＝絵の裏、左右反転で合う）
        if side == 'left':
            f = f.transpose(Image.FLIP_LEFT_RIGHT)
        f = ImageEnhance.Brightness(f).enhance(face_dark * (0.85 + 0.15 * math.sin(th)))
        # 原点＝蝶番の上、ax＝先端へ、ay＝下へ。絵の右端（tx=fw）が蝶番になるよう、左右を反転して貼る
        f = f.transpose(Image.FLIP_LEFT_RIGHT)
        org = P(*up(h0n)); ax = (ux * S, uy * S); ay = (0, H * S)
        im = _affine_face(f, org, ax, ay, size, ss)
        if im is not None:
            canvas.alpha_composite(im)

    # 先端の厚みの面（先端の縦の帯）
    end = [P(*up(h1)), P(*up(h1n)), P(*h1n), P(*h1)]
    canvas.alpha_composite(_poly(size, end, shade(rgb, 0.72) + (255,)))
    # 上の面
    top = [P(*up(h0)), P(*up(h1)), P(*up(h1n)), P(*up(h0n))]
    canvas.alpha_composite(_poly(size, top, shade(rgb, 1.06) + (255,)))
    # 縁取り（細い暗い線）で輪郭をはっきりさせる
    d = ImageDraw.Draw(canvas)
    lw = max(1, int(round(1.2 * S)))
    outline = shade(rgb, 0.35) + (230,)
    for poly in (end, top):
        d.line([tuple(p) for p in poly] + [tuple(poly[0])], fill=outline, width=lw)
    if theta > 1:
        fpoly = [P(*up(h0n)), P(*up(h1n)), P(*h1n), P(*h0n)]
        d.line([tuple(p) for p in fpoly] + [tuple(fpoly[0])], fill=outline, width=lw)

    out = canvas.resize((max(1, size[0] // ss), max(1, size[1] // ss)), Image.LANCZOS)
    return out


def bounds(*, side, W, Lf, H, t, thetas, hinge, pad=8):
    """閉じた形と開いた形の両方が入る範囲（画面座標、整数）。"""
    sx = -1 if side == 'right' else 1
    hx, hy = hinge
    xs, ys = [hx, hx - sx * t], [hy - H, hy + Lf]
    for theta in thetas:
        th = math.radians(theta)
        ux, uy = sx * W * math.sin(th), Lf * math.cos(th)
        nx, ny = -sx * t * math.cos(th), t * (Lf / W) * math.sin(th)
        for px, py in ((hx + ux, hy + uy), (hx + ux + nx, hy + uy + ny), (hx + nx, hy + ny)):
            xs += [px]; ys += [py, py - H]
    return (int(math.floor(min(xs) - pad)), int(math.floor(min(ys) - pad)),
            int(math.ceil(max(xs) + pad)), int(math.ceil(max(ys) + pad)))
