# 声の比較：高さ（中央値と幅）と、声の質（音色の平均の形）の近さ。同じ人の中のばらつき・別の人との差と並べて見る
import numpy as np,subprocess,sys,glob
def load(p): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',p,'-ac','1','-ar','16000','-f','f32le','-'],capture_output=True).stdout,np.float32)
mel=lambda f:2595*np.log10(1+f/700)
e=700*(10**(np.linspace(mel(80),mel(7600),42)/2595)-1);fr=np.fft.rfftfreq(512,1/16000)
FB=np.array([np.clip(np.minimum((fr-e[i])/(e[i+1]-e[i]),(e[i+2]-fr)/(e[i+2]-e[i+1])),0,None) for i in range(40)])
D=np.cos(np.pi*np.outer(np.arange(20),np.arange(40)+.5)/40)
def feat(x):
    n=(len(x)-512)//160
    if n<5: return np.zeros((0,20)),[]
    F=np.stack([x[i*160:i*160+512] for i in range(n)]);r=20*np.log10(np.sqrt((F**2).mean(1))+1e-9);ok=r>r.max()-25
    C=np.log((np.abs(np.fft.rfft(F*np.hanning(512)))**2)@FB.T+1e-9)@D.T
    f=[]
    for w in F[ok][::3]:
        a=np.fft.irfft(np.abs(np.fft.rfft(w-w.mean(),1024))**2)[:260];a/=a[0]+1e-9;k=32+int(np.argmax(a[32:200]))
        if a[k]>.5: f.append(16000/k)
    return C[ok],f
def voice(ps,cap=90):
    C,f=[],[];t=0
    for p in ps:
        x=load(p);c,g=feat(x);C.append(c);f+=g;t+=len(x)/16000
        if t>cap: break
    C=np.concatenate(C)[:,1:];return C.mean(0),C.std(0),np.percentile(f,[10,50,90])
if __name__=='__main__':
    A='public/assets/audio/voice/';S={'セリーヌ 今回':['/mnt/project-files/voice_0102_record/今日の録音/音声/73_セリーヌ.mp3'],
     'セリーヌ 前・台詞A':sorted(glob.glob(A+'npc_19_celine/lines/*.mp3'))[:40],'セリーヌ 前・台詞B':sorted(glob.glob(A+'npc_19_celine/lines/*.mp3'))[60:],'セリーヌ 前・一言':sorted(glob.glob(A+'npc_19_celine/hitokoto/*.mp3'))}
    for w,n in (('npc_03_kurose','ココ'),('npc_26_monica','モニカ'),('npc_16_yulia','ユリア'),('npc_09_asahina','エミリー'),('npc_11_kisaragi','ロザリー'),('npc_22_niveal','ニヴェール')): S[n]=sorted(glob.glob(A+w+'/lines/*.mp3'))[:40]
    S['ランス 今回']=['/mnt/project-files/voice_0102_record/今日の録音/音声/72_ランス.mp3'];S['ランス 前']=sorted(glob.glob(A+'npc_18_lance/lines/*.mp3'))[:40];S['ココ 今回']=['/mnt/project-files/voice_0102_record/今日の録音/音声/61_ココ.mp3'];S['ユリア 今回']=['/mnt/project-files/voice_0102_record/今日の録音/音声/70_ユリア.mp3']
    V={k:voice(v) for k,v in S.items()};sd=np.mean([v[1] for v in V.values()],0)
    for a in ('セリーヌ 前・台詞A','セリーヌ 今回','ランス 今回','ココ 今回','ユリア 今回'):
        print('##',a,'高さ',V[a][2].round());print('   ',' / '.join(f'{k} {d:.2f}（{V[k][2][1]:.0f}Hz）' for d,k in sorted((float(np.sqrt((((V[a][0]-V[k][0])/sd)**2).mean())),k) for k in V if k!=a)))
