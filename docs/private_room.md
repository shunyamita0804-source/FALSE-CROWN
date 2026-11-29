# 生活棟の個室：家具を分けた素材（v0.31.1、2026-11-29）

本人納品の `FALSE_CROWN_private_room_complete.zip`（README・placement.json・manifest.csv を確認。`private_room_progress` は途中版なので使わない）。絵は加工していない。

## 取り込み
- `python3 -I scripts/import-redesign.py --add <ZIP を展開したフォルダ>`：背景 `revised/maps/3f/living_bedroom.png` を `public/assets/maps/3f/living_bedroom.png` へ（旧家具入りの絵を置き換え）、家具 17 枚を `public/assets/props/redesign/` へ写し、`src/data/furniture.json` に `living_bedroom` を足す（`--add` は他の部屋を変えない）。
- そのあと `python3 -I scripts/furniture-mask.py`。
- 12 室（`bedroom_<持ち主>`）は同じ表 `living_bedroom` を使う（席の予約は部屋ごと）。
- maps.ts の個室の `block`（旧背景の家具の当たり判定）は外した。家具と、背景に残る小台・植木・棚・衣装棚の当たり判定は納品の多角形が受け持つ。
- 「調べる」：寝台は長椅子の右のマス (5,8)、机は机の椅子の後ろのマス (15,6) から。家具に向いていても調べられる（`area`）。

## 席（6）
| 席 | 家具 | 向き | 人物の絵 |
| --- | --- | --- | --- |
| BR_BENCH | 足元の長椅子 | E | 右向き |
| BR_DESK | 机の椅子（机の天板が足を隠す） | S | 正面 |
| BR_GUEST_L / R | 来客の椅子 | N | 後ろ向き（前の絵を上下に分けて背もたれを手前に） |
| BR_WINDOW_L / R | 窓辺の椅子（斜め SE / SW） | SE / SW | 右 / 左向き（斜めの着席の絵は未納品） |

寝台で横になる絵（寝姿）は未納品なので、寝台は「調べる」のまま。

## 確認
- `sh scripts/with-preview.sh node scripts/check-bedroom.cjs [写真]`：背景 1 枚と家具 17 枚、入口から全 6 席へ歩いて「座る」が出る、座ると着席の絵、立つと立つ位置へ戻る（主人公）、クロエが入口から全 6 席へ歩いて座る、家具の前後の写真。
- `npx vitest run tests/mapaudit.test.ts`（DUMP_GRID で `scripts/collision-review.py` の確認図）。
- 写真は共有フォルダ `private_room_chloe_1129/`。

## 気づいた点
- 窓辺の椅子：座面が斜めで、人物は真横向きのため、膝から下が肘掛けの外へ出て見える。破綻はないが、斜めの着席の絵（`sit_diag.png`）が届けば自然になる（届いた人から自動で使う）。
