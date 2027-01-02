#!/usr/bin/env python3
"""切り分けた声の切り口の点検：前や次の台詞の音が少し混ざっていないか、自分の頭や尻が欠けていないか（2027-01-02 本人）。

  ASR_MODEL=<型のフォルダ> python3 scripts/voice/cut_check.py <paste_cut.py の出力フォルダ> <元の音声のフォルダ>

出すもの（どれも「怪しい所」。出なかった物は、下の3つを全部満たしている）：
- 離れ島：頭か尻の 0.5 秒に、無音 0.07 秒以上で離れた短い音（0.22 秒以下）がある。次の台詞の頭や前の台詞の尻が入ると、この形になる。「っ」の後の一音のこともある。
- 切る所：台詞の境目の無音が、そのすぐ内側の無音より短い。境目を一つ間違えるとこうなる。
- 読み：切り分けた1本だけを認識し直した読みが、台本と頭か尻で違う。
"""
import difflib, json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
OUT, SRC = Path(sys.argv[1]), Path(sys.argv[2])
M = os.environ['ASR_MODEL'].rstrip('/') + '/'
R = KK = None


def start():
    global R, KK
    import sherpa_onnx, pykakasi
    R = sherpa_onnx.OfflineRecognizer.from_transducer(encoder=M + 'encoder-epoch-99-avg-1.onnx', decoder=M + 'decoder-epoch-99-avg-1.onnx', joiner=M + 'joiner-epoch-99-avg-1.onnx', tokens=M + 'tokens.txt', num_threads=1)
    KK = pykakasi.kakasi()


def kana(s):
    s = re.sub(r'\[[^\]]*\]', '', s); s = re.sub(r'[^\wぁ-んァ-ヶー一-龠々]', '', s)
    return ''.join(i['hira'] for i in KK.convert(s)).replace('ー', '')


def load(p):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)


def level(x):
    n = len(x) // 160
    return 20 * np.log10(np.sqrt(np.mean(x[:n * 160].reshape(n, 160) ** 2, 1)) + 1e-9)


def runs(v):
    o, i = [], 0
    while i < len(v):
        j = i
        while j < len(v) and v[j] == v[i]: j += 1
        o.append((bool(v[i]), i, j)); i = j
    return o


def one(a):
    k, m, around = a
    x = load(OUT / f'{k}.mp3'); db = level(x); bad = []
    th = max(-52, float(np.percentile(db, 95)) - 38)
    rs = runs(db > th); on = [(i, j) for v, i, j in rs if v and j - i >= 2]
    if not on: return k, ['音が無い'], ''
    blocks = [list(on[0])]
    for i, j in on[1:]:
        if i - blocks[-1][1] < 7: blocks[-1][1] = j
        else: blocks.append([i, j])
    if len(blocks) > 1:
        if blocks[-1][1] - blocks[-1][0] <= 22: bad.append(f'尻の離れ島 {(blocks[-1][0] - blocks[-2][1]) / 100:.2f}秒空いて {(blocks[-1][1] - blocks[-1][0]) / 100:.2f}秒の音')
        if blocks[0][1] - blocks[0][0] <= 22: bad.append(f'頭の離れ島 {(blocks[0][1] - blocks[0][0]) / 100:.2f}秒の音の後 {(blocks[1][0] - blocks[0][1]) / 100:.2f}秒空く')
        inner_head = max([b[0] - p[1] for p, b in zip(blocks, blocks[1:]) if p[1] - blocks[0][0] < 60] or [0]) / 100
        inner_tail = max([b[0] - p[1] for p, b in zip(blocks, blocks[1:]) if blocks[-1][1] - b[0] < 60] or [0]) / 100
        if around[0] is not None and inner_head >= around[0]: bad.append(f'切る所（頭）境目 {around[0]:.2f} ≦ 内側 {inner_head:.2f}')
        if around[1] is not None and inner_tail >= around[1]: bad.append(f'切る所（尻）境目 {around[1]:.2f} ≦ 内側 {inner_tail:.2f}')
    for w, g in (('頭', around[0]), ('尻', around[1])):
        if g is not None and g < .1: bad.append(f'{w}の境目の無音が {g:.2f} 秒だけ')
    # 長くつなぐと認識が文を落とすので、0.25 秒の無音で分けた最初と最後のかたまりだけを読む
    big = [list(blocks[0])]
    for i, j in blocks[1:]:
        if i - big[-1][1] < 25: big[-1][1] = j
        else: big.append([i, j])
    def read(b):
        st = R.create_stream(); st.accept_waveform(16000, np.concatenate([np.zeros(8000, np.float32), x[max(0, b[0] - 8) * 160:(b[1] + 10) * 160], np.zeros(8000, np.float32)])); R.decode_stream(st); return st.result.text
    A, t = kana(m['say']), ''
    for w, b in (('頭', big[0]), ('尻', big[-1])):
        r = read(b); B = kana(r); t += f'{w}[{r}] '
        ops = difflib.SequenceMatcher(None, A, B, autojunk=False).get_matching_blocks()[:-1]
        if not ops: bad.append(f'読み（{w}）「{B}」'); continue
        q = ops[0] if w == '頭' else ops[-1]
        miss, extra = (A[:q.a], B[:q.b]) if w == '頭' else (A[q.a + q.size:], B[q.b + q.size:])
        if miss or extra: bad.append(f'読み（{w}）「{miss}」→「{extra}」')
    return k, bad, t


if __name__ == '__main__':
    man = json.loads((OUT / 'manifest.json').read_text(encoding='utf-8')); jobs = []
    for src in sorted({m['src'] for m in man.values()}):
        db = level(load(SRC / src)); q = db < -45
        ks = sorted([k for k in man if man[k]['src'] == src], key=lambda k: man[k]['cut'][0])
        def gap(t):       # 切った所をまたぐ無音の長さ
            i = min(len(q) - 1, max(0, int(t * 100)))
            c = [p for p in range(max(0, i - 15), min(len(q), i + 15)) if q[p]]
            if not c: return 0.
            a = b = min(c, key=lambda p: abs(p - i))
            while a > 0 and q[a - 1]: a -= 1
            while b < len(q) and q[b]: b += 1
            return (b - a) / 100
        for n, k in enumerate(ks): jobs.append((k, man[k], (gap(man[k]['cut'][0]) if n else None, gap(man[k]['cut'][1]) if n < len(ks) - 1 else None)))
    with ProcessPoolExecutor(4, initializer=start) as ex: res = list(ex.map(one, jobs, chunksize=4))
    ng = [(k, b, t) for k, b, t in res if b]
    for k, b, t in ng: print(f"{k} {man[k]['src'][:2]} {man[k]['cut'][0]}-{man[k]['cut'][1]}\n  台本 {man[k]['say']}\n  認識 {t}\n  " + ' ／ '.join(b))
    print(f'{len(res)} 本のうち、怪しい所 {len(ng)} 本')
