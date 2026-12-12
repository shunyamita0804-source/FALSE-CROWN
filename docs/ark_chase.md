# PANDEMIC ARK 新（会議なしの追いかけっこ版）

2026-12-12 本人の案。設計書（Claude Doc）：「PANDEMIC ARK 追いかけっこ版 設計書」https://claude.ai/artifact/QSXdt5q5xLtdEabatEBA3A

- 本番の DAY2 は今の ARK（会議あり）のまま。この版は開発者メニュー【DAY2】の「パンデミック・アーク新」だけで始まる（`s.flags.arkChase` → `mainOpts` の `chase` → `ARK_CURRENT.init` が `ARKC` を使う。状態は protocol 3）。
- 本体：`src/matches/ark_chase.ts`（決まり・NPC・自動対戦・点数）。会場：`src/ui/games/arkchasehall.ts`。役職の札・結果：`src/ui/games/arkchase.ts`。説明：`src/ui/arkguide.ts` の `arkChaseGuide`（字幕だけ、段階 ID は `chase_`）。
- 地図・絵は今の ARK の館をそのまま使う（物資・納品・部屋の装置は置かない。動力室の装置が鐘。隠れ場所は今の 5 か所＋保管室）。
- 効果音 25 個は `tools/se/ark_chase_se.py` の自作（仮、`arkc*`）。

## 設計書から変えた数（自動対戦の結果）

設計書の推奨値（殺人鬼の間隔 30 秒・最初 20 秒・届く距離 1.8・時間切れで白の生存 2 人以下なら黒の勝ち）では、NPC だけの自動対戦で黒の勝ちが 98%（白の生存は平均 0.6 人）になった。NPC の白の動き（警戒・人の輪に寄る・そばの人から疑いを聞く・逃げ先）を直しても 75〜85% までしか下がらなかったので、試作は次の数にした。

| 項目 | 設計書の推奨 | 試作 |
| --- | --- | --- |
| 殺人鬼の間隔 | 30 秒 | 40 秒 |
| ラウンドの最初の間隔 | 20 秒 | 30 秒 |
| 感染が届く距離 | 1.8 マス | 1.5 マス（隣と斜め） |
| 時間切れの黒の勝ち | 白の生存 2 人以下 | 1 人以下 |

この数で 100 試合：黒の勝ち 41〜55%（試合ごとのぶれ込み）。確かめ方：`npx vitest run tests/ark_chase.test.ts`（40 試合）、`BAL=1 N=200 npx vitest run tests/ark_chase.test.ts`（人数別の表）。

## 確かめ方

- 自動テスト：`tests/ark_chase.test.ts`
- ブラウザ（iPhone 横画面相当、実機ではない）：`npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-ark-chase.cjs <写真の保存先>`（開発メニュー → 受付 → 役職 → 説明 → 探索 → 隠れる → ロックの発表 → 幽霊 → 結果、16 項目）

## 変更履歴

- 2026-12-12 v0.187.0 試作。開発者メニューに「パンデミック・アーク新」。
