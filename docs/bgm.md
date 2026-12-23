# BGM の差し替え手順

BGM は「場面」と「音源ファイル」の対応表だけで管理している。プログラムは場面の名前（`title`、`living` など）で再生を指示するため、曲を替えるときにプログラムを書き換える必要はない。現在入っている曲は仮の割り当てで、ユーザーが選定した音源に置き換える予定。

## 手順

1. 新しい音源を `public/assets/audio/bgm/` に置く。形式は m4a（AAC）を推奨する。iPhone の Safari でも再生できる。mp3 でもよい。
2. `src/data/bgm.json` の該当する場面の `file`（ファイル名）、`title`（曲名。クレジット画面に出る）、`by`（配布元。`credits` にある名前）を書き換える。
3. 新しい配布元の場合は、同じファイルの `credits` に名前、URL、ライセンス表記を足し、リポジトリ直下の `CREDITS.md` にも書く。
4. 使わなくなった古い音源は `public/assets/audio/bgm/` から削除する。
5. mp3 の曲は `python3 -I scripts/compress-bgm.py` を走らせる（平均 180kbps 以上の曲だけを 128kbps に縮める。長さは変えない）。続けて `python3 -I scripts/level-bgm.py`。公開データには GitHub Pages の 1GB の上限がある。
6. `npm run build` で確認し、main へ反映する。

## 場面の一覧

| 場面の名前 | 流れる場所 |
|---|---|
| `title` | タイトル画面 |
| `opening` | 開会式・大会説明（説明の声の間は自動で音量を下げ、説明の終わりにフェードアウト） |
| `introduction` | 参加者の自己紹介（01） |
| `corridor` | 生活棟の廊下（BGM 一覧に無いので以前の曲のまま） |
| `room` | 個室（同上） |
| `living` | 生活棟のその他の部屋（遊戯室。03） |
| `study` | 書斎（2026-12-19 から Dreams Become Real。それまで遊戯室・ルール説明と同じ Sparkle だった） |
| `talk_room` | 談話室（2026-12-05 から Gentle_Theme2_Guitar。新曲待ちの仮） |
| `entrance_hall` | 玄関ホール（2026-12-05 から Departure。新曲待ちの仮） |
| `living_room` | 3F リビングとトイレ・シャワー（02） |
| `common` | ゲームホール・受付・会議室など 1 階（04） |
| `lounge` | ラウンジ（02） |
| `prison` | 監獄棟（05） |
| `hidden` | 隠し部屋、裏ゲーム |
| `morning` / `morning2` | 朝のフェーズの 9:00 まで（07。奇数の日・偶数の日で交互）。9:00 からは部屋ごとの曲 |
| `night` | 消灯後（06） |
| `gather` | 集合・合流の時間（08） |
| `rules` | ルール説明・作戦時間（09） |
| `match_main` | メインマッチ（競技ごとの曲が無い時。10） |
| `match_cg` / `match_hs` / `match_ob` | クラウン・ゲート／ハイスト／アウトブレイク（10）。`match_<競技ID>` を足せば、その競技だけ曲を変えられる |
| `match_prison` | 監獄マッチ（11） |
| `result_win1〜3` / `result_lose1〜3` | メインマッチの結果発表（Win&Lose1-3。主人公が監獄棟を免れたら Win、監獄棟へなら Lose、日ごとに 1〜3）。`result`（Departure）は今は使わない |
| `to_prison` | 負けて監獄棟へ歩いて行く間（Piano_Sad2_Str） |
| `room_warm` / `room_deep` / `room_secret` | 個室の会話：友好度 40 以上は Pale_Warmth、70 以上は Guitar_Melancholy2、秘密の取引・同盟・駆け引きに入ると Investigation。話し終えたらフェードで元の曲へ（src/ui/talk.ts） |
| `elimination` | 脱落、敗退の結末（13） |
| `ev_comic` `ev_warm` `ev_warm2` `ev_warm3` `ev_sad` `ev_tense` `ev_secret` `ev_resolve` | イベント用のカテゴリ（14〜19）。緊迫は Investigation3、内緒話は Investigation。曲は登録済み。生活イベントへの割り当て（どのイベントがどのカテゴリか）はまだ |
| `ending` | 以前からの結末の画面（1枚）。新しい結末が入ったら使わない |
| `match_pk` ほか12場面 | DAY9・DAY10・決勝・結末。下の「2026-12-23」の節 |

## 各項目の意味

- `file`：ファイル名。空文字（`""`）にすると、その場面は無音になる。複数の場面に同じファイルを指定してもよい。
- `title`：曲名。クレジット画面に表示する。
- `loop`：`true` で繰り返し再生する。
- `xfade`：ループ用に作られていない曲で、末尾と先頭を短く重ねてつなぐ指定。ループ用の音源なら不要。
- `label`：管理用の説明。ゲームには表示しない。
- `gain`、`lufs`：曲の大きさを揃えるための再生時の倍率と、測った大きさ。曲を差し替えたら `python3 -I scripts/level-bgm.py` を実行すると書き直される（全曲を -23 LUFS、声より 4 LU 小さくに揃える）。

## 場面を増やすとき

場面を細かく分けたい場合（例：朝と夜で曲を変える、競技ごとに曲を変える）は、`src/audio/audio.ts` の `BgmId` に名前を足し、`src/app/game.ts` の `fieldBgm` などで場面を選ぶ条件を足す。

## 曲の重複の決まり（本人の指示 2026-12-01）

