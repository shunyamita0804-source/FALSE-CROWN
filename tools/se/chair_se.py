# 椅子から立つ音・椅子に座る音（2027-01-01 自作、素材ライセンスなし、仮）
# 2027-01-01 本人「席を立つ SE がドアを開ける SE になってる」。前は扉のきしみ（creak1）を使い回していた。
# - chair_up1・2：衣擦れ → 椅子の脚が石の床をこする短い音 → 足を床に置く音（きしみのような音程のある鳴りは入れない）
# - chair_sit1・2：衣擦れ → 革の座面に腰が沈む低い音 → 座面の空気が抜ける音
# 実行：mkdir -p /tmp/chairse && cd /tmp/chairse && python3 <repo>/tools/se/chair_se.py && for f in chair_*.wav; do ffmpeg -y -i $f -c:a libvorbis -q:a 5 <repo>/public/assets/audio/se/${f%.wav}.ogg; ffmpeg -y -i $f -c:a aac -b:a 128k <repo>/public/assets/audio/se/${f%.wav}.m4a; done
import numpy as np, wave
SR = 44100
rng = np.random.default_rng(101)

def band(n, lo, hi, tilt=0.0):
    """lo〜hi Hz のざらついた音（境目はなだらかに落とす）"""
    X = np.fft.rfft(rng.normal(0, 1, n)); f = np.fft.rfftfreq(n, 1 / SR) + 1e-6
    X *= 1 / (1 + (lo / f) ** 4) / (1 + (f / hi) ** 4) * (f / lo) ** tilt
    x = np.fft.irfft(X, n); return x / np.sqrt(np.mean(x ** 2))

def env(n, a, d, p=1.0):
    t = np.arange(n) / SR; return np.minimum(t / a, 1) * np.exp(-np.maximum(t - a, 0) / d) ** p

def slow(n, hz):
    """ゆっくりした強弱（布や床の当たりのむら）"""
    k = max(4, int(n / SR * hz)); return np.interp(np.linspace(0, k, n), np.arange(k + 1), rng.uniform(0.25, 1, k + 1))

def add(out, at, x):
    s = int(at * SR); e = min(len(out), s + len(x)); out[s:e] += x[:e - s]

def cloth(dur, amp):
    n = int(dur * SR); t = np.linspace(0, 1, n); return band(n, 900, 5200, -0.35) * np.sin(np.pi * t) ** 0.8 * slow(n, 26) * amp

def scrape(dur, amp):
    """椅子の脚が床をこする：引っかかっては滑る細かい粒（間隔はばらばら）を、木の脚の響く帯で鳴らす"""
    n = int(dur * SR); g = np.zeros(n); at = 0.0
    while at < dur:
        i = int(at * SR); m = min(n - i, int(0.012 * SR))
        if m > 0: g[i:i + m] += np.exp(-np.arange(m) / (0.004 * SR)) * rng.uniform(0.4, 1)
        at += rng.uniform(0.006, 0.016)
    t = np.linspace(0, 1, n); return (band(n, 180, 900) * 0.8 + band(n, 700, 2200) * 0.3) * np.clip(g, 0, 1.4) * np.sin(np.pi * t) ** 0.6 * amp

def thud(f, dec, amp, rough=0.5):
    # iPhone のスピーカーは 150Hz より下がほとんど出ないので、芯を 140〜180Hz に置く
    n = int(0.3 * SR); t = np.arange(n) / SR
    return (np.sin(2 * np.pi * (f * t + 0.9 * (1 - np.exp(-t / 0.02)))) * np.exp(-t / dec) + rough * band(n, 120, 600) * np.exp(-t / 0.025)) * np.minimum(t / 0.003, 1) * amp

def save(name, x, peak):
    k = int(0.02 * SR); x[-k:] *= np.linspace(1, 0, k); x = x / np.max(np.abs(x)) * peak
    with wave.open(name + '.wav', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes())

for i, (d, f) in enumerate(((0.24, 178), (0.19, 164)), 1):
    o = np.zeros(int(0.78 * SR)); add(o, 0.0, cloth(0.34, 0.16)); add(o, 0.13, scrape(d, 0.5)); add(o, 0.13 + d + 0.03, thud(f, 0.045, 0.34, 0.9)); add(o, 0.13 + d + 0.16, thud(f * 1.1, 0.035, 0.18, 0.9)); save(f'chair_up{i}', o, 0.7)
for i, (f, at) in enumerate(((138, 0.14), (150, 0.12)), 1):
    o = np.zeros(int(0.66 * SR)); add(o, 0.0, cloth(0.24, 0.14)); add(o, at, thud(f, 0.07, 0.5, 0.8)); n = int(0.4 * SR); add(o, at + 0.02, band(n, 260, 1500, -0.3) * env(n, 0.03, 0.10) * slow(n, 14) * 0.13); add(o, at + 0.1, cloth(0.2, 0.05)); save(f'chair_sit{i}', o, 0.7)
