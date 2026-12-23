# クラウン・ホールデム（DAY9 ポーカー）の効果音（2026-12-24 自作、素材ライセンスなし、仮。tools/se/tb_se.py の部品を写した）
# 12-22 本人「チップを自分の前にポンと置く」「チップ獲得で＋○枚を SE と字幕」、全競技「SE の無い所に入れる」
# - pkx_round：全画面の「第○回」 / pkx_knock：チェック（指で卓を2回たたく） / pkx_slam：まとまったチップを置く
# - pkx_allin：全部のチップを押し出す / pkx_gain：場のチップを受け取る / pkx_flip：札をめくる
# - pkx_heart：札を開く前の溜め（鼓動） / pkx_win：主人公が勝った・約束がまとまった / pkx_pop：セリフの枠が出る
# 1枚・数枚のチップは今ある音（chip・chips・chipsHit）、札を配るのは cardSlide、約束破りは akcBetray を使う
# 実行：mkdir -p /tmp/pkse && cd /tmp/pkse && python3 <repo>/tools/se/pk_se.py && for f in pkx_*.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 <repo>/public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k <repo>/public/assets/audio/se/${f%.wav}.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1217)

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

def clay(amp, f=None):
    """チップが当たる「カチッ」1つ"""
    f = f or rng.uniform(2300, 3600); t = tt(0.07)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.009) + 0.6 * np.sin(2 * np.pi * f * 1.62 * t) * np.exp(-t / 0.006)
    return (x + 0.5 * hp(noise(len(t), 2), 5) * np.exp(-t / 0.003)) * amp

def thud(amp, f=95, dec=0.07):
    t = tt(0.3)
    return (np.sin(2 * np.pi * (f * t + 0.6 * (1 - np.exp(-t / 0.02)))) + 0.5 * noise(len(t), 40) * 3) * np.exp(-t / dec) * amp

def whoosh(amp, dur, up=True):
    t = tt(dur); n = noise(len(t), 3); e = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    k = np.linspace(0, 1, len(t)); k = k if up else 1 - k
    return (hp(n, 6) * k + noise(len(t), 14) * 2 * (1 - k)) * e * amp

# 第○回：風を切る音 → 低い「ドン」→ 澄んだ余韻
out = np.zeros(int(SR * 1.7))
add(out, 0.0, whoosh(0.5, 0.42)); add(out, 0.3, boom(0.8, 52, 0.4, 1.2)); add(out, 0.3, chime(0.22, 587, 0.6)); add(out, 0.38, chime(0.16, 880, 0.6))
finish(reverb(out, 0.9, 0.22), 'pkx_round.wav', 0.3, 0.8)

# チェック：指で卓を「コンコン」
out = np.zeros(int(SR * 0.4))
for at, a in ((0.0, 0.8), (0.13, 1.0)):
    add(out, at, thud(0.7 * a, 150, 0.035)); add(out, at, wood(0.35 * a, 520, 0.02))
finish(out, 'pkx_knock.wav', 0.08, 0.6)

# まとまったチップを置く
out = np.zeros(int(SR * 0.6))
add(out, 0.0, thud(1.0, 88, 0.08))
for i in range(9): add(out, 0.004 + rng.exponential(0.035) + i * 0.006, clay(rng.uniform(0.2, 0.5)))
finish(out, 'pkx_slam.wav', 0.1, 0.8)

# 全部のチップを押し出す
out = np.zeros(int(SR * 1.6))
add(out, 0.0, whoosh(0.3, 0.3)); add(out, 0.2, boom(0.9, 46, 0.5, 1.3))
for i in range(46): add(out, 0.16 + rng.exponential(0.16), clay(rng.uniform(0.12, 0.42)))
finish(reverb(out, 0.8, 0.18), 'pkx_allin.wav', 0.3, 0.88)

# 場のチップを受け取る：なだれる音と、上がる音
out = np.zeros(int(SR * 1.5))
for i in range(54): add(out, min(1.1, i * 0.013 + rng.uniform(0, 0.05)), clay(rng.uniform(0.14, 0.4)))
for i, f in enumerate((659, 831, 988, 1319)): add(out, 0.08 + i * 0.09, chime(0.3, f, 0.35, 0.9))
finish(reverb(out, 0.7, 0.15), 'pkx_gain.wav', 0.3, 0.8)

# 札をめくる「パシッ」
out = np.zeros(int(SR * 0.3))
t = tt(0.12); add(out, 0.0, hp(noise(len(t), 1), 5) * np.exp(-((t - 0.03) / 0.018) ** 2) * 0.5)
add(out, 0.05, snare(0.6, 0.02)); add(out, 0.05, thud(0.4, 180, 0.025))
finish(out, 'pkx_flip.wav', 0.05, 0.62)

# 溜め：鼓動「ドクン」
out = np.zeros(int(SR * 0.8))
add(out, 0.0, thud(1.0, 58, 0.09)); add(out, 0.21, thud(0.7, 50, 0.11))
finish(out, 'pkx_heart.wav', 0.15, 0.75)

# 勝ち・約束がまとまった
out = np.zeros(int(SR * 1.5))
for i, f in enumerate((523, 659, 784, 1047)): add(out, i * 0.085, chime(0.5, f, 0.5, 1.1))
add(out, 0.26, saw_stab(0.22, (262, 330, 392), 1.0, 0.35, 5))
finish(reverb(out, 0.9, 0.2), 'pkx_win.wav', 0.3, 0.75)

# セリフの枠が出る「ポッ」
out = np.zeros(int(SR * 0.16)); t = tt(0.12)
add(out, 0.0, np.sin(2 * np.pi * (360 * t + 700 * t * t)) * np.exp(-t / 0.024))
finish(out, 'pkx_pop.wav', 0.03, 0.4)
