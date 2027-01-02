#!/usr/bin/env python3
"""まとめて録った音声を、貼り付けた文と照合して、台詞ごとに切り分ける（2027-01-02）。

  ASR_MODEL=<型のフォルダ> python3 scripts/voice/paste_cut.py <音声.mp3> <貼り付け.txt> <台本フォルダ/控え_照合用.json> <出力フォルダ>

- 0.3 秒の無音で区切って認識し、貼り付けの行へ順に並べる。読みが 0.93 より離れた行は、台本と認識した文を並べて出す（耳の代わりの確認）。
  長くつないで認識させると文が落ちて、録音の抜けに見えるので、区切りは短いまま使う。
  行の間が短い声（短い台詞が続く時）は GAP=12（0.12 秒）のように区切りを細かくする。
- 行と行の間の、いちばん長い無音の真ん中で切り、頭 0.05 秒・尻 0.12 秒を残す。
- <出力>/<台本のID>.mp3 と manifest.json（ID → 文・秒・音の大きさ・gain・一致度）を書く。同じ ID は新しい録音で上書きする。
"""
import hashlib, json, os, re, subprocess, sys, difflib

import numpy as np, sherpa_onnx, pykakasi
from concurrent.futures import ThreadPoolExecutor
mp3,txt,keep,outd=sys.argv[1:5]; GAP=int(os.environ.get('GAP','30')); M=os.environ['ASR_MODEL'].rstrip('/')+'/'
kk=pykakasi.kakasi()
def kana(s):
    s=re.sub(r'\[[^\]]*\]','',s); s=re.sub(r'[^\wぁ-んァ-ヶー一-龠々]','',s)
    return ''.join(i['hira'] for i in kk.convert(s)).replace('ー','')
L=open(txt,encoding='utf-8').read().strip().split('\n\n'); K=[kana(l) for l in L]
x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',mp3,'-ac','1','-ar','16000','-f','f32le','-'],capture_output=True,check=True).stdout,dtype=np.float32); n=len(x)//160
db=20*np.log10(np.sqrt(np.mean(x[:n*160].reshape(n,160)**2,axis=1))+1e-9)
for t in os.environ.get('DROP','').split(','):      # どちらの台詞の物でもない雑音・息は、この秒の間を無音として捨てる（例 59.3-59.9）
    if t: a,z=(int(float(q)*100) for q in t.split('-')); db[a:z]=-99; x=x.copy(); x[a*160:z*160]=0
v=db>-40
SPL=[float(t) for t in os.environ.get('SPLIT','').split(',') if t]      # 間が無いまま続いた2つの台詞を、この秒で分ける（いちばん静かな所へ寄せる）
JOIN=[int(float(t)*100) for t in os.environ.get('JOIN','').split(',') if t]      # 「っ」の無音で割れる言葉は、この秒の間をつなぐ
SPL=[int(t*100)-8+int(np.argmin(db[int(t*100)-8:int(t*100)+8])) for t in SPL]
seg=[];i=0
while i<n:
    if v[i]:
        j=i
        while j<n and v[j]: j+=1
        if seg and (i-seg[-1][1]<GAP or any(seg[-1][1]<=q<=i for q in JOIN)) and not any(seg[-1][1]<=q<=i for q in SPL): seg[-1][1]=j
        else: seg.append([i,j])
        i=j
    else: i+=1
