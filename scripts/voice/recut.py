"""切り分けた後、境目を手で直す。
python3 -I scripts/voice/recut.py <ID> <元の音声> <行番号>=<新しい境目（秒）> ...
行番号 n と n+1 の境目を動かす（n の終わり＝n+1 の始まり）。docs/voice/<ID>_lines_check.csv も直す。
"""
import sys, csv, subprocess, os
cid, orig = sys.argv[1], sys.argv[2]
moves = {int(a.split('=')[0]): float(a.split('=')[1]) for a in sys.argv[3:]}
p = f'docs/voice/{cid}_lines_check.csv'
rows = list(csv.DictReader(open(p, encoding='utf-8')))
by = {int(r['n']): r for r in rows}
touched = set()
for n, t in moves.items():
    by[n]['end'] = f'{t:.2f}'; touched.add(n)
    if n + 1 in by: by[n + 1]['start'] = f'{t:.2f}'; touched.add(n + 1)
out = f'public/assets/audio/voice/{cid}/lines'
for n in sorted(touched):
    r = by[n]
    if float(r['start']) >= float(r['end']): continue  # 声が無い行（録り直し待ち）は切らない
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', r['start'], '-to', r['end'], '-i', orig, '-ac', '1', '-b:a', '96k', os.path.join(out, f'{n:03d}.mp3')], check=True)
    r['heard'] = r['heard'].split('（')[0] + '（境目を手で直した）'
w = csv.DictWriter(open(p, 'w', newline='', encoding='utf-8'), fieldnames=rows[0].keys()); w.writeheader(); w.writerows(rows)
print('切り直し:', sorted(touched))
