# PANDEMIC ARK の部屋の仕掛け・知らせる・狙う・ゲームの結果発表の効果音（2026-12-23 自作、素材ライセンスなし、仮）。
# 音の作り方（道具の関数）は ark_chase_se.py と同じ。中域に芯のある音にして、iPhone の小さいスピーカーでも聞こえるようにする。
# 実行：cd tools/se && python3 ark_gadget_se.py && for f in arkg_*.wav; do n=${f%.wav}; ffmpeg -y -loglevel error -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/$n.ogg; ffmpeg -y -loglevel error -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/$n.m4a; done; rm arkg_*.wav
import wave
import numpy as np

SR = 44100
rng = np.random.default_rng(1223)

def T(dur): return np.arange(int(SR * dur)) / SR
def tone(f, dur, dec, amp=1.0, harm=(1.0, 0.35, 0.12), att=0.004):
    t = T(dur)
    x = sum(a * np.sin(2 * np.pi * f * (i + 1) * t) for i, a in enumerate(harm))
    return amp * x * np.minimum(1, t / att) * np.exp(-t / dec)
def sweep(f0, f1, dur, dec, amp=1.0, harm=(1.0, 0.3)):
    t = T(dur); f = f0 * (f1 / f0) ** (t / dur); ph = 2 * np.pi * np.cumsum(f) / SR
    x = sum(a * np.sin(ph * (i + 1)) for i, a in enumerate(harm))
    return amp * x * np.minimum(1, t / 0.005) * np.exp(-t / dec)
def noise(dur, dec, amp=1.0, lp=0.0, att=0.002):
    x = rng.standard_normal(int(SR * dur))
    if lp:  # 1 極の低域通過（lp 0〜1、大きいほどこもる）
        y = np.zeros_like(x); a = lp
        for i in range(1, len(x)): y[i] = a * y[i - 1] + (1 - a) * x[i]
        x = y / (np.max(np.abs(y)) + 1e-9)
    t = T(dur)
    return amp * x * np.minimum(1, t / att) * np.exp(-t / dec)
def boom(dur=0.6, f0=70, amp=1.0):
    t = T(dur)
    return amp * np.sin(2 * np.pi * (f0 + 90 * np.exp(-t / 0.04)) * t) * np.exp(-t / (dur / 4))
def bell(f, dur, amp=1.0):
    t = T(dur); x = np.zeros_like(t)
    for r, a, d in [(0.5, 0.5, 1.0), (1, 1, 0.8), (1.19, 0.45, 0.5), (1.5, 0.35, 0.45), (2.0, 0.4, 0.35), (2.74, 0.2, 0.2), (3.76, 0.12, 0.12)]:
        x += a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (dur * d / 2.2))
    return amp * x * np.minimum(1, t / 0.002)
def add(out, at, x):
    s = int(at * SR); e = min(len(out), s + len(x)); out[s:e] += x[:e - s]
