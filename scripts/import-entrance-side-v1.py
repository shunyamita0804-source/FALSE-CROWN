"""玄関側 v1 の取り込み（2026-12-01、docs/entrance_side.md）。
使い方: python3 -I scripts/import-entrance-side-v1.py <entrance_side_v1 のフォルダ> <3_front_door.png>
- 背景：前の担当の v1 の確認画像（部品を全部重ねた絵）を土台に、
  ・上の両開きの扉の所だけ v1 の背景（扉の無い戸口）に戻す（扉は部品にして開け閉めする。リビングからの入口）
  ・左の階段の下のくぼみを、本人の個人 ChatGPT の「正面玄関」の絵に差し替える（縁はぼかしてつなぐ）
  ・v1 の柱の右の縁に残っていた黒い 1 画素の縦線（x=403）を、左右の画素の平均で埋める
- 扉：v1 の main_entrance の閉じた絵・開いた絵（同じ画布）をそのまま使う
- furniture.json の entrance_side を作る（扉・壁際の台と植木の当たり判定・出入口）
"""
import importlib.util, os, shutil, sys
import numpy as np
from PIL import Image

OUT = 'public/assets/props/entrance_side'
BOX = (30, 100, 345, 560)       # 赤い枠（原寸）
CROP = (0, 0, 440, 660)         # 依頼の切り出し（原寸）
DOOR = (948, 155, 350, 340)     # 上の扉（x, y, 幅, 高さ）

spec = importlib.util.spec_from_file_location('gr', os.path.join(os.path.dirname(__file__), 'import-gameroom-v1.py'))
gr = importlib.util.module_from_spec(spec); spec.loader.exec_module(gr)

def main():
    v1, front = sys.argv[1:3]
    R = np.asarray(Image.open(f'{v1}/previews/01_no_characters.png').convert('RGB')).astype(float)
    BG = np.asarray(Image.open(f'{v1}/assets/background.png').convert('RGB')).astype(float)
    x, y, w, h = DOOR
    R[y:y + h, x:x + w] = BG[y:y + h, x:x + w]
    E = R.copy()
    E[CROP[1]:CROP[3], CROP[0]:CROP[2]] = np.asarray(Image.open(front).convert('RGB').resize((CROP[2] - CROP[0], CROP[3] - CROP[1]), Image.LANCZOS)).astype(float)
    H, W = R.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    x0, y0, x1, y1 = BOX
    m = np.clip(np.minimum.reduce([xx - x0, x1 - xx, yy - y0, y1 - yy]).astype(float) / 10, 0, 1)
    B = R * (1 - m[..., None]) + E * m[..., None]
    B[65:568, 403] = (B[65:568, 402] + B[65:568, 404]) / 2
    Image.fromarray(B.round().clip(0, 255).astype('uint8')).save('public/assets/maps/3f/entrance_side.png', optimize=True)
    os.makedirs(OUT, exist_ok=True)
    for s in ('open', 'closed'):
        shutil.copyfile(f'{v1}/assets/parts/main_entrance_{s}.png', f'{OUT}/door_living_{s}.png')
    R_ = gr.rect
    room = {
        'bg': 'maps/3f/entrance_side', 'px': [2048, 1152],
        'props': [{'id': 'door_living', 'x': x, 'y': y, 'w': w, 'h': h, 'depth': 500, 'img': 'props/entrance_side/door_living_closed',
                   'door': {'open': 'props/entrance_side/door_living_open', 'closed': 'props/entrance_side/door_living_closed', 'initial': 'closed', 'closedPoly': [], 'pass': 'to_living'}}],
        'seats': [],
        # 壁際の台と植木（背景に描いてある。v1 の当たり判定）と、正面玄関の扉の前の段
        'colliders': [{'id': 'console_table', 'poly': R_(1507, 497, 1793, 523)}, {'id': 'potted_plant', 'poly': R_(1800, 480, 1885, 520)},
                      {'id': 'front_door', 'poly': R_(40, 395, 330, 418)}],
        'cells': [], 'anchors': [],
        'exits': [{'id': 'to_living', 'poly': R_(950, 155, 1296, 500), 'a': [1120, 566]}],
        'walkable': [[[35, 415], [340, 415], [340, 941], [2000, 941], [2000, 515], [400, 515], [400, 382], [35, 382]], R_(900, 490, 1350, 950)],
        'noWait': [{'id': 'entrance_nowait_door', 'poly': R_(900, 500, 1350, 640)}],
    }
    gr.replace_room('entrance_side', room)

if __name__ == '__main__':
    main()
