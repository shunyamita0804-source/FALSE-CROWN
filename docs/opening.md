# オープニング（v0.102.0、2026-12-03）

本人が OK した台本「FALSE CROWN オープニング台本 v1」（Claude Doc）をゲームに入れたもの。身内の試遊で「NPC に感情移入しにくい」と指摘されたことへの対策。

## 流れ（開会式の前、phase は prologue のまま）

1. 主人公の夜：部屋で招待状 → 参加の理由を 3 つから選ぶ（`s.flags.heroMotive` = money / test / fun）。自己紹介の主人公の台詞だけが変わる（`introductions.json` の `hero.motive`）。能力・勝敗には関係しない。
2. 同じ夜の 3 人：ロザリー（撮影所）、ダニー（小劇場と楽屋）、エミリー（閉店後のカフェ）。その周にいない人の場面は飛ばす。
3. 街に届く封筒の一枚絵 → 到着の朝の一枚絵（管理人の一言）。
4. 玄関ホールを歩く（`app/arrival.ts`）。時計は動かず、上の帯（日付・時刻・手帳）は隠す。名札は自己紹介まで「？？？」で、3 人だけ名前。話しかけると一言（3 人は声付き）。上の扉（リビングへ）に入ると呼び出し → 開会式。
5. 開会式・自己紹介はそのまま。

- 右上の「スキップ」で残りの場面もまとめて飛ばす（玄関ホールも飛ばす）。一度見た端末では、はじめに「見る／飛ばす」を選べる（`meta.openingSeen`）。
- 3 人は毎回必ず出る（`data/characters.ts` の `ALWAYS_IDS`、`opening.json` の `cast`）。抽選は残りの 8 枠。
- 開発者メニュー：「オープニングから」「開会式から」。ほかの途中開始はオープニングを済ませた扱い。

## データと素材

- 台詞・絵の名前・立ち位置：`src/data/opening.json`。脇役（マネージャー・後輩芸人・友達・監督・管理人）は `extras`。名前は `{short:<id>}` で書く。
- 背景・一枚絵：`public/assets/backgrounds/op_*.png`（依頼 ZIP：共有フォルダ `design_1203/FALSE_CROWN_建物_1203_3_オープニングの背景と一枚絵.zip`）。届くまでは無地の背景。
- 脇役の立ち絵：`public/assets/characters/op_manager|op_kouhai|op_friend/portrait_*.png`（依頼 ZIP：`design_1203/FALSE_CROWN_人物_1203_1_オープニングの脇役3人.zip`）。届くまでは仮の絵。
- 声：`public/assets/audio/voice/opening/OP01〜OP24.mp3`（台本：共有フォルダ `voice_1203_opening/`）。2026-12-03 本人の生成 7 本を音声認識で台本と照らして切り分けた（元の音声と切り位置は `resources/voice_original/opening/`）。大きさは `opening.json` の `voiceGain`（-19 LUFS）。管理人の一言は声なし。
- 確認：`sh scripts/with-preview.sh node scripts/check-opening.cjs [写真の保存先]`（16 項目、声が鳴るかも見る）。