def save(name, x, peak=0.88):
    x = x / (np.max(np.abs(x)) + 1e-9) * peak
    fade = int(SR * 0.015); x[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(f'{name}.wav', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())
def buf(d): return np.zeros(int(SR * d))

# 仕掛けを動かし始める：歯車と蒸気（白も黒も同じ音）
o = buf(0.8)
for i in range(6): add(o, i * 0.1, tone(260 + i * 24, 0.07, 0.022, 0.5, (1.0, 0.6, 0.35))); add(o, i * 0.1, noise(0.04, 0.01, 0.5, 0.35))
add(o, 0.1, noise(0.6, 0.25, 0.25, 0.75))
save('arkg_start', o)
# レーダー：「ポーン……ポーン」と返ってくる探知音
o = buf(1.8)
for i, a in ((0, 1.0), (0.55, 0.6), (1.1, 0.35)): add(o, i, tone(1046, 0.7, 0.22, a, (1.0, 0.25, 0.05), 0.006)); add(o, i + 0.02, sweep(1046, 980, 0.6, 0.2, a * 0.4))
save('arkg_radar', o)
# 試作抗体：泡が立ち、澄んだ和音で効く
o = buf(1.5)
for i in range(10): add(o, 0.05 + i * 0.055, sweep(420 + 40 * (i % 4), 900 + 60 * (i % 5), 0.07, 0.03, 0.45))
for i, f in enumerate((659, 880, 1319)): add(o, 0.65 + i * 0.05, tone(f, 0.8, 0.3, 0.5))
save('arkg_immune', o)
# 特効薬（黒）：低い鼓動のあと、鋭く立ち上がる
o = buf(1.3)
add(o, 0.0, boom(0.4, 62, 1.0)); add(o, 0.3, boom(0.4, 62, 1.1)); add(o, 0.55, sweep(180, 740, 0.6, 0.35, 0.7, (1.0, 0.5, 0.3)))
save('arkg_drug', o)
# 水晶：ガラスの縁をなでるような揺れる響き
o = buf(1.9); t = T(1.8)
for f, a in ((880, 0.6), (1174.7, 0.45), (1760, 0.25)): add(o, 0, a * np.sin(2 * np.pi * f * t + 1.5 * np.sin(2 * np.pi * 5 * t)) * np.minimum(1, t / 0.35) * np.exp(-t / 0.8))
add(o, 0.75, bell(1318, 1.0, 0.5))
save('arkg_crystal', o)
# 消毒：蒸気が吹き出し、確認の二音
o = buf(1.5)
add(o, 0.0, noise(1.2, 0.4, 0.8, 0.55, 0.05)); add(o, 0.75, tone(784, 0.35, 0.12, 0.7)); add(o, 0.92, tone(1046, 0.5, 0.2, 0.8))
save('arkg_clean', o)
# 霧：広がる水の粒
o = buf(1.7)
add(o, 0.0, noise(1.6, 0.6, 0.8, 0.8, 0.2)); add(o, 0.1, noise(1.2, 0.35, 0.35, 0.2, 0.1))
save('arkg_mist', o)
# 放送「ここに集まって」：館内放送の上がる 4 音
o = buf(1.9)
for i, f in enumerate((523, 659, 784, 1046)): add(o, i * 0.2, bell(f, 1.0, 0.7))
save('arkg_gather', o)
# 停電：大きな遮断器が落ち、唸りが下がって消える
o = buf(1.9)
add(o, 0.0, noise(0.2, 0.03, 1.0, 0.25)); add(o, 0.0, boom(0.9, 58, 1.2)); add(o, 0.08, sweep(240, 40, 1.6, 0.6, 0.9, (1.0, 0.6, 0.4, 0.2)))
save('arkg_blackout', o)
# 明かりが戻る
o = buf(1.0)
add(o, 0.0, noise(0.08, 0.015, 0.7, 0.3)); add(o, 0.05, sweep(110, 330, 0.8, 0.4, 0.8, (1.0, 0.5, 0.3)))
save('arkg_power', o)
# 電磁波：放電のうなりと、広がる一打
o = buf(2.0); t = T(1.9)
add(o, 0, 0.5 * np.sign(np.sin(2 * np.pi * 110 * t)) * (0.6 + 0.4 * np.sin(2 * np.pi * 27 * t)) * np.minimum(1, t / 0.02) * np.exp(-t / 0.35))
for i in range(12): add(o, 0.03 + i * 0.045, noise(0.03, 0.008, 0.7 - i * 0.04, 0.1))
add(o, 0.25, sweep(1400, 320, 1.4, 0.5, 0.7)); add(o, 0.25, boom(0.9, 66, 1.0))
save('arkg_emp', o)
# 知らせる：声をひそめる短い二音／信じた「！」／疑う「？」
o = buf(0.42); add(o, 0.0, tone(587, 0.16, 0.05, 0.8)); add(o, 0.12, tone(784, 0.26, 0.09, 0.9)); save('arkg_tell', o)
o = buf(0.32); add(o, 0.0, tone(988, 0.28, 0.08, 1.0, (1.0, 0.5, 0.2))); save('arkg_yes', o)
o = buf(0.4); add(o, 0.0, sweep(440, 620, 0.34, 0.16, 0.9)); save('arkg_no', o)
# 推理の印：駒を置く「コト」
o = buf(0.25); add(o, 0.0, tone(420, 0.2, 0.04, 1.0, (1.0, 0.6, 0.3))); add(o, 0.0, noise(0.04, 0.01, 0.6, 0.4)); save('arkg_mark', o)
# 狙う（黒の仲間だけ）：低い二音の合図
o = buf(0.8); add(o, 0.0, tone(196, 0.35, 0.14, 0.9, (1.0, 0.7, 0.4))); add(o, 0.2, tone(233, 0.55, 0.22, 1.0, (1.0, 0.7, 0.4))); save('arkg_aim', o)
# 役職の開示：溜めの太鼓／めくる一打／黒と分かった一打
o = buf(1.3)
for i in range(14): add(o, i * 0.085, boom(0.12, 80 + i * 3, 0.35 + i * 0.05))
save('arkg_roll', o)
o = buf(0.7); add(o, 0.0, noise(0.12, 0.03, 0.7, 0.3)); add(o, 0.02, tone(523, 0.6, 0.18, 0.8)); save('arkg_flip', o)
o = buf(1.5); add(o, 0.0, boom(1.0, 52, 1.3)); add(o, 0.0, noise(0.25, 0.05, 0.8, 0.3))
for f in (155, 185, 233): add(o, 0.03, tone(f, 1.3, 0.45, 0.5, (1.0, 0.6, 0.4, 0.2)))
save('arkg_black', o)
