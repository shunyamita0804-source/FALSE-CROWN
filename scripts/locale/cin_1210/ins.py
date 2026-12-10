import json, re
def insert(L, p='src/locales/ja/npc_lines.json'):
    s = open(p).read()
    for npc, fams in L.items():
        start = s.index(f'\n "{npc}": {{')
        # 次の NPC ブロック（行頭 1 スペース + "）か、ファイル末尾の閉じ括弧
        m = re.compile(r'\n \}').search(s, start + 5)
        end = m.start()
        body = s[start:end]
        add = ''
        for fam, lines in fams.items():
            if f'"{fam}":' in body: raise SystemExit(f'dup {npc} {fam}')
            add += ',\n  ' + json.dumps(fam, ensure_ascii=False) + ': ' + json.dumps(lines, ensure_ascii=False)
        s = s[:end] + add + s[end:]
    json.loads(s)
    open(p, 'w').write(s)
