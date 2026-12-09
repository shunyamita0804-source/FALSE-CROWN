"""裏の性格の編集画面を作る：python3 -I tools/hidden_editor/build.py 出力先.html
src/data/npc_hidden.json（項目と初期値）と、表示名・職業・紹介文を、template.html に埋め込む。"""
import json, re, sys, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
hid = json.loads((root / 'src/data/npc_hidden.json').read_text())
names = json.loads((root / 'src/data/npc_names.json').read_text())['characters']
chars = (root / 'src/data/characters.ts').read_text()
people = []
for nid in hid['characters']:
    m = re.search(r"id: '" + nid + r"'[^\n]*job: '([^']*)',\s*\n\s*profile: '([^']*)'", chars)
    people.append({'id': nid, 'name': names[nid]['ja']['short'], 'job': m.group(1) if m else '', 'profile': m.group(2) if m else ''})
prof = {q['id']: q['ability'] for q in json.loads((root / 'src/data/npc_profiles.json').read_text())['profiles']}
ab_traits = [
    {'key': 'logic', 'label': '論理力', 'help': 'パズル・計算・筋道。アセンブルパズルや論理系の競技の速さと正確さ', 'group': '手帳に出る能力'},
    {'key': 'memory', 'label': '記憶力', 'help': '覚えて思い出す。記憶系の競技の取りこぼし', 'group': '手帳に出る能力'},
    {'key': 'observation', 'label': '観察力', 'help': '見て気づく。置き間違い・見落とし、相手の癖を読む', 'group': '手帳に出る能力'},
    {'key': 'strategy', 'label': '戦略力', 'help': '先読みと読み合い。盤上の対戦やクラウン・ゲートの判断の迷い', 'group': '手帳に出る能力'},
    {'key': 'negotiation', 'label': '交渉力', 'help': '持ちかけ・対案の上手さ。話を割り引いて聞く', 'group': '手帳に出る能力'},
    {'key': 'luck', 'label': '運', 'help': 'カードなどの引き（8 以上で効く。いまは一部の競技だけ）', 'group': '手帳に出る能力'},
    {'key': 'acting', 'label': '演技（非表示）', 'help': '本心を隠す力。嘘を見抜かれにくい。手帳には出ない', 'group': '隠れた能力'},
]
defaults = dict(hid['characters'])
ab_defaults = {i: {t['key']: prof[i][t['key']] for t in ab_traits} for i in hid['characters']}
# まだゲームに入っていない人（追加・2周目）は draft_people.json のたたき台を初期値にする
draft = json.loads((root / 'tools/hidden_editor/draft_people.json').read_text())
for q in people:
    q['group'] = 'out' if q['id'] in draft['out'] else 'now'
for q in draft['people']:
    people.append({'id': q['id'], 'name': q['name'], 'job': q['job'], 'profile': q['profile'], 'group': q['group'], 'draft': True})
    defaults[q['id']] = q['hidden']
    ab_defaults[q['id']] = q['ability']
order = [g['key'] for g in draft['groups']]
people.sort(key=lambda q: order.index(q['group']))
data = {'traits': hid['traits'], 'people': people, 'groups': draft['groups'], 'defaults': defaults, 'abilityTraits': ab_traits, 'abilityDefaults': ab_defaults}
html = (root / 'tools/hidden_editor/template.html').read_text().replace('__DATA__', json.dumps(data, ensure_ascii=False).replace('<', '\\u003c'))
pathlib.Path(sys.argv[1]).write_text(html)
print('ok', len(html))
