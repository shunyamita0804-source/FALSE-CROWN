import json, collections
ja = collections.OrderedDict()
en = collections.OrderedDict()
def put(key, base, polite=None, stern=None, lady=None, elder=None, e=None):
    ja[key] = base
    for k, v in (('polite', polite), ('stern', stern), ('lady', lady), ('elder', elder)):
        if v: ja[f'{key}@{k}'] = v
    if e: en[key] = e
ja['_note'] = 'チーム内の会話（問い詰め。2026-12-04）。NPC が言う文は 口調の型 @polite・@stern・@lady・@elder。{nameS} は相手の名前＋さん。'
# UI
put('cin.cmd.grill', '問い詰める', e='Question')
put('cin.grill.title', '仲間を問い詰める', e='Question a teammate')
put('cin.grill.lead', '誰の、何を聞く？（手番は使わない。チームのチャットで聞くので、全員に聞こえる）', e='Whom, and about what? (No turn used. Everyone on the team hears it.)')
put('cin.grill.topic.door', '{who}：会議室の前で、チーム{team}の{with}と話していた', e='{who}: talked with {with} (team {team}) at a meeting room door')
put('cin.grill.topic.desk', '{who}：受付で、チーム{team}の{with}と会っていた', e='{who}: met {with} (team {team}) at reception')
put('cin.grill.topic.deskNone', '{who}：受付で何かこそこそしていた', e='{who}: was doing something secretive at reception')
put('cin.grill.topic.deal', '{who}：休憩中、チーム{team}の{with}と顔を寄せて話していた', e='{who}: whispered with {with} (team {team}) during the break')
put('cin.grill.topic.rumor', '噂：{who}がチーム{team}の{with}と組んでいるらしい', e='Rumor: {who} has a deal with {with} (team {team})')
put('cin.grill.topic.hint', '{who}：次のヒントは「{text}」と言ったが、違った', e='{who}: said the next hint was "{text}", but it was not')
put('cin.grill.toneTitle', '{name}にどう聞く？', e='How do you ask {name}?')
put('cin.grill.soft', 'さりげなく聞く', e='Ask casually')
put('cin.grill.softHint', '角が立たない。ごまかされやすい', e='No hard feelings, but easy to dodge')
put('cin.grill.hard', 'はっきり問い詰める', e='Press hard')
put('cin.grill.hardHint', '本当のことを言わせやすい。何もなければ気を悪くさせる', e='More likely to get the truth. Offends them if they did nothing')
put('cin.grill.heroTitle', '{name}に聞かれた', e='{name} is asking you')
put('cin.grill.heroNote', 'チームのチャットで聞かれています。答えは全員に聞こえます。', e='Asked in the team chat. Everyone hears your answer.')
put('cin.grill.heroTruth', '本当のことを話す', e='Tell the truth')
put('cin.grill.heroTruthHint', '組んでいること・受け取った物があれば、チームに打ち明ける', e='Reveal any deal or info you received to the team')
put('cin.grill.heroDeny', '否定する', e='Deny it')
put('cin.grill.heroDenyHint', '信頼されていれば信じてもらえる', e='Believed if they trust you')
put('cin.grill.heroDeflect', 'はぐらかす', e='Dodge')
put('cin.grill.heroDeflectHint', '角は立たないが、少し怪しまれる', e='Avoids a fight, but looks a bit suspicious')
put('cin.grill.seen', '仲間の怪しい動きを見た（相談の画面の「問い詰める」から聞ける）', e='You saw a teammate act suspiciously (ask via "Question" in the meeting)')
# 聞く
A = {
 'door.soft': ('{nameS}、さっき扉の前でチーム{team}の{with}と話してたよね。何の話？', '{nameS}、さっき扉の前でチーム{team}の{with}さんと話していましたよね。何の話ですか？', '{name}、さっき扉の前でチーム{team}の{with}と話していたな。何の話だ', '{nameS}、さっき扉の前で{with}と話してたわよね。何の話？', '{nameS}、さっき扉の前でチーム{team}の{with}さんと話していたね。何の話だい', '{name}, you were talking with {with} of team {team} at the door. About what?'),
 'door.hard': ('{nameS}、チーム{team}の{with}と扉の前で何を話してた？ はっきり言って', '{nameS}、チーム{team}の{with}さんと何を話していたんですか。はっきり言ってください', '{name}、{with}と扉の前で何を話した。正直に言え', '{nameS}、{with}と扉の前で何を話してたの？ ごまかさないで', '{nameS}、{with}さんと何を話していたのか、はっきり聞かせてもらおう', '{name}, what did you talk about with {with} at the door? Be straight with us.'),
 'desk.soft': ('{nameS}、受付でチーム{team}の{with}と一緒だったよね。何かあった？', '{nameS}、受付でチーム{team}の{with}さんと一緒でしたよね。何かありました？', '{name}、受付で{with}と一緒だったな。何があった', '{nameS}、受付で{with}と一緒だったわよね。何かあったの？', '{nameS}、受付で{with}さんと一緒だったね。何かあったのかい', '{name}, you were with {with} of team {team} at reception. Anything up?'),
 'desk.hard': ('{nameS}、受付で{with}と会ってたよね。何を受け取ったの？', '{nameS}、受付で{with}さんと会っていましたよね。何を受け取ったんですか', '{name}、受付で{with}と会っていたな。何を受け取った', '{nameS}、受付で{with}と会ってたでしょう。何をもらったの？', '{nameS}、受付で{with}さんと会っていたね。何を受け取ったんだい', '{name}, you met {with} at reception. What did you get?'),
 'deskNone.soft': ('{nameS}、受付で何してたの？', '{nameS}、受付で何をしていたんですか？', '{name}、受付で何をしていた', '{nameS}、受付で何してたの？', '{nameS}、受付で何をしていたんだい', '{name}, what were you doing at reception?'),
 'deskNone.hard': ('{nameS}、受付でこそこそしてたよね。誰に何を渡したの？', '{nameS}、受付でこそこそしていましたよね。誰に何を渡したんですか', '{name}、受付でこそこそしていたな。誰に何を渡した', '{nameS}、受付でこそこそしてたわよね。誰に何を渡したの？', '{nameS}、受付でこそこそしていたね。誰に何を渡したんだい', '{name}, you were sneaking around at reception. Who did you pass what to?'),
 'deal.soft': ('{nameS}、休憩のとき{with}と顔を寄せてたけど、もしかして組んでる？', '{nameS}、休憩の時に{with}さんと顔を寄せていましたけど、もしかして組んでいます？', '{name}、休憩中に{with}と顔を寄せていたな。組んでいるのか', '{nameS}、休憩のとき{with}とひそひそしてたわね。組んでるの？', '{nameS}、休憩の時に{with}さんと顔を寄せていたね。組んでいるのかい', '{name}, you were whispering with {with} at the break. Do you have a deal?'),
 'deal.hard': ('{nameS}、チーム{team}の{with}と組んでるよね。隠さないで', '{nameS}、チーム{team}の{with}さんと組んでいますよね。隠さないでください', '{name}、{with}と組んでいるだろう。隠すな', '{nameS}、{with}と組んでるでしょう。隠さないで', '{nameS}、{with}さんと組んでいるね。隠さずに話してくれ', '{name}, you have a deal with {with} of team {team}. Don\'t hide it.'),
 'rumor.soft': ('{nameS}、{with}と組んでるって噂を聞いたんだけど、本当？', '{nameS}、{with}さんと組んでいるって噂を聞いたんですが、本当ですか？', '{name}、{with}と組んでいると聞いた。本当か', '{nameS}、{with}と組んでるって噂、本当なの？', '{nameS}、{with}さんと組んでいるという噂を聞いたが、本当かね', '{name}, I heard a rumor you have a deal with {with}. True?'),
 'rumor.hard': ('{nameS}が{with}と組んでるって聞いた。どういうこと？', '{nameS}が{with}さんと組んでいると聞きました。どういうことですか', '{name}、{with}と組んでいると聞いた。説明しろ', '{nameS}、{with}と組んでるって聞いたわ。どういうこと？', '{nameS}が{with}さんと組んでいると聞いた。どういうことだい', '{name}, I heard you are working with {with}. Explain.'),
 'hint.soft': ('{nameS}、さっき次のヒントは「{text}」って言ってたけど、違ったよね', '{nameS}、さっき次のヒントは「{text}」と言っていましたけど、違いましたよね', '{name}、次のヒントは「{text}」と言っていたな。違ったぞ', '{nameS}、ヒントは「{text}」って言ってたわよね。違ったじゃない', '{nameS}、ヒントは「{text}」と言っていたが、違ったね', '{name}, you said the next hint was "{text}". It wasn\'t.'),
 'hint.hard': ('{nameS}、ヒントが「{text}」って嘘だったよね。どうして？', '{nameS}、ヒントが「{text}」というのは嘘でしたよね。どうしてですか', '{name}、「{text}」は嘘だったな。どういうつもりだ', '{nameS}、「{text}」って嘘だったでしょう。どういうつもり？', '{nameS}、「{text}」は嘘だったね。どういうつもりだい', '{name}, "{text}" was a lie. Why?'),
}
for k, (b, p, s_, l, el, e) in A.items(): put(f'cin.grill.ask.{k}', b, p, s_, l, el, e)
R = {
 'admit.tip': ('……実は、{with}から「答えは{text}」って聞いてる。言うか迷ってた', '……実は、{with}さんから「答えは{text}」と聞いています。言うか迷っていました', '……{with}から「答えは{text}」と聞いた。言うか迷っていた', '……実はね、{with}から「答えは{text}」って聞いてるの', '……実は{with}さんから「答えは{text}」と聞いていてね。言うか迷っていた', '...Actually, {with} told me "the answer is {text}". I wasn\'t sure whether to say.'),
 'admit.gift': ('……{with}から、{n}文字目は「{ch}」だって教わった', '……{with}さんから、{n}文字目は「{ch}」だと教わりました', '……{with}から、{n}文字目は「{ch}」だと聞いた', '……{with}から、{n}文字目は「{ch}」だって教わったの', '……{with}さんから、{n}文字目は「{ch}」だと教わったよ', '...{with} told me letter {n} is "{ch}".'),
 'admit.xhint': ('……{with}から、次のヒントは「{text}」らしいって聞いた', '……{with}さんから、次のヒントは「{text}」らしいと聞きました', '……{with}から、次のヒントは「{text}」だと聞いた', '……{with}から、次のヒントは「{text}」らしいって聞いたわ', '……{with}さんから、次のヒントは「{text}」らしいと聞いたよ', '...{with} says the next hint is "{text}".'),
 'admit.gave': ('……{with}に少しだけ教えた。ごめん', '……{with}さんに少しだけ教えました。すみません', '……{with}に少し教えた。悪かった', '……{with}に少しだけ教えたの。ごめんなさい', '……{with}さんに少し教えてしまった。すまない', '...I told {with} a little. Sorry.'),
 'admit.deal': ('{with}と組んでる。向こうが先に分かったら、教えてもらう約束なんだ', '{with}さんと組んでいます。向こうが先に分かったら教えてもらう約束です', '{with}と組んでいる。向こうが先に解けたら教わる約束だ', '{with}と組んでるわ。向こうが先に分かったら教えてもらう約束よ', '{with}さんと組んでいるよ。向こうが先に分かったら教えてもらう約束でね', 'I have a deal with {with}. If they solve it first, they tell me.'),
 'admit.lie': ('ごめん。確かめられなくて、それっぽく言った', 'すみません。確かめられなくて、それらしく言いました', '悪かった。確かめずに言った', 'ごめんなさい。確かめられなくて、それっぽく言ったの', 'すまない。確かめずに、それらしく言ってしまった', 'Sorry. I couldn\'t check, so I made something up.'),
 'deny.door': ('何の話？ 呼ばれたから、あいさつしただけ', '何の話ですか？ 呼ばれたので、あいさつしただけです', 'あいさつしただけだ。何もない', 'あいさつしただけよ。何もないわ', '呼ばれたからあいさつしただけだよ', 'What? They called me out, I just said hi.'),
 'deny.desk': ('受付に用があっただけ。誰とも話してない', '受付に用があっただけです。誰とも話していません', '受付に用があっただけだ。誰とも話していない', '受付に用があっただけ。誰とも話してないわ', '受付に用があっただけだよ。誰とも話していない', 'I just had business at reception. I talked to no one.'),
 'deny.deal': ('組んでないよ。ただの雑談', '組んでいません。ただの雑談です', '組んでいない。ただの雑談だ', '組んでないわよ。ただのおしゃべり', '組んでなどいないよ。ただの雑談さ', 'No deal. Just small talk.'),
 'deny.hint': ('受付ではそう聞いたんだ。聞き間違えたのかもしれない', '受付ではそう聞いたんです。聞き間違えたのかもしれません', '受付ではそう聞いた。聞き違えたのかもしれん', '受付ではそう聞いたのよ。聞き間違えたのかしら', '受付ではそう聞いたんだがね。聞き違いかもしれない', 'That\'s what reception told me. Maybe I misheard.'),
 'explain.door': ('呼び出されたけど、何ももらってないし、何も話してない', '呼び出されましたけど、何ももらっていませんし、何も話していません', '呼び出されたが、何も受け取っていないし話してもいない', '呼び出されたけど、何ももらってないし何も話してないわ', '呼び出されたが、何ももらっていないし、何も話していないよ', 'They called me out, but I got nothing and said nothing.'),
 'explain.desk': ('ヒントの値段を聞いてただけ。たまたま居合わせたんだよ', 'ヒントの値段を聞いていただけです。たまたま居合わせたんです', 'ヒントの値段を聞いていただけだ。たまたま居合わせた', 'ヒントの値段を聞いてただけよ。たまたま居合わせたの', 'ヒントの値段を聞いていただけさ。たまたま居合わせたんだ', 'I was just asking about hint prices. We happened to be there.'),
 'explain.deal': ('雑談してただけ。組んでなんかいない', '雑談していただけです。組んでなんかいません', '雑談していただけだ。組んでなどいない', 'おしゃべりしてただけ。組んでなんかないわ', '雑談していただけだよ。組んでなどいない', 'Just chatting. No deal.'),
 'explain.rumor': ('誰が言ってたの？ ただの噂だよ', '誰が言っていたんですか？ ただの噂です', '誰が言った。ただの噂だ', '誰が言ってたの？ ただの噂よ', '誰が言っていたのかね。ただの噂だよ', 'Who said that? It\'s just a rumor.'),
 'deflect.counter': ('そっちこそ、さっき席を外してたよね。人のことは言えないでしょ', 'そちらこそ、さっき席を外していましたよね。人のことは言えないのでは', 'お前こそ、さっき席を外していたな。人のことは言えないだろう', 'あなたこそ、さっき席を外してたわよね。人のこと言えるの？', 'そっちこそ、さっき席を外していたね。お互いさまだよ', 'You stepped out earlier too. Look who\'s talking.'),
 'deflect.plain': ('今はお題に集中しよう。そんな話をしてる時間はない', '今はお題に集中しましょう。その話をしている時間はありません', '今はお題だ。そんな話をしている暇はない', '今はお題に集中しましょ。そんな話してる時間はないわ', '今はお題に集中しよう。その話は後だ', 'Let\'s focus on the puzzle. No time for this.'),
 'offended': ('疑うの？ 気分が悪い', '疑うんですか。気分が悪いです', '疑うのか。不愉快だ', '疑うの？ 気分が悪いわ', '疑うのかね。いい気はしないな', 'You suspect me? That\'s insulting.'),
}
for k, (b, p, s_, l, el, e) in R.items(): put(f'cin.grill.re.{k}', b, p, s_, l, el, e)
X = {
 'accept': ('そう。ならいい', 'そうですか。ならいいです', 'そうか。ならいい', 'そう。ならいいわ', 'そうかね。ならいい', 'Okay. Fine then.'),
 'doubt': ('……ふうん。覚えておく', '……そうですか。覚えておきます', '……覚えておく', '……ふうん。覚えておくわ', '……覚えておこう', '...Hm. I\'ll remember that.'),
 'thanks': ('話してくれてありがとう。それ、使わせてもらう', '話してくれてありがとうございます。使わせてもらいます', '話してくれて助かる。使わせてもらう', '話してくれてありがとう。使わせてもらうわ', '話してくれてありがとう。使わせてもらうよ', 'Thanks for telling us. We\'ll use that.'),
 'drop': ('……分かった。今はいい', '……分かりました。今はいいです', '……分かった。今はいい', '……分かったわ。今はいい', '……分かった。今はよそう', '...Fine. Not now.'),
 'sorry': ('ごめん、疑って悪かった', 'すみません、疑ってしまって', '悪かった。疑いすぎた', 'ごめんなさい、疑って悪かったわ', 'すまない、疑って悪かったね', 'Sorry. I shouldn\'t have doubted you.'),
}
for k, (b, p, s_, l, el, e) in X.items(): put(f'cin.grill.react.{k}', b, p, s_, l, el, e)