def rec(k):
    fp=['','.int8'][k]
    r=sherpa_onnx.OfflineRecognizer.from_transducer(encoder=M+f'encoder-epoch-99-avg-1{fp}.onnx',decoder=M+'decoder-epoch-99-avg-1.onnx',joiner=M+f'joiner-epoch-99-avg-1{fp}.onnx',tokens=M+'tokens.txt',num_threads=2); o=[]
    for a,z in seg:
        s=np.concatenate([np.zeros(8000,np.float32),x[max(0,a-GAP//2)*160:(z+GAP//2)*160],np.zeros(8000,np.float32)]); st=r.create_stream(); st.accept_waveform(16000,s); r.decode_stream(st); o.append(st.result.text)
    return o
with ThreadPoolExecutor(2) as e: T=list(e.map(rec,range(2)))
S=len(seg); C=[[kana(t) for t in o] for o in T]
def sim(i,h,j):
    best=-9
    for c in C:
        t=''.join(c[h:j]); m=sum(q.size for q in difflib.SequenceMatcher(None,K[i],t,autojunk=False).get_matching_blocks()); best=max(best,(2*m-.5*abs(len(t)-len(K[i])))/(len(K[i])+1))
    return best
N=-1e9; D=[[N]*(S+1) for _ in range(len(L)+1)]; B=[[0]*(S+1) for _ in range(len(L)+1)]; D[0][0]=0
for i in range(1,len(L)+1):
    for j in range(i,S-(len(L)-i)+1):
        for h in range(j-1,max(i-1,j-30)-1,-1):
            if sum(map(len,C[0][h:j]))>2*len(K[i-1])+8: break      # 台本よりずっと長い範囲は見ない
            if D[i-1][h]>N/2:
                q=D[i-1][h]+sim(i-1,h,j)*min(len(K[i-1]),40)+(3*min(seg[h][0]-seg[h-1][1],40)/40 if h else 0)      # 台詞の境目は、「っ」などの中の間より無音が長い所に置く
                if q>D[i][j]: D[i][j]=q;B[i][j]=h
j=S;A=[]
for i in range(len(L),0,-1): h=B[i][j];A.append((h,j));j=h
A=A[::-1];out=[]
for i,(h,j) in enumerate(A):
    s=sim(i,h,j)/2; t=[''.join(o[h:j]) for o in T]
    out.append(dict(i=i,text=L[i],a=seg[h][0]/100,b=seg[j-1][1]/100,score=round(s,2),asr=t))
    gap=min([seg[q+1][0]-seg[q][1] for q in range(h,j-1)] or [0])
    if s<.93: print(f"{i+1} {s:.2f} [{seg[h][0]/100:.1f}-{seg[j-1][1]/100:.1f}]\n  台本 {L[i]}\n  認識 {t[0]}\n       {t[1]}")
d=[(o['b']-o['a'])/max(1,len(k)) for o,k in zip(out,K)]
print(len(L),'行',S,'区切り 行間の無音',min((out[i+1]['a']-out[i]['b'] for i in range(len(out)-1)),default=0),'1字の秒',round(min(d),3),round(max(d),3))

# ---- 切り分け ----
R={}
for r in json.load(open(keep,encoding='utf-8')): R.setdefault((r['say']),[]).append(r)
who=sys.argv[5] if len(sys.argv)>5 else 'host_observer'
os.makedirs(outd,exist_ok=True); mf=os.path.join(outd,'manifest.json'); man=json.load(open(mf,encoding='utf-8')) if os.path.exists(mf) else {}
cut=[0.0]
for p,q in zip(out,out[1:]):
    a,z=int(p['b']*100),int(q['a']*100); w=db[a:z]<-50; best=(0,a+int(np.argmin(db[a:z])) if z>a else a); i=0
    while i<len(w):
        if w[i]:
            j=i
            while j<len(w) and w[j]: j+=1
            best=max(best,(j-i,a+(i+j)/2)); i=j
        else: i+=1
    cut.append(best[1]/100)
cut.append(len(x)/16000)
def one(k):
    o=out[k]; row=next(r for r in R[o['text']] if r['who']==who)
    s,e=int(cut[k]*100),int(cut[k+1]*100); on=np.where(db[s:e]>-55)[0]
    t0,t1=max(cut[k],(s+on[0])/100-.05),min(cut[k+1],(s+on[-1])/100+.12); f=os.path.join(outd,row['id']+'.mp3')
    subprocess.run(['ffmpeg','-v','error','-y','-ss',f'{t0:.3f}','-to',f'{t1:.3f}','-i',mp3,'-ac','1','-ar','44100','-b:a','128k' if who=='host_observer' else '96k',f],check=True)
    L=re.findall(r'I:\s+(-?[\d.]+) LUFS',subprocess.run(['ffmpeg','-nostats','-i',f,'-af','apad=pad_dur=1,ebur128','-f','null','-'],capture_output=True,text=True).stderr)[-1]
    return row['id'],dict(text=row['text'],say=o['text'],who=who,at=row['at'],file=row['file'],also=row['also'],same=row['same'],src=os.path.basename(mp3),cut=[round(t0,3),round(t1,3)],lufs=float(L),gain=round(10**((-19-float(L))/20),3),score=o['score'])
with ThreadPoolExecutor(4) as e: man.update(e.map(one,range(len(out))))
json.dump(man,open(mf,'w',encoding='utf-8'),ensure_ascii=False,indent=0)
n=[man[r['id']] for o in out for r in R[o['text']] if r['who']==who]
print('切り分け',len(n),'本 大きさ',min(m['lufs'] for m in n),'〜',max(m['lufs'] for m in n),'LUFS 秒',min(m['cut'][1]-m['cut'][0] for m in n),'〜',max(m['cut'][1]-m['cut'][0] for m in n))
