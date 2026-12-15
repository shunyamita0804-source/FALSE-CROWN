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

## 私物（v0.68.2、建物②の納品 private_room_belongings v1＝スーツケースだけの途中版）
- 12 室は同じ家具の表（furniture.json の living_bedroom）を使い、持ち主の私物だけを部屋ごとに足す（`world/furniture.ts` の `furnitureOf`、表は `src/data/belongings.json`）。
- 持ち主：`bedroom_<npc_xx>` はその人、`bedroom_hero` は主人公の性別で `hero_m`／`hero_f`（`ui/art.ts` の `setHeroGender` が `setBedroomHero` を呼ぶ）。
- 取り込み：`python3 -I scripts/import-belongings.py <納品フォルダ>...`（同じ id は置き換え）。絵は `public/assets/props/belongings/<owner>/`。
- v1 のスーツケースは人物と比べて大きすぎた（人の胸〜頭の高さ）。描き直しが届くまで、表示だけ 0.6 倍にして衣装棚の前の床（足元の中心 (1080,270)）に置く。当たり判定は足元の幅 8 割×14px。接地影は仮（`*_shadow_tmp.png`、絵の形をつぶしてぼかした物）。
- 確認：`sh scripts/with-preview.sh node scripts/check-belongings.cjs [写真]`（13 組それぞれ自分の私物だけ、入口から 6 席へ歩ける）。
- v2 途中納品（同じ日）：スーツケースの影 13 点（仮の影と置き換え）、クロエのケースの描き直し（灰緑の布張り、原寸 80×46）、小物を外した机（1 枚の絵を y 28 で後ろの絵と前の絵に分けた）、アレックスの私物 4 点（机の上 3＋長椅子の上着）。
- 小物を外した机は、机の上の物（id が desk_）がある部屋だけに使う（belongings.json の replace）。ほかの部屋は今の机（ランプ・花が焼き込まれた絵）のまま。共通のランプはまだ届いていないので、アレックスの机にはランプが無い。
- 描き順：机の上の物は机の前の絵の上、長椅子の上の服は長椅子の後ろの絵のすぐ上（座った人より奥）、寝台の上は寝台の前の絵の上。
- v2 全部（12-01 夕方、part1＋part2 を 1 つのフォルダにまとめて取り込み）：13 組すべてに机の上 3 点＋寝台・長椅子の上の服など 1 点。これで 13 部屋とも小物を外した机に替わる。
- 共通の机のランプ（desk_lamp_on）は、小物を外した机に焼き込まれていないので、机を差し替えた部屋にだけ足す（belongings.json の replace.bedroom_desk.extras、furnitureOf が足す）。納品の位置だと台座が天板の左の縁に掛かるので、+12,+6 だけ内側へ寄せた（import-belongings.py の LAMP_NUDGE）。消えた絵 desk_lamp_off も写してある（夜の切り替えは未実装）。
- 置かなかった物：ランプのにじみ desk_lamp_glow（縁の丸がはっきり見えて光の玉に見えた。LAMP_GLOW=False）、ココの bed_plush_coco（小さなベッドごとの絵で、寝台の上にもう 1 台ベッドが載って見えた。SKIP）。どちらも直し依頼中。共通の花・下敷き・小箱は納品が既定で使わない（enabled_by_default false）ので置かない。
- npc_02_kanzaki の私物は「julius」の名前で届いたが、部屋の持ち主（npc_02）がレオンに替わっても数学者の物（チョーク・ノート・筆箱）なのでそのまま使える。
- v3（12-01 夕方、依頼 1d の返事）：全部合格。レオン（302 npc_02_kanzaki）・マルタ（npc_13_marta）・ノーラ（npc_14_nora）の一式、ココのうさぎ（v2 の小さなベッドの絵を置き換え）、天板の線を直した机、ランプの光。
  - 302 はユリウスの一式（*_julius）を外し、絵は resources/second_round/belongings/npc_02_julius/ へ保管（import-belongings.py の RETIRE）。
  - ランプの位置は v3 からゲームの座標で届く（寄せ直さない）。光は外周が段差の平らな楕円だったので、取り込みでぼかして使う（GLOW_BLUR 7、加算）。
  - 机の左の縁に残っていた作業用の印（純粋な赤・黄の点）は取り込みで周りの色に埋めた（clean_marks）。
  - マルタ・ノーラの部屋は参加者の抽選のブランチ（v0.72.0）でできるので、このブランチの check-belongings.cjs では SKIP と出る。
- 残り：脱落者の部屋の私物の扱い。
- v4（12-15、建物②の納品 private_room_belongings_v4 part1・part2）：追加5人（ユリア npc_16・アレン npc_17・ランス npc_18・セリーヌ npc_19・マレーネ npc_20）の一式 30 枚、全部合格。
  - 物の中身の不透明度が 250〜253 で床や机の模様がうっすら透けていたので、取り込みで 245 以上を 255 にした（import-belongings.py の SOLID_ALPHA）。影の濃さの上限が 49（前の組の半分）だったので 100 にそろえた（SHADOW_ALPHA_MAX）。
- 私物の見せる大きさ（12-15 本人「部屋に対してスーツケースと服が小さく目立たない」、全員）：荷物 1.3 倍（足元の中心を固定、影は横 1.3・縦 1.15、当たり判定も横に広げる）、寝台の上 1.4 倍、長椅子の上 1.15 倍（座面の幅 50px に収める）、机の上はそのまま。belongings.json は納品のままで、world/furniture.ts の BELONGING_SCALE が読み込みの時に掛ける。
- 確認の check-belongings.cjs は、参加者の顔ぶれで部屋が変わるので、その人の私物が出る個室を探して見る。2 回目は追加5人とヘレナが入る顔ぶれ（開発者メニューの fc_dev_cast）で見る。
- 主人公の私物は職業で変わる（12-15 本人「オタクも別で」）：owner hero_<性別>_<職業> の一式があればそれ、無ければ base の職業（2 周目の廃人→オタクなど）、それも無ければ男女共通の hero_m／hero_f。world/furniture.ts の heroBelongingsOwner、職業は main.ts の bindBedroomHeroJob が渡す。12-15 時点の一式：otaku・artist・actor・host・oilheir（課金と2周目のオタク系はすべてそろった）。会社員・大学生・役員・有名大学の学生は男女共通のまま。
