# 水漏れの夜の台本

`1_men.txt`・`2_women.txt` → `python3 tools/leak_night/build.py` → `src/data/leak_night.json`（決まりは `src/core/leakNight.ts`、説明は `docs/leak_night.md`）。直す時は json でなく txt を直す。

- `@人` の下に `札|表情|文`。`／` で箱を分ける（1つの箱に1文が基本）。`qA`・`qB` は選択肢なので表情を書かない（後ろに `|1`・`|0`・`|-1` で友好度。書かなければ qA が 1、qB が 0）。
- `order|love` の人は、異性の話から先に始める（書かなければ競技の話から）。
- `{x}`・`{xS}` 話題の人、`{yS}` 主人公が答えた人、`{match}` 競技の名前、`{hS}` 泊めてくれた人。
- 競技が今日の物なら「あの日」は「今日」に置きかわる。「あの夜」「次の日」は書かない。

| 札 | いつ |
|---|---|
| no / okL / okH | 断る / 泊める（顔見知り）/ 泊める（親しい）|
| futon | 棚から布団を出す |
| mA | 「一番きつかった競技は？」|
| mUp mDn mHi mLo | その競技で：話し手が上 / 主人公が上 / 2人とも上の半分 / 2人とも下の半分 |
| mOwnB mOwnW | 話し手自身の一番よかった / 悪かった競技 |
| mF → mSame mOther mDodge | 怖い相手 → 主人公が同じ人 / 別の人 / 言わない |
| lA → lLover lName lClash lNone lHide | 好きな人は？ → 付き合っている / 名前を言う / 話し手と同じ人 / いない / 言わない |
| sH sM sL | その人が主人公をどう思っているか（友好度 50〜 / 20〜 / それ未満）|
| oPair oOut oCrush oNone oDodge | 話し手：館に恋人 / 外に相手 / 気になる人 / いない / 言わない |
| pCheer pTease pQuiet | 主人公が応援する / からかう / 黙って聞く |
| q qA qAr qB qBr | その人だけの場面と、2つの選び方への返事 |
| bye morn | 消灯 / 翌朝 |
| sofa | （断った人が翌日）ソファで寝たと知って |
| heard xL xC yR caught | 秘密が漏れた翌日：聞いた人 / 好きだと言われた本人（打ち解けている・いない）/ 怖いと言われた本人 / 漏らした人 |
