import json, csv, os, re, sys
R=os.environ.get('VDATA','/home/claude/false-crown/src/data/')
OUT=sys.argv[1]
names={k:v['ja']['name'] for k,v in json.load(open(R+'npc_names.json'))['characters'].items()}
POOL=['npc_02_kanzaki','npc_03_kurose','npc_04_mido','npc_05_shiraishi','npc_06_kiryu','npc_07_tachibana','npc_08_dojima','npc_09_asahina','npc_10_kujo','npc_11_kisaragi','npc_12_kuze','npc_15_helena']
voice=json.load(open(R+'voice.json'))['characters']
have={cid:set(c['text'] for g in ('clips','extra') for c in voice.get(cid,{}).get(g,{}).values()) for cid in POOL}
# 名前（{who}）を抜くと文が崩れる台詞は、読み上げ文を決めておく（字幕には名前が出る）
READING = {
    '{who}さんですね。お名前くらいは、私でも存じています。': 'お名前くらいは、私でも存じています。',
    'わ、{who}さんだ！ 本物……！': 'わ、本物……！',
    'ほう、{who}か。顔が売れている人間は、それだけで資産だ。': 'ほう。顔が売れている人間は、それだけで資産だ。',
    'うお、{who}じゃん。マジで本物？': 'うお、マジで本物？',
    'えっ、{who}さん!? サイン……いや、今は我慢だ俺！': 'えっ!? サイン……いや、今は我慢だ俺！',
    '{who}か。俺でも知っている顔だ。': '俺でも知っている顔だ。',
    'えっ、{who}さん!? 本物だ……！': 'えっ!? 本物だ……！',
    '{who}か。有名人まで呼ぶとは、大会も本気だね。': '有名人まで呼ぶとは、大会も本気だね。',
    'ほう、{who}さんか。私でも知っているよ。': 'ほう。私でも知っているよ。',
}
# ElevenLabs が読み間違えた語・読み間違えそうな語（字幕はそのまま、貼り付け用の文だけ）
KANA=[
  ('九九','クク'),            # くくー と伸ばした（12-02 レオン）
  ('五分を、十分に','ごふんを、じゅっぷんに'),  # じゅうぶん と読んだ（12-02 レオン）
  # 以下は読み間違えそうな語（12-02、ココ以降の貼り付けから）
  ('10億','じゅうおく'), ('十億','じゅうおく'),
  ('1 回','いっかい'), ('2 回','にかい'), ('3 回','さんかい'), ('2 秒','にびょう'), ('1 時間','いちじかん'),
  ('3 つ','みっつ'), ('12 年','じゅうにねん'), ('20 年','にじゅうねん'),
  ('二十歳','はたち'), ('十九','じゅうきゅう'), ('19だよ','じゅうきゅうだよ'), ('十五で','じゅうごで'),
  ('一日','いちにち'), ('三日','みっか'), ('四日目','よっかめ'), ('一号','いちごう'),
  ('一、奨学金','いち、奨学金'), ('四から','よんから'), ('四番目','よんばんめ'),
  ('上手く','うまく'), ('下手','へた'), ('一本で十分','一本でじゅうぶん'),
  ('賭場','とば'), ('験担ぎ','げんかつぎ'), ('文言','もんごん'), ('粗忽者','そこつ者'), ('淹れ','いれ'),
  ('沁みる','しみる'), ('旨い','うまい'), ('札を数え','さつを数え'),
  ('eスポーツ','イースポーツ'), ('GG','ジージー'), ('HP','エイチピー'), ('CROWN計画','クラウン計画'),
]
def reading(t):
    if t in READING: return READING[t]
    t=re.sub(r'\{(?:short|name):(\w+)\}', lambda m: names.get(m.group(1),''), t)
    t=re.sub(r'\{player\}(?:さん|くん|ちゃん)?(?=[っはがのにをもとかみやへ])', 'あなた', t)  # 文の途中の名前は「あなた」と読む
    t=re.sub(r'\{player\}(さん|くん|ちゃん)?[、。]?', '', t)
    t=t.replace('{who}さん','').replace('{who}','')
    t=re.sub(r'\{\$\w+\}(さん|くん|ちゃん)?','',t)
    t=t.replace('、。','。').replace('、、','、').replace('、！','！').replace('、？','？')
    t=re.sub(r'（[^）]*）','',t)  # ト書き（扉の向こうから など）は読まない
    t=re.sub(r'^[、。]+','',t)
    t=t.replace('{item}','それ').replace('{gone}さん','あの人').replace('{gone}','あの人').replace('{x}がいなく','あの人がいなく').replace('{x}','そのがく')
    t=t.strip()
    t=re.sub(r'([？！])\s*。$', r'\1', t)
    t=re.sub(r'、$', '。', t)
    for a,b in KANA: t=t.replace(a,b)  # 読み間違えやすい語はかなに開く（貼り付け用の文だけ）
    return t
