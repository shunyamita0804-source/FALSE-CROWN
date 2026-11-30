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
data = {'traits': hid['traits'], 'people': people, 'defaults': hid['characters']}
html = (root / 'tools/hidden_editor/template.html').read_text().replace('__DATA__', json.dumps(data, ensure_ascii=False).replace('<', '\\u003c'))
pathlib.Path(sys.argv[1]).write_text(html)
print('ok', len(html))
