# 終盤（DAY9〜11）の館の生活

残り4人以下になると、主人公のいる棟は1〜2人になる。多い人数を前提にした出来事（夜の輪・噂・食事の誘いなど）は起きないので、残った相手との1対1の場面で埋める。仮の決めは共有フォルダ `night_1223/karigime/E6.md`。

| 時 | 主人公のいる所 | 場面（core/lateNights.ts の kind） |
|---|---|---|
| DAY9・10 の午後 15:30 | 奈落棟に2人 | `duel` 奈落マッチの相手と話す |
| DAY10 の午後 15:30 | 生活棟に1人 | `wait` 誰に上がってきてほしいか |
| DAY9 の夜 19:35 | 生活棟に2人 | `table` 2人だけの夕食 |
| DAY8・9 の夜 19:45 | 奈落棟に1人 | `note` 夕食の盆の紙（翌日の合流で `noteGreeter`） |
| DAY10 の夜 | 2人とも生活棟（`shareFinal`） | 上がってくる → `seats` 空いた席と夕食 → 告白部屋 → `eve` 消灯前の話 |
| DAY11 の朝 9:15 | 生活棟に2人 | `dawn` 番組のあとの一言 |

- 決まり：`src/core/lateNights.ts`（人数・時刻の窓・効き目）。流れ：`src/app/lateNights.ts`。台詞：`src/data/late_nights.json`（22人。2周目の4人を含む）。地の文：`src/locales/*/late_nights.json`。全画面の場面：`src/ui/lateseats.ts`。
- 済みの印は `flags['late:<kind>:<日>']`。場面の最後に付けるので、途中で落ちたら場面の頭からやり直す。
- 「時間を進める」は `lateSkipHold` が場面の時刻で1回だけ止める。主人公が別の部屋で過ごしていて窓が終わりかけたら、1回だけ知らせる。決勝前夜の話だけは、消灯の前に `finalEveClose` が必ず流す。
- 台詞の無い人（外した人）が相手の時は、場面が起きない。台詞を `late_nights.json` に足せば起きる。
- 番組と告白部屋：`TV_DATA.show.few`（残り4・3・2人の朝）、`rankEdge`（上位・下位の人数）、`confQuestions`（`miss`・`day`・`eve`）。
- 組めない相手には協力を持ちかけない：`core/state.ts` の `teamsOver`・`noTeam`。

## 確かめ方

- `npx vitest run tests/late_nights.test.ts`
- `npm run build` の後 `IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-nights.cjs <写真の保存先> [duel,wait,table,note,evel,evep]`
- 開発メニューの【DAY9】【DAY10】に、午後と夜の入口が両方の棟の分ある。

## ほかの出来事と重なる時
- 場面の20分前から終わりまで（手紙を除く）は、揉め事・良い出来事（app/drama.ts）が相手を別の部屋に待たせない（core/lateNights.ts の `lateReserved`）。重なると、相手が呼べず場面が始まらないまま夜が終わる。
- リビングの2人の夕食は、相手が奥・主人公が手前の向かい合わせに座る（`sitAcross`）。隣どうしだと、会話の枠に隠れる。
