# ラスト・サバイバルのゲージの上がり下がりの効果音（2026-12-23 自作、素材ライセンスなし。部品は fh_duel_se.py を写した）
# - ls_up1〜3：ゲージが上がる「ポワン」。高さ違いの 3 つ（ゲージごとに代わる代わる鳴る）
# - ls_down1〜3：ゲージが減る。冷たい風と一緒に下がっていく音
# - ls_low：危ない値まで落ちた警告。低い鼓動 2 回＋短い警報
# 実行：cd tools/se && python3 ls_gauge_se.py && for f in ls_up?.wav ls_down?.wav ls_low.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/${f%.wav}.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1223)

def add(out, at, x):
    s = int(at * SR); e = min(len(out), s + len(x)); out[s:e] += x[:e - s]

def tt(dur):
    return np.arange(int(SR * dur)) / SR

def noise(n, smooth=1):
    x = rng.normal(0, 1, n)
    return np.convolve(x, np.ones(smooth) / smooth, 'same') if smooth > 1 else x

def hp(x, k=20):
    return x - np.convolve(x, np.ones(k) / k, 'same')

def chime(amp, f, dec=0.5, dur=0.9):
    t = tt(dur); x = np.zeros(len(t))
    for mul, a, d in ((1, 1.0, 1.0), (2.0, 0.3, 0.6), (3.0, 0.12, 0.4)):
        x += a * np.sin(2 * np.pi * f * mul * t) * np.exp(-t / (dec * d))
    return x * np.minimum(t / 0.004, 1) * amp

def glide(amp, f0, f1, dur, curve=1.0):
    """f0 から f1 へ滑る、少し倍音のある音"""
    t = tt(dur); p = (t / dur) ** curve
    ph = 2 * np.pi * np.cumsum(f0 * (f1 / f0) ** p) / SR
    x = np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph)
    return x * np.sin(np.pi * np.minimum(1, t / dur)) ** 0.6 * amp

def reverb(x, size=0.7, mix=0.22):
    n = int(SR * size); ir = rng.normal(0, 1, n) * np.exp(-np.arange(n) / (SR * size / 4)); ir[0] = 0
    wet = np.convolve(x, ir)[:len(x)]
    return x * (1 - mix) + wet / (np.max(np.abs(wet)) + 1e-9) * np.max(np.abs(x)) * mix

def finish(out, name, fade=0.2, peak=0.7):
    out = out * np.minimum(1, (len(out) - np.arange(len(out))) / (SR * fade))
    out = out / np.max(np.abs(out)) * peak
    w = wave.open(name, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((out * 32767).astype(np.int16).tobytes()); w.close()

# 上がる：滑り上がる音の先で、鐘が 2 つ重なる（約 0.8 秒）
for i, f in enumerate((523.25, 587.33, 659.25)):
    out = np.zeros(int(SR * 0.9))
    add(out, 0.0, glide(0.45, f / 2, f, 0.3, 0.8))
    add(out, 0.2, chime(0.7, f, 0.35, 0.7))
    add(out, 0.28, chime(0.55, f * 1.5, 0.4, 0.6))
    finish(reverb(out), f'ls_up{i + 1}.wav', 0.25, 0.62)

# 下がる：風と一緒に落ちていく低めの音、底で鈍い「トン」（約 0.8 秒）
for i, f in enumerate((392.0, 349.23, 311.13)):
    out = np.zeros(int(SR * 0.9))
    add(out, 0.0, glide(0.6, f, f / 2.6, 0.46, 0.7))
    t = tt(0.5)
    add(out, 0.0, hp(noise(len(t), 5), 60) * np.sin(np.pi * t / 0.5) ** 1.5 * 0.9)
    t = tt(0.3)
    add(out, 0.42, np.sin(2 * np.pi * (72 * t + 1.2 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / 0.09) * 1.0)
    finish(reverb(out, 0.8, 0.2), f'ls_down{i + 1}.wav', 0.2, 0.68)

# 危ない値：低い鼓動「ドクン・ドクン」の上に、警報の 2 音（約 1.4 秒）
out = np.zeros(int(SR * 1.5))
def beat(amp):
    t = tt(0.32)
    return np.tanh((np.sin(2 * np.pi * (52 * t + 1.4 * (1 - np.exp(-t / 0.04)))) * np.exp(-t / 0.1)) * 2) * amp
for at in (0.0, 0.62):
    add(out, at, beat(1.0)); add(out, at + 0.17, beat(0.7))
for at, f in ((0.02, 740.0), (0.64, 740.0)):
    t = tt(0.26)
    add(out, at, (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * f * 1.06 * t)) * np.minimum(t / 0.01, 1) * np.minimum(1, (0.26 - t) / 0.05) * 0.3)
finish(reverb(out, 0.6, 0.15), 'ls_low.wav', 0.3, 0.75)
