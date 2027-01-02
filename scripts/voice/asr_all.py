#!/usr/bin/env python3
"""本編で使う声を全部、この場の書き起こし（外へは送らない）にかけ、文字・時刻・音のある区間を JSON に書く。

使い方：
  ASR_MODEL=<sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01 のフォルダ> python3 scripts/voice/asr_all.py /tmp/asr.json [前の JSON]

- 要る物：ffmpeg、pip の sherpa-onnx・numpy、上の型（k2-fsa/sherpa-onnx の配布物）。
- 前の JSON を渡すと、そこに無い声と、音源が新しくなった声だけを調べ直す。
- `asr_all.py <出力> --new [基準の版。省くと HEAD]` は、git で足した・差し替えた声だけを調べる。build_cues.py は、JSON に無い声の秒を前の表から引き継ぐ。
- 出力：{ "audio/voice/…mp3": { dur, segs: [[始まり, 終わり, 最大dB]…], full: [文, 文字の並び, 時刻の並び], parts: [区間ごとの文] } }
- scripts/voice/build_cues.py（文の切れ目の秒）が読む。
"""
import json, os, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'public/assets'
SR, HOP = 16000, 160
rec = None


def start():
    global rec
    import sherpa_onnx
    m = os.environ['ASR_MODEL'].rstrip('/')
    f = lambda k: f'{m}/{k}-epoch-99-avg-1.int8.onnx'
    rec = sherpa_onnx.OfflineRecognizer.from_transducer(encoder=f('encoder'), decoder=f('decoder'), joiner=f('joiner'), tokens=f'{m}/tokens.txt', num_threads=1)


def read(y):
    import numpy as np
    st = rec.create_stream()
    st.accept_waveform(SR, np.concatenate([np.zeros(4800, np.float32), y, np.zeros(6400, np.float32)]))
    rec.decode_stream(st)
    r = st.result
    return r.text, list(r.tokens), [round(t - 0.3, 3) for t in r.timestamps]


def one(p):
    import numpy as np
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(ASSETS / p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    x = np.frombuffer(raw, np.float32)
    k = len(x) // HOP
    db = 20 * np.log10(np.sqrt(np.mean(x[:k * HOP].reshape(k, HOP) ** 2, 1)) + 1e-9)
    pk = float(np.percentile(db, 98))
    on = db > max(pk - 42, -62)
    segs, i = [], 0
    while i < k:
        if not on[i]: i += 1; continue
        j = i
        while j < k and on[j]: j += 1
        if segs and i - segs[-1][1] < 8: segs[-1][1] = j
        else: segs.append([i, j])
        i = j
    segs = [s for s in segs if s[1] - s[0] >= 3]
    d = dict(dur=len(x) / SR, pk=pk, segs=[[round(a / 100, 2), round(b / 100, 2), round(float(db[a:b].max()), 1)] for a, b in segs],
             head=float(db[:3].max()), tail=float(db[-3:].max()), mtime=(ASSETS / p).stat().st_mtime)
    d['full'] = read(x)
    d['parts'] = [read(x[max(0, a * HOP - 800):min(len(x), b * HOP + 800)])[0] for a, b in segs] if len(segs) > 1 else []
    return p, d


if __name__ == '__main__':
    out = Path(sys.argv[1])
    new = sys.argv[2:3] == ['--new']
    old = json.loads(Path(sys.argv[2]).read_text(encoding='utf-8')) if len(sys.argv) > 2 and not new else {}
    all_ = sorted(str(p.relative_to(ASSETS)) for p in (ASSETS / 'audio/voice').rglob('*.mp3'))
    if new:
        st = subprocess.run(['git', '-c', 'core.quotepath=off', 'diff', '--name-only', '--diff-filter=d', sys.argv[3] if len(sys.argv) > 3 else 'HEAD', '--', 'public/assets/audio/voice'], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        st += subprocess.run(['git', '-c', 'core.quotepath=off', 'ls-files', '-o', '--exclude-standard', 'public/assets/audio/voice'], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        all_ = sorted({x[len('public/assets/'):] for x in st.split('\n') if x.endswith('.mp3')})
    todo = [p for p in all_ if p not in old or old[p].get('mtime', 0) < (ASSETS / p).stat().st_mtime]
    got = {p: old[p] for p in all_ if p in old}
    print(len(all_), 'clips, to read', len(todo))
    with ProcessPoolExecutor(os.cpu_count(), initializer=start) as ex:
        for n, (p, d) in enumerate(ex.map(one, todo, chunksize=8), 1):
            got[p] = d
            if n % 500 == 0: print(n, flush=True)
    out.write_text(json.dumps({p: got[p] for p in all_}, ensure_ascii=False), encoding='utf-8')
