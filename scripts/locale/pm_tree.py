# 個別チャットの「広がる会話」（2026-12-04 本人「指摘されたらそうなるよな、くらいから、まだそこまで会話が広がるの、という作り込み。ほかのイベントも」）。
# gen_chat.py から exec される（put と ja が使える）。src/data/pm_tree.json（会話の形）と、chat.json の文を作る。
#
# 形：
#  nodes  … NPC の問いかけ（act 'n.t.<node>'）への主人公の選択肢。選んだ物ごとに、条件つきの返事の枝（上から最初に合う物）
#  follow … 今までの 1 往復の返事（act 'r.cheer' など）の後に続ける、NPC のもう一言と問いかけ
#  talk   … 人ごとの雑談の話題（「話せてうれしい」の後に、その人らしい話を振ってくる。1 試合で 1 話題ずつ）
#  cbs    … 後で蒸し返す（次のお題になったら、その人から「さっきの件」を持ち出す）
# 条件：like / trust / romance / honest / scheme / dom（その値以上）、likeMax（以下）、opp（異性）、pair（話に出た人 → その人の好意が以上）、roll（その確率で）
import json as _json, os as _os

NODES, FOLLOW, TALK, CBS = {}, {}, {}, {}

def L(key, base, polite=None, stern=None, lady=None, elder=None):
    put('cin.pm.n.t.' + key, base, polite, stern, lady, elder)
    return key

def O(id, tag, text, *to, **cond):
    put('cin.pm.r.t.' + id, text)
    d = {'id': id, 'tag': tag, 'to': list(to)}
    if cond: d['if'] = cond
    return d

def B(*say, ask=None, rel=None, relName=None, cb=None, fx=None, **cond):
    d = {'say': list(say)}
    if fx: d['fx'] = fx
    if ask: d['ask'] = ask
    if rel: d['rel'] = rel
    if relName: d['relName'] = relName
    if cb: d['cb'] = cb
    if cond: d['if'] = cond
    return d

def node(name, *opts): NODES[name] = list(opts)
def follow(act, *brs): FOLLOW[act] = list(brs)
def cb(name, *brs): CBS[name] = list(brs)

# ======================= 推しの話（crush） =======================
L('crushHowQ', 'ほんと？……じゃあさ、どうやって話しかけたらいいと思う？', '本当ですか？……どう話しかけたらいいと思います？', '……で、どう声をかければいい', 'ほんと？……ねえ、どう声をかけたらいいと思う？', 'そうかい。……どう声をかけたものかね')
L('crushMealYes', '食事……！いきなりだけど、やってみようかな', '食事、ですか。……やってみます', '……食事か。悪くない', '食事？……ふふ、やってみようかしら', '食事か。……若い人の真似をしてみようかね')
L('crushMealNo', 'いきなり食事は無理だって……', 'いきなり食事は、さすがに……', 'いきなりそれは無理だ', 'いきなり食事は、ちょっとね……', 'いきなりは、さすがに照れるよ')
L('crushBrokerYes', 'え、ほんと！？……変なこと言わないでよ？', '本当ですか。……変なことは言わないでくださいね', '……頼む。余計なことは言うなよ', 'ほんと？……変なこと言ったら怒るわよ', 'ありがたいね。……お手柔らかに頼むよ')
L('crushNaturalRe', 'それが一番むずかしいんだって……でも、ありがと', 'それが一番難しいんです。……でも、ありがとうございます', '……それができれば苦労しない', 'それが一番むずかしいのよ。……でも、ありがと', 'それが一番難しいんだよ。……ありがとう')
follow('r.cheer', B('crushHowQ', ask='crushHow'))
node('crushHow',
     O('crushMeal', 'push', '食事に誘ってみたら？', B('crushMealYes', rel={'like': 2}, cb='crushTried', romance=50), B('crushMealNo', rel={'like': 1}, cb='crushTried', roll=0.5), B('crushMealNo', rel={'like': 1})),
     O('crushBroker', 'help', '私から{name}に話をふっておくよ', B('crushBrokerYes', rel={'like': 4, 'trust': 2}, cb='crushBroker')),
     O('crushNatural', 'calm', '普通に話せばいいと思う', B('crushNaturalRe', rel={'like': 1}, cb='crushTried')))

L('cbCrushGood', '聞いて！{name}と少し話せた。……思ったより、いい感じだったかも', '聞いてください。{nameS}と少し話せました。……悪くなかった、と思います', '……{name}と話した。悪くなかった', '聞いて。{name}と少し話せたの。……思ったより、いい感じだったわ', '聞いておくれ。{nameS}と少し話せたよ。……いい時間だった')
L('cbCrushBad', '{name}と話してみたけど……なんか、ほかの人と仲よさそうだった', '{nameS}と話してみましたが……ほかの人と親しそうでした', '……{name}と話した。脈はなさそうだ', '{name}と話してみたけど……ほかの人と楽しそうだったわ', '{nameS}と話してみたが……私の出る幕ではなさそうだ')
L('cgGoRe', '気が早いって！……でも、考えとく', '気が早いです。……でも、考えておきます', '……気が早い。だが、考えておく', '気が早いわね。……でも、考えておくわ', '気が早いね。……でも、考えておくよ')
L('cgTeaseYes', '見えてないでしょ！……にやけてるけど', '見えていないでしょう。……にやけてはいますけど', '……見えてないだろ。まあ、否定はしない', '見えてないでしょ。……ちょっとだけね', 'ははは。見えてしまうかね')
L('cgTeaseNo', '……うるさい', '……からかわないでください', '……うるさい', '……からかわないで', '……年寄りをからかうものじゃないよ')
L('cgHappyRe', 'あなたのおかげ。ほんとに', 'あなたのおかげです。本当に', '……お前のおかげだ', 'あなたのおかげよ。ほんとに', '君のおかげだよ。本当に')
cb('crushTried', B('cbCrushGood', ask='cbCrushGood', pair=20), B('cbCrushGood', ask='cbCrushGood', roll=0.35), B('cbCrushBad', ask='cbCrushBad'))
node('cbCrushGood',
     O('cgGo', 'push', '次は食事だね', B('cgGoRe', rel={'like': 2})),
     O('cgTease', 'joke', '顔、にやけてるでしょ', B('cgTeaseYes', rel={'like': 2}, like=20), B('cgTeaseNo', rel={'like': -1})),
     O('cgHappy', 'kind', 'よかったじゃん。うれしい', B('cgHappyRe', rel={'like': 3, 'trust': 2})))
