# クラウン・ゲートの効果音（2026-12-11 自作、素材ライセンスなし、仮。DAY3 の仕上げ）
# - cgx_roll：締切の後、全画面の公開が始まる。小太鼓のロール（約 1.3 秒、だんだん強く）
# - cgx_land1〜3：顔が門に入る「トッ」（木の打音。高さを少しずつ変えた 3 本から選ぶ）
# - cgx_full：定員ちょうどで埋まった「チン」
# - cgx_safe：定員内の門に点が付く。明るい和音のきらめき（約 1.2 秒）
# - cgx_over：定員超過。重い衝撃＋濁ったブザーの和音＋ガラスの割れ（約 2.0 秒）。見せ場の音
# - cgx_device：受付で端末を受け取った。電子音の「ピポン」と起動音
# - cgx_press：端末の色のボタンを押した。機械のクリック＋短い電子音
# 実行：cd tools/se && python3 cg_reveal_se.py && for f in cgx_*.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/${f%.wav}.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1203)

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

# 公開の始まり：小太鼓のロール（だんだん強く、最後に 1 打）
out = np.zeros(int(SR * 1.6))
k = 0.0
while k < 1.15:
    add(out, k, snare(0.25 + 0.7 * k / 1.15, 0.035))
    k += 0.045 - 0.012 * k / 1.15
add(out, 1.2, snare(1.2, 0.12)); add(out, 1.2, boom(0.5, 60, 0.15, 0.4))
finish(out, 'cgx_roll.wav', 0.2, 0.8)

# 門に入る：木の「トッ」3 本
for i, f in enumerate((760, 860, 980)):
    out = np.zeros(int(SR * 0.2)); add(out, 0, wood(1.0, f)); finish(out, f'cgx_land{i + 1}.wav', 0.05, 0.7)

# 定員ちょうど：チン
out = np.zeros(int(SR * 1.0)); add(out, 0, chime(1.0, 1568, 0.35, 1.0)); add(out, 0.0, chime(0.4, 2349, 0.25, 0.9))
finish(out, 'cgx_full.wav', 0.3, 0.6)

# 定員内の門に点：明るい和音のきらめき（C メジャー 9 の分散）
out = np.zeros(int(SR * 1.5))
for i, f in enumerate((1046.5, 1318.5, 1568.0, 2093.0, 2349.3)):
    add(out, i * 0.06, chime(0.8, f, 0.5, 1.2))
out = reverb(out, 0.8, 0.25)
finish(out, 'cgx_safe.wav', 0.4, 0.7)

# 定員超過：衝撃＋濁ったブザー＋ガラス（見せ場）
out = np.zeros(int(SR * 2.2))
add(out, 0.0, boom(0.9, 42, 0.8, 2.0))
add(out, 0.0, saw_stab(0.9, [110.0, 116.5, 164.8, 233.1], 1.6, 0.55))
add(out, 0.02, glass(0.8, 1.2))
add(out, 0.35, saw_stab(0.45, [103.8, 110.0, 155.6], 1.3, 0.5))
out = reverb(out, 1.1, 0.28)
finish(out, 'cgx_over.wav', 0.5, 0.9)

# 端末を受け取る：ピポン＋起動の上がる音
out = np.zeros(int(SR * 0.9))
add(out, 0.0, beep(0.6, 1318.5, 0.08)); add(out, 0.1, beep(0.6, 1760.0, 0.14))
t = tt(0.45); sweep = np.sin(2 * np.pi * np.cumsum(400 + 1400 * t / 0.45) / SR) * np.exp(-t / 0.3) * 0.25
add(out, 0.3, sweep)
finish(out, 'cgx_device.wav', 0.15, 0.6)

# 端末のボタン：カチッ＋短い電子音
out = np.zeros(int(SR * 0.3))
add(out, 0.0, wood(0.8, 2200, 0.008)); add(out, 0.0, hp(noise(int(SR * 0.02), 1), 4) * 0.6)
add(out, 0.03, beep(0.35, 2093.0, 0.07))
finish(out, 'cgx_press.wav', 0.05, 0.6)
