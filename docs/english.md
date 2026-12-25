# 英語版の決まり（訳を足す・日本語を直す前に読む）

本人の決定（2026-12-25）：先に訳していき、そろうまで製品版では隠す（`src/config/storeRelease.ts` の `EN_READY = false`）。
声は日本語のままで、字幕だけ英語にする。日本語がまだ変わる所は後に回す（今残っている所は「まだ訳していない所」）。

`EN_READY` を true にする条件：
1. 日本語がどこにも残っていない（`en.mjs status` の必須の残りが 0、英語の通しで `japanese.txt` が空）
2. 英語で結末まで遊べる
3. 英語の得意な人が大事な場面を読んだ

発売に間に合わなければ、日本語だけで先に出す。下の「仮の決め」は Claude が決めた物で、本人には未確認。

## 訳の置き場所

- 鍵で引く文：`src/locales/ja/<ファイル>.json` と同じ鍵で `src/locales/en/<ファイル>.json`。`鍵@型`（口調の型）の訳が無い時は、元の鍵の訳が出る。
- データや台詞の文：`src/locales/en/lines/<所>.json` に「日本語の原文 → 英語」。同じ原文は 1 つの訳になる。
- 人ごとの言い回し（`src/data/persona`、`npc_lines.json`）は、訳が無ければ口調の型の共通の文が出る。後から足す「質の層」で、無くても日本語は出ない。
- プログラム（`src/**.ts`）の中に日本語で書いた画面の文：所 `code`、`src/locales/en/lines/code.json`。`第${n}ゲーム` は「第{1}ゲーム」という原文になる。画面へ出る直前に `shownText`（`dom.ts`・`FieldScene`）と `watchText`（画面全体の見張り）が訳を引くので、`lineText` を通していなくても英語で出る。
- 朝になると「明日」を「今日」へ直して出す台詞は、`otherDay`（`src/i18n/data.ts`）が元の文に戻して訳を引き、英語も today に直す。
- 数が 1 の時の「1 medals」は `plainMarks` が「1 medal」に、名前の並びは「A, B and C」に直す。
- 競技中や館で出す文は、名前や数を埋める前に `lineText(原文)` を通す。先に埋めた文も `filledLine` が拾うが、短い原文（決まった文字が 3 文字以下）は、埋めた所が人名など訳せる物の時だけ拾う。

## 道具

```
node scripts/locale/en.mjs status          残りと、日本語が変わって古くなった訳の数
node scripts/locale/en.mjs batch 所 数      次に訳す文を番号つきで出す
node scripts/locale/en.mjs add ファイル     「番号|英語」を確かめてから入れる
node scripts/locale/en.mjs seen ファイル    意味の変わらない直しだった時に「古い」の印を消す
node scripts/locale/en.mjs check           差し込み口・日本語の残り・使わない言葉の点検
```

- 所 `code` で画面に出ない文（内部の記録など）は、`番号|-` と書くと次から出てこない（`scripts/locale/en_not_shown.json`）。差し込み口をわざと使わない時は `番号|!英語`。
- `batch` の番号は、`add` が終わるまで有効。間で `batch` をもう一度出すと番号がずれる。
- 日本語を直した人は、訳を直さなくてよい。鍵の文は「古い訳」、データの文は「未訳」として `status` に出る。
- 英語での通し：`GAME_LANG=en UNTIL=3 sh scripts/with-preview.sh node scripts/play-full.cjs 出力先`。画面に残った日本語は `出力先/japanese.txt`。
- はみ出し：上の `node` の後に `-r ./scripts/ui-audit-hook.cjs` を足し、`AUDIT_LANG=en AUDIT_OUT=出力先` を付ける。

## 文の決まり

- 三点は `...`、引用は `"..."`。全角の記号は使わない。
- 主人公は you。he / she で呼ばない。ほかの人も they を基本にし、性別で文を分けない（名前の差し込み口には誰でも入る）。
- 「さん」「くん」「ちゃん」と `{chan}` は訳さない。
- 名前は `{short:npc_xx}` と `{name:npc_xx}` で書く。生の名前を書かない。
- 原文に無い差し込み口は使えない（`add` が断る）。
- 主人公の返事の札には、最後のピリオドを付けない。
- `{when}` は today / yesterday なので、競技名の後に置く（in {match} {when}）。`{rank}` は 1st、2nd の形で入る。
- 長さ：台詞は日本語 1 文字につき 2.5 文字まで、ボタンは 16 文字までを目安にする。吹き出しは 60 文字まで。
- 日本語の言葉遊びは、意味ではなく笑い所を移す。難しい言葉やなまりの強い綴りは避ける。

## 競技名と大会の言葉

