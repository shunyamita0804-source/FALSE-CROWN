#!/usr/bin/env python3
"""ゲームの声が、元の長い音声のどこから切った物かを波形で探し、切った所の前後が鳴っているかを見る（2027-01-02）。

  python3 scripts/voice/find_src.py <出力.json> <audio/voice/…mp3 を1行ずつ書いたファイル> [<足す元の音声のフォルダ>…]

出力：{ 声: { src, from, to, sim（波形の一致。0.9 より下は別の録音か加工した物）, before/after（切った所の外側 0.06 秒の大きさ dB）, lo（切った所からいちばん近い無音。頭は前へ、尻は後ろへ 1 秒まで） } }
"""
import json, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[2]; A = ROOT / 'public/assets'; O = ROOT / 'resources/voice_original'; SR = 8000


def load(p, sr=SR):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True).stdout, np.float32)


def db(x):
    n = len(x) // 80; return 20 * np.log10(np.sqrt(np.mean(x[:n * 80].reshape(n, 80) ** 2, 1)) + 1e-9)


def who(a):
    ps, srcs = a; X = [(s, load(s)) for s in srcs]; X = [(s, x) for s, x in X if len(x) > 800]; out = {}
    F = []
    for s, x in X:
        N = 1 << int(np.ceil(np.log2(len(x) + SR * 30))); F.append((N, np.fft.rfft(x, N), np.concatenate([[0], np.cumsum(x.astype(np.float64) ** 2)])))
    for p in ps:
        y = load(A / p); e = float(np.sum(y.astype(np.float64) ** 2)); best = (0, None, 0)
        for (s, x), (N, fx, c) in zip(X, F):
            m = len(x) - len(y)
            if m <= 0 or len(y) > SR * 30: continue
            r = np.fft.irfft(fx * np.conj(np.fft.rfft(y, N)), N)[:m]; q = np.abs(r) / np.sqrt(np.maximum(c[len(y):len(y) + m] - c[:m], 1e-6) * e)
            i = int(np.argmax(q)); best = max(best, (float(q[i]), str(s), i), key=lambda v: v[0])
        if not best[1]: out[p] = None; continue
        x = dict((str(s), x) for s, x in X)[best[1]]; d = db(x); a, b = best[2] / SR, (best[2] + len(y)) / SR; i, j = int(a * 100), int(b * 100)
        pk = d[i:j].max(); quiet = d < max(pk - 42, -60)
        h = next((k for k in range(i, max(0, i - 100), -1) if quiet[max(0, k - 5):k].all()), None); t = next((k for k in range(j, min(len(d), j + 100)) if quiet[k:k + 5].all()), None)
        out[p] = dict(src=Path(best[1]).name, **{'from': round(a, 3), 'to': round(b, 3)}, sim=round(best[0], 3), pk=round(float(pk)), before=round(float(d[max(0, i - 6):max(1, i)].max() - pk)), after=round(float((d[j:j + 6].max() if j < len(d) else -99) - pk)), head=None if h is None else h / 100, tail=None if t is None else t / 100)
    return out


if __name__ == '__main__':
    todo = {}
    for p in open(sys.argv[2], encoding='utf-8').read().split(): todo.setdefault(p.split('/')[2], []).append(p)
    extra = [q for d in sys.argv[3:] for q in Path(d).rglob('*.mp3')]; jobs = []
    for w, ps in todo.items():
        f = sorted(q for q in O.rglob('*.mp3') if (w in q.name if w.startswith('npc') else 'npc' not in q.name)) + extra
        for k in range(0, len(ps), 40): jobs.append((ps[k:k + 40], f))
    got = {}
    with ProcessPoolExecutor(3) as ex:
        for o in ex.map(who, jobs): got.update(o)
    json.dump(got, open(sys.argv[1], 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print(len(got), '本、元が見つかった物', sum(1 for v in got.values() if v and v['sim'] > .9))
