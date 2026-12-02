#!/usr/bin/env python3
"""1 人分をまとめて生成した声（確定台本の 貼り付け_1of1.txt を 1 本で読ませたもの）を、台詞ごとに切り分けて組み込む。
使い方: python3 -I scripts/voice/split_lines.py <内部ID> <音声ファイル> <台本フォルダ> [モデルのフォルダ]
- 台本フォルダは voice_1202/台本_確定_1202/<名前>/（01_台本.csv の順に読んでいる前提）。
- 無音で細かく区切り、各区間を sherpa-onnx（ReazonSpeech）で書き起こし、台本の行と DP で対応づける（1 行が複数の区間にまたがってよい）。
  切れ目は区間の間の無音の真ん中。一致度の低い行は docs/voice/<ID>_lines_check.csv に出す。
- 出力：元の音声 resources/voice_original/<ID>_lines.mp3、台詞の音源 public/assets/audio/voice/<ID>/lines/NNN.mp3、
  src/data/voice_lines.json（lines：元の文 → 音源、expr：表情ごとの短い声）、録り直しの声は voice.json の音源を差し替え。
- 大きさ：1 本全体のラウドネスから gain を決める（全員 -19 LUFS、scripts/level-voices.py と同じ考え方）。
"""
import csv, difflib, json, os, re, shutil, subprocess, sys, wave
import numpy as np

PATCH = '--patch' in sys.argv  # 一部の行だけ録り直した音声（台本フォルダの 01_台本.csv のうち、--only の番号の行）
argv = [a for a in sys.argv if not a.startswith('--')]
ONLY = [int(x) for x in next((a.split('=')[1] for a in sys.argv if a.startswith('--only=')), '').split(',') if x]
cid, src_audio, script_dir = argv[1], argv[2], argv[3]
model_dir = argv[4] if len(argv) > 4 else '/tmp/claude-0/asr/sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01'
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
TARGET, LO, HI = -19.0, 0.25, 4.5
EXPR = ['normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk']

rows = list(csv.DictReader(open(os.path.join(script_dir, '01_台本.csv'), encoding='utf-8-sig')))
NUMS = list(range(1, len(rows) + 1))
if PATCH:
    NUMS = ONLY; rows = [rows[n - 1] for n in ONLY]
READ = '読み上げ文（ElevenLabs に貼る）'
SUB = '画面の字幕（ゲームの文）'

orig = os.path.join(root, 'resources', 'voice_original', f'{cid}_lines' + ('_patch' + '_'.join(map(str, ONLY)) if PATCH else '') + os.path.splitext(src_audio)[1])
os.makedirs(os.path.dirname(orig), exist_ok=True)
if os.path.abspath(src_audio) != os.path.abspath(orig): shutil.copy(src_audio, orig)
wav = f'/tmp/claude-0/{cid}_16k.wav'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', orig, '-ac', '1', '-ar', '16000', wav], check=True)
with wave.open(wav) as w: pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
SR = 16000

# 無音の検出（20ms 窓の RMS）
win = 320
rms = np.sqrt(np.convolve(pcm ** 2, np.ones(win) / win, mode='same'))[::win]
thr = max(10 ** (-42 / 20), np.percentile(rms, 20) * 2.5)
voiced = rms > thr
segs = []  # (start_s, end_s) of voiced spans, merged across gaps < 0.18s
i = 0; n = len(voiced)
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
lines = [norm(r[READ]) for r in rows]
S, L = len(segs), len(lines)
MAXJ = 8
NEG = -1e9
dp = np.full((S + 1, L + 1), NEG); dp[0][0] = 0
back = {}
def sim(a, b):
    if not a or not b: return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()
for j in range(1, L + 1):
    for i in range(1, S + 1):
        best = NEG; arg = None
        for k in range(max(0, i - MAXJ), i):
            if dp[k][j - 1] <= NEG / 2: continue
            sc = dp[k][j - 1] + sim(norm(''.join(texts[k:i])), lines[j - 1]) * 1.0
            if sc > best: best, arg = sc, k
        dp[i][j] = best; back[(i, j)] = arg
