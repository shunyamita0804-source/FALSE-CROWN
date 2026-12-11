# 朝の番組の人気ランキングで、順位の行が1つずつ出る時の音（2026-12-11 自作、素材ライセンスなし、仮）
# - tv_rank：行が出るたびの短い「ジャン！」（低いドン＋明るい和音の一打ち＋シャッ）
# - tv_rank_top：一位の発表の「ジャジャーン！」（和音を伸ばしてシンバル）
# 実行：cd tools/se && python3 tv_rank_se.py && ffmpeg で ogg / m4a に（public/assets/audio/se/tv_rank*.）
import numpy as np, wave
SR=44100
rng=np.random.default_rng(23)
def hz(m): return 440*2**((m-69)/12)
def brass(m,dur,amp,att=0.008,rel=0.08):
    n=int(SR*(dur+0.3)); t=np.arange(n)/SR
    f=hz(m); x=np.zeros(n)
    for k,a in ((1,1),(2,.65),(3,.5),(4,.3),(5,.18),(6,.08)):
        x+=a*np.sin(2*np.pi*f*k*t+rng.uniform(0,6.28))
    env=np.minimum(t/att,1)*np.where(t<dur,1,np.exp(-(t-dur)/rel))*(0.7+0.3*np.exp(-t/0.06))
    return x*env*amp
def add(out,at,x):
    s=int(at*SR); e=min(len(out),s+len(x)); out[s:e]+=x[:e-s]
def thump(amp,f0=60,dec=0.09):
    n=int(SR*0.3); t=np.arange(n)/SR
    return np.sin(2*np.pi*(f0+110*np.exp(-t/0.025))*t)*np.exp(-t/dec)*amp
def noise(amp,dec,dur=1.6):
    n=int(SR*dur); t=np.arange(n)/SR
    x=rng.normal(0,1,n); x=x-np.convolve(x,np.ones(5)/5,'same')
    return x*np.exp(-t/dec)*amp
def finish(out,name,fade=0.12):
    ir=np.exp(-np.arange(int(SR*0.4))/(SR*0.1))*rng.normal(0,1,int(SR*0.4)); ir[0]=1
    out=out+np.convolve(out,ir*0.05)[:len(out)]
    f=np.minimum(1,(len(out)-np.arange(len(out)))/(SR*fade)); out*=f
    out=out/np.max(np.abs(out))*0.85
    w=wave.open(name,'wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((out*32767).astype(np.int16).tobytes());w.close()

# 行ごとの「ジャン！」：0.45 秒
out=np.zeros(int(SR*0.45))
for m in (72,76,79): add(out,0.0,brass(m,0.07,0.45))
for m in (48,60): add(out,0.0,brass(m,0.07,0.35))
add(out,0.0,thump(0.9))
add(out,0.0,noise(0.3,0.04,0.3))
finish(out,'tv_rank.wav')

# 一位の「ジャジャーン！」：1.6 秒
out=np.zeros(int(SR*1.6))
for m in (67,71,74): add(out,0.0,brass(m,0.09,0.45))
add(out,0.0,thump(0.8))
add(out,0.0,noise(0.3,0.03,0.2))
for m in (72,76,79,84): add(out,0.16,brass(m,0.95,0.5,rel=0.25))
for m in (48,55,60): add(out,0.16,brass(m,0.95,0.4,rel=0.25))
add(out,0.16,thump(1.0,50,0.14))
add(out,0.16,noise(0.55,0.5))
finish(out,'tv_rank_top.wav',0.35)