| 日本語 | 英語 |
|---|---|
| クラウン・インサイト／ロックダウン・アーク／クラウン・ゲート | Crown Insight / Lockdown Ark / Crown Gate |
| ラスト・サバイバル／クラウン・カンパニー | Last Survival / Crown Company（仮の決め） |
| クラウン・バンク／トラップ・ボックス／クラウン・パーク | Crown Bank / Trap Box / Crown Park |
| クラウン・ホールデム／クラウン・フォート／決勝 | Crown Hold'em / Crown Fort / The Last Throne |
| クラウン・マッチ／奈落マッチ | Crown Match / Abyss Match |
| アセンブルパズル／ハイ＆ロー／ダウト | Assemble Puzzle / High & Low / Doubt |
| 生活棟／奈落棟／奈落組 | Living Wing / Abyss Wing / the Abyss group |
| 救いの鍵／逆転の鍵 | Rescue Key / Reversal Key |
| メダル | medals（pieces と書かない） |
| オブザーバー／管理人／看守 | Observer / Manager / guard |
| 友好度／尊敬度／真同盟／相棒 | Friendship / Respect / true alliance / partner |
| 賞金 | one billion (yen) / the billion |
| 告白部屋／合コンの夜／人気ランキング | confession room / Singles night / popularity ranking |
| 消灯／点呼／配給 | lights-out / roll call / rations |
| 要求の紙／図鑑／月下の賭場 | petition / Gallery / Moonlit Gambling Den |

## 場所と物

| 日本語 | 英語 |
|---|---|
| 受付／ゲームホール／会議室 | reception / Game Hall / Meeting Room |
| リビング／食堂／書斎／談話室／遊戯室 | living room / dining room / study / lounge / game room |
| 共同牢／第零牢 | shared cell / Cell Zero |
| シャワー前室／トイレ前室／個室（水回り） | Shower Lobby / Toilet Lobby（本文では the lobby）/ stall |
| 女性用／男性用（水回り） | women's side, ladies' room / men's side, men's room |
| 売店／ワゴン | canteen / wagon |
| 部屋着／伊達メガネ／すっぴん | loungewear / fake glasses / without makeup |
| 予報／要因／期（相場） | forecast / factor / term |
| 社長／クビ／社長の犬（カンパニー） | the boss / fired / the boss's dog |

アークの言葉：

| 日本語 | 英語 |
|---|---|
| 感染者／協力者／医師／市民／検査官 | Infected / Accomplice / Doctor / Citizen / Inspector |
| 白／黒（陣営） | healthy side / virus side（人を White / Black と呼ばない） |
| 誤爆／支援／狙う | by mistake / Support / Target |
| 電磁波／配電盤／放送 | EMP / switchboard / PA |
| 調合台／水晶／消毒装置／試作抗体 | mixing table / crystal ball / disinfector / trial antibody |
| 封鎖／追いかけっこ | sealed off / the chase |
| 部屋 | Storage / Library / Infirmary / Lab / Greenhouse / Lounge / Power room |

クラウン・カンパニーの言葉：

| 日本語 | 英語 |
|---|---|
| 専務／部長／社員／元社員 | Vice President（短い所は VP）/ Head of Sales・Dev・PR / staff / Ex-employee |
| 営業／開発／広報 | Sales / Development / PR |
| 会社の資産／手持ち／隠し金 | Company funds / Cash / Hidden cash |
| 達成率／稼ぎ／歩合 | Score / Earned / Work bonus |
| 信頼／社員からの信用 | Trust / staff trust |
| 弱み／告げ口／無茶ぶり | dirt / tell the boss / Crazy order |
| 上納箱／帳簿／目撃の記録 | cash box（場所が分かる所は box）/ ledger / On record |
| 納める／抜く／回収 | pay in / steal / collect |
| 定例会／役員会議／信任決議 | Monthly meeting / Board meeting / Vote of confidence |
| 約束 | Promise（札は Vow 50%） |
| 売店／金庫 | Store（Company Store）/ Company Safe |
| 社長室／専務室／休憩室 | Boss's Office / VP's Office / Break Room |
| 利益確定／損切り | Cash out / Cut loss |

売店は、館の中では canteen、カンパニーの中では Store と書き分ける。
月は `monthWord()`（src/i18n/i18n.ts）を通す。日本語では数、英語では Jan〜Dec になる。
新聞のメモに写せる長さは、英語の時だけ3倍にしてある（boss.ts）。新聞の手がかりの文は 78 字、見出しは 38 字までにする。

番組の人：Howard（ハワード）、Mia（ミア）、Vivian（ヴィヴィアン）、Noah（ノア）。番組名は FALSE CROWN。

## 人柄ごとの話し方

元は [persona_cards.md](persona_cards.md)。英語では、次の形で違いを出す。

