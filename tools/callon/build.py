#!/usr/bin/env python3
"""誘いに来る出来事の台本（*.txt）→ src/data/callon.json（決まりは src/core/callon.ts、説明は docs/callon.md）

@人
go/no/stood/meal/game/fetch/fetch1/tip 文|表情 : 共通の一言（{game}＝遊びの名前、{who}＝話し込んでいる人たち、{room}＝部屋、{o}＝ほかの人、{item}＝品）
# 場面の名前 at=部屋.場所 か at=here  [w=living|prison（here の時は必ず）] [t=am|night] [d=この日から] [lv=この友好度から] [g=m|f 主人公の性別]
C 誘いの一言 / N 地の文 / L 相手の台詞|表情 / Q 選ぶ時の地の文
? 選択肢|友好度[|r2（尊敬度）][|min=分][|item=品][|tip（ほかの人の好物を教わる）] / > その返事 / ~ 時間がたってから、最初に話しかけた時の一言
"""
import glob, json, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
FACES = {'normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'}
COMMON = {'go', 'no', 'stood', 'meal', 'game', 'fetch', 'fetch1', 'tip'}
# 前の日や、館で何日か過ごした事が前提の言葉：DAY1 には出さない
PAST = re.compile(r'昨日|昨夜|昨晩|毎日|毎晩|毎朝|前からそろえ|この前|何日|四回|初めの頃|三日')


def cut(s, what):
    t, _, e = s.rpartition('|')
    if e not in FACES or not t:
        sys.exit(f'表情が無い: {what} {s}')
    return [t.strip(), e]


people, who, sc, opt = {}, None, None, None
for f in sorted(glob.glob(os.path.join(here, '*.txt'))):
    for raw in open(f, encoding='utf-8'):
        l = raw.strip()
        if not l:
            continue
        k, r = l[0], l[1:].strip()
        word = l.split(' ', 1)[0]
        if k == '@':
            who = people.setdefault(r, {'lines': {}, 'scenes': []})
        elif word in COMMON:
            who['lines'][word] = cut(l.split(' ', 1)[1], word)
        elif k == '#':
            sid, *kv = r.split()
            a = dict(x.split('=') for x in kv)
            sc = {'id': sid, 'at': a['at'], 'wing': a.get('w') or ('prison' if a['at'].startswith('cells.') else 'living')}
            if a['at'] == 'here' and 'w' not in a:
                sys.exit(f'棟が無い: {sid}')
            for q, n in (('t', 'time'), ('g', 'hero')):
                if q in a:
                    sc[n] = a[q]
            for q, n in (('d', 'minDay'), ('lv', 'friend')):
                if q in a:
                    sc[n] = int(a[q])
            sc.update(pre=[], options=[])
            who['scenes'].append(sc)
        elif k == 'C':
            sc['call'] = cut(r, sc['id'])
        elif k == 'N':
            sc['pre'].append([r])
        elif k == 'L':
            sc['pre'].append(cut(r, sc['id']))
        elif k == 'Q':
            sc['q'] = r
        elif k == '?':
            lab, fr, *ex = r.split('|')
            opt = {'label': lab, 'f': int(fr), 'react': []}
            for x in ex:
                if x == 'tip':
                    opt['tip'] = True
                elif x[0] == 'r':
                    opt['respect'] = int(x[1:])
                elif x.startswith('min='):
                    opt['min'] = int(x[4:])
                elif x.startswith('item='):
                    opt['item'] = x[5:]
                else:
                    sys.exit(f'選択肢の印が違う: {l}')
            sc['options'].append(opt)
        elif k == '>':
            opt['react'].append(cut(r, sc['id']))
        elif k == '~':
            opt['after'] = cut(r, sc['id'])
        else:
            sys.exit(f'読めない行: {l}')
for p, x in people.items():
    miss = COMMON - set(x['lines'])
    if miss:
        sys.exit(f'{p} の共通の一言が足りない: {miss}')
    for c in x['scenes']:
        text = c['call'][0] + ''.join(q[0] for q in c['pre']) + ''.join(q[0] for o in c['options'] for q in o['react'])
        if PAST.search(text) or c.get('time') == 'am':
            c['minDay'] = max(2, c.get('minDay', 1))
        if any('after' not in o or not o['react'] for o in c['options']) or len(c['options']) < 2 or 'q' not in c:
            sys.exit(f'場面が途中: {p} {c["id"]}')
ui = {
    'bubble': 'ねえ、ちょっと！', 'title': '{name}が誘いに来た', 'here': '{name}が話しかけてきた', 'yes': '行く', 'no': '今はやめておく', 'listen': '話を聞く',
    'eat': '一緒に食べる', 'play': '相手をする（{min}分）', 'see': '見に行く', 'knock': '扉をノックする音がした。', 'door': '扉の向こうから、{name}の声がする。',
    'follow': '{name}は{room}へ向かった。あとを追おう', 'close': '{name}が、すぐそこへ歩き出した。あとを追おう', 'gone': '{name}は待つのをやめたようだ',
    'got': '{item}をもらった', 'full': '持ち物がいっぱいで、{item}は受け取れなかった', 'learn': '{o}は{item}が大好きらしい。手帳に覚えておこう。',
}
out = os.path.join(here, '../../src/data/callon.json')
json.dump({'ui': ui, 'people': people}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
n = sum(len(x['scenes']) for x in people.values())
print(len(people), '人', n, '場面', {p: (sum(c['wing'] == 'living' for c in x['scenes']), sum(c['wing'] == 'prison' for c in x['scenes'])) for p, x in people.items()})