rows={c:[] for c in POOL}   # (group, id, where, text, reading)
seen={c:set() for c in POOL}
HELD=('npc_13_marta','npc_14_nora')
def add(c, grp, where, text):
    if c not in rows or not text: return
    if not re.search(r'[ぁ-んァ-ン一-龥A-Za-z0-9]', text): return
    if not re.search(r'[ぁ-んァ-ン一-龥A-Za-z0-9]', reading(text)): return  # ト書きだけの行
    if text in ('normal','smile','anger','sad','surprise','think','wary','smirk'): return
    if grp=='B' and '鉢合わせ' in where: grp='D'
    if any(h in text for h in HELD): return
    if text in seen[c] or text in have[c]: return
    seen[c].add(text); rows[c].append((grp, where, text, reading(text)))
# ---- 録り直し（文を変えた、ゲームに入っている声）----
RR=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'rerecord.json')))['clips']
for c,keys in RR.items():
    for k in keys:
        for g in ('clips','extra'):
            v=voice.get(c,{}).get(g,{}).get(k)
            if v:
                t=v['text']; seen[c].add(t); rows[c].append(('A',f'録り直し：{k}（文を変えた）',t,reading(t)))
# ---- A. 自己紹介の反応（フルボイス）----
fame=json.load(open(R+'fame.json'))
for subj,lst in fame['reactions'].items():
    if subj in HELD: continue
    lst=[r for r in lst if r['by'] not in HELD]
    sn='主人公' if subj=='hero' else names.get(subj,subj)
    for r in lst:
        add(r['by'],'A',f'自己紹介：{sn}への反応',r['text'])
        if r.get('reply') and subj in rows: add(subj,'A',f'自己紹介：{names[r["by"]]}への返し',r['reply'])
for lvl,d in fame['generic'].items():
    for by,t in d.items(): add(by,'A',f'自己紹介：知らない{"有名人" if lvl=="famous" else "少し有名な人"}への一言（名前は読まない）',t)
for subj,sc in fame.get('scenes',{}).items():
    for st in sc['steps']:
        for sp,l in st['lines'].items():
            c=subj if sp=='$subject' else sp
            add(c,'A',f'自己紹介：{names[subj]}の後の掛け合い',l['text'])
# ---- B. イベント：フルボイス（最新のデータを全部たどる）----
def said(o, where, skip=()):
    if isinstance(o, dict):
        if isinstance(o.get('s'), str) and isinstance(o.get('t'), str):
            if not o['t'].startswith('@'): add(o['s'], 'B', where, o['t'])
            return
        for k, v in o.items():
            if k not in skip: said(v, where, skip)
    elif isinstance(o, list):
        for v in o: said(v, where, skip)
def lines_of(lst, c):
    for l in lst or []:
        if isinstance(l,dict) and l.get('s')==c: yield l['t']
