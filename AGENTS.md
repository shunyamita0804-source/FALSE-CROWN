# AGENTS.md（Codex 向けの作業ルール）

このリポジトリは iPhone 向けゲーム **FALSE CROWN（フォールス・クラウン）** です。
いまの Codex の担当は **DAY2 のメインマッチ「クラウン・クエスト」（id `quest`）の仕上げ** だけです。
ゲームのほかの部分は Claude（別の AI）が並行して作っています。**クエスト以外を直すと、Claude の作業とぶつかります。**
迷ったら手を止めて、オーナー（三田さん）に日本語で相談してください。

---

## 1. ゲームの概要

- 12 人（主人公＋NPC 11 人）の頭脳戦・心理戦サバイバル。館で共同生活しながら、毎日のメインマッチで順位を争う。見下ろし型 2D、iPhone 横画面が基本。
- 日程：DAY1＝クラウン・インサイト、**DAY2＝クラウン・クエスト**、DAY3＝クラウン・ゲート、7 人の日＝クラウン・テリトリー。
- 試遊 URL（main へのマージで GitHub Actions が自動で公開）：https://shunyamita0804-source.github.io/FALSE-CROWN/
- 開発者メニュー：タイトルのロゴを長押し →【DAY2】「クラウン・クエスト（受付の奥の広場から）」でクエストから試遊できる。

## 2. 技術と動かし方

- Vite + TypeScript + Phaser 4。PWA。Capacitor（iOS）設定あり。Node 22。
- `npm ci` → `npm run dev`（開発サーバー）／`npm run build`（型チェック＋ビルド）／`npm test`（vitest 全部）／`npm run typecheck`
- クエストの検証（詳しくは `docs/quest.md` の「検証」）：
  - `npx vitest run tests/quest_gen.test.ts tests/quest_sim.test.ts tests/match_social.test.ts`
  - `QUEST_SEEDS=1000 npx vitest run tests/quest_gen.test.ts`（問題生成 1000 回）
  - `QUEST_SIM=1000 npx vitest run tests/quest_sim.test.ts`（自動対戦 1000 回：完走率・完走時間・単独と協力の差）
  - `npm run build` の後 `sh scripts/with-preview.sh node scripts/check-quest.cjs <写真の保存先>`（Playwright でブラウザ 25 項目。iPhone 横画面相当で、実機ではない）
  - Playwright が無い環境では、**package.json に足さず**、「ブラウザ確認はしていない」と報告する。

## 3. 作業の進め方（必ず守る）

1. **main に直接 push しない。** 作業用のブランチを切り、PR で出す。**マージはオーナーがする。** 自分でマージしない。
2. 作業の前に main の最新を取り込む。PR が main とぶつかったら、main を取り込んで直す（force push で他人のコミットを消さない）。
3. 1 つの PR は 1 つの目的に絞る（オーナーが実機で確かめて戻しやすいように）。
4. PR を出す前に最低限：`npm run typecheck`、上のクエストのテスト 3 本、`npm test` 全部。落ちたテストを消したり skip したりして通さない。
5. **版番号**：PR では `package.json` の `version` のパッチ番号を 1 つ上げる（例 0.132.2 → 0.132.3。オーナーは画面左下の版番号で、端末が新しい版か確かめる）。main が先に進んでいたら、取り込んだ後の番号から 1 つ上げ直す。`docs/status.md` は Claude が管理しているので **書き換えない**。変更の記録は `docs/quest.md` の末尾「変更履歴」に書く。
6. PR の題と説明は日本語。説明には「何を・なぜ（オーナーのどの指摘か）・確かめ方」を書く。

## 4. 報告の書き方（オーナーへの返事・PR の説明）

- 確認は 3 つを **必ず分けて** 書く：**自動テスト**（vitest・型チェック）／**ブラウザ**（Playwright の iPhone 横画面相当。実機ではない）／**実機**（オーナーの iPhone。Codex は実機を確かめられない）。
- 確かめていないことを「直った」「動く」と言い切らない。「ブラウザでは確認、実機は未確認」のように書く。
- 返事は日本語・短く。途中経過の報告は要らない。完成した時・オーナーの判断が要る時・質問がある時だけ。
- オーナーの指摘がゲームの質を下げると思ったら、賛成だけせず、理由と代わりの案を伝える（品質が第一）。

## 5. 触ってよい範囲

### A. 自由に直してよい（クエスト専用）

