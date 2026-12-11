# PANDEMIC ARK 探索の効果音（2026-12-11 自作、素材ライセンスなし、仮。本人 OK 12-10「拾う・納品・満杯の SE と +1」）
# iPhone の小さいスピーカーでも聞こえるよう、細い「カチッ」ではなく、中域に芯のある音にする。
# - ark_pick：物資を拾った。明るい 2 音の「ピコン」（約 0.35 秒）
# - ark_deliver：納品した。下支えの「トン」＋上がっていく 3 音の和音（約 1.0 秒）
# - ark_full：手持ちが満杯。やわらかく下がる 2 音（約 0.45 秒）
# - ark_stamp：スタンプを出した。「ポン」＋小さなきらめき（約 0.3 秒）
# 実行：cd tools/se && python3 ark_explore_se.py && for f in ark_pick ark_deliver ark_full ark_stamp; do ffmpeg -y -i $f.wav -c:a libvorbis -q:a 5 ../../public/assets/audio/se/$f.ogg; ffmpeg -y -i $f.wav -c:a aac -b:a 128k ../../public/assets/audio/se/$f.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1212)

def tone(f, dur, dec, amp=1.0, harm=(1.0, 0.35, 0.12)):
    n = int(SR * dur); t = np.arange(n) / SR
    x = sum(a * np.sin(2 * np.pi * f * (i + 1) * t) for i, a in enumerate(harm))
    att = np.minimum(1, t / 0.004)
    return amp * x * att * np.exp(-t / dec)

def add(out, at, x):
    s = int(at * SR); e = min(len(out), s + len(x)); out[s:e] += x[:e - s]

def save(name, x, peak=0.85):
    x = x / (np.max(np.abs(x)) + 1e-9) * peak
    fade = int(SR * 0.01); x[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(f'{name}.wav', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())

# 拾う
o = np.zeros(int(SR * 0.4))
add(o, 0.0, tone(880, 0.2, 0.07, 0.8))
add(o, 0.07, tone(1318.5, 0.3, 0.1, 1.0))
save('ark_pick', o)

# 納品
o = np.zeros(int(SR * 1.05))
n = int(SR * 0.3); t = np.arange(n) / SR
thud = np.sin(2 * np.pi * (110 + 60 * np.exp(-t / 0.03)) * t) * np.exp(-t / 0.09)
add(o, 0.0, thud * 0.9)
for i, f in enumerate([523.25, 659.25, 783.99]):
    add(o, 0.05 + i * 0.07, tone(f, 0.9, 0.35, 0.55))
add(o, 0.26, tone(1046.5, 0.7, 0.3, 0.35, (1.0, 0.2)))
save('ark_deliver', o)

# 満杯
o = np.zeros(int(SR * 0.5))
add(o, 0.0, tone(523.25, 0.25, 0.09, 0.8, (1.0, 0.5, 0.2)))
add(o, 0.12, tone(392.0, 0.35, 0.12, 0.8, (1.0, 0.5, 0.2)))
save('ark_full', o)

# スタンプ
o = np.zeros(int(SR * 0.32))
n = int(SR * 0.12); t = np.arange(n) / SR
pop = np.sin(2 * np.pi * (300 + 500 * np.exp(-t / 0.02)) * t) * np.exp(-t / 0.035)
add(o, 0.0, pop)
add(o, 0.05, tone(1567.98, 0.25, 0.06, 0.35, (1.0,)))
add(o, 0.09, tone(2093.0, 0.2, 0.05, 0.25, (1.0,)))
save('ark_stamp', o)
