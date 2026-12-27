# 監獄棟のトイレ・シャワーと、第零牢への隠し通路が開く絵（v0.50.0、2026-11-30）

本人納品（「監獄」の担当）の 3 つの ZIP のうち 2 つと、3 つ目の一部。依頼は `FALSE_CROWN_監獄_水回りと残りの部屋_依頼_1130.zip`。
- `FALSE_CROWN_prison_toilet_v1.zip`：トイレの前室＋男女の内部
- `FALSE_CROWN_prison_shower_v1.zip`：シャワーの前室＋男女の内部
- `FALSE_CROWN_prison_remaining_rooms_v1.zip`：隠し通路（この版で取り込み）、監獄マッチ会場・第零牢（別の版）

README と 6 室の `placement.json` は `docs/assets/prison_wc/` に写した。絵は加工していない（置く位置・重なり順だけ）。

## ZIP の検品
- 男女の内部の部品は男女で同じ画素。トイレとシャワーの前室も同じ画素（案内の文字だけゲームが変える）。同じ絵は 1 つにまとめた（`public/assets/props/prison_wc/`、`t_` はトイレ、`s_` はシャワー、`v_` は前室）。
- 部品は物の大きさに切ってあり、左上の座標が placement.json にある（前の依頼のとおり）。背景は不透過。
- 前室の扉の「開いた」絵は全面透明（開いた姿が無い）。扉は背景に描いてあるので、扉の部品は使っていない。
- 内部の `lamp_left`（x 134, y 391）は、左の床の上に浮いて見える（壁が無い所）。入れていない。監獄の担当へ確認する。
- 空き・使用中の表示は 44×22（生活棟は 48×20）。

## 部屋
| 部屋 id | 名前 | 出入口 |
| --- | --- | --- |
| `prison_toilet` | 監獄棟 トイレ（前室） | 上の左 `to_male`（横 5〜6）、上の中央 `to_prison`（横 9〜10）↔ 共同牢 `to_toilet`、上の右 `to_female`（横 13〜14） |
| `prison_toilet_male`・`_female` | 監獄棟 男性用・女性用トイレ | 下の中央 `to_vestibule`（横 9〜10・縦 9） |
| `prison_shower` | 監獄棟 シャワー室（前室） | トイレの前室と同じ。共同牢 `to_shower` |
| `prison_shower_male`・`_female` | 監獄棟 男性用・女性用シャワー室 | 下の中央 `to_vestibule` |

- どれも 1280×720 の 1 画面（20×12 マス）、B1・監獄棟（`area: 'prison'`）。生活棟の参加者は入れない。男女の部屋はその性別の人だけ（`world/access.ts`）。
- 共同牢の下の小さな扉（トイレ 横 9〜10・縦 25、シャワー 横 32〜33・縦 25）の「準備中」を外して前室へつないだ。
- 前室の案内板は無地の板（納品）で、「男性用」「女性用」の文字はゲームが描く（`RoomDef.signs`、英語は rooms の訳）。中央の扉の上の `sign_service`（「トイレ」）は、共同牢へ戻る扉の上に出すと行き先と食い違うので出していない。
- 歩けるマス：足元（マスの左上から x 32・y 54）が納品の `walkable` の中で、当たり判定（8px ふくらませる）の外。個室の中のマスは歩けない。右の壁ぎわの設備の列（横 17・18）は、使う所だけ歩ける。
- 人物の大きさは他の部屋と同じ 0.65 倍（納品の確認と同じ）。

## 層（納品の phase と sort_y）
背景 0 → 光 0.2（加算）→ 影 0.3 → 排水口 90 → 個室の中の物と人 100＋sort_y/1000（便器 205、シャワー金具 160、仕切り 210、着替えの腰掛け 後 235・前 274）→ 扉 150 → 個室の横の壁 190 → 個室の前の壁 200 → 空き・使用中 220 → 共用部の物と人 300＋sort_y/1000（洗面台 396・568、タオル棚 360、かご 502、灯り 282）→ 出口の壁 500。
人の層は生活棟と同じ `world/toilet.ts`（個室に入っている人だけ 100 台）。