違う用途で同じ曲を使い回さない。Machinery は監獄マッチ専用、RainDrop は監獄棟専用（2026-12-11 に Dissappointment・Clean Soul へ差し替え）。メインマッチは本人の指示（12-01）で Rapid 系から Investigation2 に戻した。

2026-12-05 の点検（本人「談話室・遊戯室・玄関が同じ BGM」）：一覧は共有フォルダ bgm_1205/BGM一覧_1205.md、新しい曲探しの依頼は bgm_1205/FALSE_CROWN_BGM探し_ChatGPT用_1205.zip。談話室と玄関ホールを手持ちの曲で分け、朝の曲を 9:00 までにした。残る重複（新曲待ち）：Sparkle（遊戯室・書斎・ルール説明）、Investigation2（メインマッチ全部）、Recollection（消灯後と脱落）、Investigation（秘密の取引と隠し部屋）、Sunlit_Café（ゲームホール・受付・会議室）。

2026-12-23 に、どこでも鳴らしていない Rapid・Rapid2・Rapid4 を公開データから外した。戻す時は `git show e4fb4de8:public/assets/audio/bgm/pt_rapid_loop.mp3` のように取り出す（縮める前のほかの曲も同じ）。

## 2026-12-11 の新曲 10 曲（本人が集めた Kevin MacLeod、CC BY 4.0）

実機で聴いて合わなければ `bgm.json` の file/title を差し替えるだけでよい。候補の対（もう一方）は共有フォルダのZIPにある（FALSE_CROWN_BGM_1211_Part1/Part2、各場面 A・B の 2 曲）。曲は `public/assets/audio/bgm/k_*.mp3`（-23 LUFS に事前に揃え済み、gain 1.0）。

| 場面の名前 | 曲 | 鳴る所 | もう一方の候補 |
|---|---|---|---|
| `tv_show` | Airport Lounge | 朝の番組（スクリーン前・奈落棟の共同牢）。始まりに SE `jingle`（バババンバン！、自作の仮）を鳴らし、約 1.5 秒後に曲へ | Cafe Seaside（自己紹介と重複するので不採用） |
| `tv_confession` | Blue Paint | 夜の告白部屋 | Heartbreaking |
| `tv_goukon` | Jazz Brunch | 合コン | Backed Vibes（廊下に使用） |
| `match_ark` | Deep Haze | PANDEMIC ARK の探索（`mainBgm('ark')` が自動で拾う） | Urban Gauntlet |
| `ark_council` / `ark_vote` | Crypto / Constance | ARK の匿名投票と結果だけ `ark_vote`。会議中は `match_ark` のまま（2026-12-11 本人の指示）。`ark_council` は使っていない | — |
| `night_living` | BossaBossa | 生活棟の食堂・トイレ・シャワーで 21:00〜24:00（phase が night） | Cool Vibes |
| `prison` / `prison_night` | Dissappointment / Clean Soul | 奈落棟の朝・夕／夜（phase が night・curfew） | Past Sadness / Dark Fog |
| `corridor` | Backed Vibes (clean) | 生活棟の廊下（Airport Lounge を番組へ譲った差し替え） | — |

番組の始まりと終わり：app/tvshow.ts が `Sound.bgm('tv_*')` で切り替え、終わりに `setFieldBgm()` で場所の曲へ戻す。

## 2026-12-23 DAY9〜DAY11 と結末の曲

12-22 に本人が決めた割り当て。DAY9 と DAY10 だけは、いつもの Investigation2 ではなく専用の曲（本人の決定）。ルール説明は `rules` のまま。

| 場面の名前 | 曲 | 鳴る所 | 呼び方 |
|---|---|---|---|
| `match_pk` | Deadly Roulette | DAY9 ポーカー。探偵ものに聞こえる時の代案は Cool Vibes | `mainBgm('pk')` が自動で選ぶ |
| `match_fort` | Steam_Fortress | DAY10 砦 | `mainBgm('fort')` が自動で選ぶ |
| `match_fin_hb` / `match_fin_mon` / `match_fin_rush` | I Can Feel it Coming / Chee Zee Caves V2 / Urban Gauntlet | 決勝の番号当て／盤上戦／早解き | 競技が替わる時に、決勝の画面が `Sound.bgm` で呼ぶ。くじなど競技の合間は `match_main` |
| `end_award` | Zephyr_Fields | 優勝の授賞 | 結末の画面が呼ぶ（`end_*` は全部同じ） |
| `end_leave` | Memories6 | 優勝して館を出る朝 | |
| `end_future` | Simplicity | 主人公の5年後。続く真同盟の相方の場面は曲を替えない | |
| `end_lover` | Moonlight | 恋人との5年後 | |
| `end_loss` | Past Sadness | 負けた時の帰りの車とニュース | |
| `end_bitter` / `end_bad` | Piano_Melancholy3 / NoWay3 | ビター／バッドの5年後 | |

- つなぎ目は、曲の小節の長さに合わせて切ってある（ポーカー40小節・番号当て64小節・盤上戦は曲全体の112小節）。Simplicity と Moonlight は最後まで鳴って自然に終わる曲なので、切らずに頭から繰り返す。
- つなぎ目は波形と数字で確かめた。耳で聴いた確認はまだ。
- 旧「決勝戦」の TaishoRoman_Battle は、どこからも呼ばれておらず、新しい決勝でも使わないので外した。戻す時は `git show 63d3a34c:public/assets/audio/bgm/B10_taishoroman_battle.m4a`。
