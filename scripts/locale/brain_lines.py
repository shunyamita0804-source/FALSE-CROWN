"""インサイトの相談の始まり（ヒントから連想を話す。2026-12-06 本人の案）の台詞。core/cin_brain.ts が使う。
リポジトリの根で `python3 scripts/locale/brain_lines.py`。ui.json（日英）の cin.br.* と cin.ev.* を書き、
npc_lines.json に人ごとの族（cin.br.* / cin.ev.*）を足す（ほかの族には触らない。何度流しても同じ結果）。
差し込む値：hq＝ヒント（「」付き）、n＝文字数、topic＝お題、x・a・b＝言葉、m＝その言葉の文字数、name＝人、list＝候補の並び。
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REG = ['polite', 'stern', 'lady', 'elder']

# 鍵 → (ふつう, ていねい, かため, お嬢さま, 年配, 英語)
BASE = {
 'cin.br.open': ('{topic}で{hq}、{n}文字か。いきなり答えより、まず{hq}から何が浮かぶか言ってこう', '{topic}で{hq}、{n}文字ですね。まずは{hq}から何が浮かぶか、出し合いましょう', '{topic}、{hq}、{n}文字。まず{hq}から連想するものを挙げよう', '{topic}で{hq}、{n}文字ね。まずは{hq}から何を思い浮かべるか、話しましょ', '{topic}で{hq}、{n}文字か。まずは{hq}から何が思い浮かぶか、話してみようかね', '{topic}, {hq}, {n} letters. Before guessing, what does {hq} bring to mind?'),
 'cin.br.openNoTopic': ('{hq}で{n}文字か。まずそこから何が浮かぶか言ってこう', '{hq}で{n}文字ですね。まずそこから何が浮かぶか出し合いましょう', '{hq}、{n}文字。まず連想を挙げよう', '{hq}で{n}文字ね。まずは連想から話しましょ', '{hq}で{n}文字か。まずは連想から話してみようかね', '{hq}, {n} letters. What does it bring to mind?'),
 'cin.br.newHint': ('新しいヒントは{hq}。これで何が消えて、何が残る？', '新しいヒントは{hq}ですね。これで何が消えて、何が残るでしょう', '新しいヒントは{hq}。何が消えて何が残るか、整理しよう', '新しいヒントは{hq}ね。何が消えて、何が残るかしら', '新しいヒントは{hq}か。さて、何が消えて何が残るかな', 'New hint: {hq}. What drops out, what stays?'),
 'cin.br.elim': ('{hq}なら、{x}は外れるね', '{hq}なら、{x}は外れますね', '{hq}なら{x}は消える', '{hq}なら、{x}はもう無いわね', '{hq}なら、{x}は外れるね', 'With {hq}, {x} is out.'),
 'cin.br.off': ('{hq}……{x}とか？', '{hq}……{x}、とかでしょうか', '{hq}……{x}か？', '{hq}……{x}なんてどう？', '{hq}……{x}、かね', '{hq}... maybe {x}?'),
 'cin.br.offLen': ('{x}は{hq}っぽいけど、{m}文字だよ', '{x}は{hq}に合いますけど、{m}文字ですよ', '{x}は{hq}らしいが、{m}文字だ。数が合わない', '{x}は{hq}っぽいけど、{m}文字よ。数が合わないわ', '{x}は{hq}らしいが、{m}文字だね。数が合わない', '{x} fits {hq}, but it has {m} letters.'),
 'cin.br.offNo': ('{x}って{hq}かなあ。ちょっと違う気がする', '{x}は{hq}とは少し違う気がします', '{x}は{hq}じゃないだろう', '{x}が{hq}？ちょっと違うんじゃない？', '{x}は{hq}とは少し違うんじゃないかね', 'Is {x} really {hq}? I don\'t think so.'),
 'cin.br.offStub': ('えー、{x}もありだと思うけどなあ', 'でも、{x}もなくはないと思うんですが', '……{x}も捨てきれない', 'あら、{x}も悪くないと思うけど', 'ふむ、{x}も捨てがたいんだがね', 'Eh, I still think {x} could work.'),
 'cin.br.offOk': ('あ、そっか。{x}はないか', 'あ、そうですね。{x}はないですね', '……そうか。{x}は無しだ', 'そうね。{x}はないわ', 'なるほど。{x}はないか', 'Oh, right. Not {x}.'),
 'cin.br.lost': ('うーん、{hq}って言われても、まだピンとこない', 'うーん、{hq}だけでは、まだピンときません', '{hq}だけでは、まだ絞れん', '{hq}だけじゃ、まだ分からないわ', '{hq}だけでは、まだ見当がつかんね', 'Hmm, {hq} alone doesn\'t ring a bell yet.'),
 'cin.br.weakAsk': ('{hq}って、たとえばどういうの？', '{hq}って、たとえばどういうものでしょう？', '{hq}というと、たとえば？', '{hq}って、たとえば何？', '{hq}というと、たとえばどんなものかね', 'Like what, for {hq}?'),
 'cin.br.cat': ('{hq}って言ったら、{a}とか{b}とか、そっち系だよね', '{hq}と言えば、{a}とか{b}とか、そういう系統ですよね', '{hq}なら、{a}や{b}の系統だ', '{hq}なら、{a}とか{b}とか、そっち系よね', '{hq}と言えば、{a}や{b}のたぐいだね', '{hq}... things like {a} or {b}, right?'),
 'cin.br.cat1': ('{hq}なら、{a}みたいなのが浮かぶ', '{hq}なら、{a}のようなものが浮かびます', '{hq}なら{a}のたぐいだ', '{hq}なら、{a}みたいなものね', '{hq}なら、{a}のようなものかね', '{hq} makes me think of things like {a}.'),
 'cin.br.len': ('{n}文字ってことは、{a}みたいに長さが合わないのは外れるね', '{n}文字ですから、{a}のように長さが合わないものは外れますね', '{n}文字だ。{a}のように長さが合わない物は消える', '{n}文字なら、{a}みたいに長さが合わないのは無しね', '{n}文字なら、{a}のように長さの合わないものは外れるね', '{n} letters, so things like {a} are out.'),
 'cin.br.near': ('{n}文字で{hq}なら……{x}が一番それっぽい気がする。まだ決めないけど', '{n}文字で{hq}なら……{x}が一番近い気がします。まだ決めませんが', '{n}文字で{hq}。……{x}が一番近い。まだ決めないが', '{n}文字で{hq}なら……{x}が一番それっぽいわね。まだ決めないけど', '{n}文字で{hq}なら……{x}が一番近い気がするね。まだ決めないが', '{n} letters and {hq}... {x} feels closest. Not deciding yet.'),
 'cin.br.nearWow': ('{x}！それっぽい！なんで分かるの？', '{x}……！それっぽいです。どうして分かるんですか？', '{x}か。……よく出てくるな', '{x}？ふうん、それっぽいわね', '{x}か。よく思いつくものだね', '{x}! That sounds right. How do you get these?'),
 'cin.br.nearRe': ('{x}か。ありそう', '{x}ですか。ありそうですね', '{x}か。あり得る', '{x}ね。ありそう', '{x}か。ありそうだね', '{x}. Could be.'),
 'cin.br.nearWait': ('{x}もあるけど、決めるのはまだ早いよ', '{x}もありますけど、決めるのはまだ早いです', '{x}はある。だが、決めるのはまだだ', '{x}もあるけど、決めるのはまだ早いわ', '{x}もあるが、決めるのはまだ早いね', '{x} is possible, but it\'s too early to decide.'),
 'cin.br.lean': ('{hq}で{n}文字なら、{a}か{b}あたりかな', '{hq}で{n}文字なら、{a}か{b}あたりでしょうか', '{hq}、{n}文字。{a}か{b}だ', '{hq}で{n}文字なら、{a}か{b}ね', '{hq}で{n}文字なら、{a}か{b}あたりかね', '{hq}, {n} letters... {a} or {b}, maybe.'),
 # 相談の途中のちょっとした出来事（cinhall の talkEvent）
 'cin.ev.sum': ('いったん整理しよう。今出てるのは{list}', 'いったん整理しましょう。今出ているのは{list}です', '整理する。出ているのは{list}', 'いったん整理しましょ。今あるのは{list}ね', 'ひとつ整理しよう。今出ているのは{list}だね', 'Let\'s recap. So far: {list}.'),
 'cin.ev.sumRe': ('こうして並べると、絞れてきたね', 'こうして並べると、絞れてきましたね', '並べると見えてくる', '並べると、だいぶ絞れたわね', 'こうして並べると、見えてくるね', 'Laid out like that, it\'s narrowing down.'),
 'cin.ev.recall': ('さっき{name}が言ってた{x}、今思うとありかも', 'さっき{name}が言っていた{x}、今思うとありかもしれません', 'さっき{name}が言った{x}。今ならあり得る', 'さっき{name}が言ってた{x}、今ならありかもね', 'さっき{name}が言っていた{x}、今思えばありかもしれんね', 'What {name} said earlier, {x}... might be it.'),
 'cin.ev.recallRe': ('でしょ？', 'でしょう？', '……だろう', 'でしょ？', 'だろう？', 'Told you.'),
 'cin.ev.quiet': ('……みんな黙っちゃったね', '……みんな黙ってしまいましたね', '……静かだな', '……急に静かね', '……みんな考え込んでしまったね', '...Everyone went quiet.'),
 'cin.ev.quietRe': ('考えてるんだって', '考えているんです', '考えている', '考えてるのよ', '考えているんだよ', 'We\'re thinking.'),
 'cin.ev.stakes': ('10億かかってるんだから、適当に決めないでよ', '10億がかかっているんですから、適当に決めないでくださいね', '10億がかかっている。適当に決めるな', '10億かかってるのよ。適当に決めないで', '10億がかかっているんだ。適当には決められんね', 'A billion is on the line. Don\'t just guess.'),
 'cin.ev.stakesRe': ('分かってるって', '分かっています', '分かっている', '分かってるわよ', '分かっているよ', 'I know.'),
}

# 人ごとの言い回し（族 → 台詞）。差し込める値は BASE の同じ族の文にある物だけ（tests/npc_lines.test.ts）
P = {
'npc_02_kanzaki': {  # レオン：根拠・期待値、私、ていねい（推理は強い）
 'cin.br.open': ['{topic}で{hq}、{n}文字。まず{hq}に当てはまる物を全部挙げてから、条件で削りましょう'],
 'cin.br.near': ['{n}文字、{hq}。条件を全部満たすのは、今のところ{x}だけです。まだ断定はしませんが', '確率で言えば{x}が一番高い。{n}文字で{hq}、どちらも満たします'],
 'cin.br.cat': ['{hq}に当てはまるのは、{a}、{b}……母数はまだ多いですね'],
 'cin.br.offNo': ['{x}は{hq}を満たしていません。条件から外れます'],
 'cin.br.elim': ['{hq}が出たので、{x}は条件から外れました'],
 'cin.br.nearRe': ['{x}。根拠は十分ありますね'],
},
'npc_03_kurose': {  # ココ：えへへ・顔色、私、ていねいめ
 'cin.br.open': ['えへへ、{hq}で{n}文字かあ。みなさん、何が浮かびます？'],
 'cin.br.off': ['{hq}……{x}、とかですか？えへへ、違ったらごめんなさい', '{hq}って聞くと、なんか{x}が浮かんじゃいます……'],
 'cin.br.offOk': ['あ、そっか……{x}はないですね。えへへ', 'うう、{x}はなかったかあ'],
 'cin.br.cat': ['{hq}って、{a}とか{b}とか、そっち系ですよね？', '{a}とか{b}とか……かわいいのが多いですね'],
 'cin.br.lost': ['うーん、{hq}だけじゃ分かんないです……', 'みなさんすごいなあ……私、まだピンときてないです'],
 'cin.br.nearWow': ['{x}！すごーい、なんで分かるんですか？', 'え、{x}？それっぽいです！'],
 'cin.br.nearRe': ['{x}かあ。えへへ、ありそうです'],
 'cin.br.nearWait': ['{x}、ありそうですけど……もうちょっと様子見ます？'],
},
'npc_04_mido': {  # リチャード：仕切る・損得、私
 'cin.br.open': ['{topic}、{hq}、{n}文字。まず連想を出し切ろう。候補に飛びつくのはその後だ'],
 'cin.br.cat': ['{hq}なら{a}、{b}あたりの系統だ。そこから攻めよう'],
 'cin.br.lean': ['{a}か{b}。私なら、この二つに絞って時間を使う'],
 'cin.br.offNo': ['{x}が{hq}？その線は捨てたまえ。時間の無駄だ'],
 'cin.br.nearWait': ['{x}は有力だ。だが、決めるのは材料がそろってからだ'],
},
'npc_05_shiraishi': {  # クロエ：人間観察、私、ていねい
 'cin.br.cat': ['{hq}なら、{a}とか{b}とか。みんなの顔を見ると、そっちを考えてますね'],
 'cin.br.lean': ['{a}か{b}。{a}って言った時、何人か顔が動きましたよ'],
 'cin.br.nearRe': ['{x}……言った人の顔、自信ありそうですね'],
 'cin.br.offNo': ['{x}？言いながら、自分でも首をかしげてましたよ'],
},
'npc_06_kiryu': {  # マイク：ゲーム用語、俺
 'cin.br.open': ['{hq}で{n}文字か。序盤は情報集めだな。とりあえず連想を出してこうぜ'],
 'cin.br.cat': ['{hq}なら{a}とか{b}とか。その系統で攻略だな'],
 'cin.br.off': ['{hq}……{x}とか？とりあえず撃ってみた'],
 'cin.br.offOk': ['{x}はハズレか。了解、次'],
 'cin.br.nearWow': ['{x}！今の読み、強すぎだろ'],
},
'npc_07_tachibana': {  # ダニー：自虐ギャグ・約束は守る、俺（推理は弱い）
 'cin.br.off': ['{hq}……{x}とか？……いや、言ってみただけ', '{hq}って言われたら、俺はもう{x}しか浮かばない'],
 'cin.br.offOk': ['{x}はないか。売れない芸人の勘なんて、こんなもんだよ', 'はい、{x}は撤回します。笑ってくれていいよ'],
 'cin.br.offStub': ['えー、{x}も捨てがたいんだけどなあ。……まあ俺の勘だしな'],
 'cin.br.lost': ['{hq}かあ……俺、こういうの一番苦手なんだよ', 'ごめん、まだ何も浮かんでない。みんな頼む'],
 'cin.br.nearWow': ['{x}！？なんでそんなすぐ出てくんの', '{x}か……俺の脳みそと交換してほしい'],
 'cin.br.weakAsk': ['{hq}って、たとえば？……ヒントのヒントがほしい'],
},
'npc_08_dojima': {  # ヴィクター：無口・裏を取る、俺
 'cin.br.open': ['{hq}、{n}文字。まず{hq}に合う物を挙げる'],
 'cin.br.cat': ['{hq}なら{a}、{b}。裏はまだ取れてない'],
 'cin.br.offNo': ['{x}は{hq}と合わん'],
 'cin.br.nearWait': ['{x}は筋がいい。だが裏を取ってからだ'],
 'cin.br.lean': ['{a}か{b}。どっちも決め手がない'],
},
'npc_09_asahina': {  # エミリー：覚えてるよ、私（推理は弱い）
 'cin.br.off': ['{hq}……{x}とか？前に見た気がするの', '{hq}って、{x}のことじゃないかな？'],
 'cin.br.offOk': ['そっか、{x}は違うんだね。覚えとく', 'あ、{x}はないんだ。覚えとくね'],
 'cin.br.offStub': ['えー、{x}もありだと思ったんだけどなあ'],
 'cin.br.lost': ['{hq}かあ……ちょっと待って、まだ考えてる', '私、こういうのゆっくりなの。みんなのを聞いて覚えるね'],
 'cin.br.nearWow': ['{x}！すごい、覚えとこう'],
 'cin.br.weakAsk': ['{hq}って、たとえばどういうの？教えて？'],
},
'npc_10_kujo': {  # フェリックス：張る・降りる・ツキ、俺
 'cin.br.open': ['{hq}で{n}文字。まだ張る時じゃない。まずは手札を並べようぜ'],
 'cin.br.cat': ['{hq}なら{a}、{b}。手札はそのあたりだな'],
 'cin.br.lean': ['俺なら{a}に張る。{b}は押さえだな'],
 'cin.br.near': ['{n}文字で{hq}……俺の勘じゃ{x}だ。まだ張らないけどね'],
 'cin.br.nearWait': ['{x}か。悪くないが、まだ降りる余地は残しておこう'],
},
'npc_11_kisaragi': {  # ロザリー：余裕・少し突き放す、私
 'cin.br.open': ['{hq}で{n}文字ね。いいわ、まずは思いつくことを言ってみなさい'],
 'cin.br.cat': ['{hq}なら{a}か{b}でしょう。ほかに何かある？'],
 'cin.br.off': ['{hq}……{x}かしら。違う？そう'],
 'cin.br.offNo': ['{x}が{hq}？ずいぶん想像力が豊かね'],
 'cin.br.nearRe': ['{x}ね。悪くないわ'],
 'cin.br.lost': ['{hq}だけじゃ退屈ね。次のヒントを待つわ'],
},
'npc_12_kuze': {  # アルバート：興味深い・仮説、私、年配（推理は強い）
 'cin.br.open': ['{topic}で{hq}、{n}文字。興味深いね。まずは仮説を並べてみようか'],
 'cin.br.near': ['仮説を一つ。{n}文字で{hq}なら、{x}がよく合う。検証はこれからだがね', '{x}はどうだろう。{hq}にも{n}文字にも合う、なかなか筋のいい仮説だ'],
 'cin.br.cat': ['{hq}から連想すると、{a}、{b}……実に幅が広い'],
 'cin.br.offNo': ['{x}は面白い発想だが、{hq}とは少し合わないね'],
 'cin.br.elim': ['{hq}が出た。これで{x}の仮説は捨てていい'],
},
'npc_15_helena': {  # ヘレナ：根拠は？、私
 'cin.br.cat': ['{hq}なら{a}か{b}。根拠のある所から始めましょう'],
 'cin.br.offNo': ['{x}が{hq}？根拠は？'],
 'cin.br.nearWait': ['{x}ね。根拠は分かるけど、決めるのはもう一つ材料が出てから'],
 'cin.br.lean': ['{a}か{b}。どちらも{hq}の根拠はあるわね'],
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
d = json.load(open(p, encoding='utf-8'))
for npc, fams in P.items():
    for f, lines in fams.items():
        d.setdefault(npc, {})[f] = lines
json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(ja), len(en), sum(len(v) for f in P.values() for v in f.values()))
