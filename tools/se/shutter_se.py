# 端末のカメラのシャッター音（インサイトで端末を受け取った時のプロフィール写真。2026-12-04 自作）
# 実行：cd tools/se && python3 shutter_se.py && ffmpeg で ogg / m4a に（public/assets/audio/se/shutter.*）
import numpy as np, wave
SR=44100
rng=np.random.default_rng(7)
def click(at, dur, cutoff_decay, amp, tone_f=None):
    n=int(SR*dur); t=np.arange(n)/SR
    x=rng.normal(0,1,n)*np.exp(-t/cutoff_decay)
    # 高すぎる成分を少し丸める（移動平均）
    x=np.convolve(x,np.ones(4)/4,'same')
    if tone_f: x+=0.6*np.sin(2*np.pi*tone_f*t)*np.exp(-t/(cutoff_decay*0.8))
    return int(at*SR), x*amp
T=0.32
out=np.zeros(int(SR*T))
for at,dur,dec,amp,f in [(0.0,0.05,0.006,1.0,1900),(0.012,0.04,0.01,0.35,None),(0.085,0.06,0.008,0.8,1500),(0.10,0.08,0.02,0.25,None)]:
    s,x=click(at,dur,dec,amp,f); out[s:s+len(x)]+=x[:len(out)-s]
out=out/np.max(np.abs(out))*0.8
w=wave.open('shutter.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((out*32767).astype(np.int16).tobytes());w.close()