L('cbKindRe', '……そうだよね。ありがと', '……そうですよね。ありがとうございます', '……そうか。悪いな', '……そうね。ありがと', '……そうだね。ありがとう')
L('cbMoveHurt', 'そんな簡単に切り替えられないよ……', 'そんなに簡単には、切り替えられません', '……簡単に言うな', 'そんなに簡単に切り替えられないわ……', 'そう簡単には、いかないものだよ')
L('cbMoveOk', '……だね。切り替える', '……ですね。切り替えます', '……ああ。切り替える', '……そうね。切り替えるわ', '……そうだね。切り替えよう')
L('cbMeYes', '……え？今それ言う？……ちょっと、考えさせて', '……え？今、それを言うんですか。……少し、考えさせてください', '……は？……少し、考えさせろ', '……え？今それを言うの？……少し、考えさせて', '……おや。……少し、考えさせておくれ')
L('cbMeNo', 'あはは、冗談うまいね', 'ふふ、冗談がお上手ですね', '……冗談はよせ', 'ふふ、冗談が上手ね', 'ははは、うまいことを言うね')
node('cbCrushBad',
     O('cbKind', 'kind', 'まだ分からないよ', B('cbKindRe', rel={'like': 3})),
     O('cbMove', 'cool', '次に行こう', B('cbMoveHurt', rel={'like': -1}, romance=50), B('cbMoveOk')),
     O('cbMe', 'sweet', '……私じゃだめ？', B('cbMeYes', rel={'like': 6}, like=35, romance=45), B('cbMeNo', rel={'like': 1}), opp=True))

L('cbBrokerQ', 'ねえ、{name}に話してくれた？……何て言ってた？', '{nameS}に話してくれましたか。……何と言っていました？', '……{name}に話したか。何と言ってた', 'ねえ、{name}に話してくれた？……何て言ってた？', '{nameS}に話してくれたかい。……何と言っていた？')
L('bkGoodYes', 'ほんと！？……どうしよう、うれしい', '本当ですか。……どうしよう、うれしいです', '……本当か。そうか', 'ほんと？……どうしよう、うれしい', '本当かい。……年甲斐もなく、うれしいね')
L('bkGoodDoubt', 'ほんと？……なんか、そう見えなかったけど', '本当ですか？……そうは見えませんでしたが', '……本当か？そうは見えなかったが', 'ほんと？……そうは見えなかったけど', '本当かい？……そうは見えなかったがね')
L('bkTruthThanks', '……教えてくれてありがと。正直に言ってくれる人、少ないから', '……教えてくれてありがとうございます。正直に言ってくれる人は少ないので', '……そうか。正直に言ってくれて助かる', '……ありがと。正直に言ってくれる人、少ないのよ', '……ありがとう。正直に言ってくれる人は貴重だよ')
L('bkTruthHurt', '……そっか。聞かなきゃよかった', '……そうですか。聞かなければよかった', '……そうか', '……そう。聞かなきゃよかったわ', '……そうかい')
L('bkNotRe', 'もう！……でも、無理しなくていいからね', 'そうですか。……無理はしないでくださいね', '……そうか。急がなくていい', 'もう。……でも、無理しなくていいわ', 'そうかい。……急がなくていいよ')
cb('crushBroker', B('cbBrokerQ', ask='cbBroker'))
node('cbBroker',
     O('bkGood', 'kind', 'いい感じだったよ', B('bkGoodYes', rel={'like': 4, 'trust': 2}, pair=15), B('bkGoodDoubt', rel={'trust': -2})),
     O('bkTruth', 'warn', '正直、脈はなさそう', B('bkTruthThanks', rel={'trust': 5, 'like': 1}, honest=50), B('bkTruthHurt', rel={'like': -2})),
     O('bkNot', 'pass', 'ごめん、まだ話せてない', B('bkNotRe')))

L('crushPoutQ', 'もう！……言わなきゃよかった', 'もう……言わなければよかったです', '……言うんじゃなかった', 'もう。……言わなきゃよかったわ', 'やれやれ。……言わなければよかったかね')
L('poutSorryRe', '……なら、許す', '……なら、許します', '……ならいい', '……なら、許してあげる', '……なら、よしとしよう')
L('poutMoreYes', 'うそ、ほんとに！？……どうしよう', '本当ですか。……どうしましょう', '……顔に出てたか', 'うそ、ほんとに？……困ったわね', 'おや、顔に出ていたかね')
L('poutMoreNo', '……もういい', '……もう結構です', '……もういい', '……もういいわ', '……もういいよ')
follow('r.tease', B('crushPoutQ', ask='crushPout'))
node('crushPout',
     O('poutSorry', 'kind', 'ごめん、ちゃんと応援してる', B('poutSorryRe', rel={'like': 2})),
     O('poutMore', 'joke', '顔に出てたよ、前から', B('poutMoreYes', rel={'like': 1}, like=20), B('poutMoreNo', rel={'like': -3})))

L('crushWhyQ', '気をつけてって……何か知ってるの？', '気をつけて、とは……何か知っているんですか', '……何か知ってるのか', '気をつけてって……何か知ってるの？', '気をつけて、とは……何か知っているのかね')
L('whyTeamScheme', '……分かってる。私も、使えるなら使うつもりだったし', '……分かっています。私も、使えるなら使うつもりでしたから', '……分かってる。こっちも利用するつもりだった', '……分かってるわ。私も、使えるなら使うつもりだったもの', '……分かっているよ。こちらも、そのつもりだった')
L('whyTeamOk', '……そっか。考えすぎかな', '……そうですね。少し浮かれていました', '……そうだな。浮かれてた', '……そうね。少し浮かれてたわ', '……そうだね。年甲斐もなかった')
L('whyMeQ', 'え……それ、どういう意味？', 'え……それは、どういう意味ですか', '……どういう意味だ', 'え……それ、どういう意味？', 'おや……それは、どういう意味だね')
L('whyMeNo', '……なにそれ。冗談でしょ', '……冗談、ですよね', '……冗談はよせ', '……なにそれ。冗談でしょ', '……冗談だろう？')
L('whyJokeRe', 'びっくりさせないでよ', '驚かせないでください', '……驚かせるな', 'びっくりさせないで', '驚かせないでおくれ')
follow('r.warnCrush', B('crushWhyQ', ask='crushWhy'))
node('crushWhy',
     O('whyTeam', 'warn', 'チームが違う。大会中は利用されるかも', B('whyTeamScheme', rel={'trust': 1}, scheme=60), B('whyTeamOk', rel={'trust': 2})),
     O('whyMe', 'sweet', '……ほんとは、ちょっと妬いた', B('whyMeQ', ask='confess', like=35), B('whyMeNo', rel={'like': 1}), opp=True),
     O('whyJoke', 'joke', '冗談だよ', B('whyJokeRe')))
