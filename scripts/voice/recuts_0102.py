#!/usr/bin/env python3
"""前からの声の切り直し（2027-01-02 本人「途切れたり、次の言葉がつながっていたりしないか」）。点検は audit_game.py、元の探し方は find_src.py。

  python3 scripts/voice/recuts_0102.py     # 下の表の秒で、元の音声から切り直す（同じ秒なら何度でも同じ物になる）
"""
import subprocess
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[2]; A = ROOT / 'public/assets/audio/voice'; O = ROOT / 'resources/voice_original'
T = [l.split() for l in '''
npc_03_kurose/lines/013 npc_03_kurose_lines 61.31 64.25
npc_03_kurose/lines/014 npc_03_kurose_lines 64.25 66.05
npc_03_kurose/lines/096 npc_03_kurose_lines_1210 0 3.84
npc_04_mido/lines/050 npc_04_mido_lines_1210 105.04 110.95
npc_04_mido/lines/092 npc_04_mido_lines_1210 0 3.31
npc_05_shiraishi/lines/050 npc_05_shiraishi_lines_1210 110.46 118.34
npc_05_shiraishi/lines/093 npc_05_shiraishi_lines_1210 0 4.75
npc_06_kiryu/hitokoto/crowd_laugh npc_06_kiryu_hitokoto_1211 156.88 157.845
npc_06_kiryu/lines/056 npc_06_kiryu_lines_1210 106.84 111.69
npc_06_kiryu/lines/097 npc_06_kiryu_lines_1210 0 2.89
npc_07_tachibana/lines/094 npc_07_tachibana_lines_1210 0 3.67
npc_07_tachibana/lines/140 npc_07_tachibana_lines_1210 181.08 182.36
npc_09_asahina/lines/053 npc_09_asahina_lines_1210 166.04 172.37
npc_09_asahina/lines/075 npc_09_asahina_lines 286.86 289.02
npc_09_asahina/lines/076 npc_09_asahina_lines 289.02 293.2
npc_09_asahina/lines/093 npc_09_asahina_lines_1210 0 2.89
npc_10_kujo/lines/094 npc_10_kujo_lines_1210 0 4.77
npc_10_kujo/lines/119 npc_10_kujo_lines_1210 118.5 121.95
npc_10_kujo/16_ceremony npc_10_kujo_lines_1210 118.5 121.95
npc_15_helena/lines/059 npc_15_helena_lines 230.15 233.285
npc_15_helena/lines/060 npc_15_helena_lines 233.285 234.705
npc_16_yulia/lines/095 npc_16_yulia_lines_yulia01 212.12 212.65
npc_17_allen/lines/001 npc_17_allen_lines_1209 0 1.97
npc_17_allen/01_greeting npc_17_allen_lines_1209 0 1.97
npc_17_allen/lines/053 npc_17_allen_lines_1209b 0 3.48
npc_17_allen/lines/102 npc_17_allen_lines_1209b 211.96 216.55
npc_17_allen/lines/209 npc_17_allen_lines_allenp1 304.1 305.04
npc_18_lance/lines/001 npc_18_lance_lines_lance01 0 9.23
npc_18_lance/11_introduction npc_18_lance_lines_lance01 0 9.23
npc_18_lance/lines/173 npc_18_lance_lines_lance01 586.1 590.45
npc_18_lance/lines/314 npc_18_lance_lines_lance02 638.68 642.11
npc_18_lance/lines/315 npc_18_lance_lines_lance03 0 4.49
npc_18_lance/lines/493 npc_18_lance_lines_lance02 0 3.93
npc_18_lance/lines/518 npc_18_lance_lines_redo1 0 4.75
npc_20_marlene/lines/001 npc_20_marlene_lines_marlene01 0 12.83
npc_20_marlene/11_introduction npc_20_marlene_lines_marlene01 0 12.83
npc_20_marlene/lines/179 npc_20_marlene_lines_marlene01 673.18 676.4
npc_20_marlene/lines/180 npc_20_marlene_lines_marlene02 0 4.15
npc_20_marlene/lines/333 npc_20_marlene_lines_marlene02 640.6 645.25
npc_20_marlene/lines/498 npc_20_marlene_lines_marlene03 635.88 638.4
npc_25_rex/hitokoto/crowd_cheer npc_25_rex_hitokoto_1217 143.59 144.775
npc_25_rex/hitokoto/crowd_laugh npc_25_rex_hitokoto_1217 144.78 146.46
npc_26_monica/hitokoto/open_n3 npc_26_monica_hitokoto_1217 56.15 58.36
npc_26_monica/hitokoto/open_c1 npc_26_monica_hitokoto_1217 58.36 59.49
'''.strip().split('\n')]
if __name__ == '__main__':
    X = {}
    for f, s, a, b in T:      # ffmpeg の -ss は 0.02 秒ほどずれるので、全部読んでから切る。端の 0.008 秒は音を絞る
        if s not in X: X[s] = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(next(O.rglob(s + '.mp3'))), '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)
        y = X[s][int(float(a) * 44100):int(float(b) * 44100)].copy(); r = np.linspace(0, 1, 353, dtype=np.float32); y[:353] *= r; y[-353:] *= r[::-1]
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', '44100', '-ac', '1', '-i', '-', '-b:a', '96k', str(A / f'{f}.mp3')], input=y.tobytes(), check=True)
    g = A / 'npc_11_kisaragi/01_greeting.mp3'      # 最後に次の台詞の「あら」が付いていた
    d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(g)], capture_output=True, text=True).stdout)
    if d > 5.5: t = g.with_suffix('.tmp.mp3'); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(g), '-to', '5.2', '-ac', '1', '-ar', '44100', '-b:a', '96k', str(t)], check=True); t.replace(g)
    print(len(T) + 1, '本')
