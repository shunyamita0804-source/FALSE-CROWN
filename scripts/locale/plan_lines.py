"""くじの後のチーム発表と作戦の時間（2026-12-06 本人）の文。リポジトリの根で gen_chat.py などの後に `python3 scripts/locale/plan_lines.py`。"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REG = ('', '@polite', '@stern', '@lady', '@elder')
UI = {
 'cin.stPlan': ('作戦タイム　誰と組むか', 'Strategy time: who will you team up with?'),
 'cin.readyTextPlan': ('全員の準備が整うと、締切を待たずにお題1が出ます。それまでは取り消して、話したり約束したりできます。', 'When everyone is ready, the first topic starts right away. Until then you can cancel, talk and make deals.'),
 'cin.planGo': ('準備完了', 'Ready'),
 'cin.note.plan': ('作戦タイム：あなたはチーム{team}。仲間と作戦を立てるか、ほかのチームの人と組むなら今', 'Strategy time: you are on Team {team}. Plan with your team, or team up with someone from another team now'),
 'cin.plan.head': ('チーム発表', 'Teams'),
 'cin.plan.sub': ('この 4 人で最後まで戦います。作戦タイム {m} 分：仲間と話すか、ほかのチームの人と組むか', 'These four play together to the end. {m} min of strategy time: talk with your team, or team up across teams'),
 'cin.plan.you': ('{name}（あなた）', '{name} (you)'),
 'cin.laneAns': ('の答え', 'answer'),
 'cin.lc.0': ('赤', 'Red'),
 'cin.lc.1': ('青', 'Blue'),
 'cin.lc.2': ('緑', 'Green'),
 'cin.pm.laneQ': ('どの答えの話？', 'Which answer?'),
 'cin.confLead2': ('確信 2 以上が「はっきりした賛成」として数えられます（3 人で暫定）。確信 3 の案は、推理の得意な仲間ほど、あなたの信用より中身で判断します。', 'Confidence 2 or more counts as a clear yes (3 make it provisional). With confidence 3, sharper teammates judge the idea itself more than your credit.'),
 'cin.plan.toast': ('作戦タイム {m} 分。準備完了がそろうとお題が出ます', '{m} min of strategy time. The topic starts when everyone is ready'),
}
SPOKEN = {
 'cin.think.0': (('組んでる人がいたら、向こうのヒントも聞いてみてよ', '組んでいる方がいたら、向こうのヒントも聞いてみてください', '組んだ相手がいるなら、向こうのヒントも聞き出しておけ', '組んだ相手がいるなら、向こうのヒントも聞いておいて', '組んだ相手がいるなら、向こうのヒントも聞いてみるといい'), 'If you teamed up with someone, ask about their hints too.'),
 'cin.think.1': (('まだ決め打ちはやめよう。ヒントをもう少し見たい', 'まだ決めつけずに、ヒントをもう少し見ましょう', '決め打ちはまだ早い。ヒントを見直す', 'まだ決めつけるのは早いわ。ヒントをよく見て', 'まだ決め打ちは早いね。ヒントをもう一度見てみよう'), "Let's not lock anything in yet. I want another look at the hints."),
 'cin.plan.react.0': (('よろしく。この4人でいこう', 'よろしくお願いします。この4人で頑張りましょう', 'この4人か。足並みはそろえてもらう', 'よろしくね。足を引っ張らないでちょうだい', 'よろしく頼むよ。いいチームになりそうだ'), "Nice to meet you, team. Let's do this."),
 'cin.plan.react.1': (('チーム{team}、悪くない顔ぶれだね', 'チーム{team}、心強い顔ぶれですね', 'チーム{team}か。悪くない', 'チーム{team}ね。まあ、悪くないわ', 'チーム{team}か。面白い顔ぶれだね'), 'Team {team}. Not a bad lineup.'),
 'cin.plan.react.2': (('ほかのチーム、手強そうだな……', 'ほかのチームも手強そうですね', '……向こうのチームは侮れんな', '向こうのチーム、厄介そうね', '向こうのチームも手強そうだね'), 'The other teams look tough...'),
 'cin.plan.react.3': (('組む相手、もう決めた？', 'ほかのチームと組むなら、今のうちですね', '組むなら今のうちだ', '組む相手は、選ばないとね', '組むなら、今のうちだろうね'), 'Picked anyone to team up with yet?'),
}
def load(p):
    return json.load(open(p, encoding='utf-8'))
ja_p = os.path.join(ROOT, 'src/locales/ja/chat.json')
en_p = os.path.join(ROOT, 'src/locales/en/chat.json')
ja, en = load(ja_p), load(en_p)
for k, (j, e) in UI.items():
    ja[k] = j
    en[k] = e
for k, (js, e) in SPOKEN.items():
    for r, x in zip(REG, js):
        ja[k + r] = x
    en[k] = e
json.dump(ja, open(ja_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(en, open(en_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(UI), len(SPOKEN))
# 相談のチャットの全画面（2026-12-06 本人）
for lang, d in ((ja, {'cin.chat.expand': '全画面', 'cin.chat.fullTitle': 'チーム{team}の相談'}), (en, {'cin.chat.expand': 'Full screen', 'cin.chat.fullTitle': 'Team {team} chat'})):
    d0 = lang
    d0.update(d)
json.dump(ja, open(ja_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(en, open(en_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
