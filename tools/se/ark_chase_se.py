# PANDEMIC ARK 新（追いかけっこ版）の効果音（2026-12-12 自作、素材ライセンスなし、仮）。
# 本人 12-12「ロック・解除・全体アナウンス・感染・感染させられた…全てのアクションに SE。臨場感・壮大感を」。
# iPhone の小さいスピーカーでも聞こえるよう、中域に芯のある音にする（細い「カチッ」は使わない）。
# 実行：cd tools/se && python3 ark_chase_se.py && for f in arkc_*.wav; do n=${f%.wav}; ffmpeg -y -loglevel error -i $f -c:a libvorbis -q:a 5 ../../public/assets/audio/se/$n.ogg; ffmpeg -y -loglevel error -i $f -c:a aac -b:a 128k ../../public/assets/audio/se/$n.m4a; done; rm arkc_*.wav
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(1213)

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

# ロックをかけ始める：歯車がきしみながら回る（約 0.9 秒）
o = buf(0.95)
for i in range(9): add(o, i * 0.09, noise(0.05, 0.012, 0.6 + i * 0.04, 0.3)); add(o, i * 0.09, tone(220 + i * 18, 0.06, 0.02, 0.5, (1.0, 0.6, 0.4)))
add(o, 0.0, sweep(90, 160, 0.9, 0.6, 0.35))
save('arkc_lock_start', o)
# ロックがかかった：重い金属の扉が閉まる「ガシャン」＋低い響き（約 1.4 秒）
o = buf(1.5)
add(o, 0.0, noise(0.35, 0.06, 1.0, 0.2))
add(o, 0.0, boom(1.0, 55, 1.2))
for f in (311, 466, 622): add(o, 0.01, tone(f, 1.2, 0.35, 0.35, (1.0, 0.5, 0.3, 0.2)))
add(o, 0.18, noise(0.2, 0.04, 0.5, 0.5))
save('arkc_lock', o)
# ロックが時間で解けた：ふっと空気が抜ける（約 0.7 秒）
o = buf(0.75)
add(o, 0.0, noise(0.6, 0.18, 0.6, 0.6))
add(o, 0.05, sweep(500, 260, 0.5, 0.2, 0.4))
save('arkc_lock_end', o)
# 解除を始める：機械が反応する上がる 3 音（約 0.5 秒）
o = buf(0.55)
for i, f in enumerate((392, 523.25, 659.25)): add(o, i * 0.09, tone(f, 0.25, 0.08, 0.7, (1.0, 0.25)))
save('arkc_unlock_start', o)
# 解除できた：油圧が抜ける音＋明るい和音（約 1.3 秒）
o = buf(1.35)
add(o, 0.0, noise(0.5, 0.15, 0.6, 0.4))
add(o, 0.0, boom(0.5, 90, 0.5))
for i, f in enumerate((523.25, 659.25, 783.99, 1046.5)): add(o, 0.12 + i * 0.06, tone(f, 1.0, 0.35, 0.5))
save('arkc_unlock', o)
# 全体アナウンス：館内放送の「ポーン、ポーン」（約 1.2 秒）
o = buf(1.25)
add(o, 0.0, bell(659.25, 0.9, 0.8))
add(o, 0.38, bell(523.25, 0.85, 0.8))
save('arkc_announce', o)
# 感染させた（殺人鬼）：鋭い一撃＋不協和のうねり（約 1.0 秒）
o = buf(1.05)
add(o, 0.0, noise(0.08, 0.02, 1.0))
add(o, 0.0, boom(0.5, 60, 0.9))
for f in (233, 247, 349): add(o, 0.03, sweep(f, f * 0.94, 0.95, 0.4, 0.35, (1.0, 0.5, 0.3)))
save('arkc_infect', o)
# 感染させられた（自分）：心臓の音 2 回＋沈む低音（約 2.2 秒）
o = buf(2.3)
for at in (0.0, 0.32, 1.0, 1.3): add(o, at, boom(0.3, 45, 1.0 if at < 0.5 else 0.6))
add(o, 0.1, sweep(220, 70, 2.0, 0.9, 0.45, (1.0, 0.6, 0.4)))
add(o, 0.1, noise(2.0, 0.8, 0.12, 0.85))
save('arkc_infected', o)
# 悲鳴（近くで誰かが感染した）：遠くの叫びのような上下するうなり（約 1.0 秒）
o = buf(1.05)
t = T(0.9); f = 900 + 350 * np.sin(2 * np.pi * 6 * t) * np.exp(-t / 0.5) - 300 * t
ph = 2 * np.pi * np.cumsum(f) / SR
v = (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.3 * np.sin(3 * ph)) * np.minimum(1, t / 0.05) * np.exp(-t / 0.35)
add(o, 0.0, v * 0.8 + noise(0.9, 0.3, 0.25, 0.3))
save('arkc_scream', o)
# 死体の発見：オーケストラの不協和音の一撃（約 1.8 秒）
o = buf(1.9)
add(o, 0.0, boom(1.2, 50, 1.2))
for f in (146.8, 155.6, 207.7, 293.7, 311.1): add(o, 0.0, tone(f, 1.8, 0.6, 0.35, (1.0, 0.7, 0.5, 0.35, 0.2), 0.01))
add(o, 0.0, noise(0.3, 0.08, 0.4, 0.3))
save('arkc_body', o)
# 加護をかけた・受けた：光が立ちのぼる（約 1.0 秒）
o = buf(1.05)
for i, f in enumerate((783.99, 987.77, 1174.66, 1567.98)): add(o, i * 0.07, tone(f, 0.8, 0.3, 0.45, (1.0, 0.2)))
add(o, 0.0, sweep(400, 1600, 0.6, 0.5, 0.2, (1.0,)))
save('arkc_shield', o)
# 加護が感染を防いだ：ガラスが割れる＋高いきらめき（約 1.0 秒）
o = buf(1.05)
add(o, 0.0, noise(0.25, 0.05, 1.0))
for i in range(10): add(o, 0.02 + i * 0.03, tone(2000 + rng.random() * 3000, 0.25, 0.05, 0.3, (1.0,)))
add(o, 0.0, bell(880, 0.9, 0.5))
save('arkc_shield_break', o)
# 隠れる：布と物音（約 0.5 秒）
o = buf(0.55)
add(o, 0.0, noise(0.45, 0.12, 0.8, 0.7))
add(o, 0.25, boom(0.25, 120, 0.4))
save('arkc_hide', o)
# 隠れ場所の前で「ガサッ」（約 0.35 秒）
o = buf(0.38)
add(o, 0.0, noise(0.12, 0.04, 1.0, 0.55))
add(o, 0.1, noise(0.2, 0.05, 0.7, 0.6))
save('arkc_rustle', o)
# 引きずり出す・飛び出す：風切り＋どすん（約 0.6 秒）
o = buf(0.65)
add(o, 0.0, noise(0.35, 0.12, 0.6, 0.3) * np.linspace(0.2, 1, int(SR * 0.35)))
add(o, 0.3, boom(0.35, 70, 1.0))
save('arkc_pull', o)
# 秘密通路：石の扉がずれる（約 1.0 秒）
o = buf(1.05)
add(o, 0.0, noise(0.9, 0.4, 0.9, 0.9))
add(o, 0.0, sweep(70, 50, 0.9, 0.5, 0.5))
save('arkc_passage', o)
# 鐘：大きな鐘（約 3 秒）
o = buf(3.1)
add(o, 0.0, bell(196, 3.0, 1.0))
add(o, 0.0, boom(0.6, 60, 0.4))
save('arkc_bell', o)
# 封鎖：シャッターが降りて閉まる（約 1.6 秒）
o = buf(1.65)
for i in range(14): add(o, i * 0.06, noise(0.05, 0.015, 0.45, 0.4)); add(o, i * 0.06, tone(160, 0.05, 0.02, 0.3, (1.0, 0.7, 0.5)))
add(o, 0.88, boom(0.7, 50, 1.3))
add(o, 0.88, noise(0.3, 0.07, 0.8, 0.3))
save('arkc_seal', o)
# 応援：風が背中を押す（約 0.8 秒）
o = buf(0.85)
add(o, 0.0, noise(0.8, 0.3, 0.6, 0.5) * np.sin(np.linspace(0, np.pi, int(SR * 0.8))))
for i, f in enumerate((659.25, 880, 1318.5)): add(o, 0.1 + i * 0.08, tone(f, 0.5, 0.15, 0.35, (1.0,)))
save('arkc_cheer', o)
# 感染できるようになった（殺人鬼だけ）：低い 2 拍の脈（約 0.6 秒）
o = buf(0.65)
add(o, 0.0, boom(0.25, 55, 1.0)); add(o, 0.2, boom(0.3, 50, 0.8))
add(o, 0.0, tone(110, 0.6, 0.25, 0.3, (1.0, 0.5, 0.3)))
save('arkc_ready', o)
# 黒どうしが互いに分かった：ささやくような低いうねり（約 1.2 秒）
o = buf(1.25)
add(o, 0.0, noise(1.1, 0.5, 0.35, 0.8) * np.linspace(0.2, 1, int(SR * 1.1)))
add(o, 0.2, sweep(146.8, 138.6, 1.0, 0.5, 0.6, (1.0, 0.5, 0.25)))
save('arkc_know', o)
# ラウンド開始：低いホーンのうねり（約 1.8 秒）
o = buf(1.85)
t = T(1.7); env = np.minimum(1, t / 0.3) * np.exp(-np.maximum(0, t - 1.0) / 0.25)
for f in (110, 164.8, 220): add(o, 0.0, (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(4 * np.pi * f * t) + 0.3 * np.sin(6 * np.pi * f * t)) * env * 0.4)
add(o, 0.0, boom(0.8, 45, 0.7))
save('arkc_round', o)
# 残り 30 秒：短い警報 3 回（約 1.0 秒）
o = buf(1.05)
for i in range(3): add(o, i * 0.3, tone(880, 0.22, 0.12, 0.7, (1.0, 0.5, 0.3)) + tone(932.3, 0.22, 0.12, 0.4, (1.0,)))
save('arkc_warn', o)
# 白の勝ち：上がる和音のファンファーレ（約 2 秒）
o = buf(2.1)
for i, f in enumerate((392, 523.25, 659.25, 783.99)): add(o, i * 0.12, tone(f, 1.6, 0.6, 0.5, (1.0, 0.4, 0.2)))
add(o, 0.5, bell(1046.5, 1.4, 0.4))
save('arkc_win_white', o)
# 黒の勝ち：沈む不協和音（約 2.4 秒）
o = buf(2.5)
add(o, 0.0, boom(1.5, 40, 1.2))
for f in (98, 103.8, 146.8, 155.6): add(o, 0.0, sweep(f, f * 0.9, 2.3, 0.9, 0.4, (1.0, 0.6, 0.4, 0.2)))
save('arkc_win_black', o)
