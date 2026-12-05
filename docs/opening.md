# オープニング（v0.102.0、2026-12-03）

本人が OK した台本「FALSE CROWN オープニング台本 v1」（Claude Doc）をゲームに入れたもの。身内の試遊で「NPC に感情移入しにくい」と指摘されたことへの対策。

## 流れ（開会式の前、phase は prologue のまま）

1. 主人公の夜（**2026-12-05 から職業ごと**、`opening.json` の `hero.jobScenes`）：職業の場面（主人公の目から見た背景 `op_work_*`、脇役の胸から上の絵）→ 招待状 → 参加の理由 → 最後の一言。はじめの 4 職業は職場・学校 → 自分の部屋（`@room`＝性別×職業の小物の部屋）で招待状、ニートは自室のドアの下から。2 周目・特別な職業はその場で手渡し（招待状は `op_invitation_card`）。特別な職業は参加の理由の 3 択を `motiveSets.famous` に差し替え、自己紹介の money も `introductions.json` の `hero.motiveFamous`。行の `f` は女性の主人公の時の文、背景の `{g}` は性別（ホストクラブ／キャバクラ）。背景が 1 枚でも欠けた職業は下の共通の場面で流れる。職業が決まっていない始め方（開発者メニュー）は、最初に職業を選ぶ。台本は Claude Doc「FALSE CROWN 職業別オープニング台本 v1（案）」（特別な職業は v2、アイドルは本人の書き換え）、絵の依頼は共有フォルダ design_1204/ の 建物_1204_3・建物②_1204_2・人物_1204_13。確認：`sh scripts/with-preview.sh node scripts/check-job-openings.cjs [写真の保存先] [職業,…]`。
   共通の場面（職業の場面が無い時）：部屋で招待状 → 参加の理由を 3 つから選ぶ（`s.flags.heroMotive` = money / test / fun）。自己紹介の主人公の台詞だけが変わる（`introductions.json` の `hero.motive`）。能力・勝敗には関係しない。
2. 同じ夜の 3 人：ロザリー（撮影所）、ダニー（小劇場と楽屋）、エミリー（閉店後のカフェ）。その周にいない人の場面は飛ばす。
3. 街に届く封筒の一枚絵 → 到着の朝の一枚絵（管理人の一言）。
4. 玄関ホール（`app/arrival.ts`）。**2026-12-03 本人の実機の指摘で作り直し**：玄関は主人公ひとり（ほかの参加者は先に会場＝ゲームホール）。正面玄関の前で呼び出し（ゴングと「開会式が始まります…」）→ 上の扉まで自動で歩く（約 4 秒、操作なし）→ 扉が開いて暗転 → 開会式の画面を出してから明ける。前の形の 3 人の一言（声 OP05・OP12・OP16）は `opening.json` の `arrival.unusedTalk` に残してある（今は使っていない）。
5. 開会式・自己紹介はそのまま。

- 右上の「スキップ」で残りの場面もまとめて飛ばす（玄関ホールも飛ばす）。一度見た端末では、はじめに「見る／飛ばす」を選べる（`meta.openingSeen`）。
- 3 人は毎回必ず出る（`data/characters.ts` の `ALWAYS_IDS`、`opening.json` の `cast`）。抽選は残りの 8 枠。
- 開発者メニュー：「オープニングから」「開会式から」。ほかの途中開始はオープニングを済ませた扱い。

## データと素材

- 台詞・絵の名前・立ち位置：`src/data/opening.json`。脇役（マネージャー・後輩芸人・友達・監督・管理人）は `extras`。名前は `{short:<id>}` で書く。
- 背景・一枚絵：`public/assets/backgrounds/op_*.webp`（依頼 ZIP：共有フォルダ `design_1203/FALSE_CROWN_建物_1203_3_オープニングの背景と一枚絵.zip`）。2026-12-03 建物担当の納品（2560×1440 の PNG、合計 約 60MB）を、見た目を変えずに webp（品質 88、合計 約 3.3MB）にして置いた。元の PNG は共有フォルダの納品 ZIP。
- 脇役の立ち絵：`public/assets/characters/op_manager|op_kouhai|op_friend/portrait_*.png`（依頼 ZIP：`design_1203/FALSE_CROWN_人物_1203_1_オープニングの脇役3人.zip`）。2026-12-03 人物担当の納品。胸から上の絵なので `src/data/portraits.json` に `style: bust` で登録（ほかの参加者と同じ大きさで出る）。納品の透明度が 253 で少し透けていたので、245 以上を 255 にそろえた。
- 声：`public/assets/audio/voice/opening/OP01〜OP24.mp3`（台本：共有フォルダ `voice_1203_opening/`）。2026-12-03 本人の生成 7 本を音声認識で台本と照らして切り分けた（元の音声と切り位置は `resources/voice_original/opening/`）。大きさは `opening.json` の `voiceGain`（-19 LUFS）。管理人の一言は声なし。
- 確認：`sh scripts/with-preview.sh node scripts/check-opening.cjs [写真の保存先]`（18 項目。声が鳴るか、8 枚の絵と脇役の立ち絵が表情どおりに出るかも見る。写真の保存先を渡すと場面ごとの写真も撮る）。
