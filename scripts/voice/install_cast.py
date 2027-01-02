#!/usr/bin/env python3
"""切り分けた参加者の声（paste_cut.py の出力）をゲームに入れる。何度流してもよい。

  python3 scripts/voice/install_cast.py <切り分けのフォルダ> <まとめ/控え_照合用.json> <人の id …> [--reset]

- 一言集（hitokoto <鍵>）→ audio/voice/<人>/hitokoto/<鍵>.mp3 と voice_lines.json の hitokoto
- 基本の声（voice <区分>）→ 今のファイルを差し替え、voice.json の gain
- 自己紹介・開会式の一言（introductions・cer.r…）→ voice.json の extra（周回で増えた人は新しく作る）
- 台詞ごとの声 → 今のファイルがあれば差し替え、無ければ lines/<台本の ID>.mp3 を足して voice_lines.json の lines
- 台本の also（同じ文で使い回す別のファイル）・same（声は同じで字幕だけ違う文）も一緒に入れる
- --reset：その人の声を新しい声に作り直した時に使う。今回録っていない古い声は、表からもファイルからも外す（前の声と混ざらないように）。その台詞は字幕と一言集になる。
"""
import json, re, shutil, subprocess, sys
from collections import Counter
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
A = ROOT / 'public/assets/audio/voice'
reset = '--reset' in sys.argv
cut, keep, *who = [x for x in sys.argv[1:] if x != '--reset']
cut = Path(cut)
MAN = json.loads((cut / 'manifest.json').read_text(encoding='utf-8'))
KEEP = json.loads(Path(keep).read_text(encoding='utf-8'))
load = lambda n: json.loads((ROOT / f'src/data/{n}.json').read_text(encoding='utf-8'))
def save(n, o):      # 字下げは今のファイルのまま（差分を変えた行だけにする）
    p = ROOT / f'src/data/{n}.json'; old = p.read_text(encoding='utf-8'); ind = len(re.match(r'\{\n( *)', old).group(1))
    p.write_text(json.dumps(o, ensure_ascii=False, indent=ind) + ('\n' if old.endswith('\n') else ''), encoding='utf-8')
VL, VO, HK, LOCK = load('voice_lines'), load('voice'), load('hitokoto'), load('voice_lock')      # voice_lock：録音した台詞の控え。文を変えるとテストが止まる
MAXG = 4.0      # 息だけの小さい声（「……っ。」）を、ふつうの声と同じ大きさまでは上げない


