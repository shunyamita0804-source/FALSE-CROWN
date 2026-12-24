# 2周目から参加する4人（2026-12-23）

ノワール（npc_21_noir）・ニヴェール（npc_22_niveal）・ユリウス（npc_02_julius）・セバスチャン（npc_23_sebastian）。
人物の細部・解放の条件は、断りのない限り**仮の決め**（Claude の案）。

## 解放と抽選（core/castUnlock.ts、app/castUnlock.ts）
- 優勝した難易度の記録で決まる：やさしい＝双子、ふつう＝ユリウス、むずかしい＝セバスチャン。
- 誰も外さず、抽選の候補に足す。解放した次の大会には必ず出る。参加者を自分で選んだ大会では持ち越す。
- 双子は必ず2人いっしょ。片方だけの顔ぶれは作らない。
- 前の版ですでに優勝していた人は、タイトルを開いた時に解放する（syncSecondCast）。

## 双子の始まり（core/twins.ts）
- 初日から**真同盟**（2026-12-24 本人。前の「同盟・崩せる」は撤回）。好意48・信頼44・警戒-20（2人の間だけ）。
- 片方だけの引き抜き・離脱は起きない。片方を同盟に誘うと、2人そろって入る。だまし合わない。
- 双子どうしの真同盟は、ほかの人への態度を変えない（ほかの人とも同盟を組める）。
- state.ts から呼ばれるので、bonds.ts を読み込まない（循環する）。

## 人物
| 人 | 一人称・呼び方 | 芯 |
|---|---|---|
| ノワール 22歳 | 私、〜さん | 世界1位。世界一を決めた一局で、本当に勝ったのかを疑っている |
| ニヴェール 22歳 | 私、〜さん、お姉様 | 世界2位。その一局でわざと負けた。一人になるのが怖い |
| ユリウス 27歳 | 私、〜さん、君 | 元・暗号解読官。解いた暗号で友人が職を失い、その友人の手紙を封も切らず持つ |
| セバスチャン 38歳 | 俺、呼び捨て、お前 | クイズ王。天才ではなく毎晩隠れて勉強。自分を負かす相手を探している |

4人とも恋人にはならない（core/romance の判定で外す）。真同盟までは組める。

## 台詞と出来事の場所
- 会話：data/persona/<id>.json、基本の台詞：data/dialogue.json、一言集：data/hitokoto.json、競技中：locales/ja/*_lines.json。
- 出来事：data/life_scenes.json。人どうし78組、双子の続きもの4話、双子の小さな場面2本、3人以上の場面5本。
- 続きものは twin_replay（夜）、twin_asked、twin_apart、twin_rematch の順。twin_heard・twin_told・twin_kept・twin_seat・twin_done の印で進む。
- 座って話す出来事は sit に席を書く（部屋ごと、出る人の順）。主人公が見ていない間に座らせる。席が空いていなければ立ったまま（app/lifeScenes.ts seatCast）。
- 確認：tests/second_cast.test.ts、scripts/check-cast-unlock.cjs、scripts/check-second-cast.cjs。

## 新しい競技・場面を足す時
1周目18人に人ごとの台詞を書いたら、この4人の分も足す。無い時は共通の台詞が出る。

- 全部必須（足りないとテストが落ちるか、レオンの台詞で代用される）：data/pk_lines.json、locales/ja/cbank_lines.json と data/cbank.json の pace・habit、locales/ja/fin_lines.json、data/ending_mates.json（ally だけ）、data/ending_true.json の gate・rival、tools/drama の最初の一言（after_e.txt）。
- 結末の相方の場面は、4人の一枚絵がまだ無い。ending_mates.json の `bg` に背景を書き、立ち絵で見せている。絵が届いたら `bg` を `cg` に替えるだけでよい。
- DAY10 砦（fort_lines.json）・DAY8 パーク（persona の park.*）・立ち話（smalltalk.json）・食事の出来事（tools/meal/scenes_3.txt）・水回りの反応（wash_react.json、中での反応は双子だけ）・部屋の物色（room_look.json）にも4人分がある。新しい場面を足したら、4人分も同時に書く。
- 結末の相方の一枚絵4枚（K19〜K22）は依頼中。届いたら ending_mates.json の `bg` を `cg` に替える。
