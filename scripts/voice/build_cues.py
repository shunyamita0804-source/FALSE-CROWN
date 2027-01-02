#!/usr/bin/env python3
"""声のファイルの中で、2 文目からの声が始まる秒を測り、src/data/voice_cues.json に書く。

使い方：
  python3 scripts/voice/asr_all.py /tmp/asr.json     # 全部の声を書き起こす（sherpa-onnx と ReazonSpeech の型が要る。README.md）
  python3 scripts/voice/build_cues.py /tmp/asr.json

- 台詞の文（voice.json・voice_lines.json・announcer.json・tutorial_voice.json）を文で分け、書き起こしの文字の時刻と照らして、
  文の境目に近い「間」を選ぶ。次の文の声が始まる 0.05 秒前を、その文の始まりとする。
- 声を差し替えたら、必ず作り直す（前の声の秒のままだと、字幕の切り替えと、押した時に鳴り始める所がずれる）。
  tests/voice_cues.test.ts が、文の数と秒の並びを確かめる。
"""
import difflib, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / 'src/data'
load = lambda f: json.loads((D / f).read_text(encoding='utf-8'))


def split_line(text):
    """ui/lineSeq.ts の splitSentences と同じ分け方（台詞の箱）"""
    return [x.strip() for x in re.findall(r'[^。！？!?]+(?:[。！？!?]+[」』）)\]]*|$)', text) if x.strip()] or [text]


def split_sub(text):
    """ui/subSentences.ts の subSentences と同じ分け方（競技の説明）"""
    out, cur, depth, quote, i = [], '', 0, 0, 0
    while i < len(text):
        if text.startswith('[[', i): depth += 1; cur += '[['; i += 2; continue
        if text.startswith(']]', i): depth = max(0, depth - 1); cur += ']]'; i += 2; continue
        c = text[i]; cur += c
        if c in '「『（(【': quote += 1
        elif c in '」』）)】': quote = max(0, quote - 1)
        if depth == 0 and quote == 0 and c in '。！？!?':
            while i + 1 < len(text) and text[i + 1] in '」』）)】': i += 1; cur += text[i]
            while text.startswith(']]', i + 1): cur += ']]'; i += 2
            if cur.strip(): out.append(cur.strip())
            cur = ''
        i += 1
    if cur.strip(): out.append(cur.strip())
    return out or [text]


def clips():
    for c in load('announcer.json')['lines'].values(): yield f"audio/voice/host_observer/{c['file']}", c['text'], split_line
    hv = load('host_voice.json')
    for t, c in hv['lines'].items(): yield f"{hv['dir']}/{c['file']}", t, split_line
    tv = load('tutorial_voice.json')
    for m in tv['matches'].values():
        for c in m['steps'].values(): yield f"{m['dir']}/{c['file']}", c['text'], split_sub
    for c in load('voice.json')['characters'].values():
        for g in ('clips', 'extra'):
            for x in (c.get(g) or {}).values(): yield f"{c['dir']}/{x['file']}", x['text'], split_line
    for c in load('voice_lines.json')['characters'].values():
        for t, x in (c.get('lines') or {}).items(): yield f"{c['dir']}/{x['file']}", t, split_line


# 書き起こしが文の終わりを聞き落とし、計算では合わない声。波形で見た秒を使う（切り直したら見直す）
FIXED = {
    # 「よ、よろしくお願いします！ へへ、へへ……。」：「します」が書き起こしに出ない。笑いは 2.02 秒から
    'audio/voice/npc_24_watt/lines/046.mp3': [1.97],
}

names = {k: v['ja'] for k, v in load('npc_names.json')['characters'].items()}


def spoken(t):
    """声に出す文字だけにする（名前の差し込み口は名前に、印と記号は除く）"""
    def r(m):
        k, _, who = m.group(1).partition(':')
        n = names.get(who)
        return (n.get(k) or n['name']) if n else ''
    return re.sub(r'[\s…、。！？!?〜～ー・「」『』（）()\[\]♡♪]', '', re.sub(r'\{([^}]*)\}', r, t))


