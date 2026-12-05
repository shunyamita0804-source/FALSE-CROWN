"""受付の待ち合わせを、大きなリスクのある出来事にする（2026-12-06 本人「受付で待ち合わせるのはかなり大きなリスクを背負う大イベント」）。
リポジトリの根で gen_chat.py → pm_lines.py → pm_personal.py の後に `python3 scripts/locale/face_event.py`。
- 会えた時の第一声は人ごとの緊張（tense）。そのあと、人が来る（step）／相手が迷う（nervous）／腹をくくる（bold）のどれか。
- 人が来た時は 偶然を装う・構わず続ける・いったん別れる。迷った時は 手短に・無理しなくていい。最後に時間をずらして戻る（bye）。
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = 'cin.pm.face.'
REG = ('', '@polite', '@stern', '@lady', '@elder')
# 鍵 → (ふつう, 丁寧, 硬い, 淑女, 年配), 英語
SPOKEN = {
 'tense': (('来てくれたんだ。……でもここ、チームの誰が通ってもおかしくない。手短にいこう', '来てくださったんですね。……でも、ここは誰が通ってもおかしくありません。手短に', '来たか。……ここは人の目がある。手短に済ませるぞ', '来てくれたのね。……でもここ、誰が通ってもおかしくないわ。手短にね', '来てくれたね。……ここは人目がある。手早く済ませよう'), "You came. ...Anyone from our teams could walk through here. Let's be quick."),
 'step': (('待って、足音……{name}だ。こっちに来る', '待ってください。……{name}が、こっちに来ます', '待て。{name}が来る', '待って。……{name}がこっちに来るわ', 'おや……{name}がこちらに来るね'), 'Wait, footsteps... it\'s {name}. Coming this way.'),
 'casualOk': (('……行った？心臓が止まるかと思った', '……行きましたか？心臓が止まるかと思いました', '……行ったか。肝が冷えた', '……行ったわね。寿命が縮んだわ', '……行ったようだね。肝が冷えたよ'), '...Gone? My heart nearly stopped.'),
 'casualSeen': (('……今の、見られたかも。あの顔、絶対に怪しんでた', '……今の、見られたかもしれません。あの顔は怪しんでいました', '……見られたな。あの目は怪しんでいた', '……見られたわね。あの顔、何か勘づいたわよ', '……見られたかもしれないね。あの目は何か勘づいていた'), '...We were seen. That look was suspicious.'),
 'keep': (('……度胸あるね。じゃあ、このまま続けよう', '……度胸がありますね。では、このまま', '……肝が据わっているな。続けるぞ', '……いい度胸ね。嫌いじゃないわ。続けましょ', '……肝が据わっているね。では続けよう'), "...You've got nerve. Let's keep going."),
 'split': (('……今日はここまでにしよう。続きは端末で', '……今日はここまでにしましょう。続きは端末で', '……ここまでだ。続きは端末でな', '……今日はここまでね。続きは端末で', '……今日はここまでにしよう。続きは端末で'), "...Let's stop here. We'll finish on the device."),
 'nervous': (('……やっぱり怖くなってきた。見られたら、チームに居場所がなくなる', '……やっぱり怖くなってきました。見られたら、チームに居場所がなくなります', '……正直、迷っている。見られた時の代償が大きすぎる', '……少し迷ってるの。見られたら、チームに説明できないわ', '……来てはみたが、迷っていてね。仲間を欺くのは性に合わない'), "...I'm getting scared. If we're seen, I'm done with my team."),
 'calmOk': (('……うん。急ごう', '……はい。急ぎましょう', '……ああ。急ぐぞ', '……そうね。急ぎましょ', '……そうだね。急ごう'), "...Right. Let's hurry."),
 'released': (('……ありがとう。その気づかい、覚えとく', '……ありがとうございます。この気づかい、覚えておきます', '……すまん。借りにしておく', '……そう。その気づかい、覚えておくわ', '……ありがとう。その気づかいは忘れないよ'), "...Thanks. I'll remember that."),
 'bold': (('来たからには半端はなし。危ない橋は一回で渡り切ろう', '来たからには、半端はなしです。一回で渡り切りましょう', '来たからには半端はなしだ。一度で済ませる', '来たからには半端はなしよ。一度で済ませましょ', '来たからには、半端はなしにしよう。一度で済ませるんだ'), "We're here, so no half measures. One crossing of this bridge."),
 'bye': (('戻る時は時間をずらそう。先に行って', '戻る時は、時間をずらしましょう。お先にどうぞ', '戻るのは時間をずらせ。先に行け', '戻る時は時間をずらしましょ。先に行って', '戻る時は時間をずらそう。先にお行き'), "Let's go back at different times. You go first."),
}
UI = {
 'risk.title': ('{name}が受付に向かってくる', '{name} is heading for reception'),
 'risk.note': ('見られたら、チームに内通を疑われます（あとで問い詰められることがあります）。', 'If you are seen, your team may suspect you of leaking (and question you later).'),
 'casual': ('偶然を装う', 'Act like it\'s a coincidence'),
 'casualHint': ('ごまかせるかは相手の勘しだい', 'Depends on how sharp they are'),
 'keep': ('構わず続ける', 'Keep going'),
 'keepHint': ('必ず見られる。相手の信用は上がる', 'You will be seen. Your partner trusts you more'),
 'split': ('いったん別れる', 'Split up for now'),
 'splitHint': ('見られないが、今回の見せ合いはなし', 'Not seen, but no swap this time'),
 'nervous.title': ('{name}が迷っている', '{name} is hesitating'),
 'calm': ('手短に終わらせよう', "Let's make it quick"),
 'release': ('無理しなくていい、戻ろう', "Don't push it. Let's go back"),
 'releaseHint': ('見せ合いはなし。相手の好感と信用が上がる', 'No swap. They like and trust you more'),
 'seen': ('{name}に見られた。あとで問い詰められるかもしれない', '{name} saw you. You may be questioned later'),
 'seenOther': ('{name}に、{partner}と会っているところを見られた', '{name} saw you meeting {partner}'),
 'safe': ('{name}は気づかずに通り過ぎた', '{name} walked past without noticing'),
}
# 人ごとの第一声と迷い（その人の言葉で。俺はマイク・ダニー・ヴィクター・フェリックスだけ）
OWN = {
 'npc_02_kanzaki': ('受付は三つの会議室の動線が交わる場所です。長居するほど、見られる確率は上がります', '……計算し直しました。見られた時の損失が、ヒントの価値を上回るかもしれません'),
 'npc_03_kurose': ('ほんとに来てくれた……！でもここ、誰か通ったら一発でばれますよね。どきどきします', 'あの……やっぱり怖くなってきちゃいました。見られたら、チームで私の居場所がなくなっちゃう'),
 'npc_04_mido': ('時間どおりだな。ここは人の目がある。見られて困るのはお互い様だ、手短に済ませるぞ', '……正直に言う。ここまで来て迷っている。見られた時の代償が大きすぎる'),
 'npc_05_shiraishi': ('……私、人の顔を見るのは得意なのに、見られるのは苦手なんです。早く済ませましょう', 'ごめんなさい、手が震えてて。……見られたら、私の顔が全部しゃべっちゃいそうです'),
 'npc_06_kiryu': ('よっ。……ここ、見つかったら即アウトのステルスミッションだな。手早くいこう', 'やべ、急に心拍上がってきた。ここで見つかったらゲームオーバーだよな……'),
 'npc_07_tachibana': ('来てくれたか……。いや、正直ビビってる。ここで誰かに会ったら、言い訳が一個も思いつかない', '……悪い、足がすくんでる。チームのやつらの顔が浮かんでさ'),
 'npc_08_dojima': ('……来たか。入口は俺が見ておく。手短にな', '……仲間を裏切ってる気がしてな。少し、迷ってる'),
 'npc_09_asahina': ('来てくれた……！あのね、ここに来るまで誰とすれ違ったか、ずっと数えてたの', 'どうしよう、やっぱり怖い。誰かに見られたら、ずっと覚えられちゃう'),
 'npc_10_kujo': ('来たね。……チップを全部テーブルに置いた気分だ。見られたら、お互いただじゃ済まない', '……らしくないけど、降りたくなってきた。この賭け、レートが高すぎる'),
 'npc_11_kisaragi': ('遅いわ。……私をこんな所で待たせるの、あなたくらいよ。手短にね', '……気が変わりそう。私がここにいるのを見られたら、面倒なことになるのよ'),
 'npc_12_kuze': ('来てくれたね。……この年で人目を忍ぶことになるとは。手早く済ませよう', '……来てはみたものの、迷っていてね。仲間を欺くのは、どうにも性に合わない'),
 'npc_15_helena': ('来てくれたのね。ここは人の出入りが読めないわ。用件だけにしましょう', '……ごめんなさい、少し迷ってる。見られたら、チームに説明できないわ'),
}

def load(p):
    return json.load(open(p, encoding='utf-8'))
ja_p = os.path.join(ROOT, 'src/locales/ja/chat.json')
en_p = os.path.join(ROOT, 'src/locales/en/chat.json')
pm_p = os.path.join(ROOT, 'src/locales/ja/pm_lines.json')
ja, en, pm = load(ja_p), load(en_p), load(pm_p)
for k, (jas, e) in SPOKEN.items():
    for r, s in zip(REG, jas):
        ja[P + k + r] = s
    en[P + k] = e
for k, (j, e) in UI.items():
    ja[P + k] = j
    en[P + k] = e
for npc, (tense, nervous) in OWN.items():
    fams = pm.setdefault(npc, {})
    fams[P + 'tense'] = [tense]
    fams[P + 'nervous'] = [nervous]
json.dump(ja, open(ja_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(en, open(en_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(pm, open(pm_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(SPOKEN), len(UI), len(OWN))
