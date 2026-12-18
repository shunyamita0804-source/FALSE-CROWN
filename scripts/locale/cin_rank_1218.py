"""インサイト 2026-12-18 本人の通し「休憩中のつぶやきに、今の順位についても足して」の台詞。
- cin.rk.*：休憩中、ホールのスクリーン（全体の順位）を見た NPC の頭の上のつぶやき。ui/games/cinhall.ts の watchRankTalk が使う
  top＝自分が 1 位／heroTop＝主人公が 1 位（name＝主人公、n＝点）／leader＝ほかの人が 1 位（name、n）／
  high＝自分が 2〜4 位（r＝順位）／mid＝5〜8 位／low＝9 位以下／teamTop＝自分のチームが点の合計で 1 番（team）／teamLast＝最下位（team）
リポジトリの根で `python3 scripts/locale/cin_rank_1218.py`。何度流しても同じ結果（ui.json の日英と npc_lines.json の該当の族だけ書く）。
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REG = ['polite', 'stern', 'lady', 'elder']

# 口調で変わる台詞：鍵 → (ふつう, ていねい, かため, お嬢さま, 年配, 英語)
BASE = {
 'cin.rk.top': ('今、私が1位か。……落とせないね', '今、私が1位なんですね。……落とせません', '1位か。守るより、広げる', '今、私が1位ね。悪くないわ', '今は私が1位か。……さて、続くかね', 'I\'m in first right now. Can\'t let it slip.'),
 'cin.rk.heroTop': ('{name}が1位か……{n}点。やるなあ', '{name}さんが1位ですか……{n}点。すごいですね', '{name}が1位か。{n}点。侮れん', '{name}が1位？　{n}点ね……やるじゃない', '{name}さんが1位か……{n}点。大したものだ', '{name} is in first with {n}. Impressive.'),
 'cin.rk.leader': ('{name}、もう{n}点か。速いなあ', '{name}さん、もう{n}点ですか。速いですね', '{name}が{n}点か。止めないとまずい', '{name}、もう{n}点？　ずいぶん飛ばすのね', '{name}さんがもう{n}点か。速いね', '{name} already has {n}. Fast.'),
 'cin.rk.high': ('{r}位か。このまま上にいたいな', '{r}位ですか。このまま上にいたいです', '{r}位。まだ上がある', '{r}位ね。悪くないけど、上を見たいわ', '{r}位か。まあ、悪くはないね', 'Number {r}. I\'d like to stay up here.'),
 'cin.rk.mid': ('{r}位……真ん中か。次で上がりたい', '{r}位……真ん中ですね。次で上がりたいです', '{r}位。中途半端だ', '{r}位？　真ん中なんて、つまらないわ', '{r}位か……真ん中だね。次で上がろう', 'Number {r}. Stuck in the middle.'),
 'cin.rk.low': ('{r}位……下の方だ。次は取らないと', '{r}位……下の方ですね。次は取らないと', '{r}位。このままでは終われん', '{r}位なんて、冗談じゃないわ', '{r}位か……このままでは、まずいね', 'Number {r}... I need the next one.'),
 'cin.rk.teamTop': ('チーム{team}、合計だとうちが一番か', 'チーム{team}、合計だと私たちが一番ですね', '合計ではチーム{team}が上だ', '合計だと、私たちチーム{team}が一番ね', '合計では、チーム{team}が一番のようだね', 'Team {team} is ahead on total.'),
 'cin.rk.teamLast': ('合計だと、うちのチームが一番下か……', '合計だと、私たちのチームが一番下ですね……', '合計では、うちのチームが最下位か', '合計だと、うちが一番下なのね……', '合計では、うちのチームが一番下か……', 'Team {team} is last on total...'),
}

# 人ごとの言い回し（族 → 台詞）。差し込める値は BASE の同じ族の文にある物だけ（tests/npc_lines.test.ts）。
# 呼び方は人ごとの決まり（npc_lines の既存の書き方）に合わせる。レックスは全員呼び捨て（2026-12-18 本人）
P = {
'npc_02_kanzaki': {  # レオン：根拠・確率、ていねい
 'cin.rk.top': ['今は1位ですね。ただ、残りの問題数を考えると、まだ安全圏ではありません'],
 'cin.rk.heroTop': ['{nameS}が{n}点で1位……。偶然では説明のつかない差ですね', '1位は{nameS}ですか。{n}点。……計算を修正しないと'],
 'cin.rk.leader': ['{nameS}が{n}点。このままだと、追いつく確率はあまり高くありませんね', '{nameS}、{n}点ですか。……ペースを測り直します'],
 'cin.rk.high': ['{r}位。期待値どおり、といったところです', '{r}位ですか。悪くない数字です'],
 'cin.rk.mid': ['{r}位。平均からは、まだ抜け出せていませんね'],
 'cin.rk.low': ['{r}位……。この位置から上がるには、次で当てる必要があります', '{r}位ですか。数字は正直ですね'],
 'cin.rk.teamTop': ['合計ではチーム{team}が先頭です。分け方しだいで、個人の順位は動きますが'],
 'cin.rk.teamLast': ['チームの合計は最下位です。……原因を整理しておきましょう'],
},
'npc_03_kurose': {  # ココ：えへへ・明るい
 'cin.rk.top': ['えっ、私が1位！？　えへへ、カメラさん見てますか〜？'],
 'cin.rk.heroTop': ['{nameS}、1位じゃないですか！　{n}点ってすごいです！', 'わあ、{nameS}が{n}点で1位……！　ちょっと悔しいです'],
 'cin.rk.leader': ['{nameS}、もう{n}点なんですね……！　すごいなあ', '{nameS}が1位かあ。えへへ、負けてられません！'],
 'cin.rk.high': ['{r}位！　えへへ、ちょっと嬉しいです', '{r}位ですって！　この調子でいきますよ〜'],
 'cin.rk.mid': ['{r}位……うーん、まだまだこれからです！'],
 'cin.rk.low': ['{r}位……。で、でも笑顔は忘れません！', 'うう、{r}位です……。次こそ当てます！'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番ですよ！　えへへ'],
 'cin.rk.teamLast': ['うちのチーム、合計だと一番下みたいです……。次、がんばりましょ！'],
},
'npc_04_mido': {  # リチャード：仕切る・損得
 'cin.rk.top': ['1位だ。当然だが、ここからが本番だ'],
 'cin.rk.heroTop': ['{name}が{n}点で1位か。……放ってはおけんな', '1位は{name}か。{n}点。計算外だ'],
 'cin.rk.leader': ['{name}が{n}点。出過ぎた杭は、早めに打つものだ', '{name}が先頭か。……手を考える'],
 'cin.rk.high': ['{r}位。上は見えている', '{r}位か。まだ取れる点がある'],
 'cin.rk.mid': ['{r}位。中途半端な位置は、一番損をする'],
 'cin.rk.low': ['{r}位だと？　……次で取り返す', '{r}位。このままでは終わらん'],
 'cin.rk.teamTop': ['合計ではチーム{team}が先頭だ。崩すなよ'],
 'cin.rk.teamLast': ['チームの合計が最下位とはな。……立て直す'],
},
'npc_05_shiraishi': {  # クロエ：人間観察
 'cin.rk.top': ['1位、ですか。……こういう時、周りの目って変わるんですよね'],
 'cin.rk.heroTop': ['{nameS}が{n}点で1位。……今、何人が{nameS}を見たと思います？', '1位は{nameS}ですね。みんなの顔、ちょっと固くなりました'],
 'cin.rk.leader': ['{nameS}、{n}点。……本人、平気な顔してますね', '{nameS}が先頭ですか。周りの空気、少し変わりましたね'],
 'cin.rk.high': ['{r}位。目立ちすぎない、ちょうどいい位置です', '{r}位ですか。悪くないですね'],
 'cin.rk.mid': ['{r}位。……真ん中って、案外見られていないんですよ'],
 'cin.rk.low': ['{r}位……。下にいる人の焦りって、顔に出るんですよね。私もかな', '{r}位ですか。次は取りにいきます'],
 'cin.rk.teamTop': ['チーム{team}が合計で一番。……分け方で揉めないといいですね'],
 'cin.rk.teamLast': ['合計だと、うちのチームが一番下です。……空気、気をつけないと'],
},
'npc_06_kiryu': {  # マイク：ゲーム用語、俺
 'cin.rk.top': ['俺が1位！　トップ取ったら、あとは守りきるだけだな'],
 'cin.rk.heroTop': ['{name}が{n}点でトップかよ。キャリーしてんな', '1位{name}か……{n}点。ガチ勢じゃん'],
 'cin.rk.leader': ['{name}、もう{n}点？　スコア伸ばしすぎだろ', '{name}がトップか。追いかける側の方が燃えるけどな'],
 'cin.rk.high': ['{r}位。上位圏キープだな', '{r}位か。ここからまくる'],
 'cin.rk.mid': ['{r}位……中盤か。次で順位上げる'],
 'cin.rk.low': ['{r}位はやべえな……。次のお題で巻き返す', '{r}位か。こっからが逆転のターンだ'],
 'cin.rk.teamTop': ['チーム{team}、合計トップ！　いい流れだ'],
 'cin.rk.teamLast': ['合計だとうちのチームが最下位か……。次で取り返そうぜ'],
},
'npc_07_tachibana': {  # ダニー：自虐、俺
 'cin.rk.top': ['え、俺が1位？　……テレビだったらここ、テロップ出てるとこだぜ'],
 'cin.rk.heroTop': ['{name}が{n}点で1位かよ！　主役は持ってくねえ', '1位、{name}か。……俺の出番、どこいった？'],
 'cin.rk.leader': ['{name}、もう{n}点？　売れっ子は違うねえ', '{name}が1位か。俺も一回くらい、てっぺん見てみてえな'],
 'cin.rk.high': ['{r}位！　一発屋にしちゃ上出来だろ', '{r}位だって。……再ブレイク来たか？'],
 'cin.rk.mid': ['{r}位。……真ん中って、いちばん印象に残らねえんだよな'],
 'cin.rk.low': ['{r}位かあ……。ま、下から這い上がるのは慣れてるけどな', '{r}位……。笑いにもなんねえよ'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番じゃん！　俺、何もしてねえけど'],
 'cin.rk.teamLast': ['うちのチーム、合計最下位か……。俺のせいじゃねえよな？'],
},
'npc_08_dojima': {  # ヴィクター：元刑事、短く
 'cin.rk.top': ['1位か。……こういう時こそ、足をすくわれる'],
 'cin.rk.heroTop': ['{name}が{n}点で1位か。……目を離さない方がいいな', '1位は{name}。{n}点。筋のいい奴だ'],
 'cin.rk.leader': ['{name}が{n}点か。……動きを見ておく', '{name}が先頭か。追う側に回ったな'],
 'cin.rk.high': ['{r}位。まずまずだ', '{r}位か。上は見えている'],
 'cin.rk.mid': ['{r}位。……ここからだ'],
 'cin.rk.low': ['{r}位か。焦った捜査は外れる。落ち着いていく', '{r}位。……次で取り返す'],
 'cin.rk.teamTop': ['合計ではチーム{team}が上か。気を緩めるな'],
 'cin.rk.teamLast': ['チームの合計が最下位か。……立て直しだ'],
},
'npc_09_asahina': {  # エミリー：明るい大学生
 'cin.rk.top': ['うそ、私1位！？　えー、どうしよう、緊張してきた……'],
 'cin.rk.heroTop': ['{name}、1位だ！　{n}点ってすごくない？', '{name}が{n}点で1位かあ……。いいなあ'],
 'cin.rk.leader': ['{name}、もう{n}点なんだ……！　すごいなあ', '{name}が1位かあ。私も追いつきたい！'],
 'cin.rk.high': ['{r}位！　やった、上の方だ', '{r}位だって！　ちょっと嬉しい'],
 'cin.rk.mid': ['{r}位……。うーん、もうちょっと上がりたいな'],
 'cin.rk.low': ['{r}位……。うう、次はがんばる！', '{r}位かあ……。まだ、諦めないよ'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番だって！　やったね'],
 'cin.rk.teamLast': ['うちのチーム、合計だと一番下かあ……。次、がんばろ！'],
},
'npc_10_kujo': {  # フェリックス：ツキ、俺
 'cin.rk.top': ['1位か。……ツキが来てる時は、張り続けるもんだ'],
 'cin.rk.heroTop': ['{name}が{n}点で1位か。今、いちばんツイてるのはあいつだな', '1位は{name}。……乗るなら今だな'],
 'cin.rk.leader': ['{name}が{n}点か。勝ち逃げは許さねえよ', '{name}が先頭か。ツキは、いつまでも続かない'],
 'cin.rk.high': ['{r}位。悪くない目だ', '{r}位か。まだ張れる'],
 'cin.rk.mid': ['{r}位。……どっちに転ぶか、次で決まる'],
 'cin.rk.low': ['{r}位か。負けてる時に守っても仕方ねえ', '{r}位……。ここから大きく張る'],
 'cin.rk.teamTop': ['合計ではチーム{team}がトップか。流れはこっちだ'],
 'cin.rk.teamLast': ['チームの合計が最下位か。……流れを変えるしかねえな'],
},
'npc_11_kisaragi': {  # ロザリー：余裕・少し突き放す
 'cin.rk.top': ['1位ね。……ふふ、スポットライトは慣れてるの'],
 'cin.rk.heroTop': ['{name}が{n}点で1位？　……ふうん、やるじゃない', '1位は{name}ね。{n}点。少しは見直したわ'],
 'cin.rk.leader': ['{name}が{n}点ね。目立ちたがりは嫌いじゃないわ', '{name}が先頭？　……今だけよ'],
 'cin.rk.high': ['{r}位。主役にはもう少しね', '{r}位ね。悪くないわ'],
 'cin.rk.mid': ['{r}位？　真ん中なんて、私らしくないわね'],
 'cin.rk.low': ['{r}位なんて、冗談でしょ', '{r}位……。この順位、すぐ忘れてもらうわ'],
 'cin.rk.teamTop': ['合計ではチーム{team}が一番ね。当然よ'],
 'cin.rk.teamLast': ['合計だとうちが一番下？　……笑えないわね'],
},
'npc_12_kuze': {  # アルバート：元大学教授、年配
 'cin.rk.top': ['私が1位か。……年寄りにも、まだ出番はあるようだね'],
 'cin.rk.heroTop': ['{nameS}が{n}点で1位か。若い人の伸びは早いね', '1位は{nameS}か。{n}点。見事なものだ'],
 'cin.rk.leader': ['{nameS}がもう{n}点か。……よく考えている', '{nameS}が先頭か。学ぶところがありそうだ'],
 'cin.rk.high': ['{r}位か。まあ、上出来だね', '{r}位。悪くはない'],
 'cin.rk.mid': ['{r}位か。……ちょうど真ん中だね'],
 'cin.rk.low': ['{r}位か……。急がば回れ、と言いたいところだが', '{r}位。少し、考え方を変えてみようか'],
 'cin.rk.teamTop': ['合計では、チーム{team}が一番のようだね'],
 'cin.rk.teamLast': ['チームの合計は最下位か。……次は落ち着いていこう'],
},
'npc_15_helena': {  # ヘレナ：根拠・冷静
 'cin.rk.top': ['1位。……でも、差はまだ大きくないわ'],
 'cin.rk.heroTop': ['{name}が{n}点で1位。……運だけじゃないわね', '1位は{name}か。{n}点。根拠のある勝ち方ね'],
 'cin.rk.leader': ['{name}が{n}点。この差、次で詰めないと', '{name}が先頭ね。……理由を見ておくわ'],
 'cin.rk.high': ['{r}位。上を狙える位置ね', '{r}位。悪くない'],
 'cin.rk.mid': ['{r}位。……中途半端ね。次で動く'],
 'cin.rk.low': ['{r}位。雑にやらない。それで取り返す', '{r}位か。原因ははっきりしてるわ'],
 'cin.rk.teamTop': ['合計ではチーム{team}が一番。ここで崩れないこと'],
 'cin.rk.teamLast': ['チームの合計は最下位。……やり方を見直すわ'],
},
'npc_16_yulia': {  # ユリア：短く・言い切る
 'cin.rk.top': ['1位。このまま'],
 'cin.rk.heroTop': ['{name}、1位。{n}点。……すごい', '{name}が1位。追いかける'],
 'cin.rk.leader': ['{name}、{n}点。速い', '{name}が先頭。抜く'],
 'cin.rk.high': ['{r}位。悪くない', '{r}位。まだ上がる'],
 'cin.rk.mid': ['{r}位。真ん中'],
 'cin.rk.low': ['{r}位。……次で取る', '{r}位。このままは嫌'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番'],
 'cin.rk.teamLast': ['うちのチーム、一番下。……次'],
},
'npc_17_allen': {  # アレン：俺、気さく
 'cin.rk.top': ['俺が1位か。……こういう時ほど、足元すくわれるんだよな'],
 'cin.rk.heroTop': ['{name}、1位じゃん。{n}点ってやるなあ', '{name}が{n}点でトップか。負けてらんねえ'],
 'cin.rk.leader': ['{name}、もう{n}点か。ペース速えな', '{name}が1位か。……追いつくぞ'],
 'cin.rk.high': ['{r}位か。悪くねえ', '{r}位。このまま上にいたいな'],
 'cin.rk.mid': ['{r}位……真ん中か。次で上げる'],
 'cin.rk.low': ['{r}位かよ……。次は絶対取る', '{r}位。まだ逆転の目はある'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番だ。いい感じだな'],
 'cin.rk.teamLast': ['うちのチーム、合計で一番下か……。次、取り返そうぜ'],
},
'npc_18_lance': {  # ランス：〜じゃん、俺
 'cin.rk.top': ['え、俺1位じゃん。余裕っしょ'],
 'cin.rk.heroTop': ['{name}、1位じゃん。{n}点とか、やるね〜', '1位{name}かー。ちょっと燃えるじゃん'],
 'cin.rk.leader': ['{name}、もう{n}点？　飛ばしすぎじゃね？', '{name}がトップかー。ま、最後に勝てばいいっしょ'],
 'cin.rk.high': ['{r}位。まあまあじゃん', '{r}位かー。悪くないね'],
 'cin.rk.mid': ['{r}位……微妙じゃん'],
 'cin.rk.low': ['{r}位って、俺ヤバくね？', '{r}位かー……次でまくるわ'],
 'cin.rk.teamTop': ['チーム{team}、合計トップじゃん。さすが'],
 'cin.rk.teamLast': ['うちのチーム、合計ビリじゃん……。まあ、次次'],
},
'npc_19_celine': {  # セリーヌ：あたし
 'cin.rk.top': ['あたしが1位〜。ふふ、もっと褒めていいよ？'],
 'cin.rk.heroTop': ['{name}が{n}点で1位？　……ずるい、あたしもそこ行きたい', '1位、{name}なんだ。ふーん、やるじゃん'],
 'cin.rk.leader': ['{name}、もう{n}点？　ちょっと目立ちすぎじゃない？', '{name}が1位かあ。……引きずり下ろしちゃおっかな'],
 'cin.rk.high': ['{r}位。まあ、あたしならこのくらいだよね', '{r}位〜。悪くないかも'],
 'cin.rk.mid': ['{r}位……。真ん中って、なんか地味'],
 'cin.rk.low': ['{r}位とか、やだ……', '{r}位……。次は誰かに助けてもらお'],
 'cin.rk.teamTop': ['チーム{team}、合計一番じゃん。あたしのおかげ？'],
 'cin.rk.teamLast': ['うちのチーム、合計一番下なの？　……やだぁ'],
},
'npc_20_marlene': {  # マレーネ：〜なのよ、世話焼き
 'cin.rk.top': ['あらやだ、私が1位なのよ。主婦の底力ね'],
 'cin.rk.heroTop': ['{name}が{n}点で1位なのね。がんばってるじゃない', 'あら、1位は{name}よ。{n}点。大したものだわ'],
 'cin.rk.leader': ['{name}、もう{n}点なのね。若い子は速いわ', '{name}が1位ね。……ちょっと、負けてられないわよ'],
 'cin.rk.high': ['{r}位よ。まあまあじゃない？', '{r}位ね。このまま上にいたいわ'],
 'cin.rk.mid': ['{r}位……真ん中ね。次でもうひと押しよ'],
 'cin.rk.low': ['{r}位なのよ……。次は取り返さないと', 'あらら、{r}位。ここから巻き返すわよ'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番よ。みんなよくやったわ'],
 'cin.rk.teamLast': ['うちのチーム、合計で一番下なのね……。次、みんなでがんばりましょ'],
},
'npc_24_watt': {  # ワット：ていねい・へへ・気弱
 'cin.rk.top': ['ぼ、僕が1位ですか……？　へへ、何かの間違いじゃ……'],
 'cin.rk.heroTop': ['{nameS}が{n}点で1位……。さすがです、へへ', '1位、{nameS}ですね。{n}点……。僕も見習わないと'],
 'cin.rk.leader': ['{nameS}、もう{n}点ですか……。速いなあ', '{nameS}が1位……。こういう時、だいたい周りから狙われるんですよね'],
 'cin.rk.high': ['{r}位……。こんなに上にいるの、初めてかもしれません', '{r}位です。……へへ、ちょっと嬉しいです'],
 'cin.rk.mid': ['{r}位……。可もなく不可もなく、ですね'],
 'cin.rk.low': ['{r}位……。いえ、まだです。一個ずつ取り返します', '{r}位ですか……。うう、次はがんばります'],
 'cin.rk.teamTop': ['チーム{team}、合計だと一番です……！　へへ'],
 'cin.rk.teamLast': ['合計だと、うちのチームが一番下ですね……。次、取り返しましょう'],
},
'npc_25_rex': {  # レックス：荒い、全員呼び捨て
 'cin.rk.top': ['1位か。……気ぃ抜くなよ、俺'],
 'cin.rk.heroTop': ['{name}が{n}点で1位かよ。……チッ、やるじゃねえか', '1位は{name}か。{n}点。……覚えとく'],
 'cin.rk.leader': ['{name}が{n}点か。調子乗ってんな', '{name}が先頭か。……引きずり下ろす'],
 'cin.rk.high': ['{r}位。悪くねえ', '{r}位か。まだ上がる'],
 'cin.rk.mid': ['{r}位。……半端だな'],
 'cin.rk.low': ['{r}位だと？　……ふざけんな', '{r}位か。黙って取り返す'],
 'cin.rk.teamTop': ['合計じゃチーム{team}が一番か。崩すんじゃねえぞ'],
 'cin.rk.teamLast': ['チームの合計、最下位かよ。……次だ'],
},
'npc_26_monica': {  # モニカ：アイドル風・あざとい
 'cin.rk.top': ['モニカが1位〜！　ね、今の顔、撮れてた？'],
 'cin.rk.heroTop': ['{nameS}、1位だね！　{n}点ってすごーい', '{nameS}が{n}点で1位かあ……。いいなあ、ずるいなあ'],
 'cin.rk.leader': ['{nameS}、もう{n}点なんだ……。速すぎない？', '{nameS}が1位かあ。……モニカも負けないもん'],
 'cin.rk.high': ['{r}位！　えへへ、上の方だよ', '{r}位だって。……もうちょっと上、行きたいな'],
 'cin.rk.mid': ['{r}位……。真ん中って、映りにくいんだよね'],
 'cin.rk.low': ['{r}位……。やだ、こんなの見られたくない', '{r}位かあ……。でも、まだいけるよ。ね？'],
 'cin.rk.teamTop': ['チーム{team}、合計で一番！　みんなのおかげだね'],
 'cin.rk.teamLast': ['うちのチーム、合計で一番下……。次、みんなでがんばろ？'],
},
}


def set_keys(path, kv):
    src = open(path, encoding='utf-8').read()
    json.loads(src)
    for k, v in kv.items():
        val = json.dumps(v, ensure_ascii=False)
        pat = re.compile(r'("' + re.escape(k) + r'":\s*)"(?:[^"\\]|\\.)*"')
        if pat.search(src):
            src = pat.sub(lambda m: m.group(1) + val, src, count=1)
        else:
            i = src.rstrip().rfind('}')
            src = src[:i].rstrip() + ',\n  ' + json.dumps(k, ensure_ascii=False) + ': ' + val + '\n' + src[i:]
    d = json.loads(src)
    for k, v in kv.items():
        assert d[k] == v, k
    open(path, 'w', encoding='utf-8').write(src)


ja, en = {}, {}
for k, row in BASE.items():
    ja[k] = row[0]
    for r, s in zip(REG, row[1:5]):
        ja[f'{k}@{r}'] = s
    en[k] = row[5]
set_keys(os.path.join(ROOT, 'src/locales/ja/ui.json'), ja)
set_keys(os.path.join(ROOT, 'src/locales/en/ui.json'), en)

p = os.path.join(ROOT, 'src/locales/ja/npc_lines.json')
# 元のファイルの書き方（族ごとに 1 行の配列もある）を崩さないよう、文字のまま差し込む
src = open(p, encoding='utf-8').read()
for npc, fams in P.items():
    st = src.index('\n "' + npc + '": {')
    end = src.index('\n }', st)
    body = src[st:end]
    for f, lines in fams.items():
        line = '  ' + json.dumps(f, ensure_ascii=False) + ': ' + json.dumps(lines, ensure_ascii=False)
        pat = re.compile(r'\n  ' + re.escape(json.dumps(f, ensure_ascii=False)) + r': \[[^\]]*\]')
        if pat.search(body):
            body = pat.sub(lambda m: '\n' + line, body, count=1)
        else:
            body = body.rstrip() + ',\n' + line
    src = src[:st] + body + src[end:]
d = json.loads(src)
for npc, fams in P.items():
    for f, lines in fams.items():
        assert d[npc][f] == lines, (npc, f)
open(p, 'w', encoding='utf-8').write(src)
print('ok', len(ja), len(en), sum(len(v) for f in P.values() for v in f.values()))
