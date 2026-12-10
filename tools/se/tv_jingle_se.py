# 朝の番組などの始まりの短いファンファーレ「バババンバン！」（2026-12-11 自作、素材ライセンスなし）
# 実行：cd tools/se && python3 tv_jingle_se.py && ffmpeg で ogg / m4a に（public/assets/audio/se/tv_jingle.*）
import numpy as np, wave
SR=44100
rng=np.random.default_rng(11)
def hz(m): return 440*2**((m-69)/12)
def brass(m,dur,amp,att=0.012):
    n=int(SR*(dur+0.25)); t=np.arange(n)/SR
    f=hz(m); x=np.zeros(n)
    for k,a in ((1,1),(2,.7),(3,.55),(4,.35),(5,.2),(6,.1)):
        x+=a*np.sin(2*np.pi*f*k*t+rng.uniform(0,6.28))
    # ブラスらしく、立ち上がりに少し明るさを足す
    env=np.minimum(t/att,1)*np.where(t<dur,1,np.exp(-(t-dur)/0.09))*(0.75+0.25*np.exp(-t/0.08))
    return x*env*amp
def chord(at,notes,dur,amp,out):
    s=int(at*SR)
    for m in notes:
        x=brass(m,dur,amp)
        out[s:s+len(x)]+=x[:len(out)-s]
def hat(at,amp,out,dec=0.05):
    n=int(SR*0.4); t=np.arange(n)/SR
    x=rng.normal(0,1,n); x=x-np.convolve(x,np.ones(6)/6,'same')  # 高域だけ
    x*=np.exp(-t/dec)*amp
    s=int(at*SR); out[s:s+n]+=x[:len(out)-s]
def thump(at,amp,out):
    n=int(SR*0.25); t=np.arange(n)/SR
    x=np.sin(2*np.pi*(55+90*np.exp(-t/0.03))*t)*np.exp(-t/0.09)*amp
    s=int(at*SR); out[s:s+n]+=x[:len(out)-s]
T=2.8
out=np.zeros(int(SR*T))
C=[67,72,76]   # G4 C5 E5
C2=[60,64,67,72,79]
# バ・バ・バ・ン・バーン！
for at,notes,d,a in ((0.00,C,0.11,.5),(0.17,C,0.11,.5),(0.34,C,0.11,.55),(0.58,[69,74,77],0.20,.55)):
    chord(at,notes,d,a,out)
chord(0.95,C2,1.1,.6,out)
chord(0.95,[48,55],1.1,.5,out)
for at in (0.0,0.17,0.34,0.58,0.95): thump(at,0.9,out)
for at in (0.0,0.17,0.34,0.58): hat(at,0.35,out,0.03)
hat(0.95,0.7,out,0.35)
# ごく軽い残響
ir=np.exp(-np.arange(int(SR*0.5))/(SR*0.12))*rng.normal(0,1,int(SR*0.5)); ir[0]=1
rev=np.convolve(out,ir*0.05)[:len(out)]
out=out+rev
fade=np.minimum(1,(len(out)-np.arange(len(out)))/(SR*0.4)); out*=fade
out=out/np.max(np.abs(out))*0.85
w=wave.open('tv_jingle.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((out*32767).astype(np.int16).tobytes());w.close()