L('cfYesRe', '……今の、ちゃんと覚えとくから', '……今の言葉、ちゃんと覚えておきます', '……覚えておく', '……今の、ちゃんと覚えておくわ', '……覚えておくよ')
L('cfYesBusy', '……ごめん、今は大会のことで頭がいっぱい。でも、うれしかった', '……すみません、今は大会のことで手一杯で。でも、うれしかったです', '……今は大会に集中させてくれ。悪い気はしないが', '……ごめんなさい、今は大会のことで手一杯。でも、うれしかったわ', '……今は大会のことで手一杯でね。でも、うれしかったよ')
L('cfNoRe', '……最低。ちょっとドキッとしたのに', '……ひどいです。少しどきっとしたのに', '……ふざけるな', '……最低。ちょっとドキッとしたのに', '……年寄りをからかうものじゃないよ')
node('confess',
     O('cfYes', 'sweet', 'そのままの意味', B('cfYesRe', rel={'like': 8}, romance=50), B('cfYesBusy', rel={'like': 3})),
     O('cfNo', 'joke', 'なんてね', B('cfNoRe', rel={'like': -4})))

# ======================= 苦手な人の話（dislike） =======================
L('dislikeMoreQ', 'でしょ？{name}って、さっきも人の話を途中で切ってたし', 'ですよね。{nameS}、さっきも人の話を途中で切っていました', '……だろう。{name}はさっきも人の話を遮っていた', 'でしょ？{name}って、さっきも人の話を途中で切ってたのよ', 'だろう？{nameS}はさっきも、人の話を途中で切っていたよ')
L('dmVoteRe', '……いいね、乗った', '……いいですね。そうしましょう', '……乗った', '……いいわね。乗った', '……そうしようか')
L('dmCalmHard', '甘いね、{you}は', '甘いですね、{you}は', '……甘いな', '甘いのね、{you}は', '君は優しいね。……甘いとも言うが')
L('dmCalmOk', '……まあね。ちょっと言いすぎた', '……そうですね。少し言いすぎました', '……そうだな。言いすぎた', '……そうね。少し言いすぎたわ', '……そうだね。言いすぎた')
L('dmTellRe', 'やめて！？ほんとにやめて', 'やめてください。本当に', '……やめろ', 'やめて。ほんとに', 'それは勘弁しておくれ')
follow('r.agree', B('dislikeMoreQ', ask='dislikeMore'))
node('dislikeMore',
     O('dmVote', 'push', '{name}の案には賛成しないでおこう', B('dmVoteRe', rel={'like': 2, 'trust': 1}, relName={'hostility': 3, 'like': -2})),
     O('dmCalm', 'calm', 'でも今は同じ大会の仲間だし', B('dmCalmHard', dom=60), B('dmCalmOk', rel={'trust': 1}, relName={'like': 2})),
     O('dmTell', 'joke', '本人に言っちゃおうかな', B('dmTellRe', rel={'like': -1, 'wary': 2})))
L('dislikeArgueQ', 'かばうんだ。……{name}のどこがいいの？', 'かばうんですね。……{nameS}のどこがいいんですか', '……かばうのか。{name}のどこがいい', 'かばうのね。……{name}のどこがいいの？', 'かばうのかい。……{nameS}のどこがいいんだね')
L('daFairYes', '……そうなの？少し見直すかも', '……そうなんですか。少し見直しました', '……そうか。覚えておく', '……そうなの？少し見直したわ', '……そうかい。見直したよ')
L('daFairNo', 'どうだか', 'どうでしょうね', '……どうだかな', 'どうかしらね', 'どうだろうね')
L('daDropRe', '……そうだね', '……そうですね', '……ああ', '……そうね', '……そうだね')
L('daCrushYes', '……は！？ちがうし！', '……な、違います！', '……は？違う', '……は？違うわよ！', '……ははは、まさか')
L('daCrushNo', 'ありえない。絶対ない', 'ありえません', '……ない', 'ありえないわ', 'それはないよ')
follow('r.defend', B('dislikeArgueQ', ask='dislikeArgue'))
node('dislikeArgue',
     O('daFair', 'defend', '約束はちゃんと守る人だよ', B('daFairYes', relName={'like': 4, 'wary': -2}, honest=55), B('daFairNo')),
     O('daDrop', 'pass', 'まあ、人それぞれだよね', B('daDropRe')),
     O('daCrush', 'joke', 'もしかして、気になってるの裏返し？', B('daCrushYes', rel={'like': 1}, romance=50, roll=0.4), B('daCrushNo')))

