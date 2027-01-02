#!/usr/bin/env python3
"""切った所が本当に無音か、元の長い音声で見る（2027-01-02）。隣の台詞との間に 0.1 秒の無音が無い所と、切った所の前後 0.02 秒が鳴っている所を全部出す。

  python3 scripts/voice/cut_edge.py <元の音声のフォルダ> <paste_cut.py の出力フォルダ>…
"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
src = Path(sys.argv[1]); man = {}
for d in sys.argv[2:]:
    for k, m in json.loads((Path(d) / 'manifest.json').read_text(encoding='utf-8')).items(): man[m['src'], k] = m


def level(p):
    x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)
    n = len(x) // 160; return 20 * np.log10(np.sqrt(np.mean(x[:n * 160].reshape(n, 160) ** 2, 1)) + 1e-9)


files = sorted({s for s, _ in man})
with ThreadPoolExecutor(4) as e: L = dict(zip(files, e.map(lambda f: level(src / f), files)))
n = bad = 0; short = []
for f in files:
    db = L[f]; ms = sorted((m for (s, _), m in man.items() if s == f), key=lambda m: m['cut'][0])
    for a, b in zip(ms, ms[1:]):
        n += 1; i, j = int(a['cut'][1] * 100), int(b['cut'][0] * 100)
        q = db[max(0, i - 12):j + 12] < -50; r = best = 0      # 切った所をまたぐ無音の長さ
        for v in q: r = r + 1 if v else 0; best = max(best, r)
        end, head = db[max(0, i - 2):i + 1].max(), db[j:j + 2].max()
        if best < 10 or end > -42 or head > -42: bad += 1; print(f"{f} {a['cut'][1]:.2f} 無音 {best / 100:.2f}秒 尻 {end:.0f}dB 頭 {head:.0f}dB ｜ {a['say'][-16:]} ／ {b['say'][:16]}")
print(len(man), '本・切り口', n, '、怪しい所', bad)
