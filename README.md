# FALSE CROWN（フォールス・クラウン）※仮タイトル

12人の参加者による頭脳戦・心理戦・探索型の1人用サバイバルRPG（プレイヤー1人＋NPC11人）。
見下ろし型2Dフィールド。スマートフォン横画面を基本とし、PCにも対応。

グラフィックは現代的な高解像度描画が前提です（低解像度・レトロ調にはしません）。詳細は [docs/graphics-direction.md](docs/graphics-direction.md) を参照してください。

> **開発中です。** 現在は DAY 1 を最後まで遊べます。完成・未完成の一覧は [docs/status.md](docs/status.md)、暫定仕様は [docs/decisions.md](docs/decisions.md)、
> 検証結果は [docs/balance-report.md](docs/balance-report.md)、素材のクレジットは [CREDITS.md](CREDITS.md) を参照してください。

- 試遊URL（GitHub Pages）: https://shunyamita0804-source.github.io/FALSE-CROWN/

## 技術構成

| 項目 | 内容 |
| --- | --- |
| ビルド | Vite + TypeScript |
| ゲームエンジン | Phaser 4（npm 同梱。CDN 不使用） |
| 描画 | 端末の実解像度で高精細に描画（ピクセル化・拡大フィルターなし）。フィールドと UI は別レイヤー |
| 入力 | キーボード（PC）とタッチボタン（スマホ）を `src/input/InputState.ts` で共通化 |
| オフライン | PWA。開いた時に最初の画面の分（約 23MB）だけを保存し、ほかの絵と効果音は表示した時に貯める。通信なしでもタイトルと、前に見た場面は遊べる（声と BGM は鳴らない）。確認は `scripts/check-offline.cjs` |
| iOS アプリ化 | Capacitor 用設定済み（`capacitor.config.json`） |
| 公開 | `main` へ push すると GitHub Actions で GitHub Pages に自動デプロイ |

### 操作（仮）

| 論理ボタン | PC | スマホ |
| --- | --- | --- |
| 上下左右 | 矢印キー / WASD | 画面左の十字キー |
| A（決定） | Z / Enter / Space | 画面右 A |
| B（キャンセル） | X / Esc / Backspace | 画面右 B |
| START | C / Tab | 画面下中央 |

## 開発

```bash
npm install
npm run dev        # 開発サーバー（同一LANのスマホからもアクセス可）
npm run build      # 型チェック＋本番ビルド（dist/）
npm run preview    # ビルド結果の確認
npm test           # 自動テスト（vitest）
VITE_CHANNEL=product npm run build   # 製品版（開発者メニューなし、2日目以降は購入判定）
```

## フォルダ構成

```
public/
  icons/                  アプリアイコン（仮）
  assets/                 ゲーム素材の置き場（受領次第ここに配置）
    sprites/characters/   キャラクター（プレイヤー・NPC）スプライト
    tilesets/             フィールド用の背景・タイル素材
    maps/                 マップデータ（Tiled の .tmj など）
    ui/                   UI 素材（ウィンドウ枠・アイコン等）
    fonts/                フォント（同梱し CDN に頼らない）
    audio/bgm/            BGM
    audio/se/             効果音
docs/graphics-direction.md  グラフィックの方向性
docs/specs/               ChatGPT で作成した仕様書の置き場
src/
  main.ts                 起動・Phaser 設定・Service Worker 登録
  display/viewport.ts     端末の実解像度への追従・論理座標の計算
  config/display.ts       レイアウトの基準値（仮）
  input/InputState.ts     入力の共通化
  scenes/BootScene.ts     素材読み込み（今後ここに追加）
  scenes/FieldScene.ts    フィールド描画レイヤー（現在は仮表示）
  scenes/UIScene.ts       UI 描画レイヤー（現在は仮表示）
```

`public/assets/` 以下に置いた絵と効果音は、一度表示するとオフラインでも読み込めます。タイトル画面に要る絵を足した時は、`vite.config.ts` の `globPatterns` にも足してください。

## iPhone アプリ

`npm run ios` で中身を作り、`npx cap open ios` で Xcode を開きます。手順・提出の前に決める物・仕組みは [docs/ios.md](docs/ios.md)。
