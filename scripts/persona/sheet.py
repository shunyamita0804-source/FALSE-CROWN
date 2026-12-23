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
NO_DATE = {'npc_02_kanzaki', 'npc_09_asahina', 'npc_15_helena', 'npc_20_marlene', 'npc_07_tachibana', 'npc_02_julius', 'npc_21_noir', 'npc_22_niveal', 'npc_23_sebastian'}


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


LOCALE = {}


def locale_families():
    """口調の型（`鍵@型`）のある文言の族 → {型: [文], '': [元の文], 'n': 鍵の数}"""
    import glob
    ja = LOCALE
    for f in sorted(glob.glob(os.path.join(ROOT, 'src', 'locales', 'ja', '*.json'))):
        if f.endswith('_lines.json'): continue
        d = json.load(open(f, encoding='utf-8'))
        if isinstance(d, dict): ja.update({k: v for k, v in d.items() if isinstance(v, str)})
    fam = {}
    for k, v in ja.items():
        if '@' not in k: continue
        base, st = k.split('@', 1)
        f = re.sub(r'\.\d+$', '', base)
        e = fam.setdefault(f, {'keys': set()})
        e['keys'].add(base)
        e.setdefault(st, []).append(v)
    for f, e in fam.items():
        e[''] = [ja[b] for b in sorted(e['keys']) if b in ja]
    return fam


def pools():
    out = {}
    for f in ('npc_lines', 'pm_lines', 'cheer_lines', 'ls_lines'):
        d = json.load(open(os.path.join(ROOT, 'src', 'locales', 'ja', f + '.json'), encoding='utf-8'))
        for npc, fs in d.items():
            if isinstance(fs, dict):
                for fa in fs: out.setdefault(npc, set()).add(fa.split('#')[0])
    for npc in POOL:
        for fa in persona(npc).get('lines', {}): out.setdefault(npc, set()).add(fa.split('#')[0])
    return out


def covered(f, e, have):
    """族の束か、族の全部の番号（族.0 族.1 …）の束がある"""
    return f in have or all(k in have for k in e['keys'])


# 今は遊べない競技の族（heist は lineup.json で休止中）。tests/persona_cover.test.ts の DEAD と同じ
DEAD = ('heist.',
        # インサイトの個別チャット（端末）とそれで約束して受付で会う場面・端末を見とがめられる場面。2026-12-16 本人の決定で切っている
        # （data/cin.json options.privateChat=false）。戻す時はここから外して書く
        'cin.pm.', 'cin.who.')
# 決まった人しか言わない族（頭が合えば対象）。tests/persona_cover.test.ts の ONLY と同じ
PROUD = {'npc_10_kujo', 'npc_11_kisaragi', 'npc_19_celine'}  # core/cin_pm.ts PROUD（受付まで来させる誘い）
ONLY = {'cin.deb.end.sillyEmily': {'npc_09_asahina'}, 'cin.pm.n.prove': PROUD, 'cin.pm.face.prove': PROUD}


def line_rows(npc, prefix=''):
    """口調の型の文言で、その人の束がまだ無い族（参考は、その人の型の文を最大 3 つ）"""
    st = styles().get(npc, 'casual')
    have = pools().get(npc, set())
    out = []
    for f, e in locale_families().items():
        if not f.startswith(prefix) or covered(f, e, have) or f.startswith(DEAD): continue
        if any(f.startswith(o) and npc not in who for o, who in ONLY.items()): continue
        refs = e.get(st) or e.get('casual') or e['']
        out.append(('lines', f, ' ／ '.join(refs[:3]), f"{len(e['keys'])}通り"))
    return out


def persona(npc):
    p = os.path.join(ROOT, 'src', 'data', 'persona', f'{npc}.json')
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}


POOL = pool()

if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--count':
        for n in POOL: print(n, len(rows_for(n)), '文言の束の抜け', len(line_rows(n)))
    elif a and a[0] == '--lines':
        # 文言の束：python3 sheet.py --lines <人の id> [族の頭]
        for ns, k, ref, why in line_rows(a[1], a[2] if len(a) > 2 else ''):
            print(f'{ns}:{k}\t{ref}\t〔{why}〕')
    elif a and a[0] == '--merge':
        npc, src = a[1], a[2]
        want = {(r[0], r[1]): r for r in rows_for(npc)}
        lw = {r[1]: r for r in line_rows(npc)}
        p = persona(npc)
        n = 0
        for line in open(src, encoding='utf-8'):
            line = line.rstrip('\n')
            if not line.strip() or line.startswith('#'): continue
            key, text = line.split('\t', 1)
            ns, k = key.split(':', 1)
            if ns == 'lines':
                # 文言の束：「 || 」で区切った行が束の中身（1 行以上）。鍵は 族 か 族#札
                # 番号に意味がある族は 族.番号 の鍵で（lineCtx.ts が先に見る）。差し込みはその番号の文にある物だけ
                fa = k.split('#')[0]
                fam = re.sub(r'\.\d+$', '', fa)
                exact = fam != fa
                if fam not in lw and fa not in p.get('lines', {}): sys.exit(f'知らない族か、もう束がある: {key}')
                e = locale_families().get(fam)
                if exact and fa not in (e or {}).get('keys', set()): sys.exit(f'その番号は無い: {key}')
                allow = set()
                if exact:
                    for t in [v for kk, v in LOCALE.items() if kk == fa or kk.startswith(fa + '@')]: allow |= set(re.findall(r'\{\w+\}', t))
                else:
                    for t in (e or {}).get('', []) + sum([v for kk, v in (e or {}).items() if kk not in ('keys', '')], []): allow |= set(re.findall(r'\{\w+\}', t))
                parts = [x.strip() for x in text.split(' || ') if x.strip()]
                for t in parts:
                    extra = set(re.findall(r'\{\w+\}', t)) - allow - {'{nameS}'}
                    if extra: sys.exit(f'元に無い差し込み {sorted(extra)}: {key}')
                p.setdefault('lines', {}).setdefault(k, [])
                p['lines'][k] = parts
                n += 1
                continue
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
