#!/usr/bin/env python3
"""確率で起きる出来事の台本（*.txt）→ src/data/chance.json（決まりは src/core/chanceEvents.ts、説明は docs/chance.md）

0_common.txt  名前 文 （地の文は 名前 N/O/G 文。N＝地の文、O＝オブザーバー、G＝看守。同じ名前の行は順に続く）
ほかの *.txt  @人 / 鍵 文|表情（lost だけは 物の名前|見た目）。鍵の意味は docs/chance.md
"""
import glob, json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
FACES = {'normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'}
KEYS = '''bell bell2 bellA dark dark2 darkA lost own notmine ownA letter wrote notme letterA
lotlose lotgot lotA search searchok searchA cold1 cold2 cold3 blanket coldA hat hat2 hatA'''.split()
ui, story, people, who = {}, {}, {}, None
for l in open(os.path.join(here, '0_common.txt'), encoding='utf-8'):
    l = l.strip()
    if not l or l[0] == '#':
        continue
    k, r = l.split(' ', 1)
    if r[:2] in ('N ', 'O ', 'G '):
        story.setdefault(k, []).append([r[0], r[2:].strip()])
    else:
        ui[k] = r
for f in sorted(glob.glob(os.path.join(here, '[1-9]*.txt'))):
    for l in open(f, encoding='utf-8'):
        l = l.strip()
        if not l:
            continue
        if l[0] == '@':
            who = people.setdefault(l[1:], {})
            continue
        k, r = l.split(' ', 1)
        if k not in KEYS or k in who:
            sys.exit(f'鍵が違う・二重: {l}')
        if k == 'letter':
            who[k] = [r]
            continue
        t, _, e = r.partition('|') if k == 'lost' else r.rpartition('|')
        if not t or (k != 'lost' and e not in FACES):
            sys.exit(f'読めない行: {l}')
        who[k] = [t, e]
for p, x in people.items():
    if set(KEYS) - set(x):
        sys.exit(f'{p} に足りない: {set(KEYS) - set(x)}')
json.dump({'ui': ui, 'story': story, 'people': people}, open(os.path.join(here, '../../src/data/chance.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(people), '人', sum(len(x) for x in people.values()), '文')