# ---- チームごとのヒント（2026-12-04 本人） ----
ja['_note'] = ja['_note'] + ' cin.x.* はチームごとのヒントの問題で使う文。'
put('cin.x.hintCap', '{lane}のヒント（チーム{team}）', e='{lane}: team {team} hints')
put('cin.x.hintNote', 'ほかのチームには別のヒントが出ています', e='Other teams get different hints')
put('cin.x.boughtIs', 'あなただけ：チーム{team}の{lane}のヒントは「{text}」', e='Only you: team {team}\'s {lane} hint is "{text}"')
put('cin.x.buyNote', '受付でメダルを {n} 枚払うと、ほかのチームのヒントを 1 つ読めます（どのチームの物かは買うまで分かりません）。', e='Pay {n} medals at reception to read one hint from another team (which team is up to luck).')
put('cin.x.reportNote', 'チームへの報告は本当でも嘘でもかまいません。正解の発表で照合されます。同じヒントを買った仲間には、その場で見抜かれます。', e='Your report can be true or false. It is checked at the reveal, and a teammate who bought the same hint will see through it at once.')
put('cin.x.reportLead', 'ほかのチームのヒントは何だったと伝える？', e='What do you tell them the other team\'s hint was?')
put('cin.x.deskDetail', 'ほかのチームのヒントを 1 つ読めます（あなただけ）', e='Read one hint from another team (only you)')
put('cin.x.allHints', '各チームのヒント', e='Each team\'s hints')
put('cin.x.chat.report', '受付で聞いた。チーム{team}の{lane}のヒントは「{text}」', '受付で聞きました。チーム{team}の{lane}のヒントは「{text}」です', '受付で聞いた。チーム{team}の{lane}のヒントは「{text}」だ', '受付で聞いたわ。チーム{team}の{lane}のヒントは「{text}」よ', '受付で聞いてきた。チーム{team}の{lane}のヒントは「{text}」だそうだ', e='Heard at reception: team {team}\'s {lane} hint is "{text}"')
put('cin.x.chat.reportBack', '戻ったよ。チーム{team}の{lane}のヒントは「{text}」だった', '戻りました。チーム{team}の{lane}のヒントは「{text}」でした', '戻った。チーム{team}の{lane}のヒントは「{text}」だ', '戻ったわ。チーム{team}の{lane}のヒントは「{text}」だったわよ', '戻ったよ。チーム{team}の{lane}のヒントは「{text}」だったね', e='I\'m back. Team {team}\'s {lane} hint was "{text}"')
put('cin.x.chat.reportHeard', 'チーム{team}の人から聞いた。向こうの{lane}のヒントは「{text}」だって', 'チーム{team}の人から聞きました。向こうの{lane}のヒントは「{text}」だそうです', 'チーム{team}の者から聞いた。向こうの{lane}のヒントは「{text}」だ', 'チーム{team}の人から聞いたの。向こうの{lane}のヒントは「{text}」ですって', 'チーム{team}の人から聞いたよ。向こうの{lane}のヒントは「{text}」だそうだ', e='Someone on team {team} told me their {lane} hint is "{text}"')
put('cin.x.chat.reportAny', 'ほかのチームの{lane}のヒントは「{text}」らしい', 'ほかのチームの{lane}のヒントは「{text}」らしいです', 'ほかのチームの{lane}のヒントは「{text}」らしい', 'ほかのチームの{lane}のヒントは「{text}」らしいわ', 'ほかのチームの{lane}のヒントは「{text}」らしいね', e='Word is another team\'s {lane} hint is "{text}"')
put('cin.x.chat.xhint', '{name}（チーム{team}）から：{lane}のヒントは「{text}」（ヒント{st}つ目）', e='From {name} (team {team}): their {lane} hint is "{text}" (hint {st})')
put('cin.x.tellHint.title', '{name}に、こちらのヒントを教える', e='Tell {name} your team\'s hint')
put('cin.x.tellHint.mine', 'こちらのチームのヒント（ヒント{st}つ目）：「{text}」', e='Your team\'s hint (hint {st}): "{text}"')
put('cin.x.tellHint.note', '本当のヒントでも、別の言葉でもかまいません。嘘は正解の発表で分かり、この試合の信用が大きく下がります。', e='You can tell the real hint or another word. Lies come out at the reveal and cost a lot of trust.')
put('cin.x.grillTopic', '{who}：ほかのチームのヒントは「{text}」と言ったが、話が食い違う', e='{who}: said another team\'s hint was "{text}", but it does not add up')

