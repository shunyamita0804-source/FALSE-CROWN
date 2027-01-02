#!/usr/bin/env python3
"""声の響き（文の終わりの尾）と高さを測る。新しい声を選ぶ・録り始める前に、今の声と比べる。

使い方： python3 scripts/voice/reverb.py <mp3 かフォルダ> [もう1つ …]
- 尾：音が止む所の手前で、文の大きさ −12dB から −40dB まで落ちるのにかかった秒（中央値）。大きいほど響いている。
- 高さ：声の基本周波数の中央値（Hz）。
"""
import subprocess, sys
from pathlib import Path
import numpy as np
SR, H = 16000, 80


def load(p):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout, np.float32)


def tails(x):
    k = len(x) // H
    db = 20 * np.log10(np.sqrt(np.mean(x[:k * H].reshape(k, H) ** 2, 1)) + 1e-9)
    db = np.convolve(db, np.ones(3) / 3, 'same')
    pk, out, i = np.percentile(db, 95), [], 0
    hi, lo = pk - 12, pk - 40
    while i < k:
        if db[i] < lo:
            j = i
            while j < k and db[j] < lo: j += 1
            if (j - i >= 40 or j == k) and i > 0:      # 0.2 秒以上の静けさの手前だけを見る
                a = i
                while a > 0 and db[a] < hi: a -= 1
                out.append((i - a) * H / SR)
            i = j
        else: i += 1
    return out


def pitch(x):
    f = []
    for s in range(0, len(x) - 1024, 800):
        w = x[s:s + 1024]
        if np.sqrt(np.mean(w ** 2)) < 0.03: continue
        w = w - w.mean(); r = np.correlate(w, w, 'full')[1023:]
        a, b = SR // 350, SR // 65; m = a + int(np.argmax(r[a:b]))
        if r[m] > 0.5 * r[0]: f.append(SR / m)
    return float(np.median(f)) if f else 0


if __name__ == '__main__':
    for p in sys.argv[1:]:
        fs = sorted(Path(p).rglob('*.mp3'))[:60] if Path(p).is_dir() else [p]
        xs = [load(f) for f in fs]; t = sum((tails(x) for x in xs), [])
        print(f'{p}  尾 {np.median(t):.3f} 秒（上の1割 {np.percentile(t, 90):.3f}、{len(t)} か所）  高さ {np.median([v for v in map(pitch, xs) if v] or [0]):.0f} Hz')
