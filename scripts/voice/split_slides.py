#!/usr/bin/env python3
"""スライドの説明の声（オブザーバー、1 競技 1 本で生成）を段階ごとに切り分けて組み込む（2026-12-03）。
使い方: python3 -I scripts/voice/split_slides.py <競技ID cin|quest|ct> <音声ファイル> [モデルのフォルダ]
- 一部の段階だけ録り直した時：ONLY=teams,puzzle,... を付ける。その段階だけ切り分けて差し替え、ほかの段階の音源と登録はそのまま（ファイル番号は全体の並びの番号）。
- 台本は共有フォルダ voice_1203_slides/ の貼り付けと同じ文（scripts/voice/slides_paste.py の読み）。段階の順は src/locales/ja/slides.json の sl.<ID>.<段階>.v の並び。
- 無音で区切り、各区間を sherpa-onnx（ReazonSpeech）で書き起こし、台本の段落と DP で対応づける。切れ目は無音の真ん中。
- 出力：元の音声 resources/voice_original/gm_<ID>_slides.mp3、段階の音源 public/assets/audio/voice/gm/<ID>/NN_<段階>.mp3、
  src/data/tutorial_voice.json の matches.<ID>（text は字幕の文＝slides.json の .v、gain は -19 LUFS に揃える倍率）。
"""
import difflib, json, os, re, shutil, subprocess, sys, wave
import numpy as np

gid, src_audio = sys.argv[1], sys.argv[2]
model_dir = sys.argv[3] if len(sys.argv) > 3 else '/tmp/claude-0/asr/sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01'
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
TARGET, LO, HI = -19.0, 0.25, 4.5

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from slides_paste import KANA  # 録音の読み（かな）
ja = json.load(open(os.path.join(root, 'src', 'locales', 'ja', 'slides.json'), encoding='utf-8'))
full = [(k.split('.')[2], v) for k, v in ja.items() if k.startswith(f'sl.{gid}.') and k.endswith('.v')]
ONLY = [x for x in os.environ.get('ONLY', '').split(',') if x]
steps = [x for x in full if not ONLY or x[0] in ONLY]
if ONLY and len(steps) != len(ONLY): sys.exit(f'台本に無い段階: {set(ONLY) - {x[0] for x in steps}}')
num = {sid: i + 1 for i, (sid, _) in enumerate(full)}
def reading(s):
    for a, b in KANA: s = s.replace(a, b)
    return s
lines = [reading(v) for _, v in steps]

orig = os.path.join(root, 'resources', 'voice_original', f'gm_{gid}_slides' + ('_' + '-'.join(ONLY) if ONLY else '') + os.path.splitext(src_audio)[1])
os.makedirs(os.path.dirname(orig), exist_ok=True)
shutil.copy(src_audio, orig)
wav = f'/tmp/claude-0/gm_{gid}_16k.wav'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', orig, '-ac', '1', '-ar', '16000', wav], check=True)
with wave.open(wav) as w: pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
SR = 16000; win = 320
rms = np.sqrt(np.convolve(pcm ** 2, np.ones(win) / win, mode='same'))[::win]
thr = max(10 ** (-42 / 20), np.percentile(rms, 20) * 2.5)
voiced = rms > thr
segs = []; i = 0; n = len(voiced)
while i < n:
    if voiced[i]:
        j = i
        while j < n and voiced[j]: j += 1
        segs.append([i * win / SR, j * win / SR]); i = j
    else: i += 1
merged = []
for s, e in segs:
    if merged and s - merged[-1][1] < 0.18: merged[-1][1] = e
    else: merged.append([s, e])
segs = [s for s in merged if s[1] - s[0] > 0.08]

import sherpa_onnx
rec = sherpa_onnx.OfflineRecognizer.from_transducer(
    encoder=os.path.join(model_dir, 'encoder-epoch-99-avg-1.int8.onnx'), decoder=os.path.join(model_dir, 'decoder-epoch-99-avg-1.onnx'),
    joiner=os.path.join(model_dir, 'joiner-epoch-99-avg-1.int8.onnx'), tokens=os.path.join(model_dir, 'tokens.txt'), num_threads=4)
def asr(s, e):
    st = rec.create_stream(); st.accept_waveform(SR, pcm[int(s * SR):int(e * SR)]); rec.decode_stream(st); return st.result.text
texts = [asr(max(0, s - 0.05), e + 0.05) for s, e in segs]

