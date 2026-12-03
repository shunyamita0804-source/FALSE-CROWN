# インサイト・クエスト・テリトリーのスライド式の説明（v0.105.0、2026-12-03）

本人「アセンブルパズルとゲートの説明はスライドが流れて分かりやすいが、ほかは 1 枚に文章で分かりにくい」。
原因は声の有無ではなく、3 競技に音声付きの説明（`src/ui/voiceguides.ts` の VOICED）が無く、`screens.ts` の rulesScreen の文章パネルに落ちていたこと。

## 作り
- 競技ごとの段階：`src/ui/cinvoiced.ts`（9 枚）・`questvoiced.ts`（8 枚）・`ctvoiced.ts`（9 枚）。部品は `slidekit.ts`、見た目は `slides.css`（開会式の札 cer-big・cer-box と同じ作り）。
- 文は `src/locales/{ja,en}/slides.json`。`sl.<競技>.<段階>.v` がオブザーバーの台詞で、声が届くまでは字幕だけで進む（voicetut.ts の step.text）。
- 1 枚に 1 つのこと。変わりうる数字（人数・秒・点・分）は台詞で言わず、図に出す（tests/slides.test.ts が確かめる）。数値は各競技の data/*.json から読む。
- 最後は成績に関係しない練習：インサイト＝伏せ字とヒントから投票、クエスト＝手がかり 2 つで金庫の 3 枚を並べる、テリトリー＝回して置く。
- 後ろの一枚絵：`VoicedGuide.bg` → `backgrounds/tut_bg_<id>`（建物 1203_6 の納品、webp に変換）。無ければ開会式の大広間。アセンブルとゲートにも敷いた。
- オブザーバーは画面越しの姿（走査線と青い光。12-03 本人「直接会えない」）。
- 札のアイコンは UI 1203_3（`ui/icons/sl_*`）の納品待ち。届くまでは今あるアイコン（ui/icons）で代わりに出す。

## 声
- 台本と貼り付け：共有フォルダ `voice_1203_slides/`（`python3 -I scripts/voice/slides_paste.py <出力先>` で作り直せる）。
- 届いたら：`src/data/tutorial_voice.json` の matches に cin・quest・ct を足す（dir `audio/voice/gm/<id>`、段階 ID は上の .ts と同じ、text は slides.json の .v と同じ文）。字幕はそこから出る。
- クエストの前の台本（day2_quest_1203/voice/ の 6 本）は置き換えた。

## 確認
`npm run build` の後 `sh scripts/with-preview.sh node scripts/check-slides.cjs [写真の保存先]`（全段階をめくって枠に収まるか・練習を最後まで）。開発版だけ `window.__fcVoiced(id)` で説明を単独で開ける。

## 組み込み（2026-12-03）
- 本人が 1 競技 1 本で生成した声（インサイト 08:55:05・クエスト 08:55:45・テリトリー 08:56:17）を `python3 -I scripts/voice/split_slides.py <cin|quest|ct> <音声>` で段階ごとに切り分けた。
- 元の音声は resources/voice_original/gm_<ID>_slides.mp3、段階の音源は public/assets/audio/voice/gm/<ID>/NN_<段階>.mp3、src/data/tutorial_voice.json の matches.<ID>。英語の字幕は src/locales/en/data/tutorial.json。
- 切れ目は文の後の長い無音の真ん中に寄せ、各音源の頭と終わりを書き起こして台本と合っていることを確認した。
