"""face.txt → src/data/facetalk.json。鍵の抜けと、入る言葉（{n}{k}{a}{b}）の抜けを確かめる"""
import json, pathlib, re, sys
here = pathlib.Path(__file__).parent
NEED = dict(qs='n', qf='n', ss='', sw='', fs='', fw='', h='', po='', py='', pn='', aq='', d='ab', dy='', dn='')
NEED['as'] = 'k'
people, who, bad = {}, None, []
for no, line in enumerate((here / 'face.txt').read_text(encoding='utf-8').splitlines(), 1):
    if not line.strip() or line.startswith('#'): continue
    if line.startswith('@'): who = line[1:].strip(); people[who] = {}; continue
    key, text = line.split('：', 1)
    if key in people[who]: bad.append(f'{no}: {who} の {key} が2回')
    people[who][key] = text.strip()
for p, v in people.items():
    for k, holes in NEED.items():
        if k not in v: bad.append(f'{p}: {k} が無い')
        elif sorted(re.findall(r'\{(\w)\}', v[k])) != sorted(holes): bad.append(f'{p}: {k} の入る言葉が違う「{v[k]}」')
    bad += [f'{p}: 知らない鍵 {k}' for k in v if k not in NEED]
if len(people) != 22: bad.append(f'人数 {len(people)}')
if bad: sys.exit('\n'.join(bad))
out = {'_note': '競技の途中の1対1の時間の台詞（docs/late_volume.md）。tools/reunion/face.txt を直して build_face.py で作る。字幕だけ', 'people': people}
(here / '../../src/data/facetalk.json').resolve().write_text(json.dumps(out, ensure_ascii=False, indent=0) + '\n', encoding='utf-8')
print(len(people), '人', sum(len(v) for v in people.values()), '文')