# ======================= 噂（rumor） =======================
L('rumorNextQ', 'どうする？{name}に直接聞いてみる？', 'どうしますか。{nameS}に直接聞いてみます？', '……どうする。{name}に直接聞くか', 'どうする？{name}に直接聞いてみる？', 'どうするね。{nameS}に直接聞いてみるかい')
L('rnConfrontRe', '……強いね。何か分かったら教えて', '……強いですね。何か分かったら教えてください', '……度胸があるな。分かったら教えろ', '……強いのね。何か分かったら教えて', '……強いね。何か分かったら教えておくれ')
L('rnIgnoreRe', '大人だね。私なら無理', '大人ですね。私には無理です', '……大人だな', '大人ね。私なら無理', '大人だね。若い頃の私なら無理だった')
L('rnMoreScheme', '……あと、{you}は人の手柄を取るって。私は信じてないよ？', '……あと、{you}は人の手柄を取る、と。私は信じていませんよ？', '……あと、お前は人の手柄を取ると。俺は信じてないがな', '……あと、{you}は人の手柄を取るって。私は信じてないわよ？', '……あと、君は人の手柄を取る、と。私は信じていないがね')
L('rnMoreNone', 'それだけ。……気にしないでね', 'それだけです。……気にしないでください', 'それだけだ。気にするな', 'それだけよ。……気にしないで', 'それだけだよ。……気にしないでおくれ')
follow('r.rumorWho', B('rumorNextQ', ask='rumorNext'))
node('rumorNext',
     O('rnConfront', 'push', '直接聞いてみる', B('rnConfrontRe', rel={'like': 1, 'trust': 1})),
     O('rnIgnore', 'calm', '放っておく', B('rnIgnoreRe', rel={'trust': 1})),
     O('rnMore', 'ask', 'ほかに何か言ってた？', B('rnMoreScheme', relName={'wary': 3}, scheme=55), B('rnMoreNone')))
L('rumorBelieveQ', '……信じていいんだよね？', '……信じていいんですよね', '……信じていいんだな', '……信じていいのよね？', '……信じていいんだね？')
L('rbSwearRe', 'うん。信じる', 'はい。信じます', '……分かった', 'ええ。信じるわ', 'ああ。信じるよ')
L('rbJokeYes', 'ふふ、じゃあ今度ね', 'ふふ。では、また今度', '……面白い奴だ', 'ふふ、じゃあ今度ね', 'ははは。では今度ね')
L('rbJokeNo', '……そういうとこだよ', '……そういうところですよ', '……そういうところだ', '……そういうところよ', '……そういうところだよ')
follow('r.rumorNo', B('rumorBelieveQ', ask='rumorBelieve'))
node('rumorBelieve',
     O('rbSwear', 'promise', '約束する', B('rbSwearRe', rel={'trust': 3})),
     O('rbJoke', 'joke', '疑うなら試してみる？', B('rbJokeYes', rel={'like': 1}, like=20), B('rbJokeNo', rel={'trust': -1})))

# ======================= 相談（advice） =======================
L('adviceMoreQ', 'でも、それで外れたら？', 'でも、それで外れたら？', '……外れたらどうする', 'でも、それで外れたら？', 'しかし、それで外れたらどうするね')
L('amBlameRe', '……ずるいな、そういうの。ありがと', '……ずるいですね、そういうの。ありがとうございます', '……お前、ずるいな。助かる', '……ずるいわね、そういうの。ありがと', '……ずるいね、そういうのは。ありがとう')
L('amShrugOk', '……軽いね。でも、そのくらいがいいのかも', '……軽いですね。でも、そのくらいがいいのかもしれません', '……軽いな。だが、それでいい', '……軽いのね。でも、そのくらいがいいのかも', '……軽やかだね。それでいいのかもしれない')
L('amShrugNo', '……そっか', '……そうですか', '……そうか', '……そう', '……そうかい')
L('amTogetherRe', 'ふふ、じゃあ心強い', 'ふふ。それなら心強いです', '……心強いな', 'ふふ、心強いわ', 'それは心強いね')
for a in ('r.adviceBold', 'r.adviceWait'):
    follow(a, B('adviceMoreQ', ask='adviceMore', cb='adviceDone'))
follow('r.adviceMe', B(cb='adviceDone'))
node('adviceMore',
     O('amBlame', 'help', 'その時は私のせいにしていい', B('amBlameRe', rel={'like': 3, 'trust': 3})),
     O('amShrug', 'cool', 'その時はその時', B('amShrugOk', rel={'trust': 1}, dom=55), B('amShrugNo')),
     O('amTogether', 'kind', '一緒に謝ろう', B('amTogetherRe', rel={'like': 2})))
L('cbAdviceGood', 'さっきの相談の件、言われたとおりにしてみた。……うまくいった！ありがと', '先ほどの件、言われたとおりにしてみました。……うまくいきました。ありがとうございます', '……さっきの件、言われたとおりにした。うまくいった。礼を言う', 'さっきの件、言われたとおりにしてみたの。……うまくいったわ。ありがと', 'さっきの件、言われたとおりにしてみたよ。……うまくいった。ありがとう')
L('cbAdviceBad', 'さっきの相談の件、言われたとおりにしてみたんだけど……だめだった。空気、もっと悪くなっちゃった', '先ほどの件、言われたとおりにしてみたのですが……だめでした。空気がもっと悪くなりました', '……さっきの件、だめだった。空気が余計に悪くなった', 'さっきの件、やってみたんだけど……だめだったわ。空気がもっと悪くなっちゃった', 'さっきの件、やってみたんだが……うまくいかなかったよ')
L('abSorryRe', 'ううん、決めたのは私だから', 'いえ、決めたのは私ですから', '……決めたのは俺だ', 'ううん、決めたのは私よ', 'いや、決めたのは私だよ')
L('abNextRe', '……うん。次はがんばる', '……はい。次はがんばります', '……ああ', '……ええ。次はがんばるわ', '……そうだね')
cb('adviceDone', B('cbAdviceGood', rel={'like': 3, 'trust': 3}, roll=0.6), B('cbAdviceBad', ask='cbAdviceBad'))
node('cbAdviceBad',
     O('abSorry', 'kind', 'ごめん、私が言ったせいだ', B('abSorryRe', rel={'like': 2})),
     O('abNext', 'push', '次はきっとうまくいくよ', B('abNextRe', rel={'trust': 1})))

# ======================= 嫉妬（jealous） =======================
L('jealousSureQ', '……ほんとに？{name}より？', '……本当に？{nameS}より？', '……本当か。{name}より', '……ほんとに？{name}より？', '……本当かい？{nameS}より？')
L('jsYesRe', '……なら、いい', '……なら、いいです', '……ならいい', '……なら、いいわ', '……なら、いいよ')
L('jsTeamRe', '……ふーん。そういうことにしとく', '……そうですか。そういうことにしておきます', '……そういうことにしておく', '……ふうん。そういうことにしておくわ', '……そういうことにしておこうか')
follow('r.jealousOnly', B('jealousSureQ', ask='jealousSure'))
node('jealousSure',
     O('jsYes', 'sweet', 'ほんと', B('jsYesRe', rel={'like': 4})),
     O('jsTeam', 'cool', 'チームのことで話してただけ', B('jsTeamRe', rel={'like': -1})))
