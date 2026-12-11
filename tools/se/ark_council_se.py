# PANDEMIC ARK 会議の効果音（2026-12-11 自作、素材ライセンスなし、仮。本人の希望：投票は「ドーン」と鐘から、選ぶとSE、追放の音）
# - akc_bell：投票の始まり。低い「ドーン」＋大きな鐘が 1 回鳴って長く響く（約 3.2 秒）
# - akc_ballot：投票先をタップした時。紙に判を押す「トン」（短い低い打音＋紙のこすれ）
# - akc_exile：追放が決まった時。低い衝撃と、下がっていく不協和の響き（約 2.6 秒）
# - akc_spared：同票・棄権多数で追放なし。鐘を弱く 1 回（約 1.8 秒）
# - akc_betray：約束を破られたと気づく。紙が裂ける音＋低い「ズン」（約 1.0 秒）
# 実行：cd tools/se && python3 ark_council_se.py && for f in akc_*.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/${f%.wav}.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1211)

def env_exp(n, dec):
    return np.exp(-np.arange(n) / (SR * dec))

def add(out, at, x):
    s = int(at * SR); e = min(len(out), s + len(x)); out[s:e] += x[:e - s]

def boom(amp, f0=48, dec=0.6, dur=2.0):
    # 大太鼓のような「ドーン」：高めから下がる正弦＋低いノイズ
    n = int(SR * dur); t = np.arange(n) / SR
    x = np.sin(2 * np.pi * (f0 * t + 30 * (1 - np.exp(-t / 0.05)) * 0.05)) * np.exp(-t / dec)
    x += 0.6 * np.sin(2 * np.pi * (f0 * 1.5) * t) * np.exp(-t / (dec * 0.5))
    nz = rng.normal(0, 1, n); nz = np.convolve(nz, np.ones(60) / 60, 'same')
    x += 1.2 * nz * np.exp(-t / 0.12)
    # iPhone の小さいスピーカーでも「ドン」と聞こえるように、少し歪ませて上の倍音を足す
    x = np.tanh(x * 2.2) / np.tanh(2.2)
    return x * amp

def bell(amp, f=196.0, dec=2.4, dur=3.4):
    # 教会の鐘に近い非整数倍音（ハム・プライム・ティアス・クイント・ノミナル）
    n = int(SR * dur); t = np.arange(n) / SR
    parts = [(0.5, 0.35, 1.4), (1.0, 1.0, 1.0), (1.183, 0.55, 0.8), (1.506, 0.35, 0.6), (2.0, 0.45, 0.55), (2.514, 0.18, 0.35), (3.011, 0.12, 0.25), (4.166, 0.08, 0.16)]
    x = np.zeros(n)
    for mul, a, d in parts:
        x += a * np.sin(2 * np.pi * f * mul * t + rng.uniform(0, 6.28)) * np.exp(-t / (dec * d))
    # 打った瞬間の金属音
    strike = np.convolve(rng.normal(0, 1, n), np.ones(6) / 6, 'same') * np.exp(-t / 0.006) * 0.35
    # ゆっくりしたうなり
    x *= 1 + 0.08 * np.sin(2 * np.pi * 2.2 * t)
    return (x + strike) * amp

def thud(amp, f0=110, dec=0.05):
    n = int(SR * 0.3); t = np.arange(n) / SR
    return np.sin(2 * np.pi * (f0 + 80 * np.exp(-t / 0.01)) * t) * np.exp(-t / dec) * amp

def paper(amp, dec=0.03, dur=0.2, hp=True):
    n = int(SR * dur); t = np.arange(n) / SR
    x = np.convolve(rng.normal(0, 1, n), np.ones(5) / 5, 'same')
    if hp: x = x - np.convolve(x, np.ones(30) / 30, 'same')
    return x * np.exp(-t / dec) * amp

def reverb(x, size=0.9, mix=0.25):
    n = int(SR * size); ir = rng.normal(0, 1, n) * np.exp(-np.arange(n) / (SR * size / 4)); ir[0] = 0
    wet = np.convolve(x, ir)[:len(x)]
    wet = wet / (np.max(np.abs(wet)) + 1e-9) * np.max(np.abs(x))
    return x * (1 - mix) + wet * mix

def finish(out, name, fade=0.3, peak=0.88):
    f = np.minimum(1, (len(out) - np.arange(len(out))) / (SR * fade)); out = out * f
    out = out / np.max(np.abs(out)) * peak
    w = wave.open(name, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((out * 32767).astype(np.int16).tobytes()); w.close()

# 投票の始まり：ドーン → 鐘
out = np.zeros(int(SR * 3.3))
add(out, 0.0, boom(0.55, 46, 0.7, 2.2))
add(out, 0.06, bell(0.9, 233.1, 2.6, 3.2))
finish(out, 'akc_bell.wav', 0.5)

# 判を押す「トン」
out = np.zeros(int(SR * 0.32))
add(out, 0.0, thud(0.45, 120, 0.045))
add(out, 0.0, thud(0.9, 340, 0.03))
add(out, 0.0, paper(0.25, 0.015, 0.12))
add(out, 0.012, paper(0.12, 0.04, 0.2, hp=False))
finish(out, 'akc_ballot.wav', 0.08, 0.8)

# 追放：衝撃と下がる不協和
out = np.zeros(int(SR * 2.7))
add(out, 0.0, boom(0.6, 40, 0.9, 2.6))
n = int(SR * 2.4); t = np.arange(n) / SR
for f, a in ((233.1, 0.5), (246.9, 0.42), (349.2, 0.26)):
    ph = 2 * np.pi * np.cumsum(f * (1 - 0.18 * t / 2.4)) / SR
    add(out, 0.05, a * np.sin(ph) * np.minimum(t / 0.04, 1) * np.exp(-t / 1.0))
out = reverb(out, 1.2, 0.3)
finish(out, 'akc_exile.wav', 0.6)

# 追放なし：弱い鐘
out = np.zeros(int(SR * 1.9))
add(out, 0.0, bell(0.6, 261.6, 1.2, 1.9))
finish(out, 'akc_spared.wav', 0.5, 0.6)

# 約束破り：紙が裂ける＋ズン
out = np.zeros(int(SR * 1.0))
k = 0.0
for i in range(14):
    add(out, k, paper(1.2 * (1 - i / 16), 0.012, 0.05))
    k += 0.018 + rng.uniform(0, 0.012)
add(out, 0.02, thud(0.35, 70, 0.18))
add(out, 0.02, thud(0.4, 220, 0.08))
out = reverb(out, 0.6, 0.2)
finish(out, 'akc_betray.wav', 0.3, 0.8)
