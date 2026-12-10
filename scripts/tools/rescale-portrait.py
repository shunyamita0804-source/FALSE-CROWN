"""アップ絵の顔の大きさを既存の人にそろえる（2026-12-10 本人「ユリアとランス、他と比べて顔小さくない？」）。

使い方: python3 scripts/tools/rescale-portrait.py <倍率> <元の目の高さ> <新しい目の高さ> <ファイル...>
  768×1024 の絵を、目の高さ・横の中心 (x=384) を軸に倍率で拡大し、目が新しい高さに来るように置き直す（同じ大きさのまま上書き）。
  1 人の表情・部屋着は全部同じ切り抜きなので、同じ数字で全部に掛ける。重ねがけしないこと（元に戻すには git から）。
  透明のふちに色がにじまないよう、拡大は不透明度を掛けた色（RGBa）で行う。

基準（12-10 測定、768×1024 の座標）：目の高さ ≈ 355〜390、目〜あごの長さ 女性 ≈ 205〜220・男性 ≈ 230〜250。
"""
import sys
from PIL import Image

s, e0, e1 = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3])
for p in sys.argv[4:]:
    im = Image.open(p)
    fmt = im.format
    im = im.convert('RGBA')
    W, H = im.size
    nw, nh = round(W * s), round(H * s)
    big = im.convert('RGBa').resize((nw, nh), Image.LANCZOS).convert('RGBA')
    # 元の (W/2, e0) が (W/2, e1) に来る
    ox = round(W / 2 - (W / 2) * s)
    oy = round(e1 - e0 * s)
    out = big.crop((-ox, -oy, -ox + W, -oy + H))  # はみ出しは透明で埋まる
    if fmt == 'WEBP':
        out.save(p, 'WEBP', quality=92, method=6)
    else:
        out.save(p, 'PNG', optimize=True)
    print(p, f'x{s} eye {e0}->{e1}')