def cues(parts, a):
    """a：書き起こし（toks・times・segs・dur）→ 2 文目からの始まり"""
    texts = [spoken(p) for p in parts]
    full = ''.join(texts)
    segs = a['segs']
    if not segs: return None
    # 1 本まるごとの書き起こしは、長い声だと前の文が抜け落ちる。音のある区間ごとの書き起こしを使い、区間の中は等分する
    chars, times = [], []
    if a['parts']:
        for (s, e, _), txt in zip(segs, a['parts']):
            t = spoken(txt)
            for k, c in enumerate(t): chars.append(c); times.append(s + (e - s) * k / len(t))
    else:
        for tk, tm in zip(a['full'][1], a['full'][2]):
            for c in spoken(tk): chars.append(c); times.append(max(tm, segs[0][0]))
    t0, t1 = segs[0][0], segs[-1][1]
    anchors = [(0, t0)]
    for m in difflib.SequenceMatcher(None, full, ''.join(chars), autojunk=False).get_matching_blocks():
        for k in range(m.size): anchors.append((m.a + k, times[m.b + k]))
    anchors.append((max(1, len(full)), t1))
    # 声に出す文字の無い文（「……。」など）が混ざると位置が決まらない
    pos, at = [], 0
    for t in texts[:-1]: at += len(t); pos.append(at)
    est = []
    for p in pos:
        lo = max((x for x in anchors if x[0] < p), key=lambda x: x[0], default=(0, t0))
        hi = min((x for x in anchors if x[0] >= p), key=lambda x: x[0], default=(len(full), t1))
        f = (p - lo[0]) / max(1, hi[0] - lo[0])
        est.append(lo[1] + f * (hi[1] - lo[1]))
    gaps = [(x[1], y[0]) for x, y in zip(segs, segs[1:])]
    n, g = len(est), len(gaps)
    # 境目を順に間へ当てる（当てない時は見積もりの秒）。長い間ほど文の切れ目らしい
    INF = 1e9
    cost = lambda i, j: abs(min(max(est[i], gaps[j][0]), gaps[j][1]) - est[i]) - 0.35 * min(gaps[j][1] - gaps[j][0], 0.8)
    best = [[INF] * (g + 1) for _ in range(n + 1)]; back = {}
    for j in range(g + 1): best[0][j] = 0
    for i in range(1, n + 1):
        for j in range(g + 1):
            opt = [(best[i - 1][j] + 0.45, 'miss')]
            if j:
                opt.append((best[i][j - 1], 'skip'))
                c = cost(i - 1, j - 1)
                if c < 0.7: opt.append((best[i - 1][j - 1] + c, 'use'))
            best[i][j], back[i, j] = min(opt)
    out, i, j = [0.0] * n, n, g
    while i:
        w = back[i, j]
        if w == 'skip': j -= 1; continue
        out[i - 1] = max(gaps[j - 1][0], gaps[j - 1][1] - 0.05) if w == 'use' else est[i - 1]
        i -= 1
        if w == 'use': j -= 1
    prev = 0.0
    for k in range(n): out[k] = prev = min(max(out[k], prev), a['dur'] - 0.1)
    return [round(max(0, x), 2) for x in out]


if __name__ == '__main__':
    asr = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    out, miss, before = {}, [], load('voice_cues.json')['cues']
    for path, text, split in clips():
        parts = split(text)
        if len(parts) < 2: continue
        a = asr.get(path)
        c = FIXED.get(path) or (cues(parts, a) if a else None)
        if c is None and not a and len(before.get(path, [])) == len(parts) - 1: c = before[path]      # 調べ直していない声は前の秒のまま
        if c is None: miss.append(path); continue
        out[path] = c
    body = ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in sorted(out.items()))
    note = '声のファイルの中で、2 文目からの声が始まる秒。scripts/voice/build_cues.py が音源を測って作る（手で直さない。声を差し替えたら作り直す）。使う所は src/audio/voiceCue.ts'
    (D / 'voice_cues.json').write_text('{\n "note": ' + json.dumps(note, ensure_ascii=False) + ',\n "cues": {\n' + body + '\n }\n}\n', encoding='utf-8')
    print(len(out), 'clips', 'missing', len(miss), miss[:10])