L('jealousHurtQ', '……そっか。そうだよね', '……そうですね。そうですよね', '……そうだな', '……そうね。そうよね', '……そうだね')
L('jhSorryRe', '……いいよ。私も変なこと言った', '……いいんです。私も変なことを言いました', '……いい。俺も言いすぎた', '……いいわ。私も変なこと言った', '……いいんだよ。私も変なことを言った')
follow('r.jealousCold', B('jealousHurtQ', ask='jealousHurt'))
node('jealousHurt',
     O('jhSorry', 'kind', '言いすぎた、ごめん', B('jhSorryRe', rel={'like': 3})),
     O('jhCool', 'cool', '（何も返さない）', B(rel={'like': -2})))

# ======================= 試しの秘密（secret） =======================
L('secretWhy2Q', '……なんでって。あなたなら言わないと思ったから', '……なぜ、ですか。あなたなら言わないと思ったので', '……お前なら言わないと思った', '……なんでって。あなたなら言わないと思ったからよ', '……君なら言わないと思ったからだよ')
L('swCareRe', '……うん。信じてる', '……はい。信じています', '……ああ', '……ええ。信じてる', '……ああ。信じているよ')
L('swUseRe', '……正直だね。言わなきゃよかった', '……正直ですね。言わなければよかった', '……正直だな。言うんじゃなかった', '……正直ね。言わなきゃよかったわ', '……正直だね。言わなければよかった')
follow('r.secretWhy', B('secretWhy2Q', ask='secretWhy2'))
node('secretWhy2',
     O('swCare', 'promise', 'うれしい。ちゃんと守る', B('swCareRe', rel={'trust': 2})),
     O('swUse', 'joke', '使えるかもと思って', B('swUseRe', rel={'like': -4, 'wary': 4})))

# ======================= 夕食の約束の後（invite） =======================
L('mealWhatQ', 'ねえ、何食べたい？', '何が食べたいですか', '……何が食べたい', 'ねえ、何が食べたい？', '何が食べたいかね')
L('mwAnyRe', 'それ一番困るやつ〜。……じゃあ、私が決める', 'それが一番困るんです。……では、私が決めますね', '……一番困る答えだ。俺が決める', 'それが一番困るのよ。……じゃあ、私が決めるわね', 'それが一番困るんだよ。……では、私が決めよう')
L('mwWarmRe', 'いいね、あったかいの。寒いもんね', 'いいですね。温かいものにしましょう', '……悪くない', 'いいわね、温かいもの', 'いいね。温かいものがいい')
L('mwYouRe', '……そういうの、ずるい', '……そういうの、ずるいです', '……ずるい言い方だ', '……そういうの、ずるいわ', '……うまいことを言うね')
follow('r.inviteYes', B('mealWhatQ', ask='mealWhat', roll=0.7))
node('mealWhat',
     O('mwAny', 'pass', 'なんでもいいよ', B('mwAnyRe')),
     O('mwWarm', 'kind', 'あったかいものがいいな', B('mwWarmRe', rel={'like': 1})),
     O('mwYou', 'sweet', 'そっちが好きなもの', B('mwYouRe', rel={'like': 3}, romance=40), B('mwWarmRe', rel={'like': 1})))


# ======================= 関係の進み方：速さとブレーキ（B の土台。12-04 本人「上限なし、止めるのは性格。抜け道も」） =======================
# 慎重な人を早く誘うと引かれる（tooSoon）。謝って引けば、あとで向こうから誘ってくる（抜け道）。大胆な人は向こうからデートの話を振ってくる
L('tooSoonQ', 'え、もう？……まだ会って1日目だよ', '……まだ会って1日目ですよ', '……気が早いな', 'あら、もう？……まだ会って1日目よ', 'おや、気が早いね。まだ1日目だよ')
L('tsSorryRe', '……ううん。ちゃんと引いてくれる人、嫌いじゃない', '……いえ。引いてくれる人は、嫌いではないです', '……分かればいい', '……ううん。ちゃんと引ける人、嫌いじゃないわ', '……いや。引ける人は信用できるよ')
L('tsJokeRe', '……もう。びっくりした', '……驚きました', '……冗談か', '……もう。びっくりしたわ', '……やれやれ')
L('tsPushYes', '……本気、なんだ。……考えとく', '……本気、なんですね。……考えておきます', '……本気か。考えておく', '……本気なのね。……考えておくわ', '……本気かい。考えておこう')
L('tsPushNo', '……そういうの、ちょっと怖い', '……そういうのは、少し怖いです', '……押しが強いのは好きじゃない', '……そういうの、少し怖いわ', '……急かされるのは苦手でね')
node('tooSoon',
     O('tsSorry', 'kind', 'ごめん、急ぎすぎた', B('tsSorryRe', rel={'like': 2, 'trust': 4}, cb='slowInvite')),
     O('tsJoke', 'joke', '冗談だよ', B('tsJokeRe')),
     O('tsPush', 'push', '本気だよ', B('tsPushYes', rel={'like': 3}, romance=65), B('tsPushNo', rel={'wary': 4, 'trust': -2})))
L('slowInviteQ', 'さっきの話。……今夜くらいなら、いいよ', '先ほどの話ですが。……今夜くらいなら、いいですよ', '……さっきの話だが。今夜ならいい', 'さっきの話。……今夜くらいなら、いいわよ', 'さっきの話だがね。……今夜くらいなら、いいよ')
L('siYesRe', 'ふふ。じゃあ、あとでね', 'では、のちほど', '……ああ。あとでな', 'ふふ。じゃあ、あとでね', 'では、あとでね')
L('siLaterRe', '……そっか。じゃあ、また今度', '……そうですか。では、また今度', '……そうか', '……そう。じゃあ、また今度ね', '……そうかい。また今度だね')
cb('slowInvite', B('slowInviteQ', ask='slowInv', like=5))
node('slowInv',
     O('siYes', 'invite', 'うん、行こう', B('siYesRe', rel={'like': 3}, fx='dinner')),
     O('siLater', 'calm', 'また今度にしよう', B('siLaterRe', rel={'like': -1})))
