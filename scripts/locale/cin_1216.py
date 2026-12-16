"""インサイト 2026-12-16 本人の決定（個別チャットをやめる）の台詞。
- cin.mm.*：最初の案が出るまでの相談のつぶやき（「お題だけだと範囲が広いよね」「ん〜〇〇かなあ」）。core/cin_murmur.ts が使う
- cin.give.*：別チームの人を呼び出して教える（答え・自分の案・1 文字・ヒント）。ui/games/cinhall.ts の giveFlow
- cin.thx.*：休憩の「さっきはありがとう」「答え合ってた」（嘘なら文句）。core/cin_help.ts の種類ごと
- cin.call.tipSure / tipThink：組んでいない人が教えに来た時の一言（組んだ相手は今までどおり cin.call.tip）
リポジトリの根で `python3 scripts/locale/cin_1216.py`。何度流しても同じ結果（ui.json の日英と npc_lines.json の該当の族だけ書く）。
差し込む値：topic＝お題、hq＝ヒント（「」付き）、n＝文字数、x・a・b＝言葉、m＝その言葉の文字数、tag＝連想の言葉（「」付き）、
text＝言葉、lane＝答えの色、name＝人、ch＝文字、you＝主人公の呼び方（tn が入れる）。
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REG = ['polite', 'stern', 'lady', 'elder']

# 口調で変わる台詞：鍵 → (ふつう, ていねい, かため, お嬢さま, 年配, 英語)
BASE = {
 # ---- 最初の案が出るまでのつぶやき ----
 'cin.mm.scope.0': ('「{topic}」ってお題だけだと、範囲広いよね', '「{topic}」というお題だけだと、範囲が広いですよね', '「{topic}」だけでは範囲が広すぎる', '「{topic}」ってお題だけじゃ、範囲が広すぎるわね', '「{topic}」だけでは、ずいぶん範囲が広いね', '"{topic}" alone covers a lot of ground.'),
 'cin.mm.scope.1': ('「{topic}」って、思いつくもの多すぎない？', '「{topic}」って、思いつくものが多すぎませんか？', '「{topic}」は候補が多すぎるな', '「{topic}」なんて、いくらでもあるじゃない', '「{topic}」と言われても、いくらでもあるからね', 'So many things count as "{topic}".'),
 'cin.mm.scope.2': ('{n}文字の「{topic}」かあ……まだ全然絞れないね', '{n}文字の「{topic}」ですか……まだ全然絞れませんね', '{n}文字の「{topic}」。まだ絞れん', '{n}文字の「{topic}」ね……まだ全然だわ', '{n}文字の「{topic}」か……まだ見当がつかんね', 'A {n}-letter "{topic}"... nowhere near narrowing it down.'),
 'cin.mm.scopeRe.0': ('でも{hq}って出てるし、そこからだよね', 'でも{hq}と出ていますし、そこからですね', '{hq}がある。そこから詰める', 'でも{hq}があるでしょ。そこからよ', 'まあ{hq}があるからね。そこからだ', 'But we have {hq}. Start there.'),
 'cin.mm.scopeRe.1': ('{n}文字ってのは、けっこう効いてくると思う', '{n}文字というのは、けっこう効いてくると思います', '{n}文字という縛りは大きい', '{n}文字っていうのが、案外効くのよ', '{n}文字というのが、案外効いてくるものだよ', 'The {n} letters will help more than you think.'),
 'cin.mm.newHint': ('{hq}が来たか……ん〜', '{hq}が来ましたね……うーん', '{hq}か。……ふむ', '{hq}ね……うーん', '{hq}か……ふうむ', '{hq}, huh... hmm.'),
 'cin.mm.hmm.0': ('ん〜、{x}かなあ……いや、まだ分かんない', 'うーん、{x}でしょうか……いえ、まだ分かりません', '……{x}か？　いや、まだだ', 'ん〜、{x}かしら……まだ分からないわね', 'うーん、{x}かねえ……いや、まだ分からん', 'Hmm, {x}...? No, can\'t tell yet.'),
 'cin.mm.hmm.1': ('{x}……とか、ちょっと浮かんだけど', '{x}……とか、ちょっと浮かびましたけど', '{x}が頭をよぎった。それだけだ', '{x}……なんて、ちょっと浮かんだけど', '{x}……なんてのが、ちらっと浮かんだがね', '{x} crossed my mind, that\'s all.'),
 'cin.mm.hmm.2': ('なんとなく{x}っぽい気がするんだよなあ', 'なんとなく{x}っぽい気がするんですよね', '根拠は無いが、{x}の気配がする', 'なんとなく{x}っぽい気がするのよね', 'なんとなく{x}のような気がするんだがね', 'Something about it feels like {x}.'),
 'cin.mm.hmm.3': ('{x}って線は……まあ、まだ様子見かな', '{x}という線は……まあ、まだ様子見ですね', '{x}の線は……まだ保留だ', '{x}って線は……まだ様子見ね', '{x}という線は……まだ様子見だね', 'There\'s {x}... but let\'s wait and see.'),
 'cin.mm.hmmNo': ('{x}……いや、{hq}っぽくはないか', '{x}……いえ、{hq}らしくはないですね', '{x}。……いや、{hq}ではないな', '{x}……違うわね、{hq}っぽくないもの', '{x}……いや、{hq}らしくはないかね', '{x}... no, that\'s not really {hq}.'),
 'cin.mm.len': ('{x}だと{m}文字なんだよなあ。{n}文字かあ', '{x}だと{m}文字なんですよね。{n}文字ですか', '{x}は{m}文字。{n}文字ではない', '{x}だと{m}文字なのよね。{n}文字かあ', '{x}だと{m}文字なんだね。{n}文字か', '{x} has {m} letters. We need {n}.'),
 'cin.mm.two.0': ('{a}か{b}か……そのへんな気がする', '{a}か{b}か……そのあたりな気がします', '{a}か{b}。そのあたりだ', '{a}か{b}か……そのへんな気がするわ', '{a}か{b}か……そのあたりな気がするね', '{a} or {b}... somewhere around there.'),
 'cin.mm.two.1': ('{a}と{b}だと、どっちが近いんだろう', '{a}と{b}だと、どちらが近いんでしょう', '{a}と{b}、どちらが近いか', '{a}と{b}なら、どっちが近いかしら', '{a}と{b}なら、どちらが近いかね', 'Between {a} and {b}, which is closer?'),
 'cin.mm.ask': ('ねえ、{x}ってどう思う？', '{x}って、どう思います？', '{x}はどうだ', 'ねえ、{x}ってどう思う？', '{x}というのは、どう思うかね', 'What do you think of {x}?'),
 'cin.mm.askYes': ('{x}かあ。なくはないね', '{x}ですか。なくはないですね', '{x}か。あり得る', '{x}？悪くないわね', '{x}か。なくはないね', '{x}? Not impossible.'),
 'cin.mm.askNo': ('{x}は、{hq}とはちょっと違わない？', '{x}は、{hq}とは少し違いませんか？', '{x}は{hq}に合わん', '{x}？{hq}とはちょっと違うんじゃない？', '{x}は、{hq}とは少し違うんじゃないかね', '{x} doesn\'t really fit {hq}, does it?'),
 'cin.mm.feel.0': ('なんとなくだけど、{tag}ってところもありそう', 'なんとなくですけど、{tag}というところもありそうです', '勘だが、{tag}という線もある', 'なんとなく、{tag}ってところもありそうね', 'なんとなくだが、{tag}というところもありそうだね', 'Just a hunch, but maybe it\'s also {tag}.'),
 'cin.mm.feel.1': ('{hq}で、しかも{tag}……みたいな物かなあ', '{hq}で、しかも{tag}……みたいな物でしょうか', '{hq}で、{tag}。そういう物かもしれん', '{hq}で、しかも{tag}……みたいな物かしら', '{hq}で、しかも{tag}……そんな物かね', '{hq}, and maybe {tag} too... something like that?'),
 'cin.mm.mask': ('{n}文字ってのが、地味に絞りにくいんだよね', '{n}文字というのが、地味に絞りにくいんですよね', '{n}文字。地味に絞りにくい', '{n}文字っていうのが、地味に難しいのよね', '{n}文字というのが、案外難しいね', '{n} letters is trickier than it looks.'),
 'cin.mm.you': ('{you}は何か浮かんだ？', '{you}は、何か浮かびました？', '{you}はどう見る', '{you}は何か浮かんだ？', '{you}は何か浮かんだかね？', 'Anything come to mind?'),
 'cin.mm.soon': ('そろそろ誰か、案を出してみない？', 'そろそろどなたか、案を出してみませんか？', 'そろそろ案を出せ。時間がもったいない', 'そろそろ誰か、案を出してくれない？', 'そろそろ誰か、案を出してみようか', 'Someone should float an idea soon.'),
 'cin.mm.soonRe': ('もうちょっとだけ考えさせて', 'もう少しだけ考えさせてください', 'もう少し待て', 'もうちょっとだけ待って', 'もう少しだけ考えさせておくれ', 'Give me a little longer.'),
 'cin.mm.near': ('……{x}って線、なくはない気がしてきた', '……{x}という線、なくはない気がしてきました', '……{x}の線が濃くなってきた', '……{x}って線、なくはない気がしてきたわ', '……{x}という線が、なくはない気がしてきたよ', '...I\'m starting to think {x} might be it.'),
 # ---- 試合の後の話題（core/cin_social.ts）：答えを教えた・教わった ----
 'cin.rm.heroHelped': ('「インサイトで答えを教えてくれたの、助かった。{name}のおかげだよ」', '「インサイトで答えを教えてくださって、助かりました。{name}さんのおかげです」', '「インサイトの答え、助かった。{name}のおかげだ」', '「インサイトで答えを教えてくれたの、助かったわ。{name}のおかげよ」', '「インサイトで答えを教えてくれて、助かったよ。{name}さんのおかげだ」', '"Thanks for the answer in Insight, {name}. That saved us."'),
 'cin.rm.theyHelped': ('「インサイトで教えた答え、役に立った？　{name}、危なそうだったから」', '「インサイトでお伝えした答え、役に立ちました？　{name}さん、危なそうでしたから」', '「インサイトで教えた答え、役に立ったか。{name}が危なそうに見えたんでな」', '「インサイトで教えた答え、役に立った？　{name}、危なそうだったもの」', '「インサイトで教えた答えは、役に立ったかね？　{name}さん、危なそうに見えたからね」', '"Did the answer I gave you in Insight help? You looked like you needed it, {name}."'),
 # ---- 呼び出して教えた時の相手の返事 ----
 'cin.give.re.letter': ('1文字か……助かる。覚えとく', '1文字ですか……助かります。覚えておきますね', '1文字か。助かる。借りにしておく', '1文字ね……助かるわ。覚えておく', '1文字か……ありがたい。覚えておくよ', 'One letter... that helps. I won\'t forget.'),
 'cin.give.re.sure': ('「{text}」……本当に？　ありがとう、持って帰って言ってみる', '「{text}」……本当ですか？　ありがとうございます、チームで言ってみます', '「{text}」か。……信じる。持ち帰る', '「{text}」……本当に？　ありがとう、みんなに言ってみるわ', '「{text}」……本当かい？　ありがとう、皆に話してみるよ', '"{text}"... really? Thanks. I\'ll take it back to my team.'),
 'cin.give.re.think': ('「{text}」か。なるほど……チームで話してみる', '「{text}」ですか。なるほど……チームで話してみます', '「{text}」か。参考にする', '「{text}」ね。なるほど……話してみるわ', '「{text}」か。なるほど、話してみよう', '"{text}"... I see. I\'ll bring it up with my team.'),
 # ---- 組んでいない人が教えに来た ----
 'cin.call.tipSure': ('うちのチーム、当てたんだ。答えは「{text}」', 'うちのチーム、当てたんです。答えは「{text}」ですよ', 'うちが当てた。答えは「{text}」だ', 'うちのチーム、当てたの。答えは「{text}」よ', 'うちのチームが当ててね。答えは「{text}」だよ', 'My team got it. The answer is "{text}".'),
 'cin.call.tipThink': ('確かじゃないけど、答えは「{text}」だと思う。使って', '確かではないんですが、答えは「{text}」だと思います。使ってください', '確かではないが、「{text}」だと見ている。使え', '確かじゃないけど、「{text}」だと思うわ。使って', '確かではないが、「{text}」だと思うよ。使っておくれ', 'Not certain, but I think it\'s "{text}". Use it.'),
 # ---- 休憩のお礼（嘘は文句） ----
 'cin.thx.answer': ('さっきはありがとう。教えてくれた「{text}」、合ってた。おかげで点が取れたよ', 'さっきはありがとうございました。教えてくださった「{text}」、合ってました。おかげで点が取れました', 'さっきの「{text}」、合っていた。礼を言う', 'さっきはありがとう。教えてくれた「{text}」、合ってたわ。おかげで点が取れたの', 'さっきはありがとう。教えてくれた「{text}」、合っていたよ。助かった', 'Thanks for earlier. "{text}" was right. We scored because of you.'),
 'cin.thx.thinkHit': ('ねえ、{you}の言ってた「{text}」、合ってた！　ありがとう', '{you}の言っていた「{text}」、合ってました！　ありがとうございます', '{you}の「{text}」、合っていた。助かった', '{you}の言ってた「{text}」、合ってたわ。ありがとう', '{you}の言っていた「{text}」、合っていたよ。ありがとう', 'Your guess, "{text}", was right! Thank you.'),
 'cin.thx.letter': ('さっきの{lane}の1文字、ありがとう。あれで絞れた', 'さっきの{lane}の1文字、ありがとうございました。あれで絞れました', 'さっきの{lane}の1文字、助かった', 'さっきの{lane}の1文字、ありがとう。あれで絞れたわ', 'さっきの{lane}の1文字、ありがとう。あれで絞れたよ', 'Thanks for that letter on {lane}. It narrowed things down.'),
 'cin.thx.hint': ('さっきのヒント、ありがとう。助かった', 'さっきのヒント、ありがとうございました。助かりました', 'さっきのヒント、助かった', 'さっきのヒント、ありがとう。助かったわ', 'さっきのヒント、ありがとう。助かったよ', 'Thanks for the hint earlier. It helped.'),
 'cin.thx.thinkMiss': ('「{text}」、外れちゃったけど……わざわざ教えに来てくれて、ありがとう', '「{text}」、外れてしまいましたけど……わざわざ教えに来てくださって、ありがとうございます', '「{text}」は外れた。だが、来てくれたことには礼を言う', '「{text}」は外れちゃったけど……わざわざ来てくれて、ありがとう', '「{text}」は外れたが……わざわざ来てくれて、ありがとう', '"{text}" was wrong, but... thanks for coming to tell me.'),
 'cin.thx.lie': ('さっきの「{text}」、違ったよね。……覚えておくから', 'さっきの「{text}」、違いましたよね。……覚えておきます', 'さっきの「{text}」、違っていたな。……覚えておく', 'さっきの「{text}」、違ってたわよね。……覚えておくわ', 'さっきの「{text}」は違っていたね。……覚えておくよ', '"{text}" was wrong, wasn\'t it. ...I\'ll remember that.'),
}

# 口調で変わらない画面の文：鍵 → (日本語, 英語)
UI = {
 'cin.rp.heroHelped.mutual': ('お互い様だよ', 'We help each other'),
 'cin.rp.heroHelped.mutual.re': ('「そう言ってくれると気が楽だよ。次は、こっちが返す番だね」', '"That\'s a relief to hear. Next time it\'s my turn."'),
 'cin.rp.heroHelped.owe': ('貸しだからね', 'You owe me one'),
 'cin.rp.heroHelped.owe.re': ('「分かってる。ちゃんと返すよ」', '"I know. I\'ll pay you back."'),
 'cin.rp.theyHelped.thanks': ('おかげで助かった', 'You saved me'),
 'cin.rp.theyHelped.thanks.re': ('「よかった。次に困った時は、そっちが助けてね」', '"Good. Next time I\'m in trouble, help me out."'),
 'cin.rp.theyHelped.next': ('次は必ず返す', 'I\'ll return the favor'),
 'cin.rp.theyHelped.next.re': ('「期待してるよ」', '"I\'ll hold you to that."'),
 'cin.give.cmd': ('教える', 'Tell them'),
 'cin.give.hint': ('答え・1文字・ヒントを渡す', 'Give an answer, a letter or a hint'),
 'cin.give.title': ('{name}に教える', 'Tell {name}'),
 'cin.give.laneNote': ('どの答えの話をする？　相手のチームがもう当てた答えには渡せない', 'Which answer? You can\'t help with one their team already got.'),
 'cin.give.laneLabel': ('{lane}の答え', 'The {lane} answer'),
 'cin.give.lane.theirs': ('相手のチームはもう当てた', 'They already got it'),
 'cin.give.lane.none': ('渡せる物がない（同じ物は一度だけ）', 'Nothing left to give'),
 'cin.give.lane.sure': ('うちが当てた答えを教えられる', 'You can tell them your team\'s correct answer'),
 'cin.give.lane.think': ('自分の案を伝えられる', 'You can share your own guess'),
 'cin.give.lane.letter': ('1文字を教えられる', 'You can give them a letter'),
 'cin.give.lane.other': ('ヒントや言葉を教えられる', 'You can tell them a hint or a word'),
 'cin.give.title2': ('{name}に、{lane}の答えの何を教える？', 'What will you tell {name} about the {lane} answer?'),
 'cin.give.note': ('答え合わせで本当かどうかが分かる。合っていれば相手の信用が大きく上がり、嘘なら下がる', 'The reveal shows whether it was true. Right answers earn a lot of trust; lies cost it.'),
 'cin.give.opt.sure': ('答えは「{text}」だ（うちのチームが当てた）', 'The answer is "{text}" (my team got it)'),
 'cin.give.opt.think': ('答えは「{text}」だと思う', 'I think it\'s "{text}"'),
 'cin.give.opt.type': ('言葉を決めて伝える', 'Choose a word to tell them'),
 'cin.give.opt.letter': ('1文字だけ教える', 'Give them one letter'),
 'cin.give.opt.hint': ('ヒントは「{text}」（本物）', 'The hint is "{text}" (real)'),
 'cin.give.opt.fake': ('ヒントは「{text}」（嘘）', 'The hint is "{text}" (fake)'),
 'cin.give.optHint.type': ('嘘も言える。違えば答え合わせで分かる', 'You can lie. The reveal will show it.'),
 'cin.give.optHint.fake': ('答え合わせで嘘だと分かり、信用が下がる', 'The reveal will expose it and cost trust.'),
 'cin.give.optHint.think': ('外れても、誠意は伝わる', 'Even if it\'s wrong, they\'ll see you meant well.'),
 'cin.give.typeTitle': ('{lane}の答えとして伝える言葉', 'What to tell them for the {lane} answer'),
 'cin.give.letterDone': ('{name}に{n}文字目の「{ch}」を教えた', 'Told {name} letter {n}: "{ch}"'),
}

# 人ごとの言い回し（族 → 台詞）。差し込める値は BASE の同じ族の文にある物だけ（tests/npc_lines.test.ts）。
# 一人称：俺はマイク・ダニー・フェリックス・アレン・ランスだけ。セリーヌは「あたし」
P = {
'npc_02_kanzaki': {  # レオン：根拠・確率、ていねい
 'cin.mm.scope': ['「{topic}」だけでは母数が大きすぎますね。条件がもう一つ欲しい', '{n}文字の「{topic}」……候補はまだ数十はあります'],
 'cin.mm.hmm': ['確率で言えば{x}が少し高い……くらいですね、今は', '{x}は条件を満たしますが、決め手がありません', '{x}……いや、まだ根拠が足りません'],
 'cin.mm.near': ['……{x}。条件を並べるほど、こちらに寄ってきます'],
 'cin.thx.answer': ['さっきの「{text}」、正解でした。根拠のある情報に感謝します'],
 'cin.thx.lie': ['さっきの「{text}」、違いましたね。あなたの情報の信頼度は、下方修正です'],
},
'npc_03_kurose': {  # ココ：えへへ・顔色
 'cin.mm.scope': ['「{topic}」って、いっぱいありすぎますよね……えへへ', '{n}文字の「{topic}」かあ……うーん'],
 'cin.mm.hmm': ['{x}、とか……？　えへへ、なんとなくです', 'うーん、{x}っぽい気がしちゃいます', '{x}……あ、いや、まだ自信ないです'],
 'cin.mm.near': ['……{x}、ありな気がしてきました。えへへ'],
 'cin.thx.answer': ['さっきの「{text}」、合ってました！　えへへ、ほんとにありがとうございます'],
 'cin.thx.lie': ['さっきの「{text}」……違いましたよね。……ちょっと、傷つきました'],
},
'npc_04_mido': {  # リチャード：仕切る・損得
 'cin.mm.scope': ['「{topic}」だけで考えても無駄だ。ヒントから詰めろ', '{n}文字の「{topic}」。候補が多すぎる'],
 'cin.mm.hmm': ['{x}あたりが筋だろう。まだ決めんが', '{x}か……いや、急ぐまい', '私なら{x}から当たる。まだ口には出さんがね'],
 'cin.mm.near': ['……{x}だな。だんだん固まってきた'],
 'cin.thx.answer': ['さっきの「{text}」、正しかった。この借りは、損はさせない形で返す'],
 'cin.thx.lie': ['さっきの「{text}」、違っていたな。……高くつくぞ'],
},
'npc_05_shiraishi': {  # クロエ：人間観察
 'cin.mm.scope': ['「{topic}」って、みなさん思い浮かべるもの、それぞれ違いそうですね', '{n}文字の「{topic}」……みなさん、まだ迷ってる顔ですね'],
 'cin.mm.hmm': ['{x}かな……なんて言ったら、誰か顔に出ます？', '{x}……私はそっちな気がします', '{x}って言いかけた人、いましたよね'],
 'cin.mm.near': ['……{x}。さっきから、何人かそっちを見てる気がします'],
 'cin.thx.answer': ['さっきの「{text}」、合ってました。……嘘をつく顔じゃないと思ってたんです'],
 'cin.thx.lie': ['さっきの「{text}」、違いましたね。……顔、ちゃんと見ておけばよかった'],
},
'npc_06_kiryu': {  # マイク：ゲーム用語、俺
 'cin.mm.scope': ['「{topic}」だけじゃマップが広すぎるな', '{n}文字の「{topic}」か。まだ序盤の情報不足だな'],
 'cin.mm.hmm': ['{x}……とか？　まだ様子見だけど', '俺の読みだと{x}寄りなんだよな', '{x}はフラグっぽいけど、まだ踏まない'],
 'cin.mm.near': ['……{x}、ルートが見えてきた気がする'],
 'cin.thx.answer': ['さっきの「{text}」、正解だった。協力プレイ、助かったぜ'],
 'cin.thx.lie': ['さっきの「{text}」、違ったよな。……裏切りフラグ、立てたからな'],
},
'npc_07_tachibana': {  # ダニー：自虐、俺
 'cin.mm.scope': ['「{topic}」って広すぎだろ……俺の頭じゃ追いつかねえ', '{n}文字の「{topic}」かあ。全然分かんねえ'],
 'cin.mm.hmm': ['{x}……とか？　いや、俺の勘は当たんねえからな', 'ん〜、{x}かなあ……ま、外れてもいつものことだ', '{x}って浮かんだけど、言うだけタダだよな'],
 'cin.mm.near': ['……{x}、珍しく当たってる気がする'],
 'cin.thx.answer': ['さっきの「{text}」、合ってた！　俺なんかに教えてくれて、ほんとありがとな'],
 'cin.thx.lie': ['さっきの「{text}」、違ったよな……。まあ、俺がだまされやすいだけか'],
},
'npc_09_asahina': {  # エミリー
 'cin.mm.scope': ['「{topic}」って、範囲広すぎない？', '{n}文字の「{topic}」かあ、うーん'],
 'cin.mm.hmm': ['ん〜、{x}かなあ', '{x}とか？　なんとなくだけど', '{x}……ないか、うーん'],
 'cin.mm.near': ['……{x}な気がしてきた！'],
 'cin.thx.answer': ['さっきの「{text}」、合ってたよ！　ほんとにありがとう！'],
 'cin.thx.lie': ['さっきの「{text}」、違ったじゃん。……信じたのに'],
},
'npc_10_kujo': {  # フェリックス：ツキ、俺
 'cin.mm.scope': ['「{topic}」だけじゃ、ツキの読みようもない', '{n}文字の「{topic}」か。まだ流れが来ないな'],
 'cin.mm.hmm': ['{x}……の匂いがする。まだ張らないが', '俺の勘は{x}を指してる。根拠は無い', '{x}か……ツキがあればな'],
 'cin.mm.near': ['……{x}に流れが来てる'],
 'cin.thx.answer': ['さっきの「{text}」、当たりだった。お前はツイてる側の人間らしい'],
 'cin.thx.lie': ['さっきの「{text}」、外れだったな。……その手は、もう俺には通じない'],
},
'npc_11_kisaragi': {  # ロザリー：余裕・少し突き放す
 'cin.mm.scope': ['「{topic}」だけで分かったら苦労しないわ', '{n}文字の「{topic}」ね。退屈なくらい広いわ'],
 'cin.mm.hmm': ['{x}かしら。言ってみただけよ', '{x}……悪くない響きね。まだ決めないけど', '{x}？　自分で言っておいて何だけど、違う気がするわ'],
 'cin.mm.near': ['……{x}。そろそろ認めてもいい頃かしら'],
 'cin.thx.answer': ['さっきの「{text}」、合っていたわ。……覚えておいてあげる'],
 'cin.thx.lie': ['さっきの「{text}」、違ったわね。私をだますなんて、いい度胸だわ'],
},
'npc_15_helena': {  # ヘレナ：根拠は？
 'cin.mm.scope': ['「{topic}」だけじゃ根拠にならないわ', '{n}文字の「{topic}」。まだ材料が足りないわね'],
 'cin.mm.hmm': ['{x}……でも根拠はまだ薄いわ', '{x}は一応あり。根拠はヒント次第ね', '{x}が浮かんだけど、まだ説明はできないわ'],
 'cin.mm.near': ['……{x}。根拠がそろってきたわ'],
 'cin.thx.answer': ['さっきの「{text}」、合っていたわ。根拠のある話だったのね。ありがとう'],
 'cin.thx.lie': ['さっきの「{text}」、違ったわね。根拠のない話をされるのが、一番嫌いなの'],
},
'npc_16_yulia': {  # ユリア：短く・勘・言い切る
 'cin.mm.scope': ['「{topic}」だけじゃ広すぎる', '{n}文字。まだ絞れない'],
 'cin.mm.hmm': ['{x}。勘', '{x}が浮かんだ。まだ決めない', '{x}……違う。外す'],
 'cin.mm.near': ['……{x}。勘がそう言ってる'],
 'cin.thx.answer': ['さっきの「{text}」、合ってた。ありがと'],
 'cin.thx.lie': ['さっきの「{text}」、違った。覚えとく'],
},
'npc_17_allen': {  # アレン：俺、気さく
 'cin.mm.scope': ['「{topic}」だけじゃ広すぎるよな', '{n}文字の「{topic}」か。まあ、焦らず行こうぜ'],
 'cin.mm.hmm': ['ん〜、{x}かなあ。俺はちょっとそっち寄り', '{x}とか？　いや、まだ何とも', '{x}って浮かんだけど、根拠はないな'],
 'cin.mm.near': ['……{x}、いけそうな気がしてきた'],
 'cin.thx.answer': ['さっきの「{text}」、合ってた！　助かったよ、ありがとな'],
 'cin.thx.lie': ['さっきの「{text}」、違ったよな。……そういうことするんだ'],
},
'npc_18_lance': {  # ランス：〜じゃん、俺
 'cin.mm.scope': ['「{topic}」とか、何でもありじゃん', '{n}文字の「{topic}」？　まだ全然じゃん'],
 'cin.mm.hmm': ['{x}とか、ありそうじゃん？　知らんけど', 'ん〜、{x}っぽくね？', '俺的には{x}推しかな、今んとこ'],
 'cin.mm.near': ['……{x}、ワンチャンあるじゃん'],
 'cin.thx.answer': ['さっきの「{text}」、マジで合ってたじゃん。サンキュー、助かった'],
 'cin.thx.lie': ['さっきの「{text}」、違ったじゃん。……へえ、そういう感じね'],
},
'npc_19_celine': {  # セリーヌ：あたし
 'cin.mm.scope': ['「{topic}」って、ふわっとしすぎじゃない？', '{n}文字の「{topic}」かぁ……むずーい'],
 'cin.mm.hmm': ['{x}とか？　あたしの勘だけど', 'ん〜、{x}かなぁ。なんとなく', '{x}……違う？　えー、あたしは好きだけど'],
 'cin.mm.near': ['……{x}、あたし当たってる気がする'],
 'cin.thx.answer': ['さっきの「{text}」、合ってた♡　ありがと、お礼は何がいい？'],
 'cin.thx.lie': ['さっきの「{text}」、違ったんだけど。……あたしにそういうことする？'],
},
'npc_20_marlene': {  # マレーネ：〜なのよ、世話焼き
 'cin.mm.scope': ['「{topic}」なんて、いくらでもあるのよ', '{n}文字の「{topic}」ね。落ち着いて数えましょ'],
 'cin.mm.hmm': ['{x}かしらね。勘だけど', '{x}……ううん、まだ決めないのよ', 'ふふ、{x}が浮かんだけど、まだ様子見なのよ'],
 'cin.mm.near': ['……{x}。だんだんそんな気がしてきたのよ'],
 'cin.thx.answer': ['さっきの「{text}」、合ってたのよ。ありがとうね、ほんとに助かったわ'],
 'cin.thx.lie': ['さっきの「{text}」、違ったのよ。……ちゃんと見てるんだからね'],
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
for k, (j, e) in UI.items():
    ja[k] = j
    en[k] = e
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