def gain_of(r, m):      # 言葉のある小声（「……そっか。」）は聞こえる大きさまで上げる（8倍まで、音が割れない所まで）
    if m['gain'] <= MAXG or len(re.sub(r'\[[a-z]+\]|\W', '', r['text'])) < 3: return round(min(MAXG, m['gain']), 3)
    o = subprocess.run(['ffmpeg', '-i', str(cut / f"{r['id']}.mp3"), '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True).stderr
    top = 10 ** (-float(re.search(r'max_volume: (-?[\d.]+)', o).group(1)) / 20) * 0.95
    return round(max(MAXG, min(8.0, m['gain'], top)), 3)


for w in who:
    rows = [r for r in KEEP if r['who'] == w]; got = [r for r in rows if r['id'] in MAN and MAN[r['id']]['who'] == w]
    if reset and len([r for r in rows if r['sec'] == 'recast' and r['id'] not in MAN]): sys.exit(f'{w}：録り直しの残りがあるので、まだ --reset で入れない')
    C = VL['characters'].setdefault(w, {'dir': f'audio/voice/{w}/lines', 'source': '', 'lines': {}, 'expr': {}, 'hitokoto': {}})
    for k in ('lines', 'expr', 'hitokoto'): C.setdefault(k, {})
    B = VO['characters'].get(w); fresh, n = set(), Counter()
    def entries(f):      # このファイルを使っている表の行
        rel = f.split('/', 1)[1]
        for e in C['hitokoto'].values():
            if e['file'] == rel: yield e, False
        for t in ('lines', 'expr'):
            for e in C[t].values():
                if 'lines/' + e['file'] == rel: yield e, False
        for t in ('clips', 'extra') if B else ():
            for e in B[t].values():
                if e['file'] == rel: yield e, True
    def put(r, f):
        (A / f).parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(cut / f"{r['id']}.mp3", A / f); fresh.add(f)
    for r in got:
        m = MAN[r['id']]; g = gain_of(r, m)
        if m['text'] != r['text']: n['台本と文が違う'] += 1; continue
        kind, _, key = r['at'].partition(' ')
        ex = {'introductions': ('introduction', '11_introduction.mp3')}.get(kind) or (('ceremony', '16_ceremony.mp3') if kind.startswith('cer.r') else None)
        if ex:      # 自己紹介と開会式の一言は voice.json の extra（声は種類で引く）
            if not B: B = VO['characters'][w] = {'dir': f'audio/voice/{w}', 'partial': '一言集（voice_lines.json の hitokoto）とフルボイスで足りるので、汎用の10分類と勝敗・脱落などの追加ボイスは録っていない。持っているのは自己紹介と開会式だけ', 'clips': {}, 'extra': {}}
            e = {'file': ex[1], 'text': r['text'], 'gain': g, 'lufs': m['lufs']}
            if kind == 'introductions': nm = re.match(r'(.+?)(だ。|よ。|です。)', r['say']).group(1); e.update(text=re.sub(r'\{name:\w+\}', nm, r['text']), spokenName=nm)
            B['extra'][ex[0]] = e; put(r, f'{w}/{ex[1]}'); n['自己紹介・開会式'] += 1; continue
        files = ([r['file']] if r['file'] else []) + r['also']
        if kind == 'hitokoto':
            e = HK['characters'][w].get(key)
            if not e or e['t'] != r['text']: n['一言集の文が変わった'] += 1; continue
            f = f'{w}/hitokoto/{key}.mp3'; C['hitokoto'][key] = {'file': f'hitokoto/{key}.mp3', 'gain': g, 't': r['text']}
            if f not in files: files.append(f)
            n['一言集'] += 1
        elif not r['file']:
            f = f"{w}/lines/{r['id']}.mp3"; files.append(f); C['lines'][r['text']] = {'file': f"{r['id']}.mp3", 'gain': g}; n['台詞（新しい）'] += 1
        else: n['差し替え'] += 1
        src = next((C['lines'][t] for t in [r['text']] if t in C['lines']), None)
        for t in r['same']:
            if kind != 'hitokoto' and src: C['lines'][t] = dict(src)
        for f in files:
            put(r, f)
            k2 = f.rsplit('/', 1)[1][:-4]      # 同じ文を一言集のほかの鍵でも使う（「……そうか。」の普通の声と沈んだ声）。表に無い鍵も載せる
            if f == f'{w}/hitokoto/{k2}.mp3' and k2 not in C['hitokoto'] and HK['characters'][w].get(k2, {}).get('t') == r['text']: C['hitokoto'][k2] = {'file': f'hitokoto/{k2}.mp3', 'gain': g, 't': r['text']}; n['一言集（同じ文の鍵）'] += 1
            for e, basic in entries(f): e.update({'gain': g, 'lufs': m['lufs']} if basic else {'gain': g})
    if reset:
        for t in ('lines', 'expr', 'hitokoto'):
            pre = f'{w}/' if t == 'hitokoto' else f'{w}/lines/'
            old = [k for k, e in C[t].items() if pre + e['file'] not in fresh]
            for k in old: del C[t][k]
            n[f'外した古い声 {t}'] = len(old)
        if B:
            old = [(t, k) for t in ('clips', 'extra') for k, e in B[t].items() if f"{w}/{e['file']}" not in fresh]
            if old: print('  基本の声で録っていない物（古い声のまま残る）', old)
        for p in list((A / w).rglob('*.mp3')):
            f = str(p.relative_to(A))
            if f not in fresh and ('/lines/' in f or '/hitokoto/' in f): p.unlink(); n['消したファイル'] += 1
    lk = LOCK['lines'].setdefault(w, []); had = set(lk)
    if reset: lk[:] = [t for t in lk if t in C['lines']]
    lk += [t for t in C['lines'] if t not in had]
    if not lk: del LOCK['lines'][w]
    for k in ('lines', 'expr', 'hitokoto'):
        if not C[k]: del C[k]
    C['source'] = '2027-01 の収録（共有フォルダ voice_0102_record/今日の録音/音声/）' if reset or not C['source'] else C['source']
    print(w, dict(n), '未着', len(rows) - len(got))
save('voice_lines', VL); save('voice', VO); save('voice_lock', LOCK)