L('dateTalkQ', 'ねえ、もしデートするなら、最初どこ行く？', 'もし、デートをするなら……最初はどこに行きたいですか', '……仮にだ。どこかへ行くなら、どこがいい', 'ねえ、もしデートするなら、最初はどこに行く？', 'もし出かけるなら、どこに行きたいかね')
L('dtAquaRe', 'いいね。暗いし、静かだし……あ、変な意味じゃないよ', 'いいですね。静かで……いえ、変な意味ではなく', '……悪くない。静かだしな', 'いいわね。暗くて、静かで……変な意味じゃないわよ', 'いいね。静かで落ち着く')
L('dtFoodRe', '食べてばっかりじゃん。……でも賛成', '食べてばかりですね。……でも、賛成です', '……食べてばかりだな。だが賛成だ', '食べてばっかりね。……でも、賛成', '食べてばかりだね。……賛成だよ')
L('dtYouYes', '……ずるい答え。じゃあ、ちゃんと考えておくね', '……ずるい答えです。では、考えておきます', '……ずるい答えだ。考えておく', '……ずるい答えね。じゃあ、考えておくわ', '……うまいことを言う。考えておくよ')
L('dtYouNo', '……ちゃんと自分で考えてよ', '……自分で考えてください', '……自分で考えろ', '……ちゃんと自分で考えて', '……君の行きたい所を聞いたんだがね')
node('dateTalk',
     O('dtAqua', 'kind', '水族館', B('dtAquaRe', rel={'like': 3})),
     O('dtFood', 'chat', 'おいしいお店', B('dtFoodRe', rel={'like': 2})),
     O('dtYou', 'sweet', 'そっちが行きたい所', B('dtYouYes', rel={'like': 4}, romance=55), B('dtYouNo', rel={'like': -1})))
L('friendTalkQ', '大会が終わっても、連絡していい？', '大会が終わっても、連絡してもいいですか', '……大会が終わっても、連絡していいか', '大会が終わっても、連絡していい？', '大会が終わっても、連絡してもいいかね')
L('ftYesRe', 'よかった。……実はちょっと緊張してた', 'よかったです。……少し緊張していました', '……そうか。助かる', 'よかった。……ちょっと緊張してたの', 'よかった。年甲斐もなく緊張したよ')
L('ftJokeRe', 'えー！そこは即答でしょ', 'そこは即答してください', '……おい', 'もう。そこは即答でしょ', 'ははは、意地悪だね')
node('friendTalk',
     O('ftYes', 'kind', 'もちろん', B('ftYesRe', rel={'like': 3, 'trust': 2})),
     O('ftJoke', 'joke', 'どうしようかな', B('ftJokeRe', rel={'like': 1})))

# ======================= 人ごとの雑談（talk） =======================
# 1 人 1〜2 話題。返事の後に深い所がある物もある。ここの文は、その人だけが言うので口調の型は付けない
def T(npc, name, q, *opts):
    put('cin.pm.n.t.' + name + 'Q', q)
    TALK.setdefault(npc, []).append(name)
    NODES[name] = list(opts)
def S(key, text):
    put('cin.pm.n.t.' + key, text)
    return key

# マイク（同性でも同じだけ深く：一緒にゲーム・張り合う）
T('npc_06_kiryu', 'mGame', 'なあ、大会終わったら何やる？俺は積んでるゲーム片付けるわ',
  O('mgTogether', 'kind', '一緒にやろうよ', B(S('mgTogetherRe', 'マジ？言ったな。部屋立てるから、逃げんなよ'), rel={'like': 4}, cb='mikeRival')),
  O('mgRival', 'push', '勝負しよう。負けないよ', B(S('mgRivalRe', 'へえ、言うじゃん。……泣いても知らないからな'), rel={'like': 3, 'trust': 1}, cb='mikeRival')),
  O('mgNo', 'cool', 'ゲームはあんまりやらない', B(S('mgNoWarm', 'マジか。じゃあ俺が教える。簡単なやつからな'), rel={'like': 1}, like=20), B(S('mgNoCold', '……そっか'))))
T('npc_06_kiryu', 'mSleep', '昨日ほとんど寝てねえ。緊張とかじゃなくて、ただ寝れなかっただけだけど',
  O('msKind', 'kind', '大丈夫？無理しないで', B(S('msKindRe', '……おう。なんか、そう言われると調子狂うな'), rel={'like': 3})),
  O('msTease', 'joke', '緊張してたんでしょ', B(S('msTeaseRe', 'してねえし。……ちょっとだけな'), rel={'like': 2})),
  O('msSame', 'calm', '私も寝れなかった', B(S('msSameRe', 'だよな。大事な日の前の夜って、なんか目が冴えるんだよ'), rel={'like': 2})))
S('cbMikeRivalOther', 'さっきの話、本気だからな。今のお題、どっちのチームが先に当てるか勝負しようぜ')
S('cbMikeRivalMate', 'さっきの話、本気だからな。今のお題、どっちが先に答え見つけるか勝負な')
cb('mikeRival', B('cbMikeRivalMate', ask='mRival', mate=True), B('cbMikeRivalOther', ask='mRival'))
node('mRival',
     O('mrYes', 'push', '受けて立つ', B(S('mrYesRe', 'よっしゃ。負けた方がジュースな'), rel={'like': 2})),
     O('mrNo', 'kind', '今は集中しよう', B(S('mrNoRe', '……真面目か。でも、そういうとこ嫌いじゃない'), rel={'trust': 2})))

# ココ
T('npc_03_kurose', 'cSweet', 'ねえねえ、この大会終わったら何食べたい？{self}はね、パフェ！',
  O('csSweet', 'kind', 'パフェいいね、一緒に行こ', B(S('csSweetRe', 'ほんと！？約束ね！写真いっぱい撮ろ'), rel={'like': 4})),
  O('csMeat', 'cool', 'お肉かな', B(S('csMeatRe', 'わかる〜！焼肉もいいなあ。……どっちも行こ？'), rel={'like': 2})),
  O('csYou', 'sweet', '{peer}が行きたいとこならどこでも', B(S('csYouRe', 'えへへ、そういうこと言うの、ずるい'), rel={'like': 4})))
