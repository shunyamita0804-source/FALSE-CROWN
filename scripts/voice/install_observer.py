#!/usr/bin/env python3
"""切り分けたオブザーバーの声（paste_cut.py の出力）をゲームに入れる（2027-01-02）。何度流しても同じ結果になる。

  python3 scripts/voice/install_observer.py <切り分けのフォルダ> <台本フォルダ/控え_照合用.json>

行の「字幕の場所」（at）で入れ先を決める：
- announcer … 録り直し。同じファイルを差し替える（match_intro の同じファイルも）
- <競技>.<段階> … 競技の説明。src/data/tutorial_voice.json の matches
- tut.pNN.* … 奈落マッチの説明（文字の説明に付ける声。textGuide）
- ほか … 放送・朝の一言・案内・脱落の発表。src/data/host_voice.json
字幕も一緒に直す文（record_plan.json の newText・rerecord の newText）は、声と同じ文を表に書く。入れた後は asr_all.py → build_cues.py で文の切れ目を測り直す。
"""
import json, os, re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
A = ROOT / 'public/assets'
cut, keep = Path(sys.argv[1]), json.load(open(sys.argv[2], encoding='utf-8'))
MAN = json.load(open(cut / 'manifest.json', encoding='utf-8'))
PLAN = json.load(open(Path(__file__).parent / 'record_plan.json', encoding='utf-8'))
NEW = {r['file']: r['newText'] for r in PLAN['rerecord'] if r.get('newText')}
def load(n): return json.load(open(ROOT / f'src/data/{n}.json', encoding='utf-8'))
def save(n, o): (ROOT / f'src/data/{n}.json').write_text(json.dumps(o, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

an, intro, tv, hv = load('announcer'), load('match_intro'), load('tutorial_voice'), load('host_voice')
hv['note'] = 'オブザーバーの放送・朝の一言・会場への案内・脱落の発表・生活棟の案内の声（2027-01-02 録音、src/audio/hostVoice.ts）。lines は日本語の文（差し込み前の元の文。脱落の発表だけは名前を入れた文）→ 音源と gain。scripts/voice/install_observer.py が書く'
def put(src, path):
    (A / path).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, A / path)

n = dict.fromkeys(('録り直し', '説明', '奈落の説明', '放送'), 0)
rows = [r for r in keep if r['who'] == 'host_observer']
order = {}
for r in rows:
    m = re.fullmatch(r'([a-z]+)\.(\w+)', r['at'])
    if m: order.setdefault(m.group(1), []).append(m.group(2))
for r in rows:
    m = MAN.get(r['id'])
    if not m or m['text'] != r['text']: continue
    src, g = cut / f"{r['id']}.mp3", {'gain': m['gain'], 'lufs': m['lufs']}
    if r['file']:
        for f in [r['file']] + r['also']:
            put(src, 'audio/voice/' + f)
            text = NEW.get(r['file'])
            for c in list(an['lines'].values()):
                if f'host_observer/{c["file"]}' == f: c.update(g, **({'text': text} if text else {}))
            for grp in (intro['day'], intro['kind'], {'g': intro['gathered']}):
                for c in grp.values():
                    if c['file'] == 'audio/voice/' + f: c.update(g)
        n['録り直し'] += 1; continue
    for text in [r['text']] + r['same']:
        t = re.fullmatch(r'tut\.(p\d\d)\.(\w+)', r['at']); s = re.fullmatch(r'([a-z]+)\.(\w+)', r['at'])
        if t:
            mid, k = t.groups()
            M = tv['matches'].setdefault(mid, {'dir': f'audio/voice/gm/{mid}', 'note': '奈落マッチの説明（2027-01-02 の収録）。key はその字幕の ui.json のキー', 'textGuide': True, 'steps': {}})
            f = f"{['p1', 'p2', 'p3', 'p4', 'practice'].index(k) + 2:02d}_{k}.mp3"
            put(src, f"{M['dir']}/{f}"); M['steps'][k] = {'file': f, 'text': text, **g, 'key': r['at']}; n['奈落の説明'] += 1
        elif s and (s.group(1) in order and len(order[s.group(1)]) > 1 and s.group(1) not in ('merge', 'lnt', 'wing')):
            mid, k = s.groups()
            M = tv['matches'].setdefault(mid, {'dir': f'audio/voice/gm/{mid}', 'note': '2027-01-02 の収録', 'steps': {}})
            nt = PLAN['newText'].get(f'{mid}.{k}')
            old = M['steps'].get(k, {}).get('file')
            f = old or f'{order[mid].index(k) + 1:02d}_{k}.mp3' if mid != 'cin' else old or f'n{order[mid].index(k) + 1:02d}_{k}.mp3'
            put(src, f"{M['dir']}/{f}"); M['steps'][k] = {'file': f, 'text': nt['text'] if nt else text, **g}; n['説明'] += 1
        else:
            if r['at'].startswith('story_events S01P:'): text = text.replace('脱落者は、', '脱落者は')
            f = f"{r['id']}.mp3"; put(src, f"{hv['dir']}/{f}"); hv['lines'][text] = {'file': f, **g}; n['放送'] += 1
for mid, M in tv['matches'].items():      # 段階の並びを説明の画面とそろえる（足した分は後ろに付くだけでもよいが、読みやすさのため）
    if mid in order: M['steps'] = dict(sorted(M['steps'].items(), key=lambda kv: order[mid].index(kv[0]) if kv[0] in order[mid] else -1))
for k, o in (('announcer', an), ('match_intro', intro), ('tutorial_voice', tv), ('host_voice', hv)): save(k, o)
print(n, '未着', sum(1 for r in rows if r['id'] not in MAN))
