# トラップ・ボックス（DAY7）の効果音（2026-12-17 自作、素材ライセンスなし、仮。tools/se/fh_duel_se.py の部品を写した）
# 12-17 本人「カードの選択・配る・宝石/空箱/ボムでめくった時など、必要な SE をすべて」
# - tbx_ask：「これは何？」の問いかけ（上がる2音）
# - tbx_speak：吹き出しが出る小さな「ポッ」
# - tbx_claims：全員の申告の大画面「ドン」
# - tbx_open：赤い「開ける」で鍵を回す「カチャッ」
# - tbx_flip：箱の札をめくる「パシッ」
# - tbx_gem / tbx_empty：宝石（きらめき）・空箱（「コトッ」と抜ける音）
# - tbx_fuse / tbx_bomb：爆弾の短い溜め（導火線）と爆発
# - tbx_key：鍵が次の人へ渡る「チャリッ」
# - tbx_role_e / tbx_role_s：自分の役が探索者・妨害者と分かった時
# - tbx_declare：陣営を名乗り出る時の「ジャン！」
# - tbx_busted：開けた札で嘘がばれた時の「ブブッ」
# 札を選ぶ（cardSlide）・配る（shuffle と card）・試合の勝ち負け（fhxWin / fhxLose）は今ある音を使う
# 実行：cd tools/se && python3 tb_se.py && for f in tbx_*.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/${f%.wav}.m4a; done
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




# 問いかけ：木の「ポン↑ポン↑」（約 0.35 秒）
out = np.zeros(int(SR * 0.45))
add(out, 0.0, wood(0.7, 880, 0.03))
add(out, 0.11, wood(0.8, 1320, 0.035))
add(out, 0.11, chime(0.25, 1760, 0.12, 0.3))
finish(out, 'tbx_ask.wav', 0.08, 0.62)

# 吹き出し：小さな「ポッ」
out = np.zeros(int(SR * 0.16))
t = tt(0.12)
add(out, 0.0, np.sin(2 * np.pi * (420 * t + 900 * t * t)) * np.exp(-t / 0.025))
add(out, 0.0, hp(noise(len(t), 2), 6) * np.exp(-t / 0.004) * 0.2)
finish(out, 'tbx_speak.wav', 0.04, 0.42)

# 全員の申告の大画面：「ドン」＋和音の刺し＋きらめき（約 1.1 秒）
out = np.zeros(int(SR * 1.3))
add(out, 0.0, boom(0.9, 55, 0.3, 0.9))
add(out, 0.0, saw_stab(0.4, [174.6, 261.6, 349.2], 0.7, 0.28, 5))
add(out, 0.04, glass(0.5, 0.9))
out = reverb(out, 0.8, 0.22)
finish(out, 'tbx_claims.wav', 0.3, 0.8)

# 開ける：鍵を差して回す「カチャッ」（約 0.3 秒）
out = np.zeros(int(SR * 0.4))
add(out, 0.0, wood(0.5, 2600, 0.008))
add(out, 0.0, hp(noise(int(SR * 0.05), 1), 3) * np.exp(-tt(0.05) / 0.01) * 0.6)
add(out, 0.12, wood(0.9, 1900, 0.012))
add(out, 0.12, chime(0.35, 3100, 0.05, 0.2))
add(out, 0.15, wood(0.6, 1500, 0.01))
finish(out, 'tbx_open.wav', 0.06, 0.7)

# めくる：紙の「パシッ」
out = np.zeros(int(SR * 0.28))
t = tt(0.1)
add(out, 0.0, hp(noise(len(t), 2), 5) * np.exp(-t / 0.016))
add(out, 0.003, wood(0.45, 1250, 0.012))
add(out, 0.018, hp(noise(int(SR * 0.08), 4), 12) * np.exp(-tt(0.08) / 0.03) * 0.35)
finish(out, 'tbx_flip.wav', 0.05, 0.72)

# 宝石：上がるきらめき（約 1.2 秒）
out = np.zeros(int(SR * 1.4))
for i, f in enumerate((1568.0, 1975.5, 2349.3, 3136.0)):
    add(out, i * 0.06, chime(0.55, f, 0.35, 1.0))
add(out, 0.05, glass(0.7, 1.0))
out = reverb(out, 0.7, 0.25)
finish(out, 'tbx_gem.wav', 0.35, 0.7)

# 空箱：木の「コトッ」と、抜けて下がる「ぽわん」（約 0.6 秒）
out = np.zeros(int(SR * 0.7))
add(out, 0.0, wood(0.8, 520, 0.05))
t = tt(0.45)
add(out, 0.05, np.sin(2 * np.pi * (330 * t - 160 * t * t)) * np.exp(-t / 0.15) * 0.35)
finish(out, 'tbx_empty.wav', 0.15, 0.6)

# 爆弾の溜め：導火線が燃える「シュルル」（約 0.5 秒、だんだん強く）
out = np.zeros(int(SR * 0.55))
t = tt(0.5); n = len(t)
crackle = np.zeros(n)
for k in rng.integers(0, n, 70): crackle[k] = rng.uniform(-1, 1)
add(out, 0.0, (hp(noise(n, 2), 4) * 0.5 + np.convolve(crackle, np.ones(30) / 6, 'same')) * (0.2 + 0.8 * t / 0.5))
finish(out, 'tbx_fuse.wav', 0.02, 0.55)