norm = lambda t: re.sub(r'[\s、。！？!?…・「」『』（）()ー〜～\-]', '', t)
sim = lambda a, b: difflib.SequenceMatcher(None, a, b).ratio() if a and b else 0.0
S, L = len(segs), len(lines); NEG = -1e9
dp = np.full((S + 1, L + 1), NEG); dp[0][0] = 0; back = {}
for j in range(1, L + 1):
    for i in range(1, S + 1):
        best, arg = NEG, None
        for k in range(max(0, i - 14), i):
            if dp[k][j - 1] <= NEG / 2: continue
            sc = dp[k][j - 1] + sim(norm(''.join(texts[k:i])), norm(lines[j - 1]))
            if sc > best: best, arg = sc, k
        dp[i][j] = best; back[(i, j)] = arg
if dp[S][L] <= NEG / 2: sys.exit('台本と音声を対応づけられませんでした')
span = []; i = S
for j in range(L, 0, -1):
    k = back[(i, j)]; span.append((k, i)); i = k
span.reverse()

out_rel = f'audio/voice/gm/{gid}'
out_dir = os.path.join(root, 'public', 'assets', out_rel)
if ONLY:
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        if re.match(r'\d+_(.+)\.mp3$', f) and re.match(r'\d+_(.+)\.mp3$', f).group(1) in ONLY: os.remove(os.path.join(out_dir, f))
else:
    shutil.rmtree(out_dir, ignore_errors=True); os.makedirs(out_dir)
total = len(pcm) / SR
# 段落の切れ目は、ElevenLabs が文の後に入れる長い無音（-60 dB 以下が 0.5 秒以上）の真ん中に寄せる（区間の端の書き起こしは語を落としやすく、DP の切れ目は声の途中になることがある）
w10 = 160; db = np.array([20 * np.log10(np.sqrt(np.mean(pcm[x:x + w10] ** 2)) + 1e-9) for x in range(0, len(pcm) - w10, w10)])
sil = []; x = 0
while x < len(db):
    if db[x] < -60:
        y = x
        while y < len(db) and db[y] < -60: y += 1
        if y - x >= 50: sil.append((x / 100, y / 100))
        x = y
    else: x += 1
cuts = []  # (前の段階の終わり, 次の段階の始まり)
for (k, i), (k2, _) in zip(span, span[1:]):
    m = (segs[i - 1][1] + segs[k2][0]) / 2
    a0, b0 = min(sil, key=lambda q: abs((q[0] + q[1]) / 2 - m))
    cuts.append((min(b0, a0 + 0.35), max(a0, b0 - 0.25)))
bounds = [(0.0 if p == 0 else cuts[p - 1][1], total if p == len(span) - 1 else cuts[p][0]) for p in range(len(span))]
tv_path = os.path.join(root, 'src', 'data', 'tutorial_voice.json'); TV = json.load(open(tv_path, encoding='utf-8'))
ent = {'dir': out_rel, 'source': os.path.relpath(orig, root), 'steps': {}}
if ONLY and gid in TV['matches']:
    ent = TV['matches'][gid]
    ent.setdefault('sources', []).append(os.path.relpath(orig, root))
low = []
for pos, ((sid, sub), (k, i)) in enumerate(zip(steps, span)):
    a, b = bounds[pos]
    if pos == 0: a = max(0, segs[0][0] - 0.25)
    if pos == len(span) - 1: b = min(total, segs[-1][1] + 0.35)
    fn = f'{num[sid]:02d}_{sid}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{a:.3f}', '-to', f'{b:.3f}', '-i', orig, '-ac', '1', '-b:a', '96k', os.path.join(out_dir, fn)], check=True)
    out = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', os.path.join(out_dir, fn), '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr
    lufs = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', out)[-1])
    heard = asr(a, b); sc = sim(norm(heard), norm(lines[pos]))
    ent['steps'][sid] = {'file': fn, 'text': sub, 'gain': round(max(LO, min(HI, 10 ** ((TARGET - lufs) / 20))), 3), 'lufs': round(lufs, 1)}
    print(f'{sid:9s} {a:6.2f}-{b:6.2f} sim={sc:.2f}  {heard}')
    if sc < 0.6: low.append(sid)
# 段階の並びは台本（slides.json）の順にそろえる
ent['steps'] = {sid: ent['steps'][sid] for sid, _ in full if sid in ent['steps']}
TV['matches'][gid] = ent
open(tv_path, 'w', encoding='utf-8').write(json.dumps(TV, ensure_ascii=False, indent=2) + '\n')
print('一致度の低い段階:', low or 'なし')
