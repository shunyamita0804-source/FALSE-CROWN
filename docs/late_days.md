# DAY9〜決勝の入口（2026-12-23）

DAY9・10・11 の競技の id・日程・画面・説明・開発メニューを先につないだ物。遊べる日の上限は 2026-12-24 に外した（`src/config/playLimit.ts` が null）。確認は `scripts/check-play-limit.cjs`（DAY8 の夜から DAY9 の朝へ）と `scripts/check-late-days.cjs`。

| 日 | id | 人数 | 本体 | 画面 | 始まり | 説明 | 今の中身 |
|---|---|---|---|---|---|---|---|
| DAY9 | `pk` | 4 | `matches/pk.ts` | `ui/games/pk.ts` | `ui/pkarrival.ts` | `ui/pkvoiced.ts` | 本編の形（docs/pk.md、2026-12-24） |
| DAY10 | `fort` | 3 | `matches/fort.ts` | `ui/games/fort.ts` | `ui/fortarrival.ts` | `ui/fortvoiced.ts` | 本体（docs/fort.md） |
| DAY11 | `fin` | 2 | `matches/fin.ts` | `ui/games/fin.ts` | `ui/finarrival.ts` | `ui/finvoiced.ts` | 本体あり（docs/fin.md） |

「仮」のファイルは丸ごと差し替えてよい。export の名前だけ変えない（`FORT`・`renderFort`・`fortHall`・`fortBriefing`・`fortVoiced`、`FIN`・`renderFin`・`finHall`・`finBriefing`・`finVoiced`、`pkBriefing`・`pkVoiced`）。文は `locales/{ja,en}/fort.json`・`fin.json`・`pk.json`。

## 差し替える時の決まり

- 会場を歩く段階がある競技は `fortHall`・`finHall` を関数にする（`undefined` の間は競技の画面だけで進む）。
- `init` の opts：`fort` は `priority`（アセンブルパズルの順位。同点に使う）、`pk` は `priority` と `bank`（所持メダル）、`fin` はふだん無し。決勝は同点の優先順位を使わない（再戦）。
- `fin` の opts の `only`（`hb`・`mon`・`rush`）は、開発メニューで 1 競技だけ試す時の印。
- 試合の外の関係に残す処理：`fort` は `core/late_social.ts` の `applyFortSocial`。
- 能力との関係は `data/match_abilities.json`。本体を入れたら、CPU が読む能力に合わせて直し、`tests/npc_traits.test.ts` の `fort`・`fin` の行（今は旧競技を見ている）も直す。
- 旧 `m09`・`m10`・`m11` は、印の無い古いセーブ用に残す。DAY8 の夜で止まっているセーブは、読み込む時に新しい日程へ変わる（`core/lineup.ts` の `refreshFutureMains`）。

## 確かめ方

- `npx vitest run tests/late_days.test.ts`
- `npm run build` の後 `IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-days.cjs <写真の保存先> [day9,day10,final,night9,night10]`
- 開発メニューの DAY9 からの入口は、主人公が奈落マッチの最下位になったら 1 つ上の人と入れ替えて残す（`core/autoplay.ts` の `keepHero`。検証専用で、本編には使わない）。
