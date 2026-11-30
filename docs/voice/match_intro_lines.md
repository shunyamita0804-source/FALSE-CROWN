# 試合の前の紹介：ゲームマスターの収録台本（2026-11-30）

声：ElevenLabs「ゲームマスター」。下の「貼り付け用」を 1 回でまとめて生成し、1 本の音声で送ってもらえれば、こちらで書き起こして台詞ごとに切り分ける。
監獄マッチの部品は既存の「これより、監獄マッチを開始いたします。」（host_observer/10_prison_start.mp3）を使うので収録しない。
2026-11-30 に収録済み・組み込み済み（v0.58.1）。

| 部品 | 保存先（public/assets/） | 台詞 |
|---|---|---|
| gathered | audio/voice/gm/intro/gathered.mp3 | 皆様、お揃いになりましたので、始めさせていただきます。 |
| day.1 | audio/voice/gm/intro/day_01.mp3 | 本日は、大会初日です。 |
| day.2 | audio/voice/gm/intro/day_02.mp3 | 本日は、大会2日目です。 |
| day.3 | audio/voice/gm/intro/day_03.mp3 | 本日は、大会3日目です。 |
| day.4 | audio/voice/gm/intro/day_04.mp3 | 本日は、大会4日目です。 |
| day.5 | audio/voice/gm/intro/day_05.mp3 | 本日は、大会5日目です。 |
| day.6 | audio/voice/gm/intro/day_06.mp3 | 本日は、大会6日目です。 |
| day.7 | audio/voice/gm/intro/day_07.mp3 | 本日は、大会7日目です。 |
| day.8 | audio/voice/gm/intro/day_08.mp3 | 本日は、大会8日目です。 |
| day.9 | audio/voice/gm/intro/day_09.mp3 | 本日は、大会9日目です。 |
| day.10 | audio/voice/gm/intro/day_10.mp3 | 本日は、大会10日目です。 |
| day.final | audio/voice/gm/intro/day_final.mp3 | 本日は、大会最終日です。 |
| kind.main | audio/voice/gm/intro/kind_main.mp3 | これより、メインマッチを開始いたします。 |
| kind.final | audio/voice/gm/intro/kind_final.mp3 | これより、決勝を開始いたします。 |

## 貼り付け用（台詞の間は空行）

読み間違いを防ぐため、日付はひらがなで書いてある（字幕は数字のまま）。

```
皆様、お揃いになりましたので、始めさせていただきます。

本日は、大会初日です。

本日は、大会ふつかめです。

本日は、大会みっかめです。

本日は、大会よっかめです。

本日は、大会いつかめです。

本日は、大会むいかめです。

本日は、大会なのかめです。

本日は、大会ようかめです。

本日は、大会ここのかめです。

本日は、大会とおかめです。

本日は、大会最終日です。

これより、メインマッチを開始いたします。

これより、決勝を開始いたします。
```

## アセンブルテスト → アセンブルパズル

声で「アセンブルテスト」と言っていたのはクラウン・ゲートの説明 7 番（gm/cg/07_rounds.mp3）だけ（全 GM 音声を書き起こして確認）。
同じゲームマスターの声の共通部品 gm/common/tie_priority.mp3 の「パズル」を切り出して差し替えた（収録なし）。元の音声は resources/voice_original/cg_07_rounds_before_splice.mp3。
耳で違和感があれば、次の 1 行を録り直す：

```
門の定員と得点は、ラウンドごとに変わります。全5ラウンドの合計得点で順位を決め、同点ならアセンブルパズルの優先順位を使います。
```
