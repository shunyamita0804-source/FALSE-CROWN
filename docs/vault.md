# 隠し金庫室（secret_vault）

2026-11-30 建物担当 `FALSE_CROWN_secret_vault_v1`（状態：仮）を v0.55.1 で取り込み。

- 部屋：1280×720（20×12 マス、ph 720）。背景は納品の background に手前の壁（front_wall、y=651）を重ねた 1 枚。左右の続きは background_wide（1680×720）に front_wall_wide を重ねた 1 枚（maps.ts の side、margin 200）。
- 入口：右の壁の石の通路の口（to_study、横 19・縦 5〜7）。書斎の to_vault（横 1・縦 5〜7、左向き、kind hidden、錠 study_shelf_open）と往復。area secret なので主人公だけ、館内図は入るまで出さない。
- 書斎の隠し本棚：主人公が金庫室にいる間は書斎にいるのと同じに扱い、開いたまま（world/studyshelf.ts の VAULT_ROOM）。書斎から金庫室へ進んだ時は「書斎を出た」にしない（world/sim.ts）。
- 部品：金庫（閉じた絵だけを使用。開いた絵は未使用）、書棚 2、机・メモ・卓上灯、椅子（rear・foreground、席 vault_chair、南向き）は furniture.json。影・壁灯・光（加算）・手前の壁・入口の右の柱は maps.ts の decals。
- 調べる所：金庫 vault_safe（賢者の金庫の挑戦 bg_live_play。今までの書斎の study_passage は外した）、机のメモ vault_memo、書棚 vault_shelf。
- 確認：tests/talkstudy.test.ts・tests/world.test.ts、scripts/check-talkstudy.cjs 61/61（入る・金庫の前・挑戦の確認・戻る）。実機は未確認。
- 残り：左右の続きの右側が、入口の壁の外にも床が続いて見える（直し依頼）。金庫の開いた絵（解いた後に開ける演出）は未使用。scripts/check-backgames.cjs は main でも手前の手順（遊戯室の空箱）で止まる（この変更とは別）。

2026-12-27（v0.263.4、D-3273）：左右の続き（background_wide）は外し、部屋を画面の横幅いっぱいに写す（`closeUp`）。上の「入口の壁の外にも床が続いて見える」は、これで見えなくなった。
