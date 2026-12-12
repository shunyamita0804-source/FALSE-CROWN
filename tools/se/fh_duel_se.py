# フォールス・ハンドの対戦画面の効果音（2026-12-12 自作、素材ライセンスなし、仮。tools/se/cg_reveal_se.py の部品を写した）
# - fhx_open：相談の締切の後、対戦画面へ切り替わる「ドン」
# - fhx_roll：札をめくる直前の短い小太鼓のロール
# - fhx_flip：札をめくる「パシッ」
# - fhx_win / fhx_lose / fhx_same：自分の対戦の勝ち・負け・同じ札
# 札を選ぶ（cardSlide）・伏せて置く（card）・締切の秒読み（audio/countdown.ts）は今ある音を使う
# 実行：cd tools/se && python3 fh_duel_se.py && for f in fhx_*.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/${f%.wav}.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1212)

def add(out, at, x):
    s = int(at * SR); e = min(len(out), s + len(x)); out[s:e] += x[:e - s]

def tt(dur):
    return np.arange(int(SR * dur)) / SR

def noise(n, smooth=1):
    x = rng.normal(0, 1, n)
    return np.convolve(x, np.ones(smooth) / smooth, 'same') if smooth > 1 else x

def hp(x, k=20):
    return x - np.convolve(x, np.ones(k) / k, 'same')

def boom(amp, f0=48, dec=0.6, dur=2.0):
    t = tt(dur); n = len(t)
    x = np.sin(2 * np.pi * (f0 * t + 1.5 * (1 - np.exp(-t / 0.05)))) * np.exp(-t / dec)
    x += 0.6 * np.sin(2 * np.pi * (f0 * 1.5) * t) * np.exp(-t / (dec * 0.5))
    x += 1.2 * noise(n, 60) * np.exp(-t / 0.12)
    return np.tanh(x * 2.2) / np.tanh(2.2) * amp

def snare(amp, dec=0.06):
    t = tt(0.25); n = len(t)
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.03)
    wires = hp(noise(n, 2), 8) * np.exp(-t / dec)
    return (0.5 * body + wires) * amp

def wood(amp, f=820, dec=0.035):
    t = tt(0.18)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / dec) + 0.5 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t / (dec * 0.5))
    x += 0.3 * hp(noise(len(t), 2), 6) * np.exp(-t / 0.004)
    return x * amp

def chime(amp, f, dec=0.7, dur=1.4):
    t = tt(dur)
    x = np.zeros(len(t))
    for mul, a, d in ((1, 1.0, 1.0), (2.0, 0.35, 0.6), (3.0, 0.18, 0.4), (4.2, 0.08, 0.25)):
        x += a * np.sin(2 * np.pi * f * mul * t + rng.uniform(0, 6.28)) * np.exp(-t / (dec * d))
    return x * np.minimum(t / 0.003, 1) * amp

def saw_stab(amp, freqs, dur=1.2, dec=0.5, bright=7):
    t = tt(dur); x = np.zeros(len(t))
    for f in freqs:
        for d in (-0.006, 0.0, 0.006):
            ph = 2 * np.pi * f * (1 + d) * t + rng.uniform(0, 6.28)
            x += sum(((-1) ** (k + 1)) * np.sin(k * ph) / k for k in range(1, bright + 1))
    x /= len(freqs) * 3
    x *= np.minimum(t / 0.01, 1) * np.exp(-t / dec)
    return np.tanh(x * 2.4) / np.tanh(2.4) * amp

def glass(amp, dur=1.1):
    t = tt(dur); x = np.zeros(len(t))
    for i in range(18):
        f = rng.uniform(2500, 7500)
        at = rng.uniform(0, 0.25)
        seg = np.sin(2 * np.pi * f * t) * np.exp(-np.maximum(t - at, 0) / rng.uniform(0.05, 0.25)) * (t >= at)
        x += seg * rng.uniform(0.3, 1.0)
    x += hp(noise(len(t), 1), 4) * np.exp(-t / 0.05) * 2
    return x / 10 * amp

