# iPhone アプリ（ios/）

ゲームの中身（`dist`）を Capacitor 8 の iPhone アプリに入れる。画面・音・ルールはブラウザ版と同じコードで、違うのは下の「アプリだけの物」だけ。

## 本人の手が要る事（Mac）

必要な物：Xcode 26 以上、Node 22 以上。

1. 名前の id を決める（例 `com.＜自分の名前＞.falsecrown`）。**一度 App Store Connect に登録すると変えられない。**
2. App Store Connect →「アプリ」→「＋」で新しいアプリを作り、1 の id を選ぶ（id は Certificates, Identifiers & Profiles の Identifiers で先に登録する）。
3. `ios/App/Signing.example.xcconfig` を同じ場所に `Signing.xcconfig` という名前で写し、id とチーム ID（developer.apple.com の「メンバーシップの詳細」）を書く。Xcode の画面の側では変えない（次に最新を取り込む時にぶつかる）。
4. ターミナルで：
   ```bash
   git pull && npm ci
   npm run ios          # 製品版。開発メニューを使いたい時は npm run ios:dev
   npx cap open ios
   ```
5. Xcode で自分の iPhone を選んで ▶。動いたら、行き先を「Any iOS Device」にして Product → Archive → Distribute App → App Store Connect（TestFlight に届く）。

2 回目からは 4 と 5 だけ。版の番号は `package.json`、ビルド番号は日時から自動で付く。

## 提出の前に決める・直す物

| 物 | 今 |
| --- | --- |
| 購入（StoreKit）と広告 | 未実装。製品版では、決済がつながるまでショップと売り物の入口を隠す（`shopOpen`、`src/app/entitlement.ts`）。つながれば自動で出る |
| 遊べる日の上限 | `src/config/playLimit.ts`。最後まで遊べる形にしてから出す |
| プライバシーの申告 | 今は「収集するデータなし」（`ios/App/App/PrivacyInfo.xcprivacy`）。広告を入れたら書き換える |
| 年齢区分 | 質問に答えると自動で決まる。回答案と、恋愛の質問（18+ になるおそれ）は docs/app_store.md |
| 用意する物 | 下書きは全部ある（docs/app_store.md）。プライバシーポリシーとサポートの URL を `src/config/storeRelease.ts` に入れる |

## アプリだけの物

| 物 | 場所 |
| --- | --- |
| 入口（端末のセーブを読んでから本体を読み込む） | `src/native/entry.ts`。`vite.config.ts` が `FC_TARGET=ios` の時だけ差し替える |
| セーブの置き場所 | `src/native/store.ts` と `ios/App/App/SaveStorePlugin.swift`。Application Support/SaveData に 1 項目 1 ファイル。iPhone のバックアップに入る |
| 自動ロック | `src/native/keepAwake.ts`。最後に触ってから 5 分は画面を消さない（仮の決め） |
| 音のファイルの読み方の補正 | `src/native/mediaFetch.ts` |
| 画面 | 横向きだけ・iPhone だけ・時刻の帯なし・下の端の操作は 1 回目をゲームに渡す（`GameViewController.swift`、`Info.plist`） |
| 対応する iPhone | iOS 16.4 以上（画面の作りに使っている CSS が動く版） |

- 製品版（`npm run ios`）には、開発メニュー・セーブの書き出しと読み込み・確認用の入口が入らない。昔の競技は、新しく始めた大会には出ない。
- 素材は全部アプリの中に入るので、通信なしで遊べる。Service Worker は使わない。
- ミュート中（消音スイッチ）は曲も声も鳴らない。

## 確認

`.github/workflows/ios-check.yml`：アプリの土台を触った PR で、GitHub の Mac が実機向け（署名なし）とシミュレーター向けに組み立て、起動 → 強制終了 → もう一度起動まで行う。写真と結果は Actions の「ios-check」に残る。
シミュレーターは実機ではない。音の聞こえ方・発熱・メモリ・文字入力は iPhone で確かめる。
