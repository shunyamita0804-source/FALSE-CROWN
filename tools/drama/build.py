import re,json,sys,glob
ID={'レオン':'npc_02_kanzaki','ココ':'npc_03_kurose','リチャード':'npc_04_mido','クロエ':'npc_05_shiraishi','マイク':'npc_06_kiryu','ダニー':'npc_07_tachibana','エミリー':'npc_09_asahina','フェリックス':'npc_10_kujo','ロザリー':'npc_11_kisaragi','ヘレナ':'npc_15_helena','ユリア':'npc_16_yulia','アレン':'npc_17_allen','ランス':'npc_18_lance','セリーヌ':'npc_19_celine','マレーネ':'npc_20_marlene','ワット':'npc_24_watt','レックス':'npc_25_rex','モニカ':'npc_26_monica','ノワール':'npc_21_noir','ニヴェール':'npc_22_niveal','ユリウス':'npc_02_julius','セバスチャン':'npc_23_sebastian'}
FIX={'W':ID['ワット'],'R':ID['レックス'],'M':ID['モニカ']}
NAMES=sorted(ID,key=len,reverse=True)
def who(x):
    x=x.strip()
    if x=='地': return 'narrator'
    if x=='主': return 'hero'
    if x=='館': return 'host_observer'
    if x in ID: return ID[x]
    if x in FIX: return FIX[x]
    if re.fullmatch('[A-Z]',x): return x
    raise ValueError('who '+x)
def text(t):
    t=re.sub(r'\{(%s)\}'%'|'.join(NAMES),lambda m:'\0'+m.group(1)+'\1',t)
    t=re.sub(r'(%s)(?!ア)'%'|'.join(NAMES),lambda m:'\0'+m.group(1)+'\1',t)
    t=re.sub('\0+([^\1]+)\1+',lambda m:'{short:%s}'%ID[m.group(1)],t)
    t=re.sub(r'\{([WRM])\}',lambda m:'{short:%s}'%FIX[m.group(1)],t)
    return t
def conds(s):
    out=[]
    for c in s.split('&'):
        n='!' if c.startswith('!') else ''; c=c.lstrip('!')
        if ':' in c:
            a,b=c.split(':'); b=who(b) if (b in ID or b in FIX) else b
            c=a+':'+b
        out.append(n+c)
    return out
def filt(role,s):
    # <ココ> <!ロザリー> <crowd> <!V> : for narrator default role V
    neg=s.startswith('!'); s=s.lstrip('!')
    if s in('crowd',): return [('!' if neg else '')+s]
    if s=='V': return [('!' if neg else '')+'is:%s:V'%role]   # speaker is not the V role
    ids=[ID[x] for x in s.split(',')]
    r=role if re.fullmatch('[A-Z]',role) and role not in('narrator',) else 'V'
    return [('!' if neg else '')+'role:%s:%s'%(r,'|'.join(ids))]
def line(l):
    ifs=[]
    while True:
        m=re.match(r'\[([^\]|]+)\]',l)
        if not m: break
        ifs+=conds(m.group(1)); l=l[m.end():]
    m=re.match(r'([^\s:<@]+)(?:<([^>]+)>)?(?:@(\w+))?(?::(\w+))?(?:\s+(.*))?$',l)
    if not m: raise ValueError('line '+l)
    s,f,k,e,t=m.groups(); s=who(s)
    if f: ifs+=filt(s if s!='narrator' else 'V',f)
    o={'s':s}
    if k: o['k']=k
    if t: o['t']=text(t)
    if e: o['e']=e
    if ifs: o['if']=ifs
    if not k and not t: raise ValueError('empty '+l)
    return o
