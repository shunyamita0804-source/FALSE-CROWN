# AGENTS.md（Codex／ChatGPT 向けの作業ルール）

このリポジトリは iPhone 向けゲーム **FALSE CROWN（フォールス・クラウン）** です。
いまの Codex の担当は **DAY7（6 人）のクラウン・マッチ（メインマッチ）「ボマー」（仮称）を新しく作り、本編に入れること** だけです（2026-12-15 から。ルールと id はオーナーと決める。以下 `<id>`）。
ゲームのほかの部分は Claude（別の AI）が作っています。**DAY7 の試合以外を直すと、Claude の作業とぶつかります。** Claude は 2026-12-16 23:00（日本時間）まで作業できないので、今回は **本編に入れる所（日程・遊べる日の上限・開発者メニュー・既存セーブの確認・閉じるボタンの点検）までをあなたが済ませます**。Claude は明けてから点検します。
迷ったら手を止めて、オーナー（三田さん）に日本語で相談してください。

> 以前の担当（DAY2 のクラウン・クエスト `quest`、DAY4 のクラウン・チェイス `cc`・四択の回廊 `cq`）は本編から外れ、古いセーブ用に残っているだけです。DAY2 の PANDEMIC ARK（`ark`）・DAY4 のラスト・サバイバル（`ls`）は Claude の担当です。どれも触らないでください。

依頼の資料（オーナーが ZIP で渡す物）：`FALSE_CROWN_DAY7_main_1215.zip`（はじめに読む・前提・設計方針・既存の競技の分類・設計書のひな形・つなぎ方と本編に入れる手順・完成の定義と閉じるボタンの表）。リポジトリの中では `docs/fh.md`（試合の本体の見本）と `docs/ct.md`（本編に入れるまでの見本、DAY6）を最初に読んでください。

---

## 1. ゲームの概要

- 12 人（主人公＋NPC 11 人。NPC は 15 人の候補から抽選）の頭脳戦・心理戦サバイバル。館で共同生活しながら、毎日のクラウン・マッチで順位を争う。順位の下位は「奈落棟」へ移り、奈落棟の人だけで遊ぶ「奈落マッチ」の最下位が脱落する（1 日 1 人）。見下ろし型 2D、iPhone 横画面が基本。
- クラウン・マッチの日程：DAY1＝クラウン・インサイト（`cin`、12 人）、DAY2＝PANDEMIC ARK（`ark`、11 人）、DAY3＝クラウン・ゲート（`cg`、10 人）、DAY4＝ラスト・サバイバル（`ls`、9 人）、DAY5＝クラウン・カンパニー（`comp`、8 人）、DAY6＝クラウン・テリトリー（`ct`、7 人）、**DAY7＝これから作る（6 人、下位 3 人が奈落棟。生活棟の上位 3 人にメダル 4・3・2）**。日程は `src/data/lineup.json` の `daily`、人数は `src/data/config.ts` の `schedule`。
- 試遊 URL（main へのマージで GitHub Actions が自動で公開）：https://shunyamita0804-source.github.io/FALSE-CROWN/
- 遊べる日は今 DAY6 の夜まで（`src/config/playLimit.ts`）。DAY7 の試合は、まず開発者メニュー（タイトルのロゴを長押し、または歯車）の【DAY7】から遊べるようにし、オーナーが「DAY7 に入れる」と言ったら本編に入れる（5 章 B の「本編に入れる時」）。

## 2. 技術と動かし方

- Vite + TypeScript + Phaser 4。PWA。Capacitor（iOS）設定あり。Node 22。
- `npm ci` → `npm run dev`（開発サーバー）／`npm run build`（型チェック＋ビルド）／`npm test`（vitest 全部）／`npm run typecheck`
- 開発サーバーが循環 import で起動しない時は、`npm run build` の後 `sh scripts/with-preview.sh <コマンド>`（プレビューサーバー）で確かめる。
- 本編に入れる時の確かめ：`npx vitest run tests/mainline_day7.test.ts tests/mainline_1215.test.ts`、`IPHONE=1 sh scripts/with-preview.sh node scripts/check-play-limit.cjs`。閉じる・戻るの点検は `scripts/check-ct-close.cjs` の形で `scripts/check-<id>-close.cjs` を作る。
- 見本（フォールス・ハンド）の確かめ方：
  - `npx vitest run tests/fh.test.ts`、`FH_SIM=300 npx vitest run tests/fh.test.ts --reporter=verbose`（CPU 対戦の数字）
  - `npm run build` の後 `IPHONE=1 sh scripts/with-preview.sh node scripts/check-fh.cjs <写真の保存先>`（Playwright。iPhone 横画面相当で、実機ではない）
  - Playwright が無い環境では、**package.json に足さず**、「ブラウザ確認はしていない」と報告する。