def beep(amp, f, dur=0.09):
    t = tt(dur)
    x = np.sign(np.sin(2 * np.pi * f * t)) * 0.4 + np.sin(2 * np.pi * f * t) * 0.6
    return x * np.minimum(t / 0.003, 1) * np.minimum(1, (dur - t) / 0.01) * amp

def reverb(x, size=0.9, mix=0.25):
    n = int(SR * size); ir = rng.normal(0, 1, n) * np.exp(-np.arange(n) / (SR * size / 4)); ir[0] = 0
    wet = np.convolve(x, ir)[:len(x)]
    wet = wet / (np.max(np.abs(wet)) + 1e-9) * np.max(np.abs(x))
    return x * (1 - mix) + wet * mix

def finish(out, name, fade=0.2, peak=0.88):
    f = np.minimum(1, (len(out) - np.arange(len(out))) / (SR * fade)); out = out * f
    out = out / np.max(np.abs(out)) * peak
    w = wave.open(name, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((out * 32767).astype(np.int16).tobytes()); w.close()


# 対戦画面へ切り替わる：低い「ドン」＋上がる風切り（約 1.2 秒）
out = np.zeros(int(SR * 1.4))
t = tt(0.55); n = len(t)
swoosh = hp(noise(n, 3), 10) * np.sin(np.pi * t / 0.55) ** 2 * 0.5
add(out, 0.0, swoosh)
add(out, 0.42, boom(0.9, 52, 0.35, 1.0))
add(out, 0.42, saw_stab(0.35, [130.8, 196.0, 261.6], 0.8, 0.3, 5))
out = reverb(out, 0.9, 0.25)
finish(out, 'fhx_open.wav', 0.3, 0.85)

# 札をめくる直前の溜め：短い小太鼓のロール（約 0.9 秒）
out = np.zeros(int(SR * 1.0))
k = 0.0
while k < 0.8:
    add(out, k, snare(0.2 + 0.6 * k / 0.8, 0.03))
    k += 0.042 - 0.012 * k / 0.8
finish(out, 'fhx_roll.wav', 0.08, 0.7)

# 札をめくる：紙の「パシッ」
out = np.zeros(int(SR * 0.3))
t = tt(0.12); n = len(t)
add(out, 0.0, hp(noise(n, 2), 5) * np.exp(-t / 0.018) * 1.0)
add(out, 0.004, wood(0.5, 1400, 0.012))
add(out, 0.02, hp(noise(int(SR * 0.08), 4), 12) * np.exp(-tt(0.08) / 0.03) * 0.4)
finish(out, 'fhx_flip.wav', 0.05, 0.75)

# 勝ち：明るく上がる 3 音（約 1.2 秒）
out = np.zeros(int(SR * 1.5))
for i, f in enumerate((1046.5, 1318.5, 1568.0)):
    add(out, i * 0.09, chime(0.8, f, 0.45, 1.1))
add(out, 0.27, chime(0.6, 2093.0, 0.6, 1.2))
out = reverb(out, 0.8, 0.25)
finish(out, 'fhx_win.wav', 0.4, 0.7)

# 負け：低く下がる鈍い 2 音（約 1.0 秒）
out = np.zeros(int(SR * 1.3))
add(out, 0.0, saw_stab(0.6, [196.0, 233.1], 0.6, 0.25, 4))
add(out, 0.22, saw_stab(0.7, [146.8, 174.6], 0.9, 0.35, 4))
add(out, 0.22, boom(0.3, 45, 0.2, 0.6))
out = reverb(out, 0.8, 0.2)
finish(out, 'fhx_lose.wav', 0.35, 0.7)

# 同じ札（2 人とも 1 枚）：同じ高さの 2 つの鐘が重なる「チ・チーン」
out = np.zeros(int(SR * 1.3))
add(out, 0.0, chime(0.7, 1318.5, 0.35, 1.0))
add(out, 0.12, chime(0.7, 1318.5, 0.5, 1.1)); add(out, 0.12, chime(0.4, 1975.5, 0.4, 1.0))
out = reverb(out, 0.7, 0.2)
finish(out, 'fhx_same.wav', 0.35, 0.65)