T('npc_03_kurose', 'cWorry', '……ねえ、{self}ってさ、みんなに嫌われてないかな',
  O('cwNo', 'kind', '嫌われてないよ。少なくとも私は好き', B(S('cwNoRe', '……えへへ。ありがと。今の、スクショした'), rel={'like': 5, 'trust': 2})),
  O('cwWhy', 'ask', '何かあったの？', B(S('cwWhyRe', 'さっき話しかけたら、目そらされた気がして……気のせいかな'), ask='cWorry2')),
  O('cwJoke', 'joke', 'そういうとこが好かれてるんだよ', B(S('cwJokeRe', 'どういうとこ！？……でも、ちょっと元気出た'), rel={'like': 2})))
node('cWorry2',
     O('cw2Ask', 'help', '私からさりげなく聞いてみようか', B(S('cw2AskRe', 'ほんと？……でも、ほんとにさりげなくね？'), rel={'like': 3, 'trust': 1})),
     O('cw2Calm', 'calm', '考えすぎだよ', B(S('cw2CalmRe', '……だよね。うん、考えすぎ'), rel={'like': 1})))

# エミリー（しりとりは別：core/cin_shiri.ts）
T('npc_09_asahina', 'eMemory', 'ねえ、さっきの自己紹介、全員分覚えてる？私、全部覚えてるよ。{you}の声がちょっと上ずったのも',
  O('emYes', 'joke', 'そこは忘れて', B(S('emYesRe', 'やだ。ずっと覚えとく'), rel={'like': 3})),
  O('emScary', 'cool', '覚えすぎじゃない？', B(S('emScaryRe', '……よく言われる。ちょっと怖いって'), rel={'like': -1}, ask='eMem2')),
  O('emWhat', 'ask', 'ほかに何覚えてる？', B(S('emWhatRe', 'ないしょ。……でも、悪いことは覚えてないよ'), rel={'like': 2})))
node('eMem2',
     O('em2Sorry', 'kind', '怖くないよ。すごいと思う', B(S('em2SorryRe', '……ほんと？えへへ'), rel={'like': 4})),
     O('em2Joke', 'joke', 'ちょっとだけね', B(S('em2JokeRe', 'もう！'), rel={'like': 1})))

# ダニー
T('npc_07_tachibana', 'dHome', 'おかんから手紙来ててさ。「テレビに映るならちゃんとした服着なさい」って。もう三十過ぎてんのにね',
  O('dhKind', 'kind', 'いいお母さんだね', B(S('dhKindRe', '……うん。口うるさいけどね。元気でいてほしいよ'), rel={'like': 3, 'trust': 2})),
  O('dhJoke', 'joke', 'ちゃんとした服、持ってるの？', B(S('dhJokeRe', '持ってるよ！……一着だけ'), rel={'like': 3})),
  O('dhAsk', 'ask', 'ほかに何て書いてあった？', B(S('dhAskRe', '「人様に迷惑かけるな」だって。……かけてないよな？'), ask='dHome2')))
node('dHome2',
     O('dh2Yes', 'joke', 'ちょっとだけ', B(S('dh2YesRe', 'やっぱり！？'), rel={'like': 2})),
     O('dh2No', 'kind', 'かけてないよ', B(S('dh2NoRe', 'ありがと。あんたに言われると安心する'), rel={'like': 3})))
T('npc_07_tachibana', 'dMood', 'なんか、空気重くない？こういう時に何か言うと、だいたい外すんだよな俺',
  O('dmSay', 'push', '外してもいいから言ってよ', B(S('dmSayRe', '……よし、言う。外したら骨拾ってくれよ'), rel={'like': 3})),
  O('dmQuiet', 'calm', '今は静かにしてよう', B(S('dmQuietRe', 'だな。……大人しくしとく'))),
  O('dmMe', 'help', '私が先に何か言うよ', B(S('dmMeRe', 'マジ？助かる。……あんた、いい人だな'), rel={'like': 3, 'trust': 2})))

# フェリックス
T('npc_10_kujo', 'fDrink', '大会が終わったら、一杯どうだ。いい店を知ってる',
  O('fdYes', 'kind', 'いいね、行こう', B(S('fdYesRe', '決まりだ。……あんたとは、静かに飲めそうだ'), rel={'like': 3})),
  O('fdWhy', 'ask', 'なんで私？', B(S('fdWhyRe', 'さあな。退屈しなさそうだから、かな'), rel={'like': 1})),
  O('fdNo', 'cool', 'お酒は飲まないんだ', B(S('fdNoRe', 'じゃあコーヒーでいい。話せればそれでいいんだ'), rel={'like': 1})))
T('npc_10_kujo', 'fPast', '……昔、全部なくしたことがある。金も、人もな。なんでこんな話してんだろうな',
  O('fpListen', 'kind', '聞くよ。話したいなら', B(S('fpListenRe', '……いや、今はいい。聞くって言ってくれただけで十分だ'), rel={'like': 4, 'trust': 4})),
  O('fpLight', 'joke', '今は私がいるじゃん', B(S('fpLightYes', '……ははっ。言うね。悪くない'), rel={'like': 3}, like=25), B(S('fpLightNo', '……軽いな'))),
  O('fpSkip', 'pass', 'そういう日もあるよ', B(S('fpSkipRe', 'ああ。……忘れてくれ'))))

# ロザリー
T('npc_11_kisaragi', 'rTired', 'ねえ、たまに全部放り出して、遠くに行きたくならない？',
  O('rtYes', 'kind', 'なるよ。{peer}も？', B(S('rtYesRe', '……私だってなるわ。みんな、私は平気だと思ってるけど'), rel={'like': 2, 'trust': 3}, ask='rTired2')),
  O('rtWhere', 'ask', 'どこに行きたいの？', B(S('rtWhereRe', '誰も私を知らない所。……ふふ、ないわね、そんな所'), rel={'like': 2})),
  O('rtStay', 'sweet', '今は放り出さないで。ここにいてよ', B(S('rtStayRe', '……そういうこと、さらっと言うのね。ずるい人'), rel={'like': 4}, like=45), B(S('rtStayCool', 'ふふ。考えておくわ'), rel={'like': 1})))
