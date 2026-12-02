# ボイス台本の作り方

ゲームのデータ（src/data）から、録音用の台本を自動で作る。手で台詞を直さないこと（古い台詞が残る原因になる）。

```
python3 scripts/voice/build_rows.py /tmp/rows.json        # データから台詞を集める（VDATA=別の src/data/ も指定できる）
python3 scripts/voice/write_scripts.py /tmp/rows.json <出力フォルダ>
```

- A 自己紹介の反応、B イベント、D 鉢合わせはフルボイス。C は表情ごとの短い声（write_scripts.py の G）。
- 貼り付けは 1 人分を A→B→D→C の順に並べ、LIMIT 字（既定 2400。12-02 の確定版は本人の希望で LIMIT=4000＝1 人 1 本）以内の塊に均等に分ける（本人が 1 人ずつまとめて生成し、こちらで切り分ける）。
- すでに src/data/voice.json に入っている声と同じ文は省く。マルタ・ノーラは除く。
- 確定版を出したら src/data/voice_lock.json を作り直す（tests/voice_lock.test.ts が、確定した台詞が変わると止まる）。
