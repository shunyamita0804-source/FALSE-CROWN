#!/usr/bin/env python3
"""ゲームに入っている声を、そのファイルのまま1本ずつ点検する（2027-01-02 本人「途切れていたり、次の言葉がつながっていたりしないか」）。

  ASR_MODEL=<型のフォルダ> python3 scripts/voice/audit_game.py <出力.json> [何番目の組/組の数] [基準の版 [new か old]]

切り分けの時の点検（cut_check.py）と違い、元の長い音声も切った秒も使わない。字幕に使う表（voice_lines.json・voice.json・announcer.json ほか）と声のファイルだけを見る。
基準の版を渡すと、その版より後に足した・差し替えた声に new の印を付ける。
- 途切れ：ファイルの最初・最後の 0.03 秒がまだ鳴っている（いちばん大きい所から 30dB 以内）。
- 離れた音：頭か尻に、0.12 秒以上の無音で離れた 0.25 秒以下の音がある。
- 読み：1本を通して認識した読みの頭・尻が、字幕と違う（余り・欠け）。通して読んだ物と、無音で分けた端だけを読んだ物の、両方が違う時だけ出す。
"""
import difflib, json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[2]; D = ROOT / 'src/data'; A = ROOT / 'public/assets'
M = os.environ['ASR_MODEL'].rstrip('/') + '/'
R = KK = None
load = lambda f: json.loads((D / f).read_text(encoding='utf-8'))


def clips():
    for c in load('announcer.json')['lines'].values(): yield f"audio/voice/host_observer/{c['file']}", c['text']
    hv = load('host_voice.json')
    for t, c in hv['lines'].items(): yield f"{hv['dir']}/{c['file']}", t
    for m in load('tutorial_voice.json')['matches'].values():
        for c in m['steps'].values(): yield f"{m['dir']}/{c['file']}", c['text']
    for c in load('voice.json')['characters'].values():
        for g in ('clips', 'extra'):
            for x in (c.get(g) or {}).values(): yield f"{c['dir']}/{x['file']}", x['text']
    off = {(w, k) for w, v in load('hitokoto.json')['characters'].items() for k, e in v.items() if e.get('off')}
    for w, c in load('voice_lines.json')['characters'].items():
        for t, x in (c.get('lines') or {}).items(): yield f"{c['dir']}/{x['file']}", t
        for k, x in (c.get('hitokoto') or {}).items():
            if (w, k) not in off: yield f"audio/voice/{w}/{x['file']}", x['t']


def start():
    global R, KK
    import sherpa_onnx, pykakasi
    R = sherpa_onnx.OfflineRecognizer.from_transducer(encoder=M + 'encoder-epoch-99-avg-1.int8.onnx', decoder=M + 'decoder-epoch-99-avg-1.onnx', joiner=M + 'joiner-epoch-99-avg-1.int8.onnx', tokens=M + 'tokens.txt', num_threads=1)
    KK = pykakasi.kakasi()


def kana(s):
    s = re.sub(r'\{[^}]*\}|\[[^\]]*\]|[（(][^）)]*[）)]', '', s); s = re.sub(r'[^\wぁ-んァ-ヶー一-龠々]', '', s)
    s = ''.join(i['hira'] for i in KK.convert(s))
    return re.sub(r'[ーっぁぃぅぇぉ]', '', s).replace('を', 'お').replace('づ', 'ず')


def read(x):
    st = R.create_stream(); st.accept_waveform(16000, np.concatenate([np.zeros(8000, np.float32), x, np.zeros(8000, np.float32)])); R.decode_stream(st); return st.result.text


def ends(a, b):
    """字幕 a と読み b の、頭と尻の食い違い（欠け, 余り）"""
    ops = [o for o in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()[:-1] if o.size >= min(2, len(a))]
    if not ops: return (a, b), (a, b)
    p, q = ops[0], ops[-1]
    return (a[:p.a], b[:p.b]), (a[q.a + q.size:], b[q.b + q.size:])


def one(a):
    p, text = a
    x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(A / p), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True).stdout, np.float32)
    n = len(x) // 160; db = 20 * np.log10(np.sqrt(np.mean(x[:n * 160].reshape(n, 160) ** 2, 1)) + 1e-9); pk = float(db.max())
    bad = []
    on = db > max(pk - 40, -60); bl = []
    i = 0
    while i < n:
        if not on[i]: i += 1; continue
        j = i
        while j < n and on[j]: j += 1
        if bl and i - bl[-1][1] < 12: bl[-1][1] = j
        elif j - i >= 2: bl.append([i, j])
        i = j
    if not bl: return p, text, ['音が無い'], ''
    h, t = float(db[:3].max()) - pk, float(db[-3:].max()) - pk
    if h > -30: bad.append(f'途切れ（頭）{h:.0f}dB')
    if t > -30: bad.append(f'途切れ（尻）{t:.0f}dB')
    if len(bl) > 1:
        if bl[0][1] - bl[0][0] <= 25: bad.append(f'離れた音（頭）{(bl[0][1] - bl[0][0]) / 100:.2f}秒・間 {(bl[1][0] - bl[0][1]) / 100:.2f}秒 [{read(x[max(0, bl[0][0] - 5) * 160:(bl[0][1] + 5) * 160])}]')
        if bl[-1][1] - bl[-1][0] <= 25: bad.append(f'離れた音（尻）{(bl[-1][1] - bl[-1][0]) / 100:.2f}秒・間 {(bl[-1][0] - bl[-2][1]) / 100:.2f}秒 [{read(x[max(0, bl[-1][0] - 5) * 160:(bl[-1][1] + 5) * 160])}]')
    K = kana(text); full = read(x); fh, ft = ends(K, kana(full))
    big = [list(bl[0])]
    for i, j in bl[1:]:
        if i - big[-1][1] < 25: big[-1][1] = j
        else: big.append([i, j])
    eh = ends(K, kana(read(x[max(0, big[0][0] - 8) * 160:(big[0][1] + 10) * 160])))[0]; et = ends(K, kana(read(x[max(0, big[-1][0] - 8) * 160:(big[-1][1] + 10) * 160])))[1]
    if any(fh) and any(eh): bad.append(f'読み（頭）「{fh[0]}」→「{fh[1]}」')
    if any(ft) and any(et): bad.append(f'読み（尻）「{ft[0]}」→「{ft[1]}」')
    return p, text, bad, full


if __name__ == '__main__':
    k, m = map(int, (sys.argv[2] if len(sys.argv) > 2 else '0/1').split('/'))
    todo = sorted({p: t for p, t in clips() if (A / p).exists()}.items())
    new = set()
    if len(sys.argv) > 3: new = {l[len('public/assets/'):] for l in subprocess.run(['git', '-c', 'core.quotepath=off', 'diff', '--name-only', sys.argv[3], '--', 'public/assets/audio/voice'], cwd=ROOT, capture_output=True, text=True).stdout.split('\n')}
    if len(sys.argv) > 4: todo = [x for x in todo if (x[0] in new) == (sys.argv[4] == 'new')]
    print('全部', len(todo)); todo = todo[k::m]
    with ProcessPoolExecutor(4, initializer=start) as ex: res = list(ex.map(one, todo, chunksize=8))
    json.dump([dict(p=p, t=t, bad=b, r=r, new=p in new) for p, t, b, r in res], open(sys.argv[1], 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    for n in (True, False):
        g = [b for p, t, b, r in res if (p in new) == n]; print('新しい声' if n else '前からの声', len(g), '本、印の付いた物', sum(bool(b) for b in g))
