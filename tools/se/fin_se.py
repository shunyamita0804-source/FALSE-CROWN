# 決勝の3競技（docs/fin.md）の効果音（2026-12-23 自作、素材ライセンスなし、仮）
# fin_drop 重い物が落ちる／fin_drop2 駒を石の盤に置く／fin_lift 駒を持ち上げる／fin_bolt かんぬきが抜ける／fin_dial 番号の輪を回す／fin_gear 歯車／
# fin_vault 金庫の扉が開く／fin_cloth 布が飛ぶ／fin_roar 獣のうなり／fin_clash 激突／fin_fall 駒が倒れる／fin_crown 王冠が落ちて転がる／fin_mirror 鏡／
# fin_chain 鎖を巻く／fin_go 問題の始まり／fin_buzz・fin_buzz2 先に答えた（自分・相手）
# 実行：cd tools/se && python3 fin_se.py（ogg と m4a まで作る。ffmpeg が要る）
import numpy as np, subprocess, wave, os
SR = 44100
rng = np.random.default_rng(1223)
OUT = '../../public/assets/audio/se/'
T = lambda d: np.arange(int(SR * d)) / SR
def add(o, at, x):
    s = int(at * SR); e = min(len(o), s + len(x)); o[s:e] += x[:e - s]
def noise(n, k=1):
    x = rng.normal(0, 1, n); return np.convolve(x, np.ones(k) / k, 'same') * (k ** .5) if k > 1 else x
def hp(x, k=20): return x - np.convolve(x, np.ones(k) / k, 'same')
def boom(a, f=48, dec=.45, d=1.6):
    t = T(d); x = np.sin(2 * np.pi * (f * t + 1.6 * (1 - np.exp(-t / .045)))) * np.exp(-t / dec) + .5 * np.sin(2 * np.pi * f * 1.52 * t) * np.exp(-t / dec * 2) + .35 * noise(len(t), 40) * np.exp(-t / .07)
    return np.tanh(x * 2) * a
def metal(a, fs, dec=.25, d=1.0, click=.5):
    t = T(d); x = sum(np.sin(2 * np.pi * f * t + rng.uniform(0, 6)) * np.exp(-t / (dec * (fs[0] / f) ** .5)) / (i + 1) ** .6 for i, f in enumerate(fs))
    return (x / 2 + click * hp(noise(len(t)), 6) * np.exp(-t / .006)) * np.minimum(t / .0006, 1) * a
def sweep(a, f0, f1, d, k=1.0):
    t = T(d); f = f0 * (f1 / f0) ** (t / d); return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * np.minimum(t / d, 1)) ** k * a
def rush(a, d, k0=3, k1=30, peak=.4):
    t = T(d); u = t / d; e = np.where(u < peak, (u / peak) ** 2, ((1 - u) / (1 - peak)) ** 1.6); n = len(t)
    return (noise(n, k0) * (1 - u) + noise(n, k1) * u * 1.2) * e * a
def room(x, wet=.18, d=.7):
    n = int(SR * d); ir = rng.normal(0, 1, n) * np.exp(-np.arange(n) / SR / (d / 4)); ir = np.convolve(ir, np.ones(6) / 6, 'same'); ir[:int(.012 * SR)] = 0
    m = len(x) + n; y = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m); y *= wet * np.abs(x).max() / (np.abs(y).max() + 1e-9); y[:len(x)] += x; return y
