#!/usr/bin/env python3
"""食事の出来事の台本（scenes_*.txt・lines.txt・solo.txt）→ src/data/meal_scenes.json

scenes：@人 / # 場面の名前 [w=living|prison] [t=am|pm] [d=この日から] [a=この人が同じ食卓にいない時だけ（脱落した後も出さない）] / N 地の文 / L 相手の台詞|表情 /
        ? 選択肢|友好度 / > その返事|表情 / ~ 次の食事の後、最初に話しかけた時の一言|表情
lines ：share＝おかずを分ける、quiet＝静かに食べる、good/bad＝その日の結果、warm/cold＝同じ卓の 2 人目の一言
"""
import glob, json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
FACES = {'normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'}

def cut(s, what):
    t, _, e = s.rpartition('|')
    if not t:
        t, e = s, 'normal'
    if e not in FACES:
        sys.exit(f'表情が違う: {what} {s}')
    return [t.strip(), e]

people, who, sc, opt = {}, None, None, None
for f in sorted(glob.glob(os.path.join(here, 'scenes_*.txt'))):
    for raw in open(f, encoding='utf-8'):
        l = raw.rstrip('\n')
        if not l:
            continue
        k, r = l[0], l[1:].strip()
        if k == '@':
            who = people.setdefault(r, {'scenes': []})
        elif k == '#':
            sid, *kv = r.split()
            sc = {'id': sid, 'pre': [], 'options': []}
            for x in kv:
                a, b = x.split('=')
                sc[{'w': 'wing', 't': 'time', 'd': 'minDay', 'a': 'absent'}[a]] = int(b) if a == 'd' else b
            who['scenes'].append(sc)
        elif k == 'N':
            sc['pre'].append([r])
        elif k == 'L':
            sc['pre'].append(cut(r, sc['id']))
        elif k == '?':
            lab, f_ = r.rsplit('|', 1)
            opt = {'label': lab, 'f': int(f_), 'react': []}
            sc['options'].append(opt)
        elif k == '>':
            opt['react'].append(cut(r, sc['id']))
        elif k == '~':
            opt['after'] = cut(r, sc['id'])
        else:
            sys.exit(f'読めない行: {l}')
for raw in open(os.path.join(here, 'lines.txt'), encoding='utf-8'):
    l = raw.strip()
    if not l:
        continue
    if l[0] == '@':
        who = people[l[1:]]
        who['lines'] = {}
    else:
        k, r = l.split(' ', 1)
        who['lines'].setdefault(k, []).append(cut(r, k))
solo = []
for raw in open(os.path.join(here, 'solo.txt'), encoding='utf-8'):
    l = raw.strip()
    if not l:
        continue
    w, r = l.split(' ', 1)
    t, _, tm = r.partition('|')
    solo.append({'wing': w, 'text': t, **({'time': tm} if tm else {})})
for n, p in people.items():
    assert set(p['lines']) == {'share', 'quiet', 'good', 'bad', 'warm', 'cold'}, n
    for s in p['scenes']:
        assert len(s['options']) == 2 and all(o['react'] and o.get('after') for o in s['options']), (n, s['id'])
out = {'version': 1, 'note': '食事の出来事（src/core/mealScene.ts・src/app/mealScene.ts）。元の台本と書き方は tools/meal/（build.py で作り直す。このファイルを直接書き換えない）。', 'people': people, 'solo': solo}
json.dump(out, open(os.path.join(here, '../../src/data/meal_scenes.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(people), sum(len(p['scenes']) for p in people.values()), len(solo))