if dp[S][L] <= NEG / 2: sys.exit('台本と音声を対応づけられませんでした（区間が足りない？）')
span = []; i = S
for j in range(L, 0, -1):
    k = back[(i, j)]; span.append((k, i)); i = k
span.reverse()

out_dir = os.path.join(root, 'public', 'assets', 'audio', 'voice', cid, 'lines')
if not PATCH: shutil.rmtree(out_dir, ignore_errors=True)
os.makedirs(out_dir, exist_ok=True)
lufs = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', orig, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr)[-1])
gain = round(max(LO, min(HI, 10 ** ((TARGET - lufs) / 20))), 3)
vl_path = os.path.join(root, 'src', 'data', 'voice_lines.json'); VL = json.load(open(vl_path, encoding='utf-8'))
ent = VL['characters'][cid] if PATCH else {'dir': f'audio/voice/{cid}/lines', 'source': f'resources/voice_original/{os.path.basename(orig)}', 'lines': {}, 'expr': {}}
VL['characters'][cid] = ent
voice_path = os.path.join(root, 'src', 'data', 'voice.json'); VJ = json.load(open(voice_path, encoding='utf-8'))
check = []
total = len(pcm) / SR
for pos, (r, (k, i)) in enumerate(zip(rows, span)):
    idx = NUMS[pos]
    s0 = segs[k][0]; e0 = segs[i - 1][1]
    prev_end = segs[k - 1][1] if k > 0 else 0
    next_start = segs[i][0] if i < S else total
    a = max(0, (prev_end + s0) / 2, s0 - 0.25); b = min(total, (e0 + next_start) / 2, e0 + 0.35)
    fn = f'{idx:03d}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{a:.3f}', '-to', f'{b:.3f}', '-i', orig, '-ac', '1', '-b:a', '96k', os.path.join(out_dir, fn)], check=True)
    heard = ''.join(texts[k:i]); sc = sim(norm(heard), lines[pos])
    check.append({'n': idx, 'ID': r['ID'], 'start': round(a, 2), 'end': round(b, 2), 'sim': round(sc, 2), 'script': r[READ], 'heard': heard})
    g = r['ID'][0]
    if g == 'C':
        ent['expr'][EXPR[int(r['ID'][1:]) - 1]] = {'file': fn, 'gain': gain}
        if r[SUB] in ent.get('missing', []): ent['missing'].remove(r[SUB])
    elif '録り直し' in r.get('鳴る所', ''):
        key = re.search(r'録り直し：(\w+)', r['鳴る所']).group(1)
        c = VJ['characters'][cid]
        for grp in ('clips', 'extra'):
            if key in c.get(grp, {}):
                dst = os.path.join(root, 'public', 'assets', c['dir'], c[grp][key]['file'])
                shutil.copy(os.path.join(out_dir, fn), dst)
                c[grp][key]['text'] = r[SUB]
                # 汎用の声は 1 本ごとに大きさを測って揃える（tests/voice.test.ts）
                cl = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', dst, '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr)[-1])
                c[grp][key]['lufs'] = cl; c[grp][key]['gain'] = round(10 ** ((VJ['loudness']['target'] - cl) / 20), 3)
    else:
        ent['lines'][r[SUB]] = {'file': fn, 'gain': gain}
        if r[SUB] in ent.get('missing', []): ent['missing'].remove(r[SUB])
for e in VL['characters'].values():
    if 'missing' in e and not e['missing']: del e['missing']
json.dump(VL, open(vl_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(VJ, open(voice_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
os.makedirs(os.path.join(root, 'docs', 'voice'), exist_ok=True)
with open(os.path.join(root, 'docs', 'voice', f'{cid}_lines_check' + ('_patch' if PATCH else '') + '.csv'), 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(check[0].keys())); w.writeheader(); w.writerows(check)
low = [c for c in check if c['sim'] < 0.6]
print(f'{cid}: {len(check)} 本（区間 {S}）、一致度の平均 {np.mean([c["sim"] for c in check]):.2f}、0.6 未満 {len(low)} 本、gain {gain}（{lufs:.1f} LUFS）')
for c in low: print('  低', c['n'], c['sim'], c['script'][:30], '|', c['heard'][:30])
