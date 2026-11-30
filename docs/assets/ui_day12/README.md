# DAY1〜2 UI 納品（2026-11-30）の対応表

原本：共有フォルダ `ui_1130/FALSE_CROWN_DAY1-2_UI_package.zip`。検収報告：共有フォルダ `ui_1130/検収報告_DAY1-2_UI.md`。

- ゲームで使う部品 32 点：`public/assets/ui/v11/day12/<名前>.png`（加工なし）。呼び出しは `src/ui/art.ts` の `day12()`・`day12Url()`。
- 枠（9-slice）：`src/assets/registry.ts` の `v11/day12/promise_card`・`reveal_plate`・`panel`（CSS 変数 `--asset-v11-day12-*`）。
- 保管のみ：`hold_line/`（ラスト・ラインの矢印・盾・レーン。ルール未定のため使わない）、`svg/`（全部品の SVG）、`component_manifest.csv`、`MOTION.md`。
- 画面見本・下地（1920×1080）は配置の見本なのでリポジトリに入れていない。

| 部品 | 使う所 |
|---|---|
| gate_{red,blue,white}_{closed,open,overcapacity} | `ui/games/cg.ts` 門の札（選ぶ前＝閉、選んだ・公開＝開、定員超過＝×。× は全員が門へ動いた後） |
| notice_{info,report,alliance,loan}、piece_particle | `ui/notices.ts` お知らせの種類（受け取り＝piece_particle） |
| promise_card、status_* | `ui/screens.ts` 手帳「約束」のカード枠と状態の印 |
| piece_particle | `ui/pieceflow.ts` 受け渡しの確認画面と、粒 3〜5 個の動き |
| reveal_plate、portrait_socket、alliance_link | `ui/pieceflow.ts` 同盟成立 |
| portrait_socket、portrait_selected、relation_confirmed、relation_rumor | `ui/relations.ts` 関係図の顔の枠と凡例 |
| companion | `scenes/FieldScene.ts` 主人公に同行している相手の名札の横 |
| button_*、panel、lane_*、attack_arrow、defense_shield | 未使用（ボタンとパネルは今の正式素材と役割が重なる。ラスト・ラインは保留） |

確認：`npm run build` の後 `sh scripts/with-preview.sh node scripts/check-ui-day12.cjs [保存先]`（日英、iPhone 横画面相当、84 項目）。

## 第2便（2026-11-30、依頼 U01〜U07・F1〜F4）

原本：共有フォルダ `ui_1130/FALSE_CROWN_UI_order2_DELIVERY.zip`。部品は同じ `public/assets/ui/v11/day12/` に置いた（F1〜F4 は同じ名前で差し替え）。寸法表 `component_manifest_order2.csv`。

| 部品 | 使う所 |
|---|---|
| topic_{smalltalk,recent,cooperation,rumor}_{normal,selected} | `ui/talk.ts` 話題を選ぶ（押している間は selected）。励ます・謝るは第3便。個人の話題はアイコン無し |
| request_introduction・request_invitation | `ui/talk.ts` 計略の依頼の種類と確認のカード |
| promise_gate_kept・promise_gate_changed | `ui/games/cg.ts` 公開後の約束の図 |
| hand_rotate・hand_reset | `ui/polyboard.ts` 回す・1つ戻す・全部戻す（hand_grab は未使用） |
| morning_corridor | `ui/screens.ts` の `dayCard`（`app/game.ts` の消灯→翌朝） |
| status_number_plaque | `ui/screens.ts` 手帳「状況」の数字の札（9-slice 28） |
| notice_hud | `ui/notices.ts` 帯のお知らせボタン |
| portrait_socket_ring・portrait_selected_ring | 同盟成立・関係図で顔の上に重ねる |

## 第2便の改訂版（order2_v2）と第3便（order3_v1、2026-11-30）

- `FALSE_CROWN_UI_order2_v2.zip`：部品 32 点と背景は取り込み済みの第2便とバイト単位で同じ（フォルダ構成の整理だけ）。差し替えなし。
- `FALSE_CROWN_UI_order3_v1.zip`：寸法表 `component_manifest_order3.csv`。

| 部品 | 使う所 |
|---|---|
| topic_cheer_{normal,selected} | `ui/talk.ts` 話題「励ます」（U08、新規） |
| topic_apology_{normal,selected} | `ui/talk.ts` 話題「謝る」（U09、新規） |
| topic_rumor_{normal,selected} | 噂を吹き出しから耳と音の波に変更（F5、同じ名前で差し替え） |
| topic_smalltalk_{normal,selected} | 雑談（F5、前と同じ絵） |
