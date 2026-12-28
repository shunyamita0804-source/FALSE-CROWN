#!/usr/bin/env python3
"""水漏れの夜の台本（*.txt）→ src/data/leak_night.json。書き方は README.md"""
import glob, json, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
FACES = {'normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'}
NEED = 'no okL okH futon mA mUp mDn mHi mLo mOwnB mOwnW mF mSame mOther mDodge lA lLover lName lNone lHide sH sM sL oDodge pCheer pTease pQuiet q qAr qBr bye morn sofa heard yR caught'.split()
OPT = 'lClash oPair oOut oCrush oNone xL xC'.split()
# その日のことか前の日のことか決まってしまう言葉（「あの日」だけは出す時に直す）
BAD = re.compile(r'あの夜|あの晩|次の日|翌日|昨日')
people, who = {}, None
for f in sorted(glob.glob(os.path.join(here, '[0-9]*.txt'))):
    for n, raw in enumerate(open(f, encoding='utf-8'), 1):
        l = raw.strip()
        if not l or l[0] == '#':
            continue
        at = f'{os.path.basename(f)}:{n}'
        if l[0] == '@':
            who = people.setdefault(l[1:], {'order': 'match', 'ask': [], 'lines': {}})
            continue
        k, *r = l.split('|')
        if k == 'order':
            who['order'] = r[0]
        elif k in ('qA', 'qB'):
            who['ask'].append({'label': r[0], 'friend': int(r[1]) if len(r) > 1 else (1 if k == 'qA' else 0)})
        else:
            if k not in NEED + OPT or len(r) != 2 or r[0] not in FACES or k in who['lines']:
                sys.exit(f'書き方が違う: {at} {l}')
            if k.startswith('m') and k != 'morn' and BAD.search(r[1]):
                sys.exit(f'日の決まった言葉: {at} {l}')
            who['lines'][k] = [*r[1].split('／'), r[0]]
for p, d in people.items():
    miss = [k for k in NEED if k not in d['lines']]
    if miss or len(d['ask']) != 2:
        sys.exit(f'足りない: {p} {miss} {d["ask"]}')
out = {'note': '水漏れの夜の台詞（声なし）。元は tools/leak_night/*.txt、作るのは build.py。各行は [文…, 表情]', 'people': people}
json.dump(out, open(os.path.join(here, '../../src/data/leak_night.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(people), '人', sum(len(d['lines']) for d in people.values()), '札')
