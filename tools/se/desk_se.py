import numpy as np, wave
SR=44100
def tone(f, dur, decay, parts=((1,1.0),), start=0.0, total=None, amp=1.0):
    n=int(SR*(total or dur)); t=np.arange(n)/SR; out=np.zeros(n)
    s=int(start*SR); tt=t[:n-s]
    env=np.exp(-tt/decay)*np.minimum(1,tt/0.002)
    for r,a in parts: out[s:]+=a*np.sin(2*np.pi*f*r*tt)*env*np.exp(-tt*r*0.6)
    return out*amp
def save(name,x):
    x=x/np.max(np.abs(x))*0.8
    x=(x*32767).astype(np.int16)
    w=wave.open(name,'wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes(x.tobytes());w.close()
# 1) 受付のベル（チーン）：内側の打撃音＋不協和の倍音
bell_parts=((1,1.0),(2.32,0.45),(4.1,0.25),(5.43,0.12))
T=1.6
x=tone(1760,T,0.55,bell_parts,total=T)
x+=tone(1764.5,T,0.6,((1,0.5),),total=T)  # うなり
rng=np.random.default_rng(1); click=rng.normal(0,1,int(0.006*SR))*np.exp(-np.arange(int(0.006*SR))/40)
x[:len(click)]+=click*0.3
save('desk_bell.wav',x)
# 2) 効果の音：柔らかい鐘の上り3音＋きらめき
T=1.4
y=np.zeros(int(SR*T))
for i,f in enumerate([659.25,987.77,1318.5]):
    y+=tone(f,T,0.45,((1,1.0),(2.0,0.3),(3.01,0.12)),start=i*0.11,total=T,amp=0.8+0.1*i)
t=np.arange(len(y))/SR
sh=np.zeros_like(y)
for k in range(14):
    st=0.25+k*0.045; f=2600+k*180
    m=t>=st; tt=t[m]-st
    sh[m]+=0.12*np.sin(2*np.pi*f*tt)*np.exp(-tt/0.12)
y+=sh
save('desk_effect.wav',y)
