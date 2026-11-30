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
