#!/usr/bin/env python3
"""一言集（src/data/hitokoto.json）へ 2027-01-02 の追加分を入れる。何度流しても同じ結果（added.json の鍵を入れ直す）。
slots.txt＝あいさつ・第一声・呼びかけ・別れ際・返事（手で書いた文） heads.txt＝小さな出来事の台詞の出だしと同じ文（今の台詞から2回以上出る物を拾った）"""
import json, os, re
HERE = os.path.dirname(os.path.abspath(__file__)); P = os.path.join(HERE, '../../src/data/hitokoto.json'); A = os.path.join(HERE, 'added.json')
SLOTS = 'greet_morning_n greet_morning_c greet_day_n greet_day_c greet_night_n greet_night_c open_n open_n open_c call_n call_c bye_n bye_n bye_c ans_accept ans_refuse ans_thanks ans_learn ans_glad ans_down'.split()
bare = lambda s: re.sub(r'[…、。！？〜ー・\s♡]', '', s)
D = json.load(open(P, encoding='utf-8')); H = D['characters']
old = json.load(open(A, encoding='utf-8')) if os.path.exists(A) else {}
for w, ks in old.items():
    for k in ks: H[w].pop(k, None)
added = {w: [] for w in H}
def put(w, slot, t, g=None):
    if any(e['t'] == t and e.get('g') in (None, g) and k.startswith(slot) for k, e in H[w].items()): return
    n = max([int(m.group(1)) for k in H[w] if (m := re.fullmatch(re.escape(slot) + r'(\d+)', k))] + [0]) + 1
    H[w][f'{slot}{n}'] = {'t': t, **({'g': g} if g else {})}; added[w].append(f'{slot}{n}')
rows = lambda f: [l.rstrip('\n').split('=', 1) for l in open(os.path.join(HERE, f), encoding='utf-8') if l.strip() and l[0] != '#']
for w, v in rows('slots.txt'):
    for slot, cell in zip(SLOTS, v.split('|'), strict=True):
        for t in cell.split('/'):
            m = re.fullmatch(r'(.*?)(?:\(([mf])\))?', t); put(w, slot, m.group(1), m.group(2))
for w, v in rows('heads.txt'):
    have = {bare(e['t']) for e in H[w].values()}
    for t in v.split('|'):
        if bare(t) not in have: put(w, 'cue_w', t); have.add(bare(t))
json.dump(added, open(A, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
src = open(P, encoding='utf-8').read()
open(P, 'w', encoding='utf-8').write(json.dumps(D, ensure_ascii=False, indent=FMT) + '\n' if (FMT := 1) else '')
print(sum(map(len, added.values())), '本', sum(len(H[w][k]['t']) for w in added for k in added[w]), '字')