## 3. 作業の進め方（必ず守る）

1. **コードの前に設計書。** オーナーと相談してルールを決め、依頼 ZIP の「04_設計書のひな形」の形で書く。オーナーが OK するまでコードを書かない。オーナーが決めていないルール・仕組みを勝手に足さない（足したい物は「案」として出す）。
2. **main に直接 push しない。** 作業用のブランチを切り、PR で出す。**自分でマージしない**（マージはオーナー、またはオーナーの指示で Claude）。
3. 作業の前に main の最新を取り込む。PR が main とぶつかったら、main を取り込んで直す（force push で他人のコミットを消さない）。
4. 1 つの PR は 1 つの目的に絞る（オーナーが実機で確かめて戻しやすいように）。
5. PR を出す前に最低限：`npm run typecheck`、`tests/<id>.test.ts`、`tests/npc_lines.test.ts`、`npm test` 全部。落ちたテストを消したり skip したりして通さない。
6. **版番号**：PR では `package.json` の `version` のパッチ番号を 1 つ上げる（オーナーは画面左下の版番号で、端末が新しい版か確かめる）。main が先に進んでいたら、取り込んだ後の番号から 1 つ上げ直す。`docs/status.md` は Claude が管理しているので **書き換えない**。変更の記録は `docs/<id>.md` の末尾「変更履歴」に書く。
7. PR の題と説明は日本語。説明には「何を・なぜ（設計書のどの項目か）・確かめ方」を書く。

## 4. 報告の書き方（オーナーへの返事・PR の説明）

- 確認は 3 つを **必ず分けて** 書く：**自動テスト**（vitest・型チェック）／**ブラウザ**（Playwright の iPhone 横画面相当。実機ではない）／**実機**（オーナーの iPhone。Codex は実機を確かめられない）。
- 確かめていないことを「直った」「動く」と言い切らない。「ブラウザでは確認、実機は未確認」のように書く。
- 返事は日本語・短く。途中経過の報告は要らない。完成した時・オーナーの判断が要る時・質問がある時だけ。
- オーナーの指摘がゲームの質を下げると思ったら、賛成だけせず、理由と代わりの案を伝える（品質が第一）。
- オーナーの言い方：お金は「メダル」（クラウンメダル。「ピース」とは言わない）、負けた人が行く棟は「奈落棟」、そこでの試合は「奈落マッチ」、メインマッチは「クラウン・マッチ」。

## 5. 触ってよい範囲

### A. 自由に作ってよい（DAY7 の試合専用。新しく作るファイル）

| 場所 | 中身 |
| --- | --- |
| `src/matches/<id>.ts`（必要なら `<id>_*.ts`） | 競技の本体（決まり・順位）と CPU |
| `src/data/<id>.json`・`src/data/<id>_lines.json` | 数値（approved＝オーナー確定、provisional＝仮、npc＝CPU の係数）・競技の型の台詞 |
| `src/ui/games/<id>hall.ts` | 会場の時間（NPC の移動・話しかけ・会話のコマンド） |
| `src/ui/games/<id>.ts` / `<id>.css` | スクリーンから開く操作画面・結果・最終順位、仮の絵 |
| `src/ui/<id>arrival.ts` | 始まり（受付で受け取る → 大画面 → 説明） |
| `src/ui/<id>voiced.ts` | 説明のスライド（字幕だけ。声は後でオーナーが録る） |
| `src/locales/ja/<id>.json` / `src/locales/en/<id>.json` | 文。**日本語と英語で同じ鍵を足す**（英語は後回しでもよいが鍵は作る） |
| `tests/<id>*.test.ts`・`tests/mainline_day7.test.ts` | テスト（本編入りの確認を含む） |
| `scripts/check-<id>*.cjs` | ブラウザ確認（`check-<id>-close.cjs` の閉じる・戻るの点検、`check-<id>-flow.cjs` の通しを含む） |
| `docs/<id>.md` | 設計書・作り・検証・変更履歴・「Claude に頼みたいこと」 |
| `public/assets/ui/<id>/` | この試合の素材（届いた時） |