L=json.load(open(R+'life.json'))
for c,p in L['people'].items():
    if c not in rows: continue
    for k,v in p.get('gift',{}).items(): add(c,'B','贈り物を受け取った時',v[0])
    if p.get('hint'): add(c,'B','好きな品を見かけた時（品名は読まない）',p['hint'][0] if isinstance(p['hint'],list) else p['hint'])
    n=p.get('night',{})
    for k in ('refuse','again','fav'):
        if k in n: add(c,'B','夜に部屋を訪ねた時',n[k][0])
    said(n.get('stories',[]),'夜の打ち明け話')
for c,m in L['mishap'].items():
    if c not in rows: continue
    said(m.get('scenes',{}),'トイレ・シャワーでの鉢合わせ')
    said(m.get('now',{}),'鉢合わせの直後（謝る・冗談）')
    said(m.get('lines'),'トイレでの鉢合わせ'); said(m.get('showerLines'),'シャワーでの鉢合わせ')
    s=m.get('sorry')
    if s: add(c,'B','後で謝りに行った時',s[0] if isinstance(s,list) else s)
said(L.get('mishapGather',{}),'鉢合わせの後の集合（ヘレナの説教）')
S=json.load(open(R+'life_scenes.json'))
for c,v in S['voice'].items():
    for k,t in v.items(): add(c,'B','NPCどうしの出来事でよく使う一言',t)
for c,v in S['requests'].items():
    for k,t in v.items(): add(c,'B','監獄棟へ移る時の頼みごと／届けた時',t)
for c,v in S['merge'].items():
    for k,t in v.items(): add(c,'B','合流タイム・監獄棟へ会いに行った時',t)
for c,tr in S['troubles'].items(): said(tr,'困りごと')
LL=json.load(open(R+'life_late.json'))
for c,p in LL['people'].items():
    for k,t in p.get('eve',{}).items(): add(c,'B','最後の夜（決勝前夜）',t)
    if p.get('miss'): add(c,'B','脱落した人を思い出す一言（名前は読まない）',p['miss'])
for c,p in LL.get('sneak',{}).items():
    for k,t in p.items():
        if k!='act': add(c,'B','夜の抜け出しについて来る時',t)
M=json.load(open(R+'life_morning.json'))
for c,p in M['people'].items():
    for t in p.get('greet',[]): add(c,'B','朝のあいさつ',t)
    if p.get('sleepy'): add(c,'B','朝、寝起きを訪ねた時',p['sleepy'][0])
E=json.load(open(R+'story_events.json'))['events']
for e in E:
    for l in e.get('lines',[]): add(l.get('speaker'),'B',f'秘密のイベント（{e["id"]}）',l.get('text'))
# ---- E. 棟の対立（本人確認済み 2026-12-02、台本の末尾に続けて録る）----
WG=json.load(open(R+'wing.json'))
WHERE={'rally':'監獄棟の出来事（明日の決意）','grumble':'監獄棟の出来事・翌日の集合で生活棟の人を見かけた時'}
for c,v in WG.get('voice',{}).items():
    for k,t in v.items(): add(c,'E',WHERE.get(k,f'棟の対立：{k}'),t)
# ---- C. 汎用で代用（数だけ数える）----
gen={c:0 for c in POOL}
for p in S['pairs']:
    for c in POOL:
        n=0
        for part in ('pre','post'):
            n+=sum(1 for _ in lines_of(p.get(part),c))
        for o in p.get('options',[]): n+=sum(1 for _ in lines_of(o.get('lines'),c))
        if p.get('prison'):
            pr=p['prison']
            n+=sum(1 for _ in lines_of(pr.get('pre'),c))
            for o in pr.get('options',[]): n+=sum(1 for _ in lines_of(o.get('lines'),c))
        gen[c]+=n
json.dump({'rows':rows,'gen':gen},open(OUT,'w',encoding='utf-8'),ensure_ascii=False)
for c in POOL:
    a=sum(1 for r in rows[c] if r[0]=='A'); b=sum(1 for r in rows[c] if r[0]=='B')
    print(names[c], 'A',a,'B',b,'汎用で代用',gen[c], 'B文字数',sum(len(r[3]) for r in rows[c] if r[0]=='B'))
