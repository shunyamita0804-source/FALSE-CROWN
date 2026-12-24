# DAY11 決勝「最後の王座」（id `fin`、2 人）

2026-12-23。旧決勝（`m11`、5 競技で 3 勝）は、古いセーブのためだけに残す。ルールの元は Claude Doc「決勝の3競技のルール」（本人 OK 12-22）。

## 決まり

くじで決めた順に 3 つの競技を戦い、先に 2 勝した人が優勝。メダル・相談・口約束・アセンブルパズルの順位は使わない。引き分けは、それぞれの競技の中で決着が付くまで続ける。

| 競技 | 中身 | 勝ち |
|---|---|---|
| ヒット&ブロー（`hb`） | 違う数字 4 つで秘密の番号を作り、毎回 2 人同時に予想する。返るのはヒットとブローの個数だけ | 4 ヒットで 1 本、2 本先取。同じ回に 2 人とも解いたら番号を作り直す |
| モンスターの盤上戦（`mon`） | 8 体から 5 体を選び、布をかぶせて自分側の 2 列に並べ、1 体に王冠を隠す。交互に 1 体ずつ動かす。重なると布が取れて、強い方が残る | 相手の王冠持ちを倒す／自分の王冠持ちを反対の端へ運ぶ。手数切れは王冠が進んだ列 → 残った駒の数 → 並べ直し |
| 直感の早解き勝負（`rush`） | 同じ問題が 2 人へ同時に出る（積み木・一筆・かけら・歯車） | 正解で王冠が自分側へ 1、間違いで相手側へ 1。5 目盛りで勝ち。25 問で決まらなければ近い方、真ん中ならもう 1 問 |

数字は `src/data/fin.json`（`approved`＝本人 OK、`provisional`＝仮、`npc`＝NPC の強さ）。NPC は自分に見える情報（`view`）だけで考える：
番号当ては戻ってきた個数、盤上戦は見えた駒と動き、早解きは能力から決まる解く時間と間違い。

## 作り

| 場所 | 中身 |
|---|---|
| `src/matches/fin.ts` | 全体（くじ・競技の題・競技・勝者・優勝） |
| `src/matches/fin_hb.ts`・`fin_mon.ts`・`fin_rush.ts` | 3 競技の本体。`fin_mon_ai.ts`＝盤上戦の NPC、`fin_rush_puzzle.ts`＝問題作り |
| `src/ui/games/fin.ts` | くじ・勝者・優勝の場面、上の名札・時計・吹き出し |
| `src/ui/games/fin_kit.ts` | 共通の部品（順番に見せる `Seq`。押すと早送り） |
| `src/ui/games/fin_hb_ui.ts`・`fin_mon_ui.ts`・`fin_rush_ui.ts`・`fin.css` | 3 競技の画面 |
| `src/ui/finarrival.ts`・`finvoiced.ts`・`games/fin_slides.css` | 始まりと説明のスライド（字幕だけ） |
| `src/locales/{ja,en}/fin.json` | 文。`fin.say.*` は NPC の台詞（口調 5 種） |
| `src/locales/ja/fin_lines.json` | 大事な場面（始まり・取った・取られた・優勝・負け・締め）の 20 人それぞれの台詞 |
| `public/assets/ui/fin/` | 絵。もとは会社GPT の納品（design_1222）。積み木・歯車は個数とかみ合いが正解になるので `tools/fin/blender_parts.py` で描いた |
| 曲 | `match_fin_hb`・`match_fin_mon`・`match_fin_rush`（docs/bgm.md）。競技の題から競技の間だけ。くじと合間は `match_main`、優勝の場面は一度静かにする |
| `public/assets/audio/se/fin_*` | 効果音 17 個。`tools/se/fin_se.py` で合成した（外の素材は使っていない） |

画面は 1480×720 の箱を、画面の大きさに合わせて縮める。`only`（`hb`・`mon`・`rush`）は開発メニューで 1 競技だけ試す時の印。

## 難易度（2026-12-24）

NPC の強さだけを変える。数字は `src/data/fin.json` の `npc`。主人公がふつうの強さの時に勝つ率（自動対戦）：

| 競技 | やさしい | ふつう | むずかしい |
|---|---|---|---|
| ヒット&ブロー（`slipBy`・`slipAdd`） | 71% | 50% | 38% |
| 盤上戦（`itersBy`・`eye`） | 66% | 58% | 41% |
| 盤上戦で、王冠のゴーレムを真っすぐ走らせるだけ | 64% | 37% | 26% |

- `eye`：前へ出てくる駒ほど王冠を持っていると疑う強さ。これが無いと、真っすぐ走るだけで 61〜74% 勝てた。
- 早解きは、NPC の解く速さが難易度で違う（前から）。人の速さとの釣り合いは、本人の試遊待ち。

## 確かめ方

- `npx vitest run tests/fin.test.ts`（決まり・NPC どうしの通し・見えてはいけない情報・問題に必ず答えがある事）
- `npm run build` の後 `IPHONE=1 sh scripts/with-preview.sh node scripts/check-fin.cjs <写真の保存先> [all|hb|mon|rush] [fast]`
  指の操作だけで最後まで遊ぶ。文字の大きさ・はみ出し・文字がボタンの真ん中にあるか・無い絵・エラーも見る。`FIN_WATCH=1` は早解きで NPC に勝たせる。
- `IPHONE=1 sh scripts/with-preview.sh node scripts/check-fin-resume.cjs [写真の保存先]`（途中で閉じて開き直しても続くか）
- `IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-days.cjs <写真の保存先> final,night10`（決勝の入口から結末まで）

## 仮の決め（本人の確認待ち）

- 先に 2 勝・順番はくじ、時間（番号作り 60 秒・予想 45 秒・並べる 120 秒・1 手 40 秒・1 問 45 秒）、手数 25、モンスター 8 体の強さと特技。
- 説明の声は未録音（字幕だけ）。