### B. 決まった所に数行足すだけ（PR の説明に「共通ファイルの○○に足した」と書く）

- `src/matches/registry.ts`：import と `MATCHES` に `<id>` の 1 行（試合の後の関係への反映を作ったら `withSocial(…)` で包む）。
- `src/ui/matchui.ts`：`HALLS` と `RENDERERS` に `<id>` の 1 行ずつ。
- `src/ui/voiceguides.ts`：`VOICED` に `<id>`。
- `src/i18n/i18n.ts`：`<id>.json` の import と、`ja`・`en` の並びに 1 つずつ。
- `src/app/game.ts`：`case 'rules'` の分かれ道に、`<id>` の説明へ進む `else if`（fh と同じ形の数行）だけ。
- `src/core/day1proto.ts`：`PRIO_INSIDE` に `'<id>'`、`mainOpts` の `{ priority }` を渡す条件に `<id>`。
- `src/data/match_abilities.json`：`<id>` の項目。
- `src/dev/devmenu.ts`：【DAY6】の下に【DAY7】の段（`mainAt(7, '<id>')` のボタンと、本編入りの時は確認用「DAY7 の夜（生活棟）」）だけ。
- `src/locales/ja/npc_lines.json`：各人の中に **`<id>.` で始まる族を足すことだけ**（ほかの族・`_note` は変えない）。呼び出しは `src/npc/speech.ts` の `tn(key, npc)`。`tests/npc_lines.test.ts` が通ること。
- `src/core/match_social.ts`：末尾に `apply<Id>Social` を足すだけ（`MATCH_SOCIAL` の値や `pact`・`adjustRel` は変えない）。
- `src/data/match_furniture.json`：この試合の日にホールへ置く家具の項目を足すだけ（置く家具の絵が要るならオーナーに相談）。
- `src/locales/*/slides.json`：`sl.<id>.*` の字幕（`.t`）と読み上げ用の文（`.v`、算用数字を書かない）を足すだけ。`tests/slides.test.ts` の段階の一覧に `<id>` の 1 行。
- `docs/medals.md`：窓口の品を作ったら「競技ごとの品」の表に 1 行。窓口は `src/core/desk.ts` の `deskPay`・`deskBlock`・`npcWantsDesk` を使うだけ（中は変えない。メダルの報酬は共通の仕組みが払うので競技側で払わない）。
- **本編に入れる時**（**オーナーが「DAY7 に入れる」と言ってから**。試合を作る PR とは分ける）：
  - `src/data/lineup.json`：`daily` に `"7": ["<id>"]` と `note` に 1 文。既存セーブ（DAY6 の夜で止まった人）は読み込みの時に `core/lineup.ts` の `refreshFutureMains` が差し替えるので、コードは足さずにテストで確かめる。
  - `src/config/playLimit.ts`：`PLAY_LIMIT_LAST_DAY` を `6` → `7` と、上のコメントに 1 行。ほかは変えない。
  - `tests/mainline_1215.test.ts`：`expect(PLAY_LIMIT_LAST_DAY).toBe(6)` を `toBeGreaterThanOrEqual(6)` に（この 1 行だけ）。
  - `scripts/check-play-limit.cjs`：DAY7 の夜から確かめる形に（日付と待つ回数だけ）。

### C. 触る前にオーナーへ相談する（全競技・ゲーム全体で共有している仕組み）

ここを変えるとインサイト・ARK・ゲート・サバイバル・フォールス・ハンド・テリトリー・生活パートも変わります。できれば DAY7 の側で吸収し、どうしても要る時は `docs/<id>.md` の「Claude に頼みたいこと」に書いて先へ進む。

