# 削除した参加者（マルタ・ノーラ）の退避場所

2026-12-02 に参加者の候補から外し（ボイスを付けられる人数にするため）、2026-12-06 本人の指示「ノーラとマルタは削除して」でゲームから削除した。
戻せるように、消した物はすべてここに残してある（アプリには入らない）。

- `assets/` … 立ち絵・表情・歩き・顔アイコン（characters/）、個室の私物（props/belongings/）、声（audio/voice/）。元は public/assets/ の同じ場所。`assets/characters/manifest_removed_rows.csv` は public/assets/characters/manifest.csv から消した行
- `marta_nora_removed_data_1206.json` … src/data・src/locales の JSON から消した項目（ファイルごとに、消した位置 path と中身 value）。fame.json の反応は配列から抜いたので、英語の react/reply の番号を詰め直した（消した英語の文は `(index)` の項目）
- `marta_nora_removed_code_1206.patch` … TypeScript から消した部分（人物の定義・開会式の一言・裏の資料と問い・会話の決まり文句・口調・時間割・水回り）。`git apply -R` で戻せる（ほかの変更と重なったら手で）
- `marta_nora_life_events.json` … 12-02 に外した生活イベントの写し

ゲームに戻す時は、上の 3 つを戻したうえで、tests/ の「全員そろっているか」のテストを通す（docs の「新しい人を足す時」の一覧も見る）。
古いセーブにこの 2 人がいると読み込まない（src/save/save.ts）。