# ---- 個別チャット（2026-12-04 本人） ----
put('cin.pm.title', '個別チャット', e='Direct messages')
put('cin.pm.you', 'あなた', e='You')
put('cin.pm.btn', '個別チャット', e='Messages')
put('cin.pm.note', '11 人の誰とでも 1 対 1 で話せます。中身はほかの人には見えません。時計は止まりません。', e='Talk one-on-one with any of the other 11. Nobody else sees it. The clock keeps running.')
put('cin.pm.mates', '同じチーム', e='Your team')
put('cin.pm.others', 'ほかのチーム', e='Other teams')
put('cin.pm.undrawn', 'くじの前', e='Before the draw')
put('cin.pm.typing', '入力中…', e='typing…')
put('cin.pm.read', '既読', e='Read')
put('cin.pm.wait', '返事を待っています', e='Waiting for a reply')
put('cin.pm.silent', '既読のまま、返事がありません', e='Read, no reply')
put('cin.pm.empty', 'まだやり取りはありません', e='No messages yet')
put('cin.pm.none', '今は送れることがありません', e='Nothing to send right now')
put('cin.pm.promised', '約束した相手', e='Promised')
put('cin.pm.dealt', '組んでいる', e='Deal')
put('cin.pm.trust', '信用 {n}', e='Trust {n}')
put('cin.pm.banner', '{name}：{text}', e='{name}: {text}')
put('cin.pm.device', '受付の管理人から、インサイト用の端末を受け取った（個別チャットで 11 人の誰とでも話せる）', e='You received an Insight device from reception (DM any of the other 11).')
put('cin.pm.deviceSeen', '{name}が端末で誰かとやり取りしている', e='{name} is messaging someone on the device')
put('cin.pm.sys.pact', '約束：{name}の案に賛成する', e='Promise: back {name}\'s idea')
put('cin.pm.sys.pactThem', '約束：{name}はあなたの案に賛成する', e='Promise: {name} backs your idea')
put('cin.pm.sys.deal', '組んだ：答えが分かったら教え合う', e='Deal: share the answer once known')
put('cin.pm.sys.clueIn', '受け取ったヒント：チーム{team}「{text}」（本物かは分からない）', e='Hint received: team {team} "{text}" (may not be true)')
put('cin.pm.sys.dinner', '約束：今夜の夕食（試合の後、食堂で）', e='Promise: dinner tonight (dining room, after the match)')
put('cin.pm.sys.meet', '受付で会う約束をした', e='Agreed to meet at reception')
put('cin.pm.sys.secret', '秘密を預かった（誰かに話すと、いつか分かるかもしれない）', e='You were told a secret (if you pass it on, it may come out)')
put('cin.pm.sys.reveal', 'わかった事：{a}と{b}が裏で約束している', e='Learned: {a} and {b} have a secret arrangement')
put('cin.pm.sys.misfire', '別の人あての文が届いたらしい', e='This seems meant for someone else')
put('cin.pm.sys.owe', '約束：{name}に答えを教える（チーム{team}はまだ答えを出していない）', e='Promise: tell {name} the answer (team {team} hasn\'t answered yet)')
put('cin.pm.sys.ignored', '既読のまま、返事をしなかった', e='You left it on read')
put('cin.pm.sys.tested', 'あの秘密は、あなたを試すための作り話だった', e='That secret was made up to test you')
TAGS = {'deal':('取引','Deal'),'ask':('頼む','Ask'),'probe':('探り','Probe'),'tell':('教える','Tell'),'lie':('嘘','Lie'),'meet':('密会','Meet'),'leak':('話す','Pass on'),'invite':('誘い','Invite'),'chat':('雑談','Chat'),'no':('断る','Decline'),'kind':('寄り添う','Kind'),'joke':('からかう','Tease'),'warn':('忠告','Warn'),'defend':('かばう','Defend'),'pass':('流す','Shrug'),'deny':('否定','Deny'),'push':('背中を押す','Push'),'calm':('落ち着かせる','Calm'),'help':('手を貸す','Help'),'sweet':('甘く','Sweet'),'cool':('そっけなく','Cool'),'promise':('約束','Promise')}
for k,(j,e) in TAGS.items(): put(f'cin.pm.tag.{k}', j, e=e)
H = {
 'pactAsk':('私の「{text}」に賛成してくれない？','Back my "{text}"?'),
 'pactGive':('「{text}」、乗るよ。次はそれに入れる','I\'m with your "{text}". I\'ll vote for it.'),
 'askBuy':('受付でヒント買ってきてくれない？','Could you buy a hint at reception?'),
 'probe':('誰かから、何か持ちかけられてない？','Has anyone offered you anything?'),
 'trade':('ヒント、交換しない？','Want to trade hints?'),
 'give':('こっちのヒント、教える。「{text}」','Here\'s our hint: "{text}"'),
 'giveLie':('こっちのヒント、教える。「{text}」','Here\'s our hint: "{text}"'),
 'askAnswer':('答え分かったんでしょ。教えてくれない？','You solved it, right? Tell me?'),
 'tell':('答え、分かった。「{text}」','We got it: "{text}"'),
 'deal':('答えが分かったら、教え合わない？','Share the answer once one of us knows?'),
 'meet':('受付で、少し会えない？','Can we meet at reception?'),
 'leak':('ここだけの話。{a}が{b}と裏で約束してるらしい','Between us: {a} has a secret deal with {b}.'),
 'how':('そっちのチーム、どんな感じ？','How\'s your team doing?'),
 'invite':('終わったら、一緒にご飯どう？','Dinner together after this?'),
 'chat':('調子どう？','How\'s it going?'),
}
for k,(j,e) in H.items(): put(f'cin.pm.h.{k}', j, e=e)
R = {
 'pactYes':('いいよ、乗る','Sure, I\'m in.'),'pactIf':('そっちも私の案に乗るなら','Only if you back mine too.'),'pactNo':('ごめん、自分の考えで決める','Sorry, I\'ll decide for myself.'),
 'tradeTrue':('こっちのは「{text}」','Ours is "{text}".'),'tradeLie':('こっちのは「{text}」','Ours is "{text}".'),'tradeNo':('ごめん、こっちのは言えない','Sorry, can\'t share ours.'),
 'pitchYes':('いいよ、組もう','Okay, deal.'),'pitchNo':('今回はやめておく','I\'ll pass this time.'),
 'cheer':('いいじゃん。応援する','Go for it. I\'m rooting for you.'),'tease':('へえ、そういうことか','Oh, so that\'s how it is.'),'warnCrush':('今は競技中だよ。気をつけて','We\'re mid-match. Careful.'),
 'agree':('分かる。ちょっと苦手かも','I get it. Not my favorite either.'),'defend':('悪い人じゃないと思うけどな','I don\'t think they\'re bad.'),'shrug':('まあ、いろんな人がいるよ','Takes all kinds.'),
 'rumorNo':('言ってない。信じて','I never said that. Trust me.'),'rumorLaugh':('そんなこと言われてるの？笑','People say that? Ha.'),'rumorWho':('それ、誰から聞いた？','Who told you that?'),
 'adviceBold':('思い切って言っちゃえば？','Just say it to them.'),'adviceWait':('今は様子を見よう','Let\'s wait and see.'),'adviceMe':('私が一緒に聞こうか','Want me to ask with you?'),
 'jealousSorry':('ごめん、そんなつもりじゃなかった','Sorry, I didn\'t mean it like that.'),'jealousOnly':('一番話したいのは、あなただよ','You\'re the one I want to talk to most.'),'jealousCold':('誰と話そうと自由でしょ','I can talk to whoever I want.'),
 'misfireWho':('今の、誰あて？','Who was that meant for?'),'misfireForget':('見なかったことにする','I didn\'t see anything.'),
 'secretKeep':('分かった。誰にも言わない','Okay. I won\'t tell anyone.'),'secretWhy':('どうして私に？','Why tell me?'),
 'meetYes':('分かった、受付に行く','Okay, heading to reception.'),'meetNo':('今は無理','Can\'t right now.'),
 'inviteYes':('うん、行こう','Yes, let\'s.'),'inviteNo':('ごめん、今夜はやめておく','Sorry, not tonight.'),
 'chatWarm':('話せてうれしい','Glad we\'re talking.'),'chatShort':('まあまあかな','So-so.'),
 # 2026-12-04 本人：届いた文に合う返事（聞いた話の出どころ・「今いい？」・様子うかがい）
 'leakHide':('それは言えない','I can\'t say.'),'leakSource':('{a}本人から','From {a} directly.'),'leakRumor':('噂で聞いただけ','Just a rumor I heard.'),
 'openYes':('いいよ、どうしたの？','Sure, what\'s up?'),'openLater':('ごめん、あとでもいい？','Sorry, can it wait?'),
 'chatFine':('こっちもまあまあ','About the same here.'),'chatNervous':('正直、ちょっと緊張してる','Honestly, I\'m a bit nervous.'),
 'chatJust':('ちょっと様子が気になって','Just checking in.'),'chatSorry':('ごめん、なんでもない','Sorry, never mind.'),
 'howGood':('こっちは順調','We\'re doing fine.'),'howBad':('正直、苦戦してる','Honestly, we\'re struggling.'),'howSecret':('それは秘密','That\'s a secret.'),
}
for k,(j,e) in R.items(): put(f'cin.pm.r.{k}', j, e=e)
# NPC（基本・丁寧・硬い・お嬢様・年配、英語）
N = {
 'pactYes':('いいよ。「{text}」に入れる','分かりました。「{text}」に入れます','分かった。「{text}」に入れる','いいわ。「{text}」に賛成してあげる','いいだろう。「{text}」に入れよう','Fine. I\'ll vote "{text}".'),
 'pactMine':('悪いけど、私は「{text}」だと思う','すみません、私は「{text}」だと思うんです','悪いが、俺は「{text}」だ','悪いけど、私は「{text}」だと思うの','すまないが、私は「{text}」だと思う','Sorry, I think it\'s "{text}".'),
 'pactNo':('うーん、まだ決められない','うーん、まだ決められません','まだ決めない','まだ決められないわ','まだ決めかねているよ','Hmm, can\'t decide yet.'),
 'pactThanks':('ありがとう。心強い','ありがとうございます。心強いです','助かる','うれしいわ。心強い','ありがとう。心強いよ','Thanks. That helps.'),
 'buyYes':('分かった、行ってくる','分かりました、行ってきます','分かった。行ってくる','いいわ、行ってくる','分かった、行ってこよう','Okay, I\'ll go.'),
 'buyNo':('ごめん、今は手が離せない','すみません、今は手が離せません','今は無理だ','ごめんなさい、今は無理','すまない、今は手が離せない','Sorry, I can\'t right now.'),
 'probePact':('ここだけの話、{a}が{b}に「自分の案に賛成して」って頼んでた','ここだけの話ですが、{a}さんが{b}さんに賛成を頼んでいました','内緒だが、{a}が{b}に賛成を頼んでいた','内緒よ。{a}が{b}に賛成を頼んでたわ','ここだけの話だが、{a}が{b}に賛成を頼んでいたよ','Between us: {a} asked {b} to back them.'),
 'probeDeal':('ここだけの話、{a}はチームの外の{b}と組んでるみたい','ここだけの話ですが、{a}さんは{b}さんと組んでいるようです','内緒だが、{a}は{b}と組んでいる','内緒よ。{a}は{b}と組んでるみたい','ここだけの話だが、{a}は{b}と組んでいるようだ','Between us: {a} has a deal with {b}.'),
 'probeHide':('……さあ。何も知らない','……さあ。何も知りません','知らん','……さあ。知らないわ','……さて、何のことかな','...No idea.'),
 'probeNone':('ううん、何もないよ','いえ、何もありません','何もない','何もないわよ','いや、何もないよ','No, nothing.'),
 'tradeNo':('ごめん、それはできない','すみません、それはできません','断る','ごめんなさい、それはできないわ','すまないが、それはできない','Sorry, no.'),
 'tradeGive':('いいよ。こっちのは「{text}」','いいですよ。こちらのは「{text}」です','いいだろう。こっちは「{text}」だ','いいわ。こっちのは「{text}」よ','いいだろう。こちらは「{text}」だ','Okay. Ours is "{text}".'),
 'tradeAsk':('で、そっちのは？','で、そちらのは？','で、そっちは','で、そっちのは？','で、そちらのは？','And yours?'),
 'tradeOffer':('ヒント、交換しない？先に教えてもいいよ','ヒントを交換しませんか。先にお教えしてもいいですよ','ヒントを交換しないか','ねえ、ヒントを交換しない？','ヒントを交換しないかね','Want to trade hints? I can go first.'),
 'tradeDone':('ありがとう。助かる','ありがとうございます','助かる','ありがとう。借りにしておくわ','ありがとう。助かるよ','Thanks.'),
 'tradeUnfair':('……え、教えたのに？','……え、お教えしたのに？','……そう来るか','……私だけ教えたってこと？','……そうか。覚えておこう','...After I told you mine?'),
 'gotClue':('ありがとう。覚えとく','ありがとうございます。覚えておきます','助かる','ありがとう。覚えておくわ','ありがとう。覚えておこう','Thanks. Noted.'),
 'answerGive':('……特別だよ。「{text}」','……特別ですよ。「{text}」です','……一度だけだ。「{text}」','……特別よ。「{text}」','……一度だけだ。「{text}」だよ','...Just this once: "{text}".'),
 'answerNo':('それはまだ言えない','それはまだ言えません','言えない','それは言えないわ','それはまだ言えないな','Can\'t say yet.'),
 'answerThanks':('え、いいの？ありがとう','いいんですか？ありがとうございます','……恩に着る','あら、いいの？ありがとう','いいのかい？ありがとう','Really? Thank you.'),
 'dealYes':('いいよ、組もう','いいですよ、組みましょう','いいだろう','いいわ、組みましょう','いいだろう、組もう','Deal.'),
 'dealNo':('今回はやめておく','今回は遠慮します','組まない','今回はやめておくわ','今回は遠慮しよう','I\'ll pass.'),
 'meetYes':('いいよ。受付で','いいですよ。受付で','受付だな','いいわ。受付でね','いいだろう。受付で','Okay. Reception.'),
 'meetNo':('今は抜けられない','今は抜けられません','今は無理だ','今は無理よ','今は抜けられないな','Can\'t get away now.'),
 'meetSee':('じゃあ受付で','では受付で','受付で待つ','受付で待ってるわ','受付で待っているよ','See you at reception.'),
 'meetAsk':('受付で少し会えない？','受付で少し会えませんか','受付に来られるか','受付で少し会えない？','受付で少し会えないかね','Can we meet at reception?'),
 'inviteDate':('それってデートのお誘い？……いいよ','それはデートのお誘いですか？……いいですよ','……いいだろう。食堂で','あら、デートのお誘い？いいわよ','ほう、デートかね。いいだろう','Is that a date? ...Sure.'),
 'inviteYesOpp':('いいよ。食堂で待ってる','いいですよ。食堂で','いいだろう。食堂で','いいわ。食堂で待ってる','いいとも。食堂で','Sure. Dining room.'),
 'inviteYesSame':('いいね、行こう','いいですね、行きましょう','いいだろう','いいわね、行きましょ','いいね、行こう','Sounds good.'),
 'inviteNo':('ごめん、今夜は先約がある','すみません、今夜は先約が','今夜は無理だ','ごめんなさい、今夜は先約があるの','すまないね、今夜は先約がある','Sorry, I have plans.'),
 'inviteOpp':('ねえ、終わったら一緒にご飯どう？','終わったら、一緒にお食事どうですか？','終わったら飯でもどうだ','終わったら、ご飯ご一緒しない？','終わったら、一緒に食事でもどうかね','Dinner after this?'),
 'inviteSame':('終わったら一緒にご飯行かない？','終わったらご飯に行きませんか','終わったら飯に行くか','終わったらご飯に行かない？','終わったら食事でもどうかね','Grab dinner after this?'),
 'inviteGlad':('やった。じゃあ後で','うれしいです。では後で','後でな','うれしい。じゃあ後でね','うれしいね。では後で','Great. See you then.'),
 'inviteSad':('そっか。また今度','そうですか。また今度','そうか','そう。また今度ね','そうか。また今度だね','Okay. Another time.'),
 'leakHeard':('え、{a}が？……それ、本当？','{a}さんが、ですか？……本当なんですか','……{a}がか。本当だろうな','{a}が？……本当かしら','ほう、{a}さんがね。本当かね','{a}? ...Really?'),
 'leakFrown':('……それ、{a}が内緒で話したことじゃないの？人の秘密を回すのは、ちょっと','……それ、{a}さんが内緒で話したことでは？人の秘密を広めるのは感心しません','……人の秘密を軽々しく回すな','……それ、{a}の秘密でしょう？人に回すのは感心しないわ','……人の秘密を回すのは、感心しないね','...Isn\'t that something {a} told you in confidence? Not cool.'),
 'leakUse':('へえ、{a}と{b}がね。いいこと聞いた','へえ、{a}さんと{b}さんが。いいことを聞きました','{a}と{b}か。覚えておく','{a}と{b}がね。いいこと聞いたわ','ほう、{a}さんと{b}さんがね。覚えておこう','{a} and {b}, huh. Good to know.'),
 'leakWhoQ':('で、それ誰から聞いたの？','それで、どなたから聞いたんですか？','誰から聞いた','で、誰から聞いたの？','それで、誰から聞いたのかね','So who told you?'),
 'leakHideRe':('そっか。口は堅いんだね','そうですか。口は堅いんですね','そうか。口は堅いんだな','そう。口は堅いのね','そうか。口は堅いようだね','Okay. You keep your sources, then.'),
 'leakSourceRe':('{a}本人から？……じゃあ、あなたに話したことも回るんだ','{a}さん本人から？……では、あなたに話したことも回るんですね','本人からか。……お前に話すことは選ぶ','{a}本人から？……あなたに話すことは選ばないとね','本人からかね。……君に話すことは、少し選ぼう','From {a}? ...So what I tell you gets passed on too.'),
 'leakRumorRe':('噂か。……まあ、覚えておく','噂ですか。……覚えておきます','噂か。当てにはしない','噂ね。……覚えておくわ','噂かね。……頭の隅に置いておこう','A rumor, huh. I\'ll keep it in mind.'),
 'openNothing':('……やっぱり、なんでもない。話せてよかった','……やっぱり、何でもありません。話せてよかったです','……いや、いい。それだけだ','……やっぱりいいわ。話せてよかった','……いや、いいんだ。話せてよかったよ','...Never mind. Glad we talked.'),
 'openLaterRe':('うん、あとでね','はい、また後で','分かった。後でな','ええ、また後でね','ああ、また後で','Sure, later.'),
 'chatFineRe':('そっか。お互い、がんばろ','そうですか。お互い、がんばりましょう','そうか。お互いにな','そう。お互いにね','そうか。お互いにがんばろう','Okay. Hang in there.'),
 'chatNervousRe':('分かる。10億だもんね','分かります。10億ですからね','……無理もない','分かるわ。10億だものね','無理もないよ。10億だからね','I get it. A billion is a lot.'),
 'chatJustRe':('ふうん。ありがと','そうですか。ありがとうございます','……そうか','あら。ありがと','そうか。ありがとう','Huh. Thanks.'),
 'chatSorryRe':('……そう','……そうですか','……そうか','……そう','……そうかね','...Okay.'),
 'howDone':('こっちはもう答えを出したよ','こちらはもう答えを出しました','もう答えは出した','こっちはもう答えを出したわ','こちらはもう答えを出したよ','We\'ve already answered.'),
 'howStuck':('正直、迷ってる。そっちは？','正直、迷っています。そちらは？','迷っている。そっちは','正直、迷ってるわ。そっちは？','正直、迷っているよ。そちらは？','Honestly, we\'re torn. You?'),
 'howCool':('さあね。そっちは？','さあ、どうでしょう。そちらは？','言う理由がない。そっちは','さあね。そっちは？','さて、どうだろうね。そちらは？','Who knows. You?'),
 'howGoodRe':('へえ、余裕だね','へえ、余裕ですね','……そうか','あら、余裕ね','ほう、それは何より','Huh, must be nice.'),
 'howBadRe':('そっか。お互い大変だね','そうですか。お互い大変ですね','……お互いにな','そう。お互い大変ね','お互いに大変だね','Same boat, then.'),
 'howSecretRe':('ずるい。じゃあこっちも秘密','ずるいですね。では、こちらも秘密です','そうか。こっちも言わん','ずるいわね。じゃあ私も秘密','ははは、ではこちらも秘密だ','Fair. Then ours is too.'),
 'chat':('まあまあ。そっちは？','まあまあです。そちらは？','普通だ','まあまあね。あなたは？','まあまあだよ','Not bad. You?'),
 'chatWarm':('話しかけてくれてうれしい','話しかけてくださってうれしいです','……悪くない','話しかけてくれてうれしいわ','うれしいね','Glad you messaged.'),
 'chatCold':('……何か用？','……何かご用ですか','用件は','……何か用？','……何の用かね','...What is it?'),
 'chatAgain':('また連絡くれたね。どうしたの？','また連絡をくださいましたね。どうしました？','……またか。何だ','あら、また？どうしたの','また連絡をくれたのかね','Messaging me again? What\'s up?'),
 # 前の「調子どう？」に返していないまま、もう 1 通届いた（2026-12-06 本人の実機：2 通目に「また来てくれた」と返していた）
 'chatLate':('ごめん、さっきの返せてなかった。どうしたの？','すみません、さっきのにお返事できていませんでした。どうしました？','……すまん、返していなかったな。何だ','ごめんなさい、さっきの返してなかったわね。何？','すまないね、返すのが遅れた。どうしたんだい','Sorry, I never answered your last one. What\'s up?'),
 'chatWarm2':('こっちこそ','こちらこそ','……ああ','私もよ','私もだよ','Same here.'),
 'chatOpen':('今、大丈夫？','今、大丈夫ですか？','少しいいか','ねえ、今いい？','少しいいかね','Got a sec?'),
 'chatOpenWarm':('ねえ、ちょっと話そ','少しお話ししませんか','少し話そう','ねえ、少し話しましょ','少し話さないかね','Hey, let\'s talk.'),
 'pactAsk':('私の「{text}」に賛成してくれない？','私の「{text}」に賛成してもらえませんか','俺の「{text}」に賛成してくれ','私の「{text}」に賛成してくれない？','私の「{text}」に賛成してもらえないか','Back my "{text}"?'),
 'pactDone':('助かる。約束ね','助かります。約束ですよ','約束だ','うれしい。約束よ','ありがとう。約束だ','Thanks. It\'s a promise.'),
 'pactSwap':('……分かった。お互いにね','……分かりました。お互いに','……いいだろう。お互いにだ','……いいわ。お互いにね','……いいだろう、お互いに','...Fine. Both ways.'),
 'pactCold':('そっか。じゃあいい','そうですか。では結構です','そうか','そう。じゃあいいわ','そうか。分かった','Fine, forget it.'),
 'pitch':('答えが分かったら、教え合わない？','答えが分かったら、教え合いませんか','答えが分かったら教え合わないか','ねえ、答えが分かったら教え合わない？','答えが分かったら、教え合わないかね','Share answers once we know?'),
 'misfireOops':('ごめん、今の間違い。忘れて','すみません、今のは間違いです。忘れてください','今のは間違いだ。忘れろ','ごめんなさい、今のは間違い。忘れて','すまない、今のは間違いだ。忘れてくれ','Sorry, wrong person. Forget that.'),
 'misfireAdmit':('……{name}あて。内緒にしてね','……{name}さんあてです。内緒に','……{name}あてだ。黙っていてくれ','……{name}あてよ。内緒にしてね','……{name}あてだ。内緒にしておくれ','...It was for {name}. Keep it quiet.'),
 'misfireDodge':('何でもない。気にしないで','何でもありません','何でもない','何でもないわ','何でもないよ','Nothing. Never mind.'),
 'misfireThanks':('……ありがとう。助かる','……ありがとうございます','……恩に着る','……ありがとう。助かるわ','……ありがとう。助かるよ','...Thanks.'),
 'secretThanks':('ありがとう。あなただから話した','ありがとうございます。あなただからです','お前だから話した','あなただから話したのよ','君だから話したんだよ','Thanks. I told you because it\'s you.'),
 'secretWhy':('あなたなら、言わないと思ったから','あなたなら、言わないと思ったので','お前なら黙っていると思った','あなたなら黙っていてくれると思ったの','君なら黙っていると思ってね','I thought you\'d keep quiet.'),
 'secretLeaked':('あれ、作り話だったの。試したの。……もう話せない','あれは作り話でした。試したんです。……残念です','あれは作り話だ。試した。……もう信用しない','あれ、作り話だったのよ。試したの。……がっかり','あれは作り話だった。試させてもらったよ。……残念だ','That was made up. A test. ...Disappointing.'),
 'secretKept':('あの話、実は作り話。試してごめん。……黙っててくれてありがとう','あの話は作り話でした。試してすみません。黙っていてくださってありがとう','あの話は作り話だ。……黙っていてくれて助かった','あの話、作り話だったの。試してごめんなさい。黙っててくれてうれしい','あの話は作り話だったんだ。試してすまない。黙っていてくれてありがとう','That story was fake. Sorry for testing you. Thanks for keeping quiet.'),
 'crushThanks':('……ありがとう。がんばる','……ありがとうございます','……ああ','……ありがとう。がんばるわ','……ありがとう','...Thanks.'),
 'crushTease':('ちょっと、からかわないで','からかわないでください','からかうな','もう、からかわないで','からかわないでおくれ','Hey, don\'t tease.'),
 'crushWarned':('……分かってる','……分かっています','分かっている','……分かってるわよ','……分かっているよ','...I know.'),
 'dislikeAgree':('だよね。よかった、私だけじゃなくて','ですよね。私だけじゃなくてよかった','だろう','でしょう？よかった','そうだろう','Right? Glad it\'s not just me.'),
 'dislikeDefend':('……そうかな。見てみる','……そうでしょうか。見てみます','……そうか','……そうかしら','……そうかね','...Maybe.'),
 'dislikeShrug':('まあね','まあ、そうですね','まあな','まあね','まあ、そうだね','I guess.'),
 'rumorRelief':('よかった。信じる','よかった。信じます','信じよう','よかった。信じるわ','そうか。信じよう','Good. I believe you.'),
 'rumorLaugh':('笑いごとじゃないよ','笑いごとではないですよ','笑うな','笑いごとじゃないわよ','笑いごとではないよ','It\'s not funny.'),
 'rumorSource':('それは言えない。でも気をつけて','それは言えません。でも気をつけて','言えん。気をつけろ','言えないわ。でも気をつけて','それは言えない。気をつけなさい','Can\'t say. But be careful.'),
 'adviceBold':('……そうだね。言ってみる','……そうですね。言ってみます','……そうだな','……そうね。言ってみる','……そうだね','...Yeah. I\'ll say it.'),
 'adviceWait':('うん、もう少し見る','はい、もう少し見ます','そうだな','そうね。もう少し見る','そうだね','Yeah, I\'ll wait.'),
 'adviceMe':('本当？心強い','本当ですか？心強いです','……助かる','本当？うれしい','本当かね。心強い','Really? That helps.'),
 'jealousOk':('……なら、いい','……ならいいです','……ならいい','……ならいいわ','……ならいいよ','...Okay then.'),
 'jealousMelt':('……ずるい。そういうの','……ずるいです','……ずるいぞ','……ずるいわ、そういうの','……ずるいね','...That\'s not fair.'),
 'jealousHurt':('……そうだね。ごめん','……そうですね。すみません','……そうか','……そうね。ごめんなさい','……そうだね','...Right. Sorry.'),
}
for k,(b,p_,s_,l,el,e) in N.items(): put(f'cin.pm.n.{k}', b, p_, s_, l, el, e)
# 人ごとの言い回しを用意する族の、型の台詞（人の束が無い時に使う）
P = {
 'crush':('ねえ、ここだけの話。チーム{team}の{name}、ちょっと気になってる','ここだけの話ですが、チーム{team}の{name}さんが少し気になっていて','……チーム{team}の{name}が気になる','ここだけの話よ。チーム{team}の{name}、気になるの','ここだけの話だが、チーム{team}の{name}さんが気になってね','Between us: I kind of like {name} on team {team}.'),
 'dislike':('正直、{name}はちょっと苦手','正直に言うと、{name}さんは少し苦手です','{name}は苦手だ','正直、{name}は苦手なの','正直なところ、{name}さんは苦手でね','Honestly, {name} isn\'t my type of person.'),
 'rumor':('{name}が、あなたのことを「信用できない」って言ってた。本当？','{name}さんが、あなたのことを信用できないと言っていました。本当ですか？','{name}がお前を信用できないと言っていた。本当か','{name}があなたのこと、信用できないって言ってたわ。本当？','{name}さんが、君を信用できないと言っていた。本当かね','{name} says you can\'t be trusted. True?'),
 'advice':('相談していい？チームの話がまとまらなくて。どうしたらいいと思う？','相談してもいいですか。チームの話がまとまらなくて','相談だ。チームがまとまらない','相談させて。チームがまとまらないの','少し相談させてくれ。チームがまとまらなくてね','Can I ask you something? The team can\'t agree.'),
 'jealous':('最近、{name}とばっかり話してるね','最近、{name}さんとばかり話していますね','{name}とばかり話しているな','最近、{name}とばっかりね','最近は{name}さんとばかりだね','You\'ve been talking to {name} a lot.'),
 'misfire':('例の件、賛成で頼むね。{name}には言わないで','例の件、賛成でお願いしますね','例の件、賛成で頼む','例の件、賛成でお願いね','例の件、賛成で頼むよ','About our thing — back it. Don\'t tell anyone.'),
 'secret':('誰にも言わないで。実は{name}と、裏で約束してる','誰にも言わないでください。実は{name}さんと裏で約束しています','誰にも言うな。{name}と裏で約束している','誰にも言わないで。実は{name}と約束してるの','誰にも言わないでおくれ。実は{name}さんと約束していてね','Don\'t tell anyone: I have a secret deal with {name}.'),
}
for k,(b,p_,s_,l,el,e) in P.items(): put(f'cin.pm.n.{k}', b, p_, s_, l, el, e)
# 問い詰め：端末の件
put('cin.grill.topic.device', '{who}：会議室で、端末で誰かとやり取りしていた', e='{who}: was messaging someone on the device in the meeting room')
put('cin.grill.ask.device.soft', '{nameS}、さっき端末で誰と話してたの？', '{nameS}、さっき端末で誰と話していたんですか？', '{name}、端末で誰と話していた', '{nameS}、さっき端末で誰と話してたの？', '{nameS}、さっき端末で誰と話していたんだい', e='{name}, who were you messaging just now?')
put('cin.grill.ask.device.hard', '{nameS}、端末で誰とやり取りしてた？チームの話なら全部ここで言って', '{nameS}、端末で誰とやり取りしていたんですか。チームの話なら、ここで言ってください', '{name}、端末で誰と何を話した。全部言え', '{nameS}、端末で誰と話してたの？隠さないで', '{nameS}、端末で誰と何を話していたのか、ここで聞かせてもらおう', e='{name}, who were you messaging? If it\'s team business, say it here.')
put('cin.grill.re.deny.device', '誰とも話してない。見間違いだよ', '誰とも話していません。見間違いです', '誰とも話していない', '誰とも話してないわ。見間違いよ', '誰とも話していないよ', e='I wasn\'t messaging anyone.')
put('cin.grill.re.explain.device', 'ただの雑談。競技の話はしてない', 'ただの雑談です。競技の話はしていません', 'ただの雑談だ', 'ただのおしゃべりよ。競技の話はしてないわ', 'ただの世間話だよ', e='Just small talk. Nothing about the match.')
put('cin.grill.re.explain.hint', '聞いたとおりに言っただけ。食い違うなら、相手が嘘をついてる', '聞いたとおりに言いました。食い違うなら、相手の方が嘘です', '聞いたとおりだ。嘘なのは向こうだ', '聞いたとおりに言っただけよ。嘘なのは向こう', '聞いたとおりに言っただけだよ', e='I said what I heard. If it doesn\'t match, someone lied to me.')
put('cin.grill.re.admit.talk', '……ごめん。チーム{team}の{with}と端末でやり取りしてた。中身は大したことない', '……すみません。チーム{team}の{with}さんと端末でやり取りしていました', '……チーム{team}の{with}と話していた', '……ごめんなさい。チーム{team}の{with}と話してたの', '……すまない。チーム{team}の{with}さんと話していたよ', e='...Sorry. I was messaging {with} on team {team}.')

