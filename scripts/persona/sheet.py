#!/usr/bin/env python3
"""人ごとの台詞の抜けを書き出す（2026-12-18）。

  python3 scripts/persona/sheet.py <人の id>      … その人の抜けている行を、参考の文（口調の型）付きで出す
  python3 scripts/persona/sheet.py --count        … 人ごとの抜けの数
  python3 scripts/persona/sheet.py --merge <人の id> <ファイル>
        … 「節:鍵<TAB>台詞」の行（複数行の台詞は ' || ' でつなぐ）を src/data/persona/<id>.json に足す

すでに人ごとの行がある所（persona ファイル・talk_events の lines・job_reactions の firstOwn/visitOwn）は出さない。
起きない組み合わせ（選べない職業・付き合えない人の三角関係）も出さない。新しい節を足したら NS_ROWS に足す。
"""
import json, os, re, sys

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
D = lambda f: json.load(open(os.path.join(ROOT, 'src', 'data', f), encoding='utf-8'))
STYLE = {'casual': 0, 'polite': 1, 'stern': 2, 'lady': 3, 'elder': 4}


def pool():
    src = open(os.path.join(ROOT, 'src', 'data', 'characters.ts'), encoding='utf-8').read()
    ids = re.findall(r"\bid: '(npc_\d+_\w+)'", src)
    m = re.search(r'RETIRED_IDS[^=]*=\s*\[([^\]]*)\]', src)
    retired = re.findall(r"'(npc_\w+)'", m.group(1)) if m else []
    seen = []
    for i in ids:
        if i not in retired and i not in seen: seen.append(i)
    return seen


def styles():
    src = open(os.path.join(ROOT, 'src', 'npc', 'speech.ts'), encoding='utf-8').read()
    block = src.split('SPEECH_STYLE', 1)[1].split('};', 1)[0]
    return dict(re.findall(r"(npc_\w+): '(\w+)'", block))


# 恋人になれない人（色恋0・既婚）：三角関係の会話イベントは起きない
NO_DATE = {'npc_02_kanzaki', 'npc_09_asahina', 'npc_15_helena', 'npc_20_marlene', 'npc_07_tachibana'}


def rows_for(npc):
    """(節, 鍵, 参考の文, 場面の説明) の一覧"""
    st = STYLE.get(styles().get(npc, 'casual'), 0)
    ref = lambda r: r[st] or r[0]
    out = []
    la = D('life_after.json')['lines']
    for k, r in la.items(): out.append(('after', k, ref(r), ''))
    te = D('talk_events.json')
    for eid, ev in te['events'].items():
        if eid.startswith('spec_clash') and npc in NO_DATE: continue
        own = ev.get('lines', {}).get(npc, {})
        for k, r in ev.get('tone', {}).items():
            if k in own: continue
            rows = r if isinstance(r[0], list) else [r]
            out.append(('talk', f'{eid}.{k}', ' || '.join(ref(x) for x in rows), ev.get('title', '')))
    for k, r in te['errand'].items():
        if isinstance(r, list): out.append(('talk', f'errand.{k}', ref(r), '使いの返事'))
    jr = D('job_reactions.json')
    jobs = {j['id']: j for j in D('opening.json')['hero']['jobs']}
    live = lambda j: j in jobs and not jobs[j].get('hidden')
    for j, r in jr['first'].items():
        if not live(j): continue
        if any(o['by'] == npc and not o.get('g') for o in jr.get('firstOwn', {}).get(j, [])): continue
        out.append(('job', f'first.{j}', ref(r), '主人公の職業への最初の一言'))
    out.append(('job', 'firstShort', ref(jr['firstShort']), '同（競技中の短い版）'))
    for j, r in jr['visit'].items():
        if not live(j) or npc in jr.get('visitOwn', {}).get(j, {}): continue
        out.append(('job', f'visit.{j}', ref(r), '夜に主人公の部屋を訪ねた時'))
    tr = D('life_scenes.json')['troubles']
    for owner, t in tr.items():
        if owner == npc or owner not in POOL: continue
        h = t['hint']
        out.append(('trouble', owner, ref(h) if isinstance(h, list) else h, t.get('rumor', '')))
    have = persona(npc)
    return [r for r in out if r[1] not in have.get(r[0], {})]


def persona(npc):
    p = os.path.join(ROOT, 'src', 'data', 'persona', f'{npc}.json')
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}


POOL = pool()

if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--count':
        for n in POOL: print(n, len(rows_for(n)))
    elif a and a[0] == '--merge':
        npc, src = a[1], a[2]
        want = {(r[0], r[1]): r for r in rows_for(npc)}
        p = persona(npc)
        n = 0
        for line in open(src, encoding='utf-8'):
            line = line.rstrip('\n')
            if not line.strip() or line.startswith('#'): continue
            key, text = line.split('\t', 1)
            ns, k = key.split(':', 1)
            if k.endswith('#close'):
                # 仲良しの時の言い方（persona.ts の #close）。元の行がその人のファイルにある鍵だけ
                base = p.get(ns, {}).get(k[:-6])
                if base is None: sys.exit(f'元の行がない: {key}')
                refn = len(base) if isinstance(base, list) else 1
                parts = [x.strip() for x in text.split(' || ')]
                if len(parts) != refn: sys.exit(f'行の数が違う（元 {refn} 行）: {key}')
                ref = ' '.join(base) if isinstance(base, list) else base
                if set(re.findall(r'\{\w+\}', ref)) != set(re.findall(r'\{\w+\}', text)): sys.exit(f'差し込みが違う: {key}')
                p.setdefault(ns, {})[k] = parts if refn > 1 else parts[0]
                n += 1
                continue
            if (ns, k) not in want: sys.exit(f'知らない鍵か、もう入っている: {key}')
            refn = want[(ns, k)][2].count(' || ') + 1
            parts = [x.strip() for x in text.split(' || ')]
            if len(parts) != refn: sys.exit(f'行の数が違う（参考 {refn} 行）: {key}')
            # 差し込み（{target} など）は参考の文と同じ物を使う。{you} {I} はその人の言い方で直接書いてよい
            need = set(re.findall(r'\{\w+\}', want[(ns, k)][2])) - {'{you}', '{I}'}
            got = set(re.findall(r'\{\w+\}', text)) - {'{you}', '{I}'}
            if need != got: sys.exit(f'差し込みが違う {sorted(need)} → {sorted(got)}: {key}')
            p.setdefault(ns, {})[k] = parts if refn > 1 else parts[0]
            n += 1
        os.makedirs(os.path.join(ROOT, 'src', 'data', 'persona'), exist_ok=True)
        with open(os.path.join(ROOT, 'src', 'data', 'persona', f'{npc}.json'), 'w', encoding='utf-8') as f:
            json.dump(p, f, ensure_ascii=False, indent=1); f.write('\n')
        print(npc, '足した', n, '残り', len(rows_for(npc)))
    else:
        for ns, k, ref, why in rows_for(a[0]):
            print(f'{ns}:{k}\t{ref}' + (f'\t〔{why}〕' if why else ''))
