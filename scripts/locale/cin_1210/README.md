# インサイト 2026-12-10 の人ごとの台詞（元データ）

本人の実機指摘（受付で会う話がつまらない・個別チャットと問い詰めに個性がない・買い出しから戻った時）で足した台詞の元。
すでに `src/locales/ja/npc_lines.json` と `pm_lines.json` に入っている。足し直す時は `ins.py` の `insert()`（同じ族が既にあると止まる）。

- errand_lines.py：受付から戻った時（core/cin_errand.ts）とその問い詰めの返事
- team_talk.py：受付・館内で会った時のチームの話（cin.talk.t.*、cinhall.ts の teamLine）
- grill_lines.py / grill_ask.py：問い詰める側・答える側
- pm_match.py：個別チャットの試合の話（交換・答え・票の約束・会う・頼む）→ pm_lines.json