node('rTired2',
     O('rt2Here', 'kind', 'ここでは平気なふりしなくていいよ', B(S('rt2HereRe', '……ありがと。今の、ちょっと効いたわ'), rel={'like': 5, 'trust': 3})),
     O('rt2Joke', 'joke', 'じゃあ私が連れ出してあげる', B(S('rt2JokeRe', 'ふふ。連れ出せるものならね'), rel={'like': 3})))
T('npc_11_kisaragi', 'rFan', 'さっき廊下で、知らない子に「ファンです」って言われたの。……大会中なのにね',
  O('rfNice', 'kind', 'うれしかった？', B(S('rfNiceRe', '……うん。本当は、すごく'), rel={'like': 2})),
  O('rfJoke', 'joke', '私もファンだよ', B(S('rfJokeRe', 'ふふ、知ってる'), rel={'like': 3})),
  O('rfTired', 'calm', '疲れない？', B(S('rfTiredRe', '疲れるわ。でも、笑ってないと誰も来なくなるもの'), rel={'like': 2, 'trust': 2})))

# レオン
T('npc_02_kanzaki', 'lSleep', '昨夜は眠れましたか。考え事を始めると止まらなくて、気づいたら朝でした',
  O('lsSame', 'calm', '私も。何を考えてたの？', B(S('lsSameRe', 'この大会の後のことです。……いえ、つまらない話です'), rel={'like': 1, 'trust': 1})),
  O('lsKind', 'kind', '今日は早く寝てね', B(S('lsKindRe', '……ありがとうございます。そう言われたのは久しぶりです'), rel={'like': 3})),
  O('lsJoke', 'joke', '羊でも数えたら？', B(S('lsJokeRe', '数えました。四千を超えたあたりでやめました'), rel={'like': 2})))

# リチャード
T('npc_04_mido', 'rdWork', '君は普段、何をしている。……いや、雑談だ。たまにはな',
  O('rwTell', 'kind', '普通の仕事だよ', B(S('rwTellRe', '普通、か。それが一番難しい。……悪くない'), rel={'like': 2})),
  O('rwAsk', 'ask', 'そっちこそ、休みの日は？', B(S('rwAskRe', '休み、か。……最後に取ったのはいつだったか'), ask='rdWork2')),
  O('rwNo', 'cool', '内緒', B(S('rwNoRe', 'ふん。まあいい'))))
node('rdWork2',
     O('rw2Rest', 'kind', '大会が終わったら休んで', B(S('rw2RestRe', '……考えておこう'), rel={'like': 3, 'trust': 1})),
     O('rw2Joke', 'joke', '今が休みみたいなものだね', B(S('rw2JokeRe', 'ははっ、違いない'), rel={'like': 2})))

# クロエ
T('npc_05_shiraishi', 'clWatch', 'さっき、少し笑ったでしょう。何がおかしかったの？',
  O('clTruth', 'kind', 'さっき、隣の人が変な顔してた', B(S('clTruthRe', 'ふふ。……あなた、よく人を見てるのね'), rel={'like': 2})),
  O('clYou', 'sweet', 'あなたが真剣な顔してたから', B(S('clYouRe', '……からかってるでしょう。……悪い気はしないけど'), rel={'like': 3})),
  O('clSecret', 'joke', 'ないしょ', B(S('clSecretRe', 'そう言われると、余計に気になるわ'), rel={'like': 1})))

# ヴィクター
T('npc_08_dojima', 'vCoffee', 'ここのコーヒーは薄いな。……いや、それだけだ',
  O('vcSame', 'calm', '分かる。濃いのが飲みたい', B(S('vcSameRe', 'だろう。……終わったら、うまい店に連れて行ってやる'), rel={'like': 3})),
  O('vcAsk', 'ask', 'コーヒー好きなんだ', B(S('vcAskRe', '長い夜には、それしかなかったからな'), rel={'like': 1, 'trust': 1})),
  O('vcTease', 'joke', 'それだけ言いに連絡したの？', B(S('vcTeaseRe', '……悪いか'), rel={'like': 2})))

# アルバート
T('npc_12_kuze', 'aYoung', '若い頃はね、こういう遊びを仲間と夜通しやったものだよ。懐かしいね',
  O('ayMore', 'ask', 'どんな仲間だったの？', B(S('ayMoreRe', 'もう、ほとんど連絡も取れなくなった。……だから、今ここにいるのが少しうれしいんだよ'), rel={'like': 3, 'trust': 2})),
  O('ayJoke', 'joke', '今も若いですよ', B(S('ayJokeRe', 'ははは。うまいね、君は'), rel={'like': 2})),
  O('ayKind', 'kind', '今度、その話もっと聞かせて', B(S('ayKindRe', 'ああ。夜は長いからね'), rel={'like': 3})))

# ヘレナ
T('npc_15_helena', 'hSweet', '……甘いもの、好き？いえ、別に。聞いてみただけ',
  O('hsYes', 'kind', '好き。{peerS}は？', B(S('hsYesRe', '……好きよ。でも、人に言うと意外って笑われるの'), rel={'like': 2})),
  O('hsJoke', 'joke', '何か持ってるの？', B(S('hsJokeRe', '……あとで一つだけあげる。誰にも言わないで'), rel={'like': 3})),
  O('hsNo', 'cool', 'あんまり', B(S('hsNoRe', 'そう。……覚えておく'))))

# 雑談の入り口：「話せてうれしい」に、その人の話題があれば続ける（無ければ元の一言で終わり）
FOLLOW['r.chatWarm'] = [{'say': [], 'talk': True}]

_out = {'_note': '個別チャットの広がる会話（scripts/locale/pm_tree.py が作る。2026-12-04）', 'nodes': NODES, 'follow': FOLLOW, 'talk': TALK, 'cbs': CBS}
with open('src/data/pm_tree.json', 'w', encoding='utf-8') as _f:
    _json.dump(_out, _f, ensure_ascii=False, indent=1)
