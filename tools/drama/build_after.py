"""既存の出来事（life_scenes.json・life_scenes_1216.json・gossip_scenes.json）の選択肢ごとの「次に話した時の最初の一言」を src/data/scene_after.json にする。
元の文は tools/drama/after_*.txt：#場面の id（奈落棟の版は /P）→「選択肢の番号 話す人の記号 表情 [&＝気まずい] 台詞」。
使い方：python3 -I tools/drama/build_after.py（リポジトリの直下で）"""
import json, re, glob, sys
WHO = dict(O='npc_02_kanzaki', C='npc_03_kurose', R='npc_04_mido', K='npc_05_shiraishi', M='npc_06_kiryu', D='npc_07_tachibana', E='npc_09_asahina',
           F='npc_10_kujo', S='npc_11_kisaragi', H='npc_15_helena', Y='npc_16_yulia', A='npc_17_allen', L='npc_18_lance', V='npc_19_celine',
           N='npc_20_marlene', W='npc_24_watt', X='npc_25_rex', Q='npc_26_monica',
           I='npc_21_noir', B='npc_22_niveal', J='npc_02_julius', T='npc_23_sebastian')
FACE = {'+': 'smile', '^': 'smirk', '-': 'sad', '!': 'anger', '?': 'surprise', '~': 'wary', '*': 'think'}
GONE = ('npc_08_dojima', 'npc_12_kuze')  # 今は出ない人
NAME = dict(レオン='O', ココ='C', リチャード='R', クロエ='K', マイク='M', ダニー='D', エミリー='E', フェリックス='F', ロザリー='S', ヘレナ='H', ユリア='Y', アレン='A',
            ランス='L', セリーヌ='V', マレーネ='N', ワット='W', レックス='X', モニカ='Q',
            ノワール='I', ニヴェール='B', ユリウス='J', セバスチャン='T')
NAMES = re.compile('|'.join(sorted(NAME, key=len, reverse=True)))
# 名前は印で書く（tests/npc_names.test.ts）
def named(x): return NAMES.sub(lambda m: '{short:' + WHO[NAME[m[0]]] + '}', x)
DAY = re.compile('昨日|今朝|さっき|今日の朝|ゆうべ|おととい|きのう')
scenes, pool, bad = {}, {}, []
def parse(t):
    m = re.match(r'([A-Z])([-+^!?~*]?)(&?)([-+^!?~*]?)(.+)$', t)
    if not m: raise SystemExit('読めない行: ' + t)
    f = m[2] or m[4]
    row = [WHO[m[1]], named(m[5]), FACE.get(f, 'normal')]
    if m[3]: row.append('awkward')
    if DAY.search(m[5]): bad.append('日の言葉: ' + t)
    return row
cur = None
for fn in sorted(glob.glob('tools/drama/after_[abcde].txt')):
    for l in open(fn, encoding='utf-8'):
        l = l.rstrip('\n')
        if not l: continue
        if l[0] == '#':
            cur = scenes.setdefault(l[1:], {})
            continue
        i = re.match(r'\d+', l)[0]
        if i in cur: bad.append('重なり: ' + l)
        cur[i] = parse(l[len(i):])
for l in open('tools/drama/after_pool.txt', encoding='utf-8'):
    k, t = l.rstrip('\n').split('|')
    pool.setdefault(WHO[k[0]], {})['warm' if k[1] == '+' else 'cold'] = [named(t), 'smile' if k[1] == '+' else 'wary']
seen = set(); miss = []
for fn in ('life_scenes', 'life_scenes_1216', 'gossip_scenes'):
    for p in json.load(open(f'src/data/{fn}.json', encoding='utf-8'))['pairs']:
        mem = p.get('members') or [p['a'], p['b']]
        if any(x in GONE for x in mem): continue
        for key, opts in ((p['id'], p['options']), (p['id'] + '/P', (p.get('prison') or {}).get('options'))):
            if not opts: continue
            seen.add(key)
            for i, o in enumerate(opts):
                row = scenes.get(key, {}).get(str(i)) or (scenes.get(p['id'], {}).get(str(i)) if key.endswith('/P') else None)
                if row and row[0] not in mem: bad.append(f'{key} {i}: その場にいない人')
                if not row and not o.get('later'): miss.append(f'{key} {i} {o["label"]}')
bad += [f'無い場面: {k}' for k in scenes if k not in seen]
for x in bad + ['無い: ' + m for m in miss]: print(x)
json.dump(dict(note='既存の出来事の後、次に話した時の最初の一言。元は tools/drama/after_*.txt、作るのは build_after.py', scenes={k: v for k, v in scenes.items() if v}, pool=pool),
          open('src/data/scene_after.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(scenes), sum(len(v) for v in scenes.values()), 'pool', len(pool), '足りない', len(miss))
