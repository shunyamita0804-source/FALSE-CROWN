"""生活棟の廊下の花びん（props/corridor2/flower_vase）に残っていた壁の切れ端を、花と鉢の輪郭で切り直す（2026-12-24）。
git の元の絵から作り直すので、何度走らせても同じ結果になる。"""
import io
import subprocess
from PIL import Image, ImageChops, ImageDraw

PATH = 'public/assets/props/corridor2/flower_vase.webp'
SRC = 'd526371f'
# 輪郭（8 倍に拡大した座標）
EDGE = [(300, 72), (330, 48), (425, 53), (455, 80), (520, 112), (540, 142), (608, 200), (628, 290), (648, 390), (628, 440), (606, 468),
        (592, 500), (556, 556), (522, 618), (440, 704), (290, 704), (232, 660), (190, 600), (180, 545), (166, 502), (130, 488), (92, 503),
        (86, 482), (112, 446), (62, 444), (40, 380), (45, 330), (80, 262), (92, 218), (130, 165), (188, 138), (212, 96), (270, 82)]

raw = subprocess.run(['git', 'show', f'{SRC}:{PATH}'], capture_output=True, check=True).stdout
im = Image.open(io.BytesIO(raw)).convert('RGBA')
mask = Image.new('L', (im.width * 8, im.height * 8), 0)
ImageDraw.Draw(mask).polygon(EDGE, fill=255)
im.putalpha(ImageChops.multiply(im.getchannel('A'), mask.resize(im.size, Image.LANCZOS)))
im.save(PATH, lossless=True, exact=False)