# 会場への組み込み（12-04）
put('cin.pm.meetWait', '{name}が受付で待っている（個別チャットの約束）', e='{name} is waiting at reception (as agreed in chat)')
put('cin.pm.meetHall', '{name}が、あなたのところへ来る（個別チャットの約束）', e='{name} is coming over to you (as agreed in chat)')
put('cin.pm.meetLeft', '{name}は受付で待ちきれず、戻っていった', e='{name} gave up waiting at reception')
put('cin.pm.face.hello', '来てくれたんだ。端末じゃ言いにくいこともあるし、ここで話そう', '来てくださったんですね。端末では言いにくいこともあるので、ここで', '来たか。端末では話せんこともある', '来てくれたのね。端末じゃ言えないこともあるし、ここで話しましょ', '来てくれたね。端末では言いにくい話もある、ここで話そう', e='You came. Some things are easier to say face to face.')
# 約束どおり受付で会えた時の、会った時だけの取り引き（2026-12-05 本人：会えたのに何も起きない）
put('cin.pm.face.offer', 'ここなら履歴も残らない。……ヒント、見せ合わない？', 'ここなら履歴も残りません。……ヒント、見せ合いませんか', '端末と違って、ここなら記録は残らん。ヒントを見せ合わないか', 'ここなら履歴も残らないわ。ヒント、見せ合わない？', 'ここなら記録も残らない。ヒントを見せ合わないかね', e='No chat log here. ...Want to show each other our hints?')
put('cin.pm.face.title', '{name}とヒントを見せ合う', e='Show hints with {name}')
put('cin.pm.face.note', '会って見せ合うヒントは、端末に残りません。相手が見せるのが本物とは限りません。', e='Hints shown face to face leave no record. Theirs may not be real.')
put('cin.pm.face.swap', '見せ合う（先にこちらのヒントを見せる）', e='Swap (show yours first)')
put('cin.pm.face.swapHint', '本物を見せても、別の言葉を見せてもいい', e='You can show the real one or a different word')
put('cin.pm.face.listen', '向こうのだけ聞く', e='Just hear theirs')
put('cin.pm.face.listenHint', '仲が良くないと断られる', e='They may refuse unless you are close')
put('cin.pm.face.no', 'やめておく', e='Not this time')
put('cin.pm.face.declined', 'そっか。じゃあ、また', 'そうですか。では、また', 'そうか。ならいい', 'そう。じゃあ、また今度ね', 'そうかね。では、またの機会に', e='Okay. Another time, then.')
put('cin.pm.face.noFree', '自分のは見せないで、こっちのだけ？それはずるいよ', 'ご自分のは見せずに、こちらのだけですか？それはちょっと', 'こっちだけ見せろと？それは通らん', '自分のは見せないで、私のだけ？それは虫がよすぎるわ', 'こちらのだけ聞こうというのは、少し虫がいいね', e='Mine but not yours? That\'s not fair.')
put('cin.pm.face.show', 'じゃあ、こっちのも。「{text}」', 'では、こちらのも。「{text}」です', 'こっちのは「{text}」だ', 'じゃあ、私のも。「{text}」よ', 'では、こちらのも。「{text}」だ', e='Then here\'s ours: "{text}".')
put('cin.pm.face.freeOk', '……今回だけね。こっちのは「{text}」', '……今回だけですよ。こちらのは「{text}」です', '……一度だけだ。「{text}」', '……今回だけよ。私のは「{text}」', '……今回だけだよ。こちらのは「{text}」だ', e='...Just this once. Ours is "{text}".')
put('cin.pm.n.clueSend', '約束どおり。うちのヒントは「{text}」だった', '約束どおりお伝えします。こちらのヒントは「{text}」でした', 'こっちのヒントは「{text}」だ', '約束どおりよ。うちのヒントは「{text}」', '約束どおりだ。こちらのヒントは「{text}」だったよ', e='As promised: our hint was "{text}".')
put('cin.pm.n.tipSend', '答え、たぶん「{text}」。ほかの人には内緒ね', '答えは、たぶん「{text}」です。ほかの方には内緒で', '答えは「{text}」だ。黙っておけ', '答え、たぶん「{text}」よ。内緒ね', '答えは、おそらく「{text}」だよ。内緒にね', e='The answer is probably "{text}". Keep it quiet.')
put('cin.qgo.toast', 'お題が出る。{room}へ', e='A new topic is up. Go to {room}.')
put('cin.qgo.arrow', '{room}へ', e='To {room}')