- **会場の時間と会話**：`src/ui/hall.ts`（HallHooks・会話の札・時計）、`src/ui/talk.ts`、`src/ui/talkcard.ts`、`src/ui/hallside.css`、`src/ui/matchui.ts`（B の 2 行以外）、`src/ui/screens.ts`（上の帯）
- **共通の画面部品**：`src/ui/dom.ts`（closeX・talkCmdRow・closablePanel など）、`src/ui/redbtn.ts`（赤い丸の決定ボタン。使うのは自由）、`src/ui/desk.ts`・`src/core/desk.ts`（窓口。使うのは自由）、`src/ui/closex.css`、`src/ui/art.ts`（顔・アイコン）、`src/ui/asmbrief.ts`（大画面）、`src/ui/worldscreen.ts`、`src/ui/slidekit.ts`、`src/ui/voicetut.ts`、`src/style.css`
- **競技の登録と日程**：`src/matches/registry.ts`・`src/matches/types.ts`（B 以外）、`src/core/tournament.ts`、`src/core/lineup.ts`、`src/data/config.ts`（メダルの配分 `economy` も）、`src/config/playLimit.ts`（B の本編入りの 1 か所以外）、`src/data/lineup.json`（同）
- **全体の流れ**：`src/app/game.ts`（B 以外）、`src/core/state.ts`、`src/core/types.ts`
- **関係値**：`src/core/friendship.ts`、`src/core/bonds.ts`、`src/core/wing.ts`、`src/core/aftermath.ts`、`src/core/match_social.ts`（B 以外）
- **NPC の台詞の仕組み**：`src/npc/lines.ts`、`src/npc/lineCtx.ts`、`src/npc/speech.ts`、`src/npc/emoji.ts`、`src/locales/ja/npc_lines.json`（`<id>.` の族を足す以外）、`src/locales/*/ui.json`、`src/i18n/`（B 以外）、`src/data/hero_alt.json`
- **人物**：`src/data/characters.ts`、`src/data/abilities.ts`、`src/data/npc_hidden.json`、`src/data/npc_names.json`、立ち絵・顔・歩きの絵（`public/assets/characters/`）、`src/assets/registry.ts`、`src/assets/placeholders.ts`
- **館と描画**：`src/world/`（sim・maps・furniture・reception・seats・meeting など）、`src/data/furniture.json`・`furniture_mask.json`、`src/scenes/FieldScene.ts`、`src/ui/worldcanvas.ts`、`src/display/renderGate.ts`
- **時計**：`src/core/clock.ts`
- **音と声**：`src/audio/`、`src/data/bgm.json`、`src/data/tutorial_voice.json`、`src/data/voice_lock.json`、`public/assets/audio/`（曲・効果音のファイルは足さない。オーナーが選ぶ）
- **セーブ**：`src/save/save.ts`
- **ほかの競技**：`src/matches/` と `src/ui/games/` の、DAY7 以外の全部（`fh`・`ct`・`cg`・`ls`・`ark` などは読んで見本にするだけ）。ほかの競技・本編のテストと確認スクリプトも同じ（B に書いた `mainline_1215.test.ts`・`check-play-limit.cjs` の所だけが例外）。
- **土台**：`package.json` の依存（版番号以外）、`vite.config.ts`、`tsconfig.json`、`.github/workflows/`、`capacitor.config.json`、`docs/status.md`、`AGENTS.md`

## 6. ゲーム全体の決まり（オーナーの常設ルール）

### 設計
- **主人公補正なし・結果を固定しない。** 主人公だけ勝ちやすくする分岐、NPC の結果を決め打ちする分岐を入れない。負け・最下位も普通に起きる。難易度は NPC の強さ（ぶれ・先読み）だけを変える。
- 競技中は **参加者どうしのメダルのやり取りなし**。メダルを使うなら受付の「管理人の窓口」に払う形だけ。勝ちは買えない。
- 相談・交渉が結果につながる。口約束と嘘ができ、約束しても行動は強制しない。会話のコマンドは 2〜3 個まで、その競技の言葉で。
- 協力と個人の利益が完全には一致しない。生活の人間関係（友好度・過去の裏切り）が競技に効き、競技の約束・裏切りが試合の後に残る。
- 文字を減らし、絵・色・形で分からせる。説明は「導入 → 説明 → 実演 → 開始」をつなぐ。待つだけの時間を作らない。
- 世界観は殺人ミステリー調にしない。主軸は頭脳戦と人間関係。不穏な伏線や意味深な台詞を増やさない。
- NPC は自分の `view` の情報だけで判断する。CPU だけで最後まで遊べること。

