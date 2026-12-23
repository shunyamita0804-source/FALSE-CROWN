# 会議用：アップ絵（768×1024）は肩の両端が絵の外で切れている。端の帯だけを外へのばして下へ丸め、肩を両端まで続ける。
# 顔・首・胸の真ん中は動かさない。切れ目の位置は normal の絵で測り、同じ人の全部の表情に同じ数でかける（表情で肩幅が変わらない）。
import numpy as np
from PIL import Image
from scipy import ndimage

PAD = 130        # 左右に足す幅。出来上がりは 1028×1024
SEEN = 940       # これより下は会議の卓に隠れる


def cut(a):
    """左の端の切れ目を測る。（肩の始まる高さ, のばす幅, 下げる量）。切れていなければ None"""
    h = a.shape[0]
    # 端で切れている所のうち、いちばん長い続き（肩か、束ねた髪）。髪のすき間は 52px まで続きとみなし、細い毛先は数えない
    on = np.concatenate([[0], a[:, 2, 3] > 128, [0]]).astype(int)
    st, en = np.where(np.diff(on) == 1)[0], np.where(np.diff(on) == -1)[0]
    keep = np.concatenate([[True], st[1:] - en[:-1] > 52]) if len(st) else []
    st, en = st[keep], en[np.roll(keep, -1)] if len(st) else en
    runs = [(z - y, y, z) for y, z in zip(st, en) if y < SEEN]
    if not runs or max(runs)[0] < 45:                   # 肩が絵の中に収まっている人
        return None
    n, y0, _ = max(runs)
    e = int(np.clip(min(n, 270) * .42, 14, 112))        # のばす幅
    fall = min(h - y0, n * 1.6) * 1.05                  # 外の端で下げる量
    return y0, e, fall


def side(a, c):
    """左の端を直す。a は α を掛けた RGBA（float）。左に PAD だけ広げた絵を返す。"""
    h, w = a.shape[:2]
    out = np.zeros((h, w + PAD, 4), np.float32)
    out[:, PAD:] = a
    if c is None:
        return out
    y0, e, fall = c
    band = 3 * e                                        # 元の絵の、のばしに使う帯
    X = np.arange(-e, band, dtype=np.float32)[None]
    Y = np.arange(h, dtype=np.float32)[:, None]
    v = np.clip((Y - (y0 - 130)) / 110, 0, 1)
    v = v * v * (3 - 2 * v)                             # 肩より上（顔・髪）は動かさない
    sx = X + v * e * (1 - (X + e) / (band + e)) ** 2    # 横：外ほど大きくのびる
    t = np.clip((band * .28 - X) / (band * .28 + e), 0, 1)
    sy = Y - v * (1 - np.sqrt(np.clip(1 - t ** 2.2, 0, 1))) * fall   # 縦：外ほど下がる
    ok = (sx >= 0) & (sy >= 0)
    sx, sy = np.clip(sx, 0, w - 1.001), np.clip(np.broadcast_to(sy, sx.shape), 0, h - 1.001)
    x0, yy = sx.astype(int), sy.astype(int)
    fx, fy = (sx - x0)[..., None], (sy - yy)[..., None]
    p = (a[yy, x0] * (1 - fx) + a[yy, x0 + 1] * fx) * (1 - fy) + (a[yy + 1, x0] * (1 - fx) + a[yy + 1, x0 + 1] * fx) * fy
    p[~ok] = 0
    p[..., :3] *= 1 - .28 * np.clip((-X - e * .35) / (e * .65), 0, 1)[..., None] ** 1.5   # 腕の外側の丸み
    out[:, PAD - e:PAD + band] = p
    return out


def extend(im, normal=None):
    """im：直す絵。normal：同じ人の portrait_normal（省くと im で測る）"""
    n = np.asarray((normal or im).convert('RGBA')).astype(np.float32)
    a = np.asarray(im.convert('RGBA')).astype(np.float32)
    a[..., :3] *= a[..., 3:] / 255
    left, right = side(a, cut(n)), side(a[:, ::-1], cut(n[:, ::-1]))[:, ::-1]
    m = a.shape[1] // 2
    o = np.concatenate([left[:, :PAD + m], right[:, m:]], 1)
    o[..., :3] = np.where(o[..., 3:] > 1, o[..., :3] * 255 / np.maximum(o[..., 3:], 1), 0)
    lab, k = ndimage.label(o[..., 3] > 40)               # のばした時に離れた毛先のかけらを消す
    size = ndimage.sum_labels(np.ones_like(lab), lab, range(k + 1))
    o[(size < size[1:].max() * .02)[lab] & (lab > 0)] = 0
    return Image.fromarray(np.clip(o, 0, 255).astype(np.uint8))