| 場所 | 中身 |
| --- | --- |
| `src/matches/quest.ts` | 競技の本体（判定・ログ・順位）と CPU |
| `src/matches/quest_gen.ts` | 問題の生成と検証 |
| `src/matches/quest_places.ts` | 会場のマス（探索点・天秤の台・床・出入口） |
| `src/ui/games/questhall.ts` | 会場の時間（NPC の移動、B の床の判定、調べる、会話 4 つ） |
| `src/ui/games/quest.ts` / `questart.ts` / `quest.css` | 端末 4 タブ・金庫・天秤などの画面、仮の絵 |
| `src/ui/questvoiced.ts` | ルール説明のスライド（**声の台詞は変えない**。下の C を参照） |
| `src/data/quest.json` | 数値（approved＝オーナー確定、provisional＝了承済みの既定、npc＝CPU の係数） |
| `src/locales/ja/quest.json` / `src/locales/en/quest.json` | クエストの文。**日本語と英語で同じ鍵を足す**（英語は後回しでもよいが鍵は作る） |
| `tests/quest_gen.test.ts` / `tests/quest_sim.test.ts` / 新しい `tests/quest_*.test.ts` | クエストのテスト |
| `scripts/check-quest.cjs` / 新しい `scripts/check-quest-*.cjs` | ブラウザ確認 |
| `docs/quest.md` | クエストの作りと変更履歴 |
| `public/assets/ui/v11/quest/`、`public/assets/maps/1f/quest_*.png`、`resources/` のクエスト用の原本 | クエストの素材 |

### B. クエストの部分だけ直してよい（PR の説明に「共通ファイルの○○を触った」と書く）

- `src/world/maps.ts` の `QUEST_SRC`（quest_plaza / quest_a / quest_b / quest_c の 4 室）だけ。受付室（reception）の `to_quest` の扉やほかの部屋は触らない。
- `src/core/match_social.ts` の `applyQuestSocial` の中だけ（競技後の約束・嘘を関係値へ反映）。`MATCH_SOCIAL` の値や `pact`・`adjustRel` は触らない。
- `src/locales/*/slides.json` の `sl.quest.*` の **字幕だけ**（末尾が `.v` の鍵はオブザーバーの録音済みの声なので変えない）。
- `src/dev/devmenu.ts` のクエストの行だけ。
- `src/locales/ja/npc_lines.json` に **`quest.` で始まる族を足すことだけ**（人ごとの台詞の書き分け。ほかの族・`_note` は変えない）。呼び出しは `src/npc/speech.ts` の `tn(key, npc)`（族＝鍵の末尾の `.数字` を外した物。人の行が無ければ `quest.json` の文に落ちる）。`tests/npc_lines.test.ts` が通ること。

### C. 触る前にオーナーへ相談する（全競技・ゲーム全体で共有している仕組み）

ここを変えるとインサイト・ゲート・テリトリー・生活パートも変わります。必要なら「何を・なぜ変えたいか」をオーナーに伝え、了承をもらってから。できればクエスト側で吸収する。

- **会場の時間と会話**：`src/ui/hall.ts`（HallHooks・会話の札・時計）、`src/ui/talk.ts`、`src/ui/talkcard.ts`、`src/ui/hallside.css`、`src/ui/matchui.ts`（競技の登録）、`src/ui/screens.ts`（上の帯）
- **共通の画面部品**：`src/ui/dom.ts`（closeX・talkCmdRow・closablePanel など）、`src/ui/closex.css`、`src/ui/art.ts`（顔・アイコン）、`src/style.css`
- **競技の登録と日程**：`src/matches/registry.ts`、`src/matches/types.ts`、`src/data/lineup.json`、`src/core/tournament.ts`、`src/core/day1proto.ts`（mainOpts・信頼の初期値）
- **全体の流れ**：`src/app/game.ts`（会場を開く `questOpen`・全員をホールへ戻す・`quest_` の調べる）、`src/core/state.ts`、`src/core/types.ts`
- **関係値**：`src/core/friendship.ts`、`src/core/bonds.ts`、`src/core/wing.ts`（棟の団結・`matchTrust`）、`src/core/match_social.ts`（applyQuestSocial 以外）
- **NPC の台詞の仕組み**：`src/npc/lines.ts`、`src/npc/lineCtx.ts`、`src/npc/speech.ts`、`src/locales/ja/npc_lines.json`（`quest.` の族を足す以外）、`src/ui/games/cinlines.ts`、`src/locales/*/ui.json`、`src/i18n/`
- **人物**：`src/data/characters.ts`、`src/data/abilities.ts`、`src/data/match_abilities.json`、立ち絵・顔・歩きの絵（`public/assets/characters/`）、`src/assets/registry.ts`（BODY_SCALE など）、`src/assets/placeholders.ts`
- **館と描画**：`src/world/sim.ts`（歩く）、`src/world/maps.ts`（QUEST_SRC 以外）、`src/world/furniture.ts`、`src/data/furniture.json`・`furniture_mask.json`・`match_furniture.json`、`src/world/reception.ts`、`src/scenes/FieldScene.ts`、`src/ui/worldcanvas.ts`、`src/display/renderGate.ts`（省電力の描画間引き）
- **時計**：`src/core/clock.ts`
- **音と声**：`src/audio/`、`src/data/bgm.json`、`src/data/tutorial_voice.json`、`src/data/voice_lock.json`、`public/assets/audio/`
- **セーブ**：`src/save/save.ts`（`Meta.questPast` の形を変えない。変えると古いセーブが壊れる）
- **土台**：`package.json` の依存、`vite.config.ts`、`tsconfig.json`、`.github/workflows/`、`capacitor.config.json`、`docs/status.md`、`AGENTS.md`

