# 終盤（DAY9〜11）の館の生活

残り4人以下になると、主人公のいる棟は1〜2人になる。多い人数を前提にした出来事（夜の輪・噂・食事の誘いなど）は起きないので、残った相手との1対1の場面で埋める。仮の決めは共有フォルダ `night_1223/karigime/E6.md`。

| 時 | 主人公のいる所 | 場面（core/lateNights.ts の kind） |
|---|---|---|
| DAY9・10 の午後 15:30 | 奈落棟に2人 | `duel` 奈落マッチの相手と話す |
| DAY10 の午後 15:30 | 生活棟に1人 | `wait` 誰に上がってきてほしいか |
| DAY9 の夜 19:35 | 生活棟に2人 | `table` 2人だけの夕食 |
| DAY8・9 の夜 19:45 | 奈落棟に1人 | `note` 夕食の盆の紙（翌日の合流で `noteGreeter`） |
| DAY10 の夜 | 2人とも生活棟（`shareFinal`） | 上がってくる → `seats` 空いた席と夕食 → 告白部屋 → `eve` 消灯前の話 |
| DAY9・10 の朝 8:40 | 奈落棟に1人 | `guard` 朝食を持ってきた看守との短いやり取り |
| DAY9・10 の朝 9:50 | 奈落棟に1人 | `cells` 空いた房を見て回る（親しかった順に3人、いつでもやめられる） |
| DAY10 の夕方 17:00 | 生活棟に1人 | `rooms` 空いた席を見て回る |
| DAY8・9 の夜 22:15 | 奈落棟に1人 | `guardNight` 見回りの看守 |
| DAY10 の夜の `eve` は、12-28 に作り直した | | 中身と、ほかの新しい場面（取引・振り返り・二人の勝負・朝の再会）は [late_volume.md](late_volume.md) |
| DAY11 の朝 9:15 | 生活棟に2人 | `dawn` 番組のあとの一言 |

- 決まり：`src/core/lateNights.ts`（人数・時刻の窓・効き目）。流れ：`src/app/lateNights.ts`。台詞：`src/data/late_nights.json`（22人。2周目の4人を含む）。地の文：`src/locales/*/late_nights.json`。全画面の場面：`src/ui/lateseats.ts`。
- 済みの印は `flags['late:<kind>:<日>']`。場面の最後に付けるので、途中で落ちたら場面の頭からやり直す。
- 「時間を進める」は `lateSkipHold` が場面の時刻で1回だけ止める。主人公が別の部屋で過ごしていて窓が終わりかけたら、1回だけ知らせる。決勝前夜の話だけは、消灯の前に `finalEveClose` が必ず流す。
- 台詞の無い人（外した人）が相手の時は、場面が起きない。台詞を `late_nights.json` に足せば起きる。
- 番組と告白部屋：`TV_DATA.show.few`（残り4・3・2人の朝）、`rankEdge`（上位・下位の人数）、`confQuestions`（`miss`・`day`・`eve`）。
- 組めない相手には協力を持ちかけない：`core/state.ts` の `teamsOver`・`noTeam`。

## 残った人との会話（2026-12-28、D-3276）

少人数の日は同じ人に何度も話しかけるので、その日の2回目からの話しかけと、相手から来る「ちょっといい？」で、終盤だけの話をする。

- いつ・何を：`src/core/lateTalks.ts`（DAY9 から、残り4人以下）。流れ：`src/app/lateTalks.ts`。台詞：`tools/late_talks/*.txt` を直して `python3 tools/late_talks/build.py`（`src/data/late_talks.json` は直接書き換えない）。鍵の意味は build.py の頭。
- その日の最初の1回は、今までどおり出来事への反応・試合の感想・あいさつが先。同じ話は大会で1回だけ、1つ話したら 25 分あける。
- 脱落の翌日に一人で過ごしている人は、話しかけると話し始め、その後はその日ふだんどおりに戻る（`griefKey`）。5人以上いる日は今までどおり。
- 警戒・敵意の強い相手は打ち明け話をせず、突き放す一言が1回だけ。
- 効き目は友好度 +2 だけ（生活の1日の上限の中）。競技の勝ち負けには効かない。声は無い（字幕だけ）。
- 相手から来る回数の上限は +2、同じ人の間は半分（`APPROACH.lateMore`・`lateGap`）。
- 1人の場面のうち `cells`・`rooms`・`guardNight` は「時間を進める」を止めない。

## 確かめ方

- `npx vitest run tests/late_talks.test.ts`、画面は `IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-talks.cjs <写真の保存先>`

- `npx vitest run tests/late_nights.test.ts`
- `npm run build` の後 `IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-nights.cjs <写真の保存先> [duel,wait,table,note,evel,evep]`
- 開発メニューの【DAY9】【DAY10】に、午後と夜の入口が両方の棟の分ある。

## ほかの出来事と重なる時
- 場面の20分前から終わりまで（手紙を除く）は、揉め事・良い出来事（app/drama.ts）が相手を別の部屋に待たせない（core/lateNights.ts の `lateReserved`）。重なると、相手が呼べず場面が始まらないまま夜が終わる。
- リビングの2人の夕食は、相手が奥・主人公が手前の向かい合わせに座る（`sitAcross`）。隣どうしだと、会話の枠に隠れる。