# 誠意を見せに受付へ（12-04 本人：モテる自覚のある人は、異性からの誘いにまず誠意を求める）
put('cin.pm.r.proveGo', '行く。受付で待ってて', e='I\'ll come. Wait for me at reception.')
put('cin.pm.r.proveNo', 'そこまでは、ちょっと', e='That\'s a bit much.')
put('cin.pm.tag.meet', '会う', e='Meet')
put('cin.pm.sys.prove', '誠意を見せに、受付へ行く約束をした（人目がある）', e='You agreed to go to reception to show you\'re serious (people may see).')
put('cin.pm.proveGo', '{name}に誠意を見せに、受付へ（仲間に見られるかもしれない）', e='Go to reception to show {name} you\'re serious (teammates may see).')
put('cin.pm.n.proveAsk', '誘ってくれるのはうれしい。でも、そういう誘いは多いんだ。本気なら、受付まで来て', '誘っていただけるのはうれしいです。でも、そういうお誘いは多くて。本気なら、受付まで来てください', '誘いは多い。本気なら受付まで来い', 'うれしいわ。でも、そういう誘いは多いの。本気なら、受付まで来て', '誘いはありがたい。だが、そういう話は多くてね。本気なら、受付まで来てくれ', e='Thanks, but I get a lot of invitations. If you mean it, come to reception.')
put('cin.pm.n.proveWait', 'じゃあ、受付で', 'では、受付で', '受付で待つ', '受付で待ってるわ', '受付で待っているよ', e='See you at reception.')
put('cin.pm.n.proveNoSad', 'そっか。その程度か', 'そうですか。その程度なんですね', 'そうか。その程度か', 'そう。その程度なのね', 'そうか。その程度かね', e='I see. That\'s all it was.')
put('cin.pm.n.proveTested', 'ごめん、試した。来てくれる人かどうか見たかったんだ。……今夜、食事に行こう', 'すみません、試しました。来てくださる方か見たかったんです。……今夜、食事に行きましょう', '試した。来たな。……今夜、付き合う', 'ごめんなさい、試したの。来てくれる人か見たかった。……今夜、食事しましょ', 'すまない、試したんだ。来てくれるか見たくてね。……今夜、食事に行こう', e='Sorry, I was testing you. You came. ...Dinner tonight?')
put('cin.pm.n.proveNoShow', '来なかったね', '来てくださいませんでしたね', '来なかったな', '来なかったわね', '来なかったね', e='You didn\'t come.')
put('cin.pm.n.proveRivalWin', '{name}には悪いけど、今夜はあなたと行く。さっきはごめん', '{name}さんには悪いですが、今夜はあなたと。さっきはすみません', '{name}には悪いが、今夜はお前とだ', '{name}には悪いけど、今夜はあなたと。さっきはごめんなさい', '{name}さんには悪いが、今夜は君とだ。さっきはすまなかった', e='Sorry to {name}, but tonight I\'m going with you.')
put('cin.pm.n.proveRivalLose', 'ごめん、今夜は{name}と約束した。来てくれたのはうれしかった', 'すみません、今夜は{name}さんと約束しました。来てくださったのはうれしかったです', '今夜は{name}とだ。来たことは覚えておく', 'ごめんなさい、今夜は{name}と。来てくれたのはうれしかったわ', 'すまない、今夜は{name}さんとだ。来てくれたのはうれしかったよ', e='Sorry, tonight I\'m going with {name}. I was glad you came, though.')
put('cin.pm.face.proveOk', '本当に来たんだ。人目もあるのに。……合格。今夜、食事に行こう', '本当に来てくださったんですね。人目もあるのに。……今夜、食事に行きましょう', '来たな。人目も構わずか。……今夜、付き合う', '本当に来たのね。人目もあるのに。……合格よ。今夜、食事しましょ', '本当に来てくれたね。人目もあるのに。……今夜、食事に行こう', e='You really came, with people watching. ...Dinner tonight, then.')
put('cin.pm.face.proveRival', 'あ……{name}も来たんだ。……気まずいね', 'あ……{name}さんもいらしたんですね。……気まずいですね', '……{name}も来たか。気まずいな', 'あら、{name}も来たの。……困ったわね', '……{name}さんも来たのか。気まずいね', e='Oh... {name} came too. Awkward.')