### 台詞
- **NPC は職業より先に一人の人間。** 職業ネタは 1 場面で同じ人に多くて 1 回のアクセント。性格・過去・関係から話させる。
- **中身のない文を出さない**（「ここだけの話がある」だけ、など）。誰が・何を、を必ず入れる。入れられないなら、その文を出さない。
- **返事の選択肢は届いた文に合わせる**。問いかけには問いかけに合う返事を。
- **実際にあった約束・出来事だけに触れる**（約束していないのに「待ってた」と言わせない）。
- よく出る返事は人ごとに 2〜3 通り用意し、同じ文の連発を避ける。
- いまの NPC 候補 15 人の一人称と色：レオン 私・期待値と根拠／ココ 私・えへへ・顔色をうかがう／リチャード 私・仕切る・損得／クロエ 私・人間観察／マイク 俺・ゲーム用語／ダニー 俺・自虐ギャグ・約束は守る／エミリー 私・覚えてるよ／フェリックス 俺・張る・降りる・ツキ／ロザリー 私・舞台のたとえ（使いすぎない）・**へりくだらない**／ヘレナ 私・根拠は？・男性には壁／ユリア 私・短く核心・DAY1 は主人公にだけ嘘をつかない／アレン 俺・気さくなタメ口・DAY1 は主人公にだけ嘘をつかない／ランス 俺・女性は〇〇ちゃん男性は〇〇くん・「〜じゃん」／セリーヌ わたし・男性に甘え女性にそっけない／マレーネ 私・年下を〇〇ちゃんくん・「〜なのよ」・冷静に票を読む。ヴィクター・アルバートは本編から外れている。
- 録音済みの声がある文（`.v` の鍵、`voice_lock.json` の対象）は、オーナーの了承なしに変えない。

### UI・絵
- **レトロ・低解像度にしない。** ピクセル化（`pixelArt`、`image-rendering: pixelated`）、全画面のぼかし・レトロフィルター禁止。高精細で。
- 競技中の画面：上はいつもの帯 1 本だけ（時計・残り時間は帯の中）。操作ボタンは右下の行動ボタンの上に縦に。案内は左上。**画面の上の中央に操作を並べない**（床や大画面が隠れる）。
- 閉じる×：**会話・相談のような「コマンドの並び＋台詞枠」の画面は、×をコマンドの並びのすぐ右**（`talkCmdRow`）。パネルの×はパネルの右上の角。
- **会場から開く競技の画面には必ず×**（`ui.hallBack` がある時）。12-15 にテリトリーの「盤を見る」で×が無く、オーナーの iPhone で戻れなくなった。×は見えるだけでなく、その位置を押して本当に×に当たること（`elementFromPoint`）まで、全画面を 1 つずつ確かめる（依頼 ZIP の 06 の表）。
- 決定のボタン（取り消せない決定）は赤い丸（`src/ui/redbtn.ts`）。オーナーの全体の好み。
- iPhone のメモリ：大きい背景・キャンバス・新しい部屋を足さない（12-14 に ARK でページごと落ちた）。`scripts/audit-mem.cjs` で測った値を PR に書く。
- 移動は方向キーだけ（タップ移動は廃止）。
- iPhone の電池・発熱：常に描き直し続ける演出を足さない。動きを足して絵が止まって見える時は `requestRender()` を呼ぶ。
- 画面のはみ出し：iPhone 横画面（844×390 と、ノッチありの 932×430 は `IPHONE=1`）で切れないこと。
- 絵の素材はオーナーが画像生成 AI に頼んでいる。まだ無い絵は CSS の仮で作り、必要な絵の一覧を `docs/<id>.md` に書く。届いた絵の座標や大きさがずれていても、返さずにこちらで合わせる。素材そのものの描き間違いは、ファイル名・場所を書いてオーナーに報告する。

## 7. 資料

- 依頼 ZIP（オーナーが渡す）：前提・設計方針・既存の競技の分類表・設計書のひな形・つなぎ方・完成の定義
- 試合の作りの見本：`docs/fh.md`（フォールス・ハンド）、`docs/ct.md`（クラウン・テリトリー。本編入り・会議・窓口・閉じるの点検）、`docs/medals.md`（メダルの配分と窓口）、`docs/gate_day3.md`（クラウン・ゲートの受付・大画面の公開・会議）、`docs/ark_council.md`（ARK の会議）
- 大会の日程：`docs/lineup.md`