## 個室（world/toilet.ts）
- 生活棟と同じ仕組み（予約 → 開く → 入る → 閉めて施錠・使用中 → 開く → 出る → 閉めて予約を外す）。経路・入口の左右・扉の前のマスは生活棟と同じ寸法（納品が生活棟の見本に合わせている）。
- 扉はトイレもシャワーも、壁の手前のレールに滑車で吊った引き戸（2026-12-27）。板 1 枚（`t_cubicle_door`・`s_cubicle_door`、滑車・金具・影つき）を層 204 で左へ動かす（トイレ 166px、シャワー 168px）。開いた板は壁の前に残る。レール（`*_cubicle_door_rail`、層 202）は 2 枚が動く範囲いっぱい。まん中の灯りは板が来るので外した。前は壁の中へ引き込む引き戸。開け閉めの途中は、閉じた扉の絵（板だけの絵）をそのまま左へ動かす（トイレ 178px、シャワー 170px）。前の壁 200 が引き込み先を隠す。
- 洗面台：前（横 16・縦 5／縦 7）で右を向く。タオル棚：前（横 16・縦 5、2 人目は縦 4）で右を向く。返却かご：真下（横 17・縦 8）で上を向く、2 人目は左隣（横 16・縦 7）で右を向く。棚の真下のマスは行き止まりで、隣に人が立つと出られなくなったので使わない。
- NPC：監獄棟に移った人（`house: 'prison'`）は、トイレ・シャワーの用事で監獄棟の水回りへ行く（`toiletRoomFor`・`showerRoomFor`）。待つのは 2 人まで、2 回待っても空かない人は列を延ばさずに出ていく（納品の `overflow`）。

## 第零牢への隠し通路（remaining_rooms_v1 の hidden_route）
- 5 枚（閉・25・50・75%・開、256×256、原点 (1792,1504)）を `scripts/import-prison.py` の 2 つ目の引数で取り込み、共同牢の部品 `hidden_wall` にした（`furniture.json`）。
- 描き順 1501：下の壁の前景（1500）より上、下の通路の人（足元 1526 以上）より下。絵の開口の外は v6 の背景＋外周前景と同じ画素。
- `h04_open` が立つと、石板が下がって暗い下り階段が見える（1 枚 225ms、納品の 900ms）。旗が立つと部屋が描き直されるので、描き直す前の絵から送り直す。
- 扉のマス：納品の調整案の開口部 x 1892〜2020 に合わせ、横 29〜30 から **横 30〜31**（縦 25）へ移した。h04_open の後だけ下へ進むと第零牢へ。

## 確認
- 制作側の検査（各 README・validation_report）：ゲームでは確かめていない分を含む。この取り込みの合否には使っていない。
- 自動：`tests/prison_wc.test.ts`（8 件：6 室と部品、部品の位置と層が納品どおり、扉・表示・経路、歩けるマス、共同牢 ↔ 前室 ↔ 男女の内部の往復、性別と棟、個室の流れと引き戸の途中、NPC）。`tests/prison.test.ts` の出入口と隠し通路も更新。
- 画面：`npm run build` の後 `sh scripts/with-preview.sh node scripts/check-prison-wc.cjs [写真の保存先]`（147 項目、Playwright の iPhone 横画面相当）。`scripts/check-prison.cjs`（59）、生活棟の `check-toilet.cjs`（91）・`check-shower.cjs`（93）も通る。
- **実機 iPhone は未確認。**

## 残ること
- 会場・第零牢の出口の扉の開いた姿が残る当たり判定（納品の collider_when_open）は使っていない（扉は人が通る 0.65 秒だけ開いた絵）。

