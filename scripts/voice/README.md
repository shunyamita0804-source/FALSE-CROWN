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

## まとめて録る台本（2026-12-24、1/2 の録音用）

まだ声の無い行と録り直す行を、今の字幕から全部集める。優先順・人ごとの貼り付け文・クレジットの見積りも出す。

```
python3 scripts/voice/record_script.py build <出力フォルダ>   # 作る・作り直す
python3 scripts/voice/record_script.py check <出力フォルダ>   # 前に作った台本を、今の字幕と 1 文ずつ照らし合わせる（ずれがあれば終了コード 1）
```

- 1/2 の台本は共有フォルダ `voice_0102_record/まとめ/`。**録る直前に check し、ずれがあれば build し直す。**
- 台詞は直さない（字幕のデータが正）。録り直す音源・読み方・録らない物・優先順は `record_plan.json`、説明書の文は `record_readme.md`。
- `dump_observer.mjs`：競技の説明（`ui/voiceguides.ts`）の字幕を取り出す。日程（`data/lineup.json`）に新しい競技が入ると、その説明も自動で台本に入る。本編から外した DAY5 のフォールス・ハンド（fh）は `skipGuides` で外してある。
- 新しい場面のファイルを足して声を付ける時は、`record_script.py` の集め方にも足す（フルボイスの範囲は `src/audio/voiceScope.ts`）。

## 届いた音声をゲームに入れる（2027-01-02〜）
1. 照合と切り分け：`ASR_MODEL=… python3 scripts/voice/paste_cut.py <届いた mp3> <本人に渡した文.txt> <まとめ/控え_照合用.json> <出力フォルダ>`。行ごとに台本と書き起こしを比べ、合わない行だけ出す。0.3秒の無音で区切って読む（長くつなぐと認識が文を落とし、抜けに見える）。同じ音の別の字（卓／宅、札／ふだ）は読みが合っていれば合格。
   - 短い台詞が続く声は `GAP=12`。間が無いまま続いた2つの台詞は `SPLIT=秒`、「まったく」のように「っ」で割れた言葉は `JOIN=秒`、どちらの台詞の物でもない雑音は `DROP=始まり-終わり` で直す。
   - **切り口の点検（毎回）**：`python3 scripts/voice/cut_check.py <出力フォルダ> <元の音声のフォルダ>`。前や次の台詞の音が混ざっていないか、頭と尻が欠けていないかを1本ずつ見る。残ってよいのは「よかった」の「た」（自分の音）と、認識の字の違いだけ。
   - 新しい声は、録り進める前に `scripts/voice/reverb.py` で響きの長さをほかの人と比べる。
2. オブザーバー：`python3 scripts/voice/install_observer.py <出力フォルダ> <控え_照合用.json>`。説明・放送・奈落マッチの表（announcer・match_intro・tutorial_voice・host_voice）と音声を書き換える。何度流してもよい。
   参加者：`python3 scripts/voice/install_cast.py <出力フォルダ> <控え_照合用.json> <人の id …>`。声を新しく作り直した人（レオン）は、全部届いてから `--reset` を付ける（録っていない古い声を外す）。
3. 文の切れ目：`python3 scripts/voice/asr_all.py /tmp/asr.json --new` → `python3 scripts/voice/build_cues.py /tmp/asr.json`（新しい声だけ調べ、ほかは前の秒を残す）。
4. 確認：`npx vitest run tests/voice tests/voicetut tests/slides`。

## 声の点検と、文の切れ目の秒

- `asr_all.py`：本編の声を全部、手元の書き起こし（sherpa-onnx と ReazonSpeech の型。外へは送らない）にかけて JSON に書く。
- `build_cues.py`：その JSON から、1本の声の中で 2 文目からが始まる秒を測り、`src/data/voice_cues.json` に書く。字幕の切り替えと、押して次の文へ進めた時に鳴り始める所はこの表で決まる。

```
ASR_MODEL=<型のフォルダ> python3 scripts/voice/asr_all.py /tmp/asr.json [前の JSON]
python3 scripts/voice/build_cues.py /tmp/asr.json
```

**声を差し替えたら、必ず `voice_cues.json` を作り直す。** 作り直さないと、前の声の秒のまま字幕が替わる。

### 切り分けの決まり（2026-12-23）

- 録音を台詞ごとに分ける時、間の長さだけで切らない。「よかった」「待って」「ちょっと」の最後の音は、小さい「っ」の無音の後に来るので、間で切ると最後の「た・て・と」が落ちて次の台詞の頭に付く。
- 「えへへ」「ふふっ」「え、」で始まる台詞は、前の台詞の尻に付きやすい。切った後で前後の声も書き起こして確かめる。
- 「そ、そんなに」「え、これ」「お、来てくれた」のように、一音の後に間がある台詞は、頭の一音が前の台詞の尻に付きやすい（2026-12-24 に11か所を直した）。
- `cuts_1223.json` は、2026-12-23・24 に切り直した声の、元の録音（`resources/voice_original/`）と始まり・終わりの秒。前の切り方で上書きしないこと。

## 一言の声と台詞のずれの点検（2026-12-24）

台詞の頭に重ねる一言（`src/data/hitokoto.json`）は、`src/audio/hkFit.ts` が台詞の文を読んで選ぶ。合う声が無ければ鳴らさない。

- **台詞を足した・直したら**、組み合わせを書き出して読む：`node --experimental-strip-types scripts/voice/fit_audit.mjs /tmp/audit.tsv`（`--all` を付けると、まだ録っていない一言も数える）。
- クラウン・バンクの場面ごとの声は `src/data/cbank_voice.json`。台詞の出だしとぶつかる声は、鳴らす時に外れる。
- あいさつ・別れ際は字幕が声の文になるので、文どうしは必ず合う。場面と合うか（初日に「今日も」など）は `src/npc/hkTimely.ts` で見る。あいさつの文を足したら、ここの決まりに当たらないか確かめる。
- `cue_*` は、合う声が無い台詞のための中身の無い短い声。録って `voice_lines.json` に入れれば、そのまま使われる。涙声（`cue_cry`）と照れ声（`cue_shy`）は、その顔の時だけ鳴る。

## 公開データに入れない声（2027-01-02）

フルボイスの範囲の外の台詞の声は鳴らないので、ビルドの時に公開データ（dist）から外す（`scripts/ship/unshipped.ts`）。元の音声は `public/assets/audio/voice/` に残り、表（`voice_lines.json`）もそのまま。
範囲（`src/audio/voiceScope.ts`）に場面を足せば、次のビルドから自動で公開データに戻る。会話の入口・出口で鳴らすように変えた時は、`unshipped.ts` の `QUIET` からその表を外す。
