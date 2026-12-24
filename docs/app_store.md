# App Store への提出

2026-12-24 作成。まだ公開・登録・提出はしていない（下書きまで）。アプリの組み立て方は docs/ios.md。

- 手順・ストアの文・プライバシーポリシー・サポート・年齢区分・審査メモの下書き：https://claude.ai/artifact/FDzqDmgdjsbwLgTTgBNzD4
- 貼り付け用の文と画像：プロジェクトの共有フォルダ `app_store_1224/`（リポジトリには入れない）

## 提出の前にコードで埋める所

| 物 | 場所 |
| --- | --- |
| プライバシーポリシーとサポートの URL | `src/config/storeRelease.ts` の `STORE_LINKS`。入れると設定に入口が出る。空のまま `npm run ios` を走らせると注意が出る |
| 英語を出すか | 同じファイルの `EN_READY`。false の間、製品版は日本語だけ（切り替えの行も出ない） |
| ショップ | 決済の実装を `setPurchaseProvider` でつなぐと、製品版でも自動で出る。つなぐまでは、ショップ・鎖つきの特別な職業・鍵つきの「自分で選ぶ」を隠す |
| 版の番号 | `package.json` を 1.0.0 に。タイトルの「製品版」の表示も見直す |
| 広告を入れた時 | `PrivacyInfo.xcprivacy`・App Store Connect の申告・ポリシーの文・追跡の許可の画面を直す |

## スクリーンショットの撮り直し

ふつうのビルド（開発版）の後に。1 つの大きさで 3 分ほど。

```
npm run build
sh scripts/with-preview.sh node scripts/store-shots.cjs <保存先> max   # 2868×1320
sh scripts/with-preview.sh node scripts/store-shots.cjs <保存先> pro   # 2622×1206（最低 1 枚必須）
```

- 場面の名前（`02_gate` など）を最後に付けると 1 枚だけ、`compose` を付けると見出しだけ付け直す。
- Mac で動かすと、文字が iPhone と同じヒラギノになる。提出に使う絵は Mac で撮り直す。
- DAY5・ポーカー・恋愛の場面は使わない（画像は 4+ でも見せられる物だけ、審査の指針 2.3.8）。