# 爆発：低い「ドカン」＋破片のざわめき（約 1.8 秒）
out = np.zeros(int(SR * 2.0))
add(out, 0.0, boom(1.0, 42, 0.7, 1.9))
t = tt(1.4); n = len(t)
add(out, 0.0, noise(n, 3) * np.exp(-t / 0.25) * 0.9)
add(out, 0.15, hp(noise(int(SR * 0.9), 2), 6) * np.exp(-tt(0.9) / 0.3) * 0.25)
out = reverb(out, 1.1, 0.3)
finish(out, 'tbx_bomb.wav', 0.5, 0.9)

# 鍵が渡る：金属の「チャリッ」
out = np.zeros(int(SR * 0.5))
for i in range(5):
    add(out, rng.uniform(0, 0.12), chime(rng.uniform(0.25, 0.45), rng.uniform(2800, 4600), 0.06, 0.3))
add(out, 0.0, hp(noise(int(SR * 0.04), 1), 3) * np.exp(-tt(0.04) / 0.008) * 0.3)
finish(out, 'tbx_key.wav', 0.1, 0.55)

# 役：探索者（明るい2音）・妨害者（暗い和音と低い響き）
out = np.zeros(int(SR * 1.3))
add(out, 0.0, chime(0.7, 1046.5, 0.5, 1.1)); add(out, 0.12, chime(0.8, 1568.0, 0.6, 1.1))
out = reverb(out, 0.8, 0.25)
finish(out, 'tbx_role_e.wav', 0.35, 0.66)
out = np.zeros(int(SR * 1.5))
add(out, 0.0, saw_stab(0.7, [110.0, 130.8, 164.8], 1.2, 0.5, 5))
add(out, 0.0, boom(0.5, 40, 0.4, 1.2))
add(out, 0.05, chime(0.2, 1244.5, 0.5, 1.0))
out = reverb(out, 1.0, 0.3)
finish(out, 'tbx_role_s.wav', 0.4, 0.7)

# 名乗り出る：「ジャン！」（約 1.1 秒）
out = np.zeros(int(SR * 1.3))
add(out, 0.0, snare(0.6, 0.08))
add(out, 0.0, saw_stab(0.8, [146.8, 220.0, 293.7, 349.2], 1.0, 0.4, 7))
add(out, 0.0, boom(0.6, 50, 0.3, 0.8))
out = reverb(out, 0.9, 0.25)
finish(out, 'tbx_declare.wav', 0.3, 0.8)

# 嘘がばれた：低い「ブブッ」
out = np.zeros(int(SR * 0.5))
add(out, 0.0, beep(0.6, 155, 0.11)); add(out, 0.16, beep(0.7, 130, 0.16))
finish(out, 'tbx_busted.wav', 0.06, 0.55)

# ここから 2026-12-23（鍵の受け渡しの演出）
# 鍵が卓の真ん中で止まる：持ち上げる「シャッ」と、短く張りつめる高い響き（約 0.9 秒）
out = np.zeros(int(SR * 1.0))
t = tt(0.16); add(out, 0.0, hp(noise(len(t), 2), 5) * np.sin(np.pi * t / 0.16) * 0.35)
for i in range(3): add(out, 0.05 + i * 0.03, chime(0.22, rng.uniform(2600, 3800), 0.08, 0.3))
t = tt(0.8); add(out, 0.12, (np.sin(2 * np.pi * 311.1 * t) + 0.6 * np.sin(2 * np.pi * 329.6 * t)) * np.sin(np.pi * t / 0.8) ** 2 * 0.22)
out = reverb(out, 0.8, 0.25)
finish(out, 'tbx_hold.wav', 0.2, 0.5)

# 大事な受け渡し：低い鼓動2回と、せり上がる響き（約 1.9 秒）
out = np.zeros(int(SR * 2.1))
t = tt(0.16); add(out, 0.0, hp(noise(len(t), 2), 5) * np.sin(np.pi * t / 0.16) * 0.3)
for at in (0.25, 0.43, 1.05, 1.23): add(out, at, boom(0.75 if at in (0.25, 1.05) else 0.5, 46, 0.12, 0.5))
t = tt(1.7); f = 146.8 * 2 ** (t / 1.7 * 0.5)
add(out, 0.1, (np.sin(2 * np.pi * np.cumsum(f) / SR) + 0.5 * np.sin(2 * np.pi * np.cumsum(f * 1.06) / SR)) * (t / 1.7) ** 1.6 * 0.4)
finish(out, 'tbx_hold_long.wav', 0.12, 0.62)

# 受け取った顔が出る：低い弦の「ドゥン」と短い鈴（どの顔でも同じ音。音で顔や役が分からないように）
out = np.zeros(int(SR * 0.9))
add(out, 0.0, saw_stab(0.55, [98.0, 146.8], 0.7, 0.22, 5))
add(out, 0.0, boom(0.45, 52, 0.2, 0.6))
add(out, 0.02, chime(0.25, 1975.5, 0.25, 0.6))
out = reverb(out, 0.6, 0.2)
finish(out, 'tbx_face.wav', 0.2, 0.62)
