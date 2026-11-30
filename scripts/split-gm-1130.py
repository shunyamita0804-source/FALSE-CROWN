#!/usr/bin/env python3
"""ゲームマスターの 2026-11-30 収録（3 本にまとめた音声）を台詞ごとに切り出す。
使い方: python3 -I scripts/split-gm-1130.py
- 区切り表 docs/voice/gm_1130_segments.csv（id、元の音声 src、start/end、出力先 dst、台本 text、書き起こし asr、一致度 sim）。
  区間は sherpa-onnx（ReazonSpeech）の書き起こしを台本と照らし合わせて決め、切れ目は前後の無音の真ん中。
- 元の音声は resources/voice_original/<src>.mp3。切り出しは再圧縮しない（ffmpeg -c copy）。大きさは scripts/level-voices.py で揃える。
"""
import csv, os, subprocess
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
rows = list(csv.DictReader(open(os.path.join(root, 'docs', 'voice', 'gm_1130_segments.csv'), encoding='utf-8')))
for r in rows:
    out = os.path.join(root, 'public', 'assets', r['dst'])
    os.makedirs(os.path.dirname(out), exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', r['start'], '-to', r['end'], '-i', os.path.join(root, 'resources', 'voice_original', r['src'] + '.mp3'), '-c', 'copy', out], check=True, stdin=subprocess.DEVNULL)
print(f'{len(rows)} 本を切り出しました')