## 6. ゲーム全体の決まり（オーナーの常設ルール）

### 設計
- **主人公補正なし・結果を固定しない。** 主人公だけ勝ちやすくする分岐、NPC の結果を決め打ちする分岐を入れない。負け・最下位も普通に起きる。
- 競技中は **個人間のピース（通貨）のやり取りなし**。鍵や勝ちは買えない。
- 単独でも解ける・協力すると早い・嘘と裏切りが成立する。NPC も自分で歩いて探索・実験する。順番待ちを作らない。端末だけで完結させない（歩いて調べる）。
- 文字を減らし、絵・色・形で分からせる。説明は「導入 → 説明 → 実演 → 開始」をつなぐ。
- 世界観は殺人ミステリー調にしない。主軸は頭脳戦と人間関係。不穏な伏線や意味深な台詞を増やさない。

### 台詞
- **NPC は職業より先に一人の人間。** 職業ネタ（女優・数学者など）は 1 場面で同じ人に多くて 1 回のアクセント。性格・過去・関係から話させる。
- **中身のない文を出さない**（「ここだけの話がある」だけ、など）。誰が・何を、を必ず入れる。入れられないなら、その文を出さない。
- **返事の選択肢は届いた文に合わせる**。問いかけには問いかけに合う返事を。
- **実際にあった約束・出来事だけに触れる**（約束していないのに「待ってた」と言わせない）。
- よく出る返事は人ごとに 2〜3 通り用意し、同じ文の連発を避ける。
- **ロザリーはへりくだらない**：余裕があり少し突き放す、主導権は自分。温かさは親しくなってから言葉の端に少しだけ。
- 一人称：レオン・ココ・リチャード・クロエ・エミリー・ロザリー・アルバート・ヘレナ＝「私」、マイク・ダニー・ヴィクター・フェリックス＝「俺」。
- 人の色：レオン＝期待値・根拠／ココ＝えへへ・顔色をうかがう／リチャード＝仕切る・損得／クロエ＝人間観察／マイク＝ゲーム用語／ダニー＝自虐ギャグ・約束は守る／ヴィクター＝裏を取る／エミリー＝覚えてるよ／フェリックス＝張る・降りる・ツキ／ロザリー＝舞台のたとえ（使いすぎない）／アルバート＝興味深い・仮説／ヘレナ＝根拠は？・男性には壁。
- 録音済みの声がある文（`.v` の鍵、`voice_lock.json` の対象）は、オーナーの了承なしに変えない。

### UI・絵
- **レトロ・低解像度にしない。** ピクセル化（`pixelArt`、`image-rendering: pixelated`）、全画面のぼかし・レトロフィルター禁止。高精細で。
- 競技中の画面：上はいつもの帯 1 本だけ（時計・残り時間は帯の中）。操作ボタンは右下の行動ボタンの上に縦に。案内は左上。**画面の上の中央に操作を並べない**（床や大画面が隠れる）。
- 閉じる×：**会話・相談のような「コマンドの並び＋台詞枠」の画面は、×をコマンドの並びのすぐ右**（`talkCmdRow`）。パネル（端末・金庫・天秤など）の×はパネルの右上の角。
- 移動は方向キーだけ（タップ移動は廃止）。
- iPhone の電池・発熱：常に描き直し続ける演出を足さない。動きを足して絵が止まって見える時は `requestRender()` を呼ぶ。
- 画面のはみ出し：iPhone 横画面（844×390 と、ノッチありの 932×430 は `IPHONE=1`）で切れないこと。
- 絵の素材はオーナーが画像生成 AI に頼んでいる。届いた絵の座標や大きさがずれていても、返さずにこちらで合わせる方が早い。素材そのものの描き間違い（足が 2 本同じ、など）は、ファイル名・場所を書いてオーナーに報告する。

## 7. クエストの資料

- 作りと検証：`docs/quest.md`（最初に読む）
- オーナーと決めた事項・経緯・残課題・素材待ち：`docs/quest_handoff.md`
- 元の仕様（2026-12-03、オーナーと ChatGPT）：`docs/specs/quest_v1/`。**その後のオーナーの決定（`docs/quest_handoff.md`）が仕様より優先。**