## 監獄マッチ会場・第零牢（remaining_rooms_v1、v0.50.2）
- `python3 -I scripts/import-prison-rooms.py <FALSE_CROWN_prison_arena_v1> <FALSE_CROWN_cell_zero_v1>` が `furniture.json` の `prison_arena`・`cell_zero` を書く（`import-redesign.py` で作り直しても監獄の 3 室は残す）。絵は加工しない。背景は `maps/b1/prison_arena_v1`（1536×1152）・`maps/b1/cell_zero_v1`（1152×896）、部品は `props/prison_arena/`・`props/cell_zero/`。納品の placement と README は `docs/assets/prison_rooms/`。
- 描き順：背景 0 → 光 0.2（加算。`FurnitureProp.blend`）→ 床の影 0.3 → 扉の影 0.35 → 物と人（納品の sort_y。ベンチ・寝台は後ろ・前の 2 枚）。
- 歩けるマス：足元が納品の `walkable` の中で、`static_colliders` を 8px ふくらませた範囲の外（`tileWalk`）。会場の 4 席・第零牢の寝台の席は納品の hip・向きのまま、立つ位置は approach に一番近いマス。
- 会場：中央の競技区画（卓とベンチ 4 席）は鉄柵で囲まれ、下の柵の扉（`contest_gate`）は開けたまま（開いた扉の細い姿は当たり判定）。区画へは横 11〜13・縦 14 からだけ入れる。出口は下の壁の鉄の扉（横 11〜12・縦 16、`door.pass: to_hall`）。卓は区画の中の縦 12 から「調べる」。待機地点 8 か所（区画の中 4・外 4）。
- 第零牢：入口は共同牢の隠し通路（横 30〜31・縦 25）→ 第零牢の下の扉（横 8〜9・縦 12、`door.pass: from_cells`）。封筒の束は棚の前（横 8・縦 4）から調べる（h04_game）。「挑戦状」の文字はゲームが封筒の上に描く（`RoomDef.signs` に大きさと色を足した）。寝台の横に座れる。古い読書卓と椅子は外した。
- 確認：`tests/prison_rooms.test.ts`（6 件）、`scripts/check-prison-rooms.cjs`（25 項目）。

## 直し v2（2026-11-30、v0.50.4）
- 依頼 `prison_1130/FALSE_CROWN_監獄_直し依頼_1130.zip` への返事 `FALSE_CROWN_prison_water_revision_v2.zip`。
- 前室の入口の扉 `entry_0〜2`：閉じた絵（水回り v1）と開いた絵（v2、同じ立体を左の蝶番で室内へ 80 度回した絵、184×230）を `props/prison_wc/v_entry_*` に置き、`furniture.json` の `prison_toilet`・`prison_shower` の部品にした（`python3 -I scripts/import-prison-rooms.py --wc-doors`）。トイレとシャワーの絵は同じ。層は 250.282（納品の phase 250＋sort_y 282）。人が通る時だけ開いた絵（`door.pass`）。当たり判定は変えない。
- 内部 4 室の左の灯り：上の壁 (144,148)、層 300.282、光 (60,82)（加算）。絵は v1 の lamp_left_on（`t_lamp_left_on`）。
- 隣の部屋の `door.pass` の扉の絵を、背景と一緒に先読みする（`FieldScene.preloadNeighbours`）。最初に入った時も、通った扉が開いて見える。
- 確認：`tests/prison_wc.test.ts`（9 件）、`check-prison-wc.cjs` 151/151、`check-prison-rooms.cjs` 25/25、`check-living.cjs` 120/120。実機 iPhone は未確認。

## 左右のはし（2026-12-27、v0.263.4、D-3273）
端を引き伸ばした絵をやめ、手前の低い壁と同じ石の、まっすぐな壁の帯を左右に1本ずつ置いた（`side_wall_l`・`side_wall_r`）。横幅いっぱいに写し、壁の外は見せない。