def fx(s):
    out=[]
    for part in [p.strip() for p in s.split(';') if p.strip()]:
        w=part.split()
        op=w[0]
        if op in('f','t','h','wary','debt'):
            for a in w[1:]:
                m=re.match(r'([^<+\-]+)(?:<([^>]+)>)?([+-]\d+)$',a)
                r,f,n=m.groups(); r=r if r in('all','women','men') else who(r)
                e=[op,r,int(n)]
                if e[2]==0: continue
                if f: e.append(filt(r,f)[0])
                out.append(e)
        elif op=='h2': out.append(['h2',who(w[1]),who(w[2]),int(w[3])])
        elif op=='bond': out.append(['bond',who(w[1]),who(w[2]),int(w[3])])
        elif op=='next':
            p=w[1].split(':')
            out.append(['next',p[0],p[1]]+([float(p[2])] if len(p)>2 else []))
        elif op=='else':
            p=w[1].split(':'); out.append(['else',p[0],p[1]])
        elif op in('gain','pay'): out.append([op,int(w[1]),who(w[2])])
        elif op=='pay2': out.append(['pay2',who(w[1]),who(w[2]),int(w[3])])
        elif op=='call': out.append(['call',w[1],w[2],int(w[3])])
        elif op in('resp','min','needpay'): out.append([op,int(w[1])])
        elif op=='accuse' or op=='clear': out.append([op]+([float(w[1])] if len(w)>1 else []))
        elif op=='proof': out.append(['proof',int(w[1]) if len(w)>1 else 1])
        elif op in('flag','clue','visit','guess'): out.append([op,w[1]])
        elif op=='need': out.append(['need',who(w[1])])
        elif op=='loselover': out.append([op,w[1]])
        elif op in('rest','out','endw','confine','best','coin','caught'): out.append([op])
        else: raise ValueError('fx '+part)
    return out
def aline(x):
    m=re.match(r'(.*?)(?:\s*~(\w+))?$',x.strip()); return [text(m.group(1).strip()),m.group(2) or 'normal']
def after(l):
    ifs=[]
    m=re.match(r'\[([^\]]+)\]=',l)
    if m: ifs=conds(m.group(1)); l=l[m.end()-1:]
    l=l[1:].strip()
    m=re.match(r'(\S+)\s+(?:(light|awkward|heavy)\s+)?(.*)$',l)
    w,tone,rest=m.groups(); w=who(w); rest=rest.strip()
    o={'who':w}
    if tone: o['tone']=tone
    m=re.match(r'@(\w+)$',rest)
    if m: o['k']=m.group(1)
    else:
        m=re.match(r'<([^>]+)>(.*)$',rest)
        if m: ifs+=filt(w,m.group(1)); rest=m.group(2)
        o['lines']=[aline(x) for x in rest.split('||')]
    if ifs: o['if']=ifs
    return o
