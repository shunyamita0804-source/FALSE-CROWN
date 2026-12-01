# クラウン・ハイストの盤面・演出（UI 第7便）と模型卓・操作卓（建物 heist_props_v1）の取り込み（v0.70.4、2026-12-01）

## 建物：模型卓・操作卓（heist_props_v1）
- 合格。`public/assets/props/heist/`。台と操作卓は納品の `source/`（表示の 2 倍）を置き、表示は 240×180・224×168（`data/match_furniture.json`）。影は床（depth 0.9）。
- 操作卓の画面の光（`hs_console_screen_glow`）は加算でゆっくり明滅（家具の `pulse`）。操作卓は競技中にしか置かないので、置かれている間＝調べられる間。
- 模型を重ねる天板：`ui/games/hshall.ts` の `MODEL_TOP = {x:1704, y:612, w:212, h:66}`（納品の overlay_top_rect を絵で測り直した）。
- 当たり判定：模型卓は脚の接地 y 668〜738、操作卓は台の接地 y 592〜636。
- 影・光は家具の ID の後ろに `_shadow`・`_glow` を付け、家具と一緒に片付く（`world/furniture.ts` の furnitureOf は partOf で外す）。
- 任意の 2 点（模型卓の手前の絵・ガラスの覆い）は作られていない（担当が「使わない設計」と判断）。無くても困らない。

## UI 第7便（28 点＋開錠の目盛りの済 1 点）
`public/assets/ui/v11/heist/`。登録は `assets/registry.ts`（`v11/heist/<名前>`）、使い方は `style.css` の「クラウン・ハイスト 第7便」。部品が無ければ前の CSS のまま。

| 部品 | 使う所 |
|---|---|
| hs_board_bg | 操作卓の盤面・説明の盤面・模型卓の模型の地 |
| hs_zone_vault / _open / _exit / _corridor | 区域の札（9-slice。金庫は左の扉の帯と錠を伸ばさないよう 上 60・左 36 の切れ目） |
| hs_zone_target / _chosen | 押せる区域・選んだ区域の縁（上に重ねる） |
| hs_piece_ring_guard / _intruder / _me | 駒の枠（顔の上）、自分は金の二重の輪を後ろに |
| hs_mark_carry / hs_mark_captured | 運んでいる印・捕まった印（顔に重ねる） |
| hs_loot / _empty, hs_lock_pip / _done | 盗品・開錠の目盛り（模型の盗品と搬出数にも） |
| hs_fx_capture / _unlock / _deliver | 結果の画面を開いた時、その区域の上に 0.6 秒（`boardFx`） |
| hs_result_head_guard / _intruder | 終了の見出し |
| hs_side_badge_guard / _intruder | 上の帯の自分の陣営 |
| hs_promise_kept / _broken | 作戦記録と結果の「守った／破った」 |
| hs_offer_frame / _head / _row, hs_icon_pay / _share | 相談の提案カード（下記） |

使っていない：`hs_link`（つなぐ線は SVG の線で描き、同じ色の 3 重線にした。斜めの線に横長の絵は使えないため）。

### 進行担当が直した所（SVG を直して描き直し。元の納品は共有フォルダ heist_1201/ に）
1. 駒の枠：陣営の紋章が顔の上（枠の中）に描かれていた → 右下の縁へ移し、内側の細い輪を外した（顔を大きく入れるため）。
2. 搬出口の札：中に大きな矢印・箱・台が描かれていて、駒（4〜8 人）の場所をふさいでいた → 外し、右上の角（伸びない所）に小さな矢印。
3. 通路・中央の札：中の矢印が名前と重なった → 外した。
4. 金庫の札（閉・開）：中の 2 本線を外した（盗品・目盛り・駒の場所）。
5. 提案カード：4 欄が 1 枚に焼き込まれていて、欄の高さを変えられない（押せる大きさにできない）→ 枠（hs_offer_frame）・見出し（hs_offer_head）・欄（hs_offer_row）に分けた。

### 相談の提案カード
前は「区域 → 相手 → 見返り」と選択肢の画面を 3 回。いまは 1 枚のカードで 場所・担当・タイミング・見返り を選んで「これで頼む」（`ui/games/hstalk.ts` の offerCard）。
- 場所の候補が 1 つなら最初から選ばれている。場所（と、狙う人）を選ぶまで「これで頼む」は押せない。
- タイミングは今は「この手」だけ（競技の決まりに時期の指定は無い）。
- ピースの前払い（hs_icon_pay）は、競技中の個人間のピースのやり取りを無くした本人の決定（12-01）で眠っている（HS_DEAL.maxPay = 0 の間は欄に出ない）。

## 確認
- 自動テスト 676 件。
- 画面（ブラウザ再現、iPhone 横画面相当）：`IPHONE=1 sh scripts/with-preview.sh node scripts/check-heist-day1.cjs <保存先>`。提案カードの手順をこのカードに合わせた。
- 一瞬の効果（0.6 秒）は静止画では撮れていない。実機で未確認。