def save(name, x, peak=.86):
    x = x / np.abs(x).max() * peak; n = int(.02 * SR); x[-n:] *= np.linspace(1, 0, n)
    cut = np.nonzero(np.abs(x) > .0015)[0]; x = x[:cut[-1] + 1]
    w = wave.open(name + '.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes()); w.close()
    for ext, c in (('ogg', ['libvorbis', '-q:a', '5']), ('m4a', ['aac', '-b:a', '128k'])):
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', name + '.wav', '-c:a', *c, OUT + name + '.' + ext], check=True)
    os.remove(name + '.wav'); print(name, round(len(x) / SR, 2))
Z = lambda d: np.zeros(int(SR * d))

x = Z(1.6); add(x, 0, boom(1, 44, .42)); add(x, 0, metal(.16, [310, 520, 910], .12)); save('fin_drop', room(x, .25))
x = Z(.5); t = T(.3); add(x, 0, (np.sin(2 * np.pi * 150 * t) * np.exp(-t / .035) + .5 * np.sin(2 * np.pi * 620 * t) * np.exp(-t / .018) + .4 * noise(len(t), 5) * np.exp(-t / .008))); save('fin_drop2', room(x, .12, .35), .6)
x = Z(.3); add(x, 0, rush(.5, .16, 4, 12, .6)); add(x, .02, sweep(.25, 240, 420, .14)); save('fin_lift', x, .4)
x = Z(1.3); add(x, 0, rush(.35, .16, 2, 9, .8)); add(x, .13, boom(.9, 62, .16, .8)); add(x, .13, metal(.6, [410, 688, 1130, 1790, 2570], .22)); add(x, .2, metal(.2, [520, 890, 1480], .1)); save('fin_bolt', room(x, .22))
x = Z(.8)
for i in range(11): add(x, .02 + i * .052 + (i / 11) ** 2 * .06, metal(.35 + .02 * i, [1500 + 40 * (i % 3), 2650, 4100], .02, .1, .9))
save('fin_dial', room(x, .1, .3), .6)
x = Z(1.0)
for i in range(7): add(x, i * .055, metal(.5, [640 + 30 * (i % 2), 1010, 1720], .045, .2, .6))
add(x, .38, boom(.5, 80, .09, .4)); add(x, .38, metal(.5, [420, 760, 1290], .16, .5)); save('fin_gear', room(x, .15, .4), .72)
x = Z(3.0); add(x, 0, boom(.9, 40, .5)); add(x, 0, metal(.5, [230, 388, 640, 980], .4, 1.4)); t = T(1.7); g = noise(len(t), 70) * (.6 + .4 * np.sin(2 * np.pi * 11 * t)) * np.sin(np.pi * t / 1.7) ** .7; add(x, .15, g * .8)
add(x, .2, sweep(.12, 90, 210, 1.5, .8))
for i, f in enumerate([523, 659, 784, 1047, 1319]): add(x, .75 + i * .06, metal(.16, [f, f * 2.0, f * 3.01], .8, 1.6, 0))
add(x, 1.7, boom(.9, 38, .4, 1.2)); save('fin_vault', room(x, .3, 1.1))
x = Z(.7); add(x, 0, rush(.9, .42, 2, 40, .28)); add(x, .1, rush(.5, .2, 3, 10, .5)); add(x, .26, rush(.35, .22, 5, 30, .3)); save('fin_cloth', x, .62)
t = T(1.1); f = 74 * (1 + .12 * np.sin(2 * np.pi * 5.1 * t)) * np.exp(-t * .35); ph = 2 * np.pi * np.cumsum(f) / SR; v = sum(np.sin(k * ph + .7 * k) / k ** .8 for k in range(1, 16)); v *= (.55 + .45 * np.sign(np.sin(2 * np.pi * 27 * t + 2 * np.sin(2 * np.pi * 3 * t)))); v = np.convolve(v, np.ones(9) / 9, 'same') + .9 * noise(len(t), 14) * (.5 + .5 * np.sin(2 * np.pi * 27 * t))
save('fin_roar', room(np.tanh(v * .8) * np.minimum(t / .06, 1) * np.exp(-np.maximum(t - .45, 0) / .2), .25), .8)
x = Z(2.0); add(x, 0, boom(1.2, 46, .4)); add(x, 0, metal(.8, [290, 471, 802, 1310, 2110, 3370], .35, 1.4, 1)); add(x, .005, hp(noise(int(.4 * SR), 3), 10) * np.exp(-T(.4) / .06) * .8); add(x, .07, metal(.4, [510, 930, 1600], .2)); save('fin_clash', room(x, .3, 1.0), .95)
x = Z(1.4); add(x, .0, rush(.3, .25, 8, 40, .7)); add(x, .24, boom(.8, 58, .2, .8))
for i in range(9): add(x, .26 + float(rng.uniform(0, .4)), noise(int(.03 * SR), 4) * np.exp(-T(.03) / .008) * float(rng.uniform(.1, .4)))
save('fin_fall', room(x, .2), .8)
x = Z(2.8); C = [880, 1420, 2310, 3190, 4470]; add(x, 0, boom(.7, 52, .3)); at = 0; gap = .3; a = .9
for i in range(10): add(x, at, metal(a, [c * (1 + .012 * (i % 3)) for c in C], .42 * a + .06, 1.3, .7)); at += gap; gap *= .72; a *= .74
for i, f0 in enumerate([392, 494, 587, 784]): add(x, .05 + i * .02, metal(.13, [f0, f0 * 2, f0 * 3], 1.2, 2.2, 0))
save('fin_crown', room(x, .3, 1.2), .9)
x = Z(1.8)
for i in range(16): f = 1300 * 1.0595 ** (i * 1.6 % 24); add(x, i * .045, metal(.25, [f, f * 2.01, f * 3.02], .3, .9, .05))
add(x, 0, sweep(.25, 420, 1500, .8, .8)); save('fin_mirror', room(x, .35, 1.0), .6)
x = Z(1.1)
for i in range(13): add(x, .02 + i * .058, metal(.5 * float(rng.uniform(.6, 1)), [float(rng.uniform(900, 1500)), 2300, 3900], .05, .18, .7))
add(x, 0, noise(int(.85 * SR), 60) * np.sin(np.pi * T(.85) / .85) * .5); add(x, .8, boom(.7, 66, .12, .3)); save('fin_chain', room(x, .15, .4), .78)
x = Z(.7); add(x, 0, metal(.6, [1175, 2350, 3530], .22, .6, .2)); add(x, .09, metal(.8, [1760, 3520, 5290], .3, .6, .2)); add(x, .09, boom(.5, 80, .1, .3)); save('fin_go', x, .62)
def buzz(fs):
    x = Z(.8)
    for i, f in enumerate(fs): t = T(.42); add(x, i * .11, (np.sign(np.sin(2 * np.pi * f * t)) * .3 + np.sin(2 * np.pi * f * 2 * t) * .4) * np.minimum(t / .004, 1) * np.exp(-t / .16))
    return room(np.convolve(x, np.ones(7) / 7, 'same'), .15, .4)
save('fin_buzz', buzz([660, 990]), .62); save('fin_buzz2', buzz([440, 330]), .62)