SC=[];TB={};AT={};FT={}
RLISTS={'wv':'wv','rv':'rv','keep':'keep','lover':'lover'}
for fn in sorted(glob.glob('[0-9]_*.txt')):
    mode=None;cur=None;opt=None;last=None
    for no,raw in enumerate(open(fn,encoding='utf8'),1):
        l=raw.rstrip('\n').strip()
        try:
            if not l: 
                if mode=='table': last=None
                continue
            if l.startswith('# '):
                i,k,t=[x.strip() for x in l[2:].split('|')]
                cur={'id':i,'kind':k,'title':t,'rooms':{},'pre':[],'options':[]};SC.append(cur);opt=None;mode='scene';continue
            if re.match(r'@\w+$',l): mode='table';tk=l[1:];last=None;continue
            if mode=='table':
                if tk.endswith('fx'):
                    a,b=l.split('|');FT.setdefault(tk,{})[who(a)]=fx(b);continue
                if l=='/': last=None;continue
                m=re.match(r'(\S+?)(?:<!V>)?(?:\s+(light|awkward|heavy))?\s+(.*~\w+.*)$',l)
                if m and ':' not in m.group(1):   # after table
                    w='*' if m.group(1)=='*' else who(m.group(1))
                    o={'lines':[aline(x) for x in m.group(3).split('||')]}
                    if m.group(2): o['tone']=m.group(2)
                    AT.setdefault(tk,{})[w]=o;continue
                T=TB.setdefault(tk,{})
                if l.startswith('*'):
                    m=re.match(r'\*\s*:(\w+)\s+(.*)$',l);T['*']=[{'t':text(m.group(2)),'e':m.group(1)}];continue
                o=line(l)
                block=tk in('r1pre','r4')
                key=o['s'] if not(block and last) else last
                if block and not last: last=key
                if o.get('if'): o['if']=[c for c in o['if']]
                if o['s']==key: o={k:v for k,v in o.items() if k!='s'}
                T.setdefault(key,[]).append(o);continue
            m=re.match(r'(roles|rooms|time|when|with|crowd|rumor|exit):\s*(.*)$',l)
            if m and not opt:
                k,v=m.groups()
                if k=='roles':
                    R={}
                    for m2 in re.finditer(r'([A-Z])=(\S+)',v):
                        r,x=m2.groups()
                        if x.startswith('@'):
                            m3=re.match(r'@(\w+)(?:<!(.+)>)?$',x)
                            R[r]={'by':m3.group(1),**({'not':[ID[y] for y in m3.group(2).split(',')]} if m3.group(2) else {})}
                        else: R[r]={'from':[ID[y] for y in x.split(',') if y!='?'],**({'opt':True} if x.endswith('?') else {})}
                    cur['roles']=R
                elif k=='rooms':
                    for m2 in re.finditer(r'([LP])=(\S+)',v): cur['rooms'][m2.group(1)]=m2.group(2).split(',')
                elif k=='when':
                    W={}
                    for a in v.split():
                        if '=' in a:
                            x,y=a.split('=',1)
                            if x in('from','needs'): y=[who(z) for z in y.split(',')]
                            elif x=='notlover': y=who(y)
                            elif x=='noFlag': y=y.split(',')
                            elif x in('minDay','prio','times','rich'): y=int(y)
                            elif x=='w': y=float(y)
                            W[x]=y
                        else: W[a]=True
                    cur['when']=W
                elif k=='with': cur['with']={who(a.split('=')[0]):a.split('=')[1] for a in v.split()}
                elif k=='crowd': a,b=v.split();cur['crowd']=[a,int(b)]
                elif k=='rumor': cur['rumor']=text(v)
                elif k=='time': cur['time']=v
                elif k=='exit': cur['exit']=True
                continue
            if l.startswith('?'): cur['q']=text(l[1:].strip());continue
            if l.startswith('>'):
                p=l[1:].split('|')
                # label may contain [m|f]; split on ' | '
                p=re.split(r'\s\|\s',l[1:].strip(),maxsplit=1)
                opt={'label':text(p[0].strip()),'lines':[]}
                if len(p)>1: opt['fx']=fx(p[1])
                cur['options'].append(opt);continue
            tgt=opt if opt else cur
            if l.startswith('!'): cur['fx']=fx(l[1:]);continue
            if l.startswith('=') or re.match(r'\[[^\]]+\]=',l): tgt.setdefault('after',[]).append(after(l));continue
            L=tgt['lines'] if opt else cur['pre']
            if l=='---': L.append({'s':'>'});continue   # 個室の場面：ここで廊下へ出る（続きは廊下で流れる）
            m=re.match(r'([*+])(\w+) (\d)$',l)
            if m: L.append({'s':m.group(1),'k':m.group(2),'n':int(m.group(3))});continue
            L.append(line(l))
        except Exception as ex:
            print(fn,no,l,'->',repr(ex));sys.exit(1)
# sample checks
used={'doubt','sorry','caught','stood'}
def scan(L):
    for x in L:
        if x.get('k'): used.add(x['k'])
for s in SC:
    scan(s['pre'])
    for a in s.get('after',[]): used.add(a.get('k'))
    if s.get('crowd'): used.add(s['crowd'][0])
    for o in s['options']:
        scan(o['lines'])
        for a in o.get('after',[]): used.add(a.get('k'))
        for f in o.get('fx',[]):
            if f[0]=='call': used|={f[2],f[2]+'fx',f[2]+'a'}
    if s.get('time') is None: s.pop('time',None)
alltab=set(TB)|set(AT)|set(FT)
print('unused',alltab-used,'missing',{u for u in used if u}-alltab)
ids={s['id'] for s in SC}
for s in SC:
    for o in s['options']+[{'fx':s.get('fx',[])}]:
        for f in o.get('fx',[]):
            if f[0] in('next','else','visit'):
                for q in f[1].split('|'):
                    if q not in ids: print('no scene',s['id'],q)
EX=json.load(open('extra.json',encoding='utf8'))
def deep(x):
    if isinstance(x,str): return text(x)
    if isinstance(x,list): return [deep(y) for y in x]
    if isinstance(x,dict): return {(ID.get(k) or k):(deep(v)) for k,v in x.items()}
    return x
EX=deep(EX)
for b in EX['barks']: b['who']=re.sub(r'\{short:(\w+)\}',r'\1',b['who'])
json.dump({'note':'揉め事と良い出来事（2026-12-23 本人）。決まりは core/drama.ts、流れは app/drama.ts。台詞の ［男|女］ は主人公の性別で替わる','ui':EX['ui'],'wait':EX['wait'],'barks':EX['barks'],'scenes':SC,'tables':TB,'after':AT,'fx':FT},open(sys.argv[1],'w',encoding='utf8'),ensure_ascii=False,indent=1)
print(len(SC),'scenes',sum(len(s['options']) for s in SC),'options')