| 人 | 英語の話し方 |
|---|---|
| Leon | 丁寧で正確、短い。くだけた縮め方をあまり使わない |
| Coco | 明るい。Hehe、「!」が多い。照れると言葉に詰まる |
| Richard | 硬く、命じる言い方。礼は My thanks. |
| Chloe | 静かに見ている。言葉の前に ... |
| Mike | ゲーム好きのくだけた言葉。for real、dude、wanna |
| Danny | 自分を笑いにする。お笑いの言葉（bomb、bit） |
| Emily | 元気で素直。「!」 |
| Felix | 低く短い。賭けの言葉（bet、fold、bluff） |
| Rosalie | 女王のような女優。省略しない言い方 |
| Helena | 短く切る。evidence、choose |
| Yulia | とても短く、飾らない |
| Allen | 番組が大好きな友だち。Whoa、For real? |
| Lance | 軽い口説き。y'know |
| Celine | 甘くからかう。♡、Hehe |
| Marlene | お母さん。Oh my、dear、Goodness |
| Watt | 丁寧で、つっかえる（W-what。1 文に 1 回まで） |
| Rex | 荒い。ain't、-in'、Huh? |
| Monica | 自分を名前で呼ぶ（`{short:npc_26_monica}`）。甘え、すねる |
| Julius | 言葉が少なく、まっすぐ |
| Noir | 静かで改まっている。チェスの言葉。縮めない言い方が多い |
| Niveal | からかう。Noir を my sister・Sister と呼ぶ |
| Sebastian | 豪快。Ha ha ha、クイズの言葉 |

笑い声：ふふ＝Heh（Niveal・Celine・Monica は Hehe）、えへへ＝Hehe、はははっ＝Ha ha ha。
水回りと扉ごしの場面は、軽い冗談と照れまでにする。体の描写は足さない。

## まだ訳していない所（12-25）

必須の文は全部訳した（`en.mjs status` の必須の残りが 0）。残りは次の2つ。

- 人ごとの言い回し（所 `persona`）約 3.1 万文。訳が無くても、全員共通の英語が出る。
- 英語の得意な人の読み合わせと、実機の確認。この2つが終わるまで `EN_READY` を true にしない。

カンパニーだけを英語で流す時は、`GAME_LANG=en ROLE=dev SHOTS=80 sh scripts/with-preview.sh node scripts/check-comp-tap.cjs <出力先>`。
残った日本語と、枠からはみ出した文を最後に書き出す。
22人の台詞の全部を箱に入れて測るのは、`GAME_LANG=en sh scripts/with-preview.sh node scripts/check-comp-lines.cjs <出力先>`。

カンパニーの台詞を足す時：

- 1つの箱に1文なので、1文は 60 字くらいまで（いちばん長い名前 Sebastian を入れて測る）。
- 相手の呼び方も数も入らない台詞をそのまま出す所は、`LINES[id][鍵]` ではなく `plain(id, 鍵)`（`src/ui/games/comp/ctx.ts`）で出す。1文ずつに切る前に訳を引かないと、日本語のまま出る。
- 社長あての台詞（`comp_boss_lines.json`）は「Boss」と呼びかける。マレーネは「Boss dear」。印なしはていねいに、`~` は皮肉、`!` は敬語の崩れた文にする。

## まだ決まっていない事

- クラウン・カンパニーの英語名（仮に Crown Company）。

## 絵に描かれた文字

- 英語の時は `public/assets/en/<元と同じ場所>` の絵を先に探す（`src/assets/registry.ts` の `assetFile`）。無ければ元の絵が出る。
- 看板・札 12 枚は `python3 scripts/gen-en-art.py` で作る（会議室の札 A〜C、水回りの札、奈落棟の看板、トラップ・ボックスの札）。
- ラスト・サバイバルの説明の写真は、英語の画面を 2 倍で撮って切り抜いた物。撮り方：`DPR=2 GAME_LANG=en sh scripts/with-preview.sh node scripts/check-ls.cjs <出力先>`（扉の札だけなら `DOORS=1` を足す）。画面の文や形を変えたら撮り直す。

## 声とインサイトの問題

- 声は日本語のまま鳴らす。英語の字幕から日本語の原文を引き直して、合う声を選ぶ（`i18n.ts` の `jaOf`、`voice.ts` の `voiceSource`）。
- あいさつ・呼びかけ・別れの一言は、日本語と同じで、鳴る声の中身がそのまま字幕になる。訳は `en/lines/hk.json`（`en.mjs` の所 `hk`）。一言集や `voice.json` に、字幕に出る声を足したら、ここにも訳を足す。
- 色つきの言葉（`h('em', …)`）の前後に来る短い訳は、終わりや頭に空きを入れる（例 `The other Infected is `）。日本語には空きが無いので、入れないと単語がくっつく。
- インサイトの英語の問題は訳ではなく作り直し（`docs/cin.md` の終わり）。英語にした時だけ読み込む `src/data/cin_questions_en.json` に置く。
