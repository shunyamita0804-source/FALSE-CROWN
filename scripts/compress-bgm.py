#!/usr/bin/env python3
"""BGM（public/assets/audio/bgm/*.mp3）を 128kbps の mp3 に縮める（2026-12-23、公開データの 1GB 上限の対策）。
使い方: python3 -I scripts/compress-bgm.py [ファイル名 ...] （--dry で一覧だけ。名前を渡さなければ全部を見る）
- 新しい曲を足した後に走らせる。平均 180kbps 以上の曲だけを縮める（縮め済み・もともと軽い曲を二度縮めて音を悪くしない）
- 長さ（サンプル数）が元と同じ時だけ置き換える。ループ専用音源のつなぎ目をずらさないため
- m4a は触らない（つなぎ目の扱いが違い、すでに 170kbps 前後）
- 縮めた後は python3 -I scripts/level-bgm.py で音量の倍率を書き直す
"""
import os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

BGM = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'audio', 'bgm')
MIN_KBPS = 180


def samples(p):
    """音にした時の長さ（1 チャンネルのサンプル数）と、サンプルレート"""
    sr = int(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', p],
                            capture_output=True, text=True, check=True).stdout.strip().split(',')[0])
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-map', '0:a:0', '-ac', '1', '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return len(raw) // 2, sr


def convert(name, dry):
    p = os.path.join(BGM, name)
    n, sr = samples(p)
    a = os.path.getsize(p)
    kbps = a * 8 / (n / sr) / 1000
    if kbps < MIN_KBPS:
        return name, 'そのまま', kbps, a, a
    if dry:
        return name, '縮める', kbps, a, a
    tmp = p + '.tmp.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', p, '-map', '0:a:0', '-map_metadata', '0', '-c:a', 'libmp3lame',
                    '-b:a', '128k', '-compression_level', '0', '-id3v2_version', '3', tmp], check=True)
    m, _ = samples(tmp)
    b = os.path.getsize(tmp)
    if m != n or b >= a:
        os.remove(tmp)
        return name, f'そのまま（長さが違う {n} → {m}）' if m != n else 'そのまま', kbps, a, a
    os.replace(tmp, p)
    return name, '縮めた', kbps, a, b


def main():
    dry = '--dry' in sys.argv
    names = [x for x in sys.argv[1:] if not x.startswith('--')] or sorted(f for f in os.listdir(BGM) if f.endswith('.mp3'))
    with ThreadPoolExecutor(os.cpu_count()) as ex:
        rows = list(ex.map(lambda n: convert(n, dry), names))
    for name, st, kbps, a, b in rows:
        print(f'{name:40s} {kbps:5.0f}kbps {a / 1e6:6.2f}MB → {b / 1e6:6.2f}MB {st}')
    print(f'合計 {sum(r[3] for r in rows) / 1e6:.1f}MB → {sum(r[4] for r in rows) / 1e6:.1f}MB')


if __name__ == '__main__':
    main()