# チームの議論（12-04 本人「指摘で終わらずチームが議論。10 億かかってるのに怒る。打開策もある」）
D = {
 'cin.deb.stakes.0': ('ちょっと待って。10億かかってるんだよ？誰と何してたのか、はっきりさせよう', 'お待ちください。10億がかかっているんです。何をしていたのか、はっきりさせましょう', '待て。10億がかかっている。はっきりさせろ', 'ちょっと待って。10億かかってるのよ？はっきりさせましょ', '待ちなさい。10億がかかっているんだ。はっきりさせよう', 'Hold on. A billion is on the line. Let\'s get this straight.'),
 'cin.deb.stakes.1': ('こっちは本気でやってるんだけど。裏でこそこそされると、全部崩れる', 'こちらは本気でやっています。裏で動かれると、全部崩れます', '本気でやっている。裏で動かれると全部崩れる', '私たち本気なのよ。裏でこそこそされたら全部台無し', 'こちらは真剣なんだ。裏で動かれては全部が崩れる', 'We\'re serious here. Sneaking around ruins everything.'),
 'cin.deb.stakes.2': ('{nameS}、それ、チームのためって言える？', '{nameS}、それはチームのためだと言えますか？', '{name}、それはチームのためか', '{nameS}、それ、チームのためって言える？', '{nameS}、それはチームのためだと言えるかね', '{name}, can you say that was for the team?'),
 'cin.deb.many.0': ('さっきから端末ばっかり見てるよね。{n}回目だよ', 'さっきから端末ばかり見ていますよね。{n}回目です', '端末を見るのは{n}回目だ', 'さっきから端末ばっかりよね。{n}回目よ', '端末を見るのは、これで{n}回目だね', 'You\'ve been on the device the whole time. That\'s {n} times.'),
 'cin.deb.many.1': ('相談中に何回も端末触ってるの、みんな気づいてるから', '相談中に何度も端末を触っているの、皆さん気づいていますよ', '相談中に何度も端末を触っている。皆、見ている', '相談中に何回も端末いじってるの、みんな見てるわよ', '相談の最中に何度も端末を触っている。皆、気づいているよ', 'Everyone has noticed you checking the device during the talk.'),
 'cin.deb.many.2': ('ねえ、こっちの話聞いてる？ずっと誰かとやり取りしてるでしょ', 'あの、こちらの話を聞いていますか？ずっと誰かとやり取りしていますよね', '聞いているのか。ずっと誰かとやり取りしているな', 'ねえ、聞いてる？ずっと誰かとやり取りしてるでしょ', 'こちらの話は聞いているかね。ずっと誰かとやり取りしているだろう', 'Are you even listening? You\'ve been messaging someone this whole time.'),
 'cin.deb.broke.0': ('さっき「全部ここで出す」って言ったよね？また端末？', 'さっき「全部ここで出す」と言いましたよね？また端末ですか', '「全部出す」と言ったはずだ。また端末か', '「全部ここで出す」って言ったわよね？また端末？', '「全部ここで出す」と言ったはずだがね。また端末かい', 'You said you\'d share everything here. The device again?'),
 'cin.deb.broke.1': ('約束したばっかりだよね。もう信用できない', '約束したばかりですよね。もう信用できません', '約束したばかりだ。もう信用できん', '約束したばっかりよね。もう信用できないわ', '約束したばかりだろう。もう信用できないよ', 'You just promised. I can\'t trust you anymore.'),
 'cin.deb.broke.2': ('二回目はないって言ったはず', '二度目はない、と言いましたよね', '二度目はないと言った', '二度目はないって言ったわよね', '二度目はない、と言ったはずだよ', 'I said there wouldn\'t be a second time.'),
 'cin.deb.pile.0': ('同感。勝ったら10億だよ？ここで足を引っ張られたくない', '同感です。勝てば10億です。ここで足を引っ張られたくありません', '同感だ。足を引っ張るな', '私も同じ。10億の前で足を引っ張られたくないわ', '同感だね。ここで足を引っ張られては困る', 'Agreed. With a billion at stake, don\'t drag us down.'),
 'cin.deb.pile.1': ('正直、私も気になってた。{nameS}、何を隠してるの？', '正直、私も気になっていました。{nameS}、何を隠しているんですか', '俺も気になっていた。{name}、何を隠している', '正直、私も気になってたの。{nameS}、何を隠してるの？', '実は私も気になっていた。{nameS}、何を隠しているのかね', 'Honestly, it bothered me too. {name}, what are you hiding?'),
 'cin.deb.pile.2': ('このままだと、{nameS}の案には乗れないよ', 'このままでは、{nameS}の案には乗れません', 'このままでは{name}の案には乗れん', 'このままだと、{nameS}の案には乗れないわ', 'このままでは、{nameS}の案には乗れないね', 'Like this, I can\'t back {name}\'s pick.'),
 'cin.deb.defend.0': ('まあまあ。{nameS}だって勝つために動いてるんでしょ', 'まあまあ。{nameS}も勝つために動いているんですよ', '落ち着け。{name}も勝つために動いている', 'まあまあ。{nameS}だって勝つために動いてるのよ', 'まあまあ。{nameS}も勝つために動いているんだろう', 'Easy. {name} is trying to win too.'),
 'cin.deb.defend.1': ('責めるより、何を聞いてきたか聞いた方が早くない？', '責めるより、何を聞いてきたか聞いた方が早いと思います', '責める前に、何を掴んだか聞け', '責めるより、何を聞いてきたか聞いた方が早いわよ', '責めるより、何を掴んできたか聞く方が早いよ', 'Instead of blaming, why not ask what they found out?'),
 'cin.deb.defend.2': ('ここで仲間割れしたら、ほかのチームの思うつぼだよ', 'ここで仲間割れしたら、ほかのチームの思うつぼです', '仲間割れすれば、ほかのチームが得をする', 'ここで仲間割れしたら、ほかのチームの思うつぼよ', 'ここで仲間割れすれば、ほかのチームの思うつぼだね', 'If we split now, the other teams win.'),
 'cin.deb.rule.0': ('じゃあ決めよう。端末で聞いたことは、全部ここで出す。それでどう？', 'では決めましょう。端末で聞いたことは全部ここで出す。いかがですか', '決めよう。端末で聞いたことは全部ここで出す', 'じゃあ決めましょ。端末で聞いたことは全部ここで出すの', 'では決めよう。端末で聞いたことは、全部ここで出す。どうかね', 'Let\'s make a rule: anything from the device gets shared here.'),
 'cin.deb.rule.1': ('疑い合ってても時間の無駄。外と話すなら、中身を共有。それだけ決めよう', '疑い合っていても時間の無駄です。外と話すなら中身を共有。それだけ決めましょう', '疑い合うのは無駄だ。外と話すなら共有。それだけだ', '疑い合ってても無駄よ。外と話すなら中身を共有。それだけ', '疑い合っていても時間の無駄だ。外と話すなら中身を共有しよう', 'Suspicion wastes time. Talk outside if you want, but share it.'),
 'cin.deb.out.shareClue': ('わかった、全部出す。チーム{team}の{from}から、ヒントは「{text}」って聞いた。本物かは分からない', 'わかりました、全部出します。チーム{team}の{from}さんから、ヒントは「{text}」と聞きました', '全部出す。チーム{team}の{from}から、ヒントは「{text}」だと聞いた', 'わかった、全部出すわ。チーム{team}の{from}から、ヒントは「{text}」って聞いたの', '全部出そう。チーム{team}の{from}さんから、ヒントは「{text}」だと聞いた', 'Fine, here\'s everything: {from} (team {team}) said their hint is "{text}".'),
 'cin.deb.out.shareTip': ('チーム{team}の{from}が、答えは「{text}」だって。嘘かもしれないけど', 'チーム{team}の{from}さんが、答えは「{text}」だと。嘘かもしれません', 'チーム{team}の{from}が、答えは「{text}」だと言った', 'チーム{team}の{from}が、答えは「{text}」だって。嘘かもしれないけど', 'チーム{team}の{from}さんが、答えは「{text}」だと言っていた', '{from} (team {team}) says the answer is "{text}". Could be a lie.'),
 'cin.deb.out.rule': ('わかった、乗る。これからは端末で聞いたことは全部ここで出す', 'わかりました。これからは端末で聞いたことを全部ここで出します', 'わかった。これからは全部ここで出す', 'わかったわ。これからは全部ここで出す', 'わかった。これからは全部ここで出そう', 'Okay. From now on, I\'ll share everything here.'),
 'cin.deb.out.justify': ('ほかのチームの様子を探ってただけ。チームのためだよ', 'ほかのチームの様子を探っていただけです。チームのためです', '探りを入れていただけだ。チームのためだ', 'ほかのチームの様子を探ってただけよ。チームのため', 'ほかのチームの様子を探っていただけだよ。チームのためさ', 'I was just feeling out the other teams. For us.'),
 'cin.deb.out.counter': ('それを言うなら、{nameS}だってさっき外の人と会ってたよね', 'それを言うなら、{nameS}もさっき外の人と会っていましたよね', 'それなら{name}もさっき外の人と会っていた', 'それを言うなら、{nameS}だってさっき外の人と会ってたわよね', 'それを言うなら、{nameS}もさっき外の人と会っていただろう', 'If we\'re doing this, {name} was meeting outsiders too.'),
 'cin.deb.out.sorry': ('ごめん。軽はずみだった。もう勝手なことはしない', 'すみません。軽率でした。もう勝手なことはしません', '……悪かった。もう勝手はしない', 'ごめんなさい。軽はずみだったわ。もう勝手なことはしない', 'すまない。軽率だった。もう勝手なことはしないよ', 'Sorry. That was careless. I won\'t go solo again.'),
 'cin.deb.out.firm': ('誰と話そうと自由でしょ。結果を出せばいい', '誰と話そうと自由です。結果を出せばいいはずです', '誰と話そうが勝手だ。結果を出す', '誰と話そうと私の自由よ。結果を出せばいいでしょ', '誰と話そうと自由だろう。結果で示すよ', 'Who I talk to is my business. Results are what count.'),
 'cin.deb.end.ok': ('……わかった。今回は信じる', '……わかりました。今回は信じます', '……わかった。今回は信じる', '……わかったわ。今回は信じる', '……わかった。今回は信じよう', '...Fine. I\'ll trust you this time.'),
 'cin.deb.end.share': ('それ、使える。最初から言ってよ', 'それは使えます。最初から言ってください', '使える。最初から言え', 'それ、使えるわ。最初から言ってよ', 'それは使えるね。最初から言ってくれればよかった', 'That\'s useful. Should\'ve said so from the start.'),
 'cin.deb.end.rule': ('じゃあ、それで。次はないからね', 'では、それで。次はありませんよ', 'それでいい。次はない', 'じゃあ、それで。次はないわよ', 'では、それで。次はないよ', 'Then that\'s settled. No next time.'),
 'cin.deb.end.ng': ('……納得はしてないから', '……納得はしていませんから', '……納得はしていない', '……納得はしてないわよ', '……納得はしていないからね', '...I\'m not convinced.'),
 'cin.deb.end.firm': ('そういう態度なら、こっちも好きにやらせてもらう', 'そういう態度なら、こちらも好きにやらせてもらいます', 'その態度なら、こちらも好きにやる', 'そういう態度なら、こっちも好きにやらせてもらうわ', 'そういう態度なら、こちらも好きにやらせてもらうよ', 'With that attitude, we\'ll do as we please too.'),
}
for k,(b,p_,s_,l,el,e) in D.items(): put(k, b, p_, s_, l, el, e)
put('cin.deb.nameS', '{name}さん', e='{name}')
put('cin.deb.heroTitle', 'チームが荒れている。どうする？', e='The team is heated. What do you do?')
put('cin.deb.heroNote', '空気：{heat}　（収まらないと、仲間はあなたの案を支持しにくく、あなたの報告を信じにくくなる）', e='Mood: {heat} (if it doesn\'t settle, teammates will back your picks and believe your reports less)')
put('cin.deb.heat.hi', '険悪', e='hostile'); put('cin.deb.heat.mid', 'ぎすぎす', e='tense'); put('cin.deb.heat.lo', '少しざわつく', e='uneasy')
put('cin.deb.opt.share', '聞いたことを、全部ここで出す', e='Share everything you heard')
put('cin.deb.opt.rule', '取り決めに乗る（端末で聞いたことは共有）', e='Agree to the rule (share what you hear)')
put('cin.deb.opt.justify', 'チームのために探っていたと言う', e='Say you were scouting for the team')
put('cin.deb.opt.counter', '相手にも怪しい所があると突き返す', e='Point out someone else\'s suspicious move')
put('cin.deb.opt.sorry', '謝る', e='Apologize')
put('cin.deb.opt.firm', '突っぱねる', e='Refuse to explain')
put('cin.deb.optHint.share', '中身があれば一番効く。受け取ったヒントや答えがチームに渡る', e='Works best if you have something. Your team gets what you received.')
put('cin.deb.optHint.rule', 'その場は収まりやすい。破ると次はもっと荒れる', e='Calms things. Breaking it later is worse.')
put('cin.deb.optHint.justify', '裏付けが無いと通りにくい', e='Hard to sell without proof.')
put('cin.deb.optHint.counter', '矛先は変わるが、言われた人とは気まずくなる', e='Shifts the heat, but sours things with that person.')
put('cin.deb.optHint.sorry', '収まりやすいが、次は取り決めを守る前提になる', e='Calms things, but you\'re now held to the rule.')
put('cin.deb.optHint.firm', '強気な時だけ通る。外すと仲間が離れる', e='Only works from strength. Otherwise, the team turns away.')
put('cin.deb.joinTitle', '{name}をめぐって、チームが荒れている', e='The team is arguing over {name}')
put('cin.deb.join.press', '追及に加わる', e='Join in pressing them')
put('cin.deb.join.cover', 'かばう', e='Defend them')
put('cin.deb.join.watch', '黙って見る', e='Stay out of it')
put('cin.deb.joinHint.press', '{name}との仲は冷えるが、チームの空気には乗れる', e='Cools things with {name}, but you side with the room.')
put('cin.deb.joinHint.cover', '{name}には大きな借りになる。空気は和らぐ', e='{name} will owe you. Calms the room.')
put('cin.deb.hero.press', '私も聞きたい。{name}、何してたの？', e='I want to know too. {name}, what were you doing?')
put('cin.deb.hero.cover', '待って。{name}を責めても答えは出ないよ', e='Wait. Blaming {name} won\'t get us the answer.')
put('cin.deb.out.silly', '……正直に言う。{emily}としりとりしてた', e='...Honestly? I was playing word chain with {emily}.')
put('cin.deb.end.sillyEmily', 'ごめんなさい、私が誘ったの……', 'すみません、私が誘ったんです……', '……誘ったのは俺だ', 'ごめんなさい、私が誘ったの……', '誘ったのは私なんだ。すまないね')
put('cin.deb.end.sillyLaugh', '……しりとり？ちょっと、真面目に聞いて損した。……相談中はやめてね', '……しりとり、ですか。真面目に聞いて損しました。相談中はやめてください', '……しりとりだと？……相談中はやめろ', '……しりとり？ふふ、真面目に聞いて損したわ。相談中はやめてね', '……しりとりかい。ははは。相談中はやめておくれ')
put('cin.deb.end.sillyAngry', '……は？10億かかってるんだけど。相談中にしりとり？', '……10億がかかっているんですよ。相談中にしりとりですか', '……10億かかってるんだぞ。ふざけるな', '……10億かかってるのよ？相談中にしりとり？', '……10億がかかっているんだよ。相談中にしりとりとはね')
put('cin.deb.opt.silly', '正直に言う：{emily}としりとりしてた', e='Come clean: you were playing word chain with {emily}')
put('cin.deb.optHint.silly', '仲がいいと笑って収まる。そうでなければ怒られる。相談中はやめる取り決めになる', e='Laughed off if they like you; otherwise they get mad. You agree to stop during consults.')
put('cin.meet.chance.0', 'あ、偶然。……そっちも買い出し？', 'あ、偶然ですね。……そちらも買い出しですか', '……偶然だな。買い出しか', 'あら、偶然ね。そっちも買い出し？', 'おや、偶然だね。君も買い出しかい')
put('cin.meet.chance.1', 'ここで会うと思わなかった。……ちょっとだけ話す？', 'ここで会うとは思いませんでした。……少し話しますか', '……ちょうどいい。少し話すか', 'ここで会うなんてね。……少しだけ話す？', 'ここで会うとはね。……少し話そうか')
put('cin.meet.chance.2', '……あ。見なかったことにして', '……見なかったことにしてください', '……見なかったことにしろ', '……あら。見なかったことにして', '……おや。見なかったことにしておくれ')
put('cin.pm.deviceBubble', '（端末を打っている）', e='(typing on the device)')
# 端末を受け取った時のプロフィール写真（2026-12-04）
put('cin.pm.shot.title', 'プロフィール写真', e='Profile photo')
put('cin.pm.shot.ready', '端末のカメラが、あなたの顔に向いた', e='The device camera turns to your face')
put('cin.pm.shot.done', 'カシャッ。プロフィールに登録しました', e='Click. Saved to your profile')
put('cin.pm.shot.others', 'ほかの {n} 人の写真も届きました。個別チャットにはこの顔が出ます', e='Photos of the other {n} arrived too. These faces show in private chat')
# 個別チャットの私的な話（2026-12-04 本人）：相談中に振ると後回しにする人がいる・相談が終わったら向こうから続き
N_LATER = {
 'later':('今は試合中でしょ。その話は後でね','今は試合中ですよ。そのお話は後で','今は試合中だ。後にしろ','今は試合中でしょう？その話は後でね','今は試合の最中だ。その話は後にしよう','We\'re mid-match. Later.'),
 'laterInvite':('試合中に誘う？答えが出てから、もう一回聞いて','試合中にお誘いですか？答えが出てから、もう一度聞いてください','試合中に誘うな。答えが出てからにしろ','試合中に誘うの？答えが出てから、もう一度誘って','試合の最中に誘うとはね。答えが出てから、もう一度聞いておくれ','Asking me out mid-match? Ask again once we have an answer.'),
 'laterBack':('さっきの話、今なら聞けるよ','さっきのお話、今なら聞けますよ','さっきの話、今なら聞く','さっきの話、今なら聞けるわよ','さっきの話、今なら聞けるよ','About earlier, I can talk now.'),
 'laterBackInvite':('さっきのご飯の話、まだ有効？','さっきのお食事のお話、まだ有効ですか？','さっきの飯の話、まだ生きているか','さっきのご飯のお誘い、まだ有効？','さっきの食事の話は、まだ生きているかね','Is that dinner offer still on?'),
}
for k,(b,p_,s_,l,el,e) in N_LATER.items(): put(f'cin.pm.n.{k}', b, p_, s_, l, el, e)
# 最終回答の後に端末を使い続けると、仲間が「誰と？」と聞く（2026-12-04 本人）
put('cin.who.ask', '答えはもう出たのに、さっきから誰と連絡してるの？', '答えはもう出たのに、さっきから誰と連絡しているんですか？', '答えは出たはずだ。さっきから誰と連絡している', '答えはもう出たのに、さっきから誰とやり取りしてるの？', '答えはもう出たのに、さっきから誰と連絡しているんだい', e='We already answered. Who have you been messaging?')
put('cin.who.title', '{name}に聞かれた', e='{name} is asking you')
put('cin.who.note', '答えを出した後なので、相談の邪魔にはなっていません。どう答えますか？', e='You already answered, so you are not holding up the team. How do you reply?')
put('cin.who.honest', '正直に言う：{with}（チーム{team}）と', e='Tell the truth: {with} (team {team})')
put('cin.who.honestHint', '相手が別のチームだと、少し疑われる', e='A little suspicious if they are on another team')
put('cin.who.dodge', 'ごまかす：「ちょっと調べ物」', e='Cover it up: "Just looking something up"')
put('cin.who.dodgeHint', '見抜かれると、信頼を大きく失う', e='If they see through it, you lose a lot of trust')
put('cin.who.show', '画面を見せる', e='Show the screen')
put('cin.who.showHint', 'ただの雑談なら疑いが晴れる。ヒントのやり取りがあれば、それも見られる', e='Clears you if it was small talk. Any hint trading will be seen too')
put('cin.who.hero.honest', '{with}と話してた。チーム{team}の', e='I was talking with {with}, from team {team}.')
put('cin.who.hero.honestMate', '{with}と。チームの中の話だよ', e='With {with}. Team stuff.')
put('cin.who.hero.dodge', 'ちょっと調べ物。気にしないで', e='Just looking something up. Don\'t worry.')
put('cin.who.hero.show', 'ほら、見ていいよ', e='Here, take a look.')
WHO = {
 'mateTease':('{with}と？同じチームなのに、わざわざ端末？仲いいね','{with}さんとですか？同じチームなのに端末で？仲がいいんですね','{with}とか。同じチームなら口で話せ','{with}と？同じチームなのに端末で？仲がいいのね','{with}さんとかね。同じチームなのに端末とは、仲がいいね','{with}? Same team and you still text? Cute.'),
 'otherOk':('チーム{team}の{with}と……。答えは出した後だし、まあいいけど','チーム{team}の{with}さんと……。答えを出した後ですし、まあいいですけど','{with}と、か。答えの後なら文句は言わんが、覚えておく','{with}と……。答えの後だから、まあいいけど','{with}さんと、か。答えの後なら構わないが、覚えておこう','{with} from team {team}... Well, we already answered. Fine.'),
 'dodgeBelieve':('ふーん……ならいいけど','そうですか……ならいいんですけど','……そうか','ふうん……ならいいけど','……そうかね','Hm... if you say so.'),
 'dodgeCaught':('嘘。さっきから誰かと話してたでしょ。隠すってことは、何かあるんだ','嘘ですよね。さっきから誰かと話していました。隠すということは、何かあるんですね','嘘だな。隠すなら、何かあるということだ','嘘ね。隠すってことは、何かあるのよね','嘘だね。隠すということは、何かあるのだろう','That\'s a lie. If you\'re hiding it, something\'s up.'),
 'showPrivate':('……ほんとに雑談だ。疑ってごめん','……本当に雑談ですね。疑ってすみません','……ただの雑談か。悪かった','……本当に雑談ね。疑ってごめんなさい','……ただの雑談だね。疑ってすまなかった','...Just small talk. Sorry I doubted you.'),
 'showMatch':('え、ヒントのやり取りまでしてたの？聞いてないんだけど','えっ、ヒントのやり取りまでしていたんですか？聞いていませんよ','ヒントのやり取りまでしていたのか。聞いていないぞ','ヒントのやり取りまでしてたの？聞いてないわよ','ヒントのやり取りまでしていたのかね。聞いていないよ','You were trading hints too? Nobody told us.'),
}
for k,(b,p_,s_,l,el,e) in WHO.items(): put(f'cin.who.re.{k}', b, p_, s_, l, el, e)
import os as _os0
for _f0 in ('pm_tree.py', 'shiri.py'): exec(open(_os0.path.join(_os0.path.dirname(_os0.path.abspath(__file__)), _f0), encoding='utf-8').read())
en['_note'] = 'Team chat (questioning teammates). 2026-12-04.'
def dump(d, path):
    with open(path, 'w', encoding='utf-8') as f:
        f.write('{\n' + ',\n'.join(f' {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}' for k, v in d.items()) + '\n}\n')
dump(ja, 'src/locales/ja/chat.json'); dump(en, 'src/locales/en/chat.json')
print(len(ja), len(en))
