#!/usr/bin/env python3
"""録音の台本を、いまの main の字幕から作る（1/2 の録音用、2026-12-24）。

  python3 scripts/voice/record_script.py build <出力フォルダ>   台本を作る（何度でも作り直せる）
  python3 scripts/voice/record_script.py check <出力フォルダ>   前に作った台本を、いまの字幕と 1 文ずつ照らし合わせる

台本の文は手で直さない。字幕（src/data・src/locales・説明の画面）を直して build し直す。
字幕からは決められないこと（録り直す音源、読み方、録らない物、録る順番）だけ record_plan.json に書く。
決まり（2027-01-02 本人）：フルボイスは個室の場面だけ。ほかは一言集の種類を増やして、合う物を鳴らす。
オープニング・エンディング・テレビの番組は、クレジットが残れば最後に録る。どの場面をどの区分に入れるか・外すかは record_plan.json の scope。
"""
import csv, hashlib, json, os, re, subprocess, sys, tempfile
from collections import Counter, OrderedDict, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
D = os.path.join(REPO, 'src/data/')
ASSETS = os.path.join(REPO, 'public/assets/')
PLAN = json.load(open(os.path.join(HERE, 'record_plan.json'), encoding='utf-8'))
_cache = {}


def J(name):
    """src/data/<name>.json（loc: で始まれば src/locales/ja/）"""
    if name not in _cache:
        p = os.path.join(REPO, 'src/locales/ja', name[4:] + '.json') if name.startswith('loc:') else D + name + '.json'
        _cache[name] = json.load(open(p, encoding='utf-8'))
    return _cache[name]


def src(path):
    return open(os.path.join(REPO, path), encoding='utf-8').read()


NAMES = {k: v['ja']['short'] for k, v in J('npc_names')['characters'].items()}
HOST = 'host_observer'
SPEAKER = {**NAMES, HOST: 'オブザーバー', **PLAN['studio']}
CAST = [c for c in NAMES if c not in PLAN['outCast']]
SECOND = PLAN['secondCast']
YOU = dict(re.findall(r"\n  (npc_\w+): '([^']*)',", src('src/npc/speech.ts').split('const YOU')[1].split('};')[0]))
CEREMONY = re.findall(r"who: '(npc_\w+)', text: t\('(cer\.\w+)'\)", src('src/ui/ceremony.ts'))
UI = J('loc:ui')
LINES = J('voice_lines')['characters']
BASIC = J('voice')['characters']
HITOKOTO = J('hitokoto')['characters']


# ---------------- 録音があるか ----------------

def tpl(k):
    return re.compile('^' + '.*?'.join(re.escape(p) for p in re.split(r'\{[^}]*\}', k)) + '$')


def plain(t):
    """声を比べる時の文（[[強調]] と改行の違いは無視）"""
    return re.sub(r'\s+', '', t.replace('[[', '').replace(']]', ''))


def recorded_index():
    out = {}
    for c in CAST:
        keys, v = set(), LINES.get(c, {})
        keys |= {k for k, cl in v.get('lines', {}).items() if os.path.exists(f"{ASSETS}{v['dir']}/{cl['file']}")}
        b = BASIC.get(c, {})
        for g in ('clips', 'extra'):
            keys |= {cl['text'] for cl in b.get(g, {}).values() if os.path.exists(f"{ASSETS}{b['dir']}/{cl['file']}")}
        out[c] = (keys, [tpl(k) for k in keys if '{' in k])
    host = {plain(v['text']) for v in J('announcer')['lines'].values()}
    for m in J('tutorial_voice')['matches'].values():
        if m.get('recorded') is not False:
            host |= {plain(s['text']) for s in m['steps'].values()}
    out[HOST] = (host, [])
    return out


REC = recorded_index()


def is_recorded(who, t):
    keys, tp = REC.get(who, ((), ()))
    return (plain(t) if who == HOST else t) in keys or any(r.match(t) for r in tp)


# ---------------- 読み上げ文 ----------------

def fixed_names(t):
    return re.sub(r'\{(?:short|name|nameS):(\w+)\}', lambda m: NAMES.get(m.group(1), ''), t)


SUBTITLE_ONLY = re.compile(r'\{(?!player\}|you\}|chan\}|short\}|name\}|item\}|gone\}|I\})[^}]*\}')


def reading(who, t):
    """画面の字幕 → ElevenLabs に貼る文。主人公の名前は読めないので外すか「あなた」などに替える"""
    if t in PLAN['reading']:
        return PLAN['reading'][t]
    you = 'お客様' if who == HOST else YOU.get(who, 'あなた')
    t = fixed_names(t).replace('[[', '').replace(']]', '').replace('\n', '')
    t = t.replace('{name}様', '{player}様') if who == HOST else t.replace('{short}', NAMES.get(who, '')).replace('{name}', NAMES.get(who, ''))
    t = t.replace('{gone}さん', 'あの人').replace('{gone}', 'あの人').replace('{item}', 'それ')
    hero = r'\{(?:player|you)\}(?:\{chan\}|さん|くん|ちゃん|様|君)?'
    # 呼びかけは読まない。「おかえり、〇〇！」→「おかえり！」、「〇〇さん、見てる？」→「見てる？」
    t = re.sub(r'、' + hero + r'(?=[。！？]|……|$)', '', t)
    t = re.sub(r'(^|[。！？…「\s])' + hero + r'(?:[、。！？]\s*|(?=……)|$)', r'\1', t)
    t = re.sub(r'、' + hero + r'、', '、', t)
    t = re.sub(hero, you, t)                                                            # 文の途中は「あなた」など
    # オブザーバーの（）は説明の一部なので読む。人の台詞の（）はト書きなので読まない
    t = re.sub(r'（([^）]*)）', r'、\1', t) if who == HOST else re.sub(r'（[^）]*）', '', t)
    if who == HOST:
        t = t.replace('・ブロー', 'ブロー').replace('＆', 'アンド')
    t = numbers(t)
    if who == HOST:
        t = re.sub(r'(?<![A-Za-z])([ABK])(?![A-Za-z])', lambda m: {'A': 'エー', 'B': 'ビー', 'K': 'キング'}[m.group(1)], t)
    for a, b in PLAN['kana']:
        t = re.sub(('(?<![一二三四五六七八九十百千第])' if a[0] in '一二三四五六七八九十' else '') + a, b, t)      # 十二人・二十一日 の中は開かない
    for a, b in (('……。', '……'), ('、。', '。'), ('、、', '、'), ('。。', '。'), ('、！', '！'), ('、？', '？'), ('――', '……'), ('　', ' ')):
        t = t.replace(a, b)
    t = re.sub(r'…{3,}', '……', re.sub(r'([？！])\s*。', r'\1', t))
    return re.sub(r'^[？！、。\s]+', '', t.strip())


# ---- 数字：算用数字のままだと読みが揺れる（「一点」「三本」）ので、数え方ごとかなに開く ----
TSU = ['', 'ひとつ', 'ふたつ', 'みっつ', 'よっつ', 'いつつ', 'むっつ', 'ななつ', 'やっつ', 'ここのつ']
DAY = {1: 'いちにち', 2: 'ふつか', 3: 'みっか', 4: 'よっか', 5: 'いつか', 6: 'むいか', 7: 'なのか', 8: 'ようか', 9: 'ここのか', 10: 'とおか'}
KANJI = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']
KANA = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう']
SMALL = {1: 'いっ', 6: 'ろっ', 8: 'はっ', 0: 'じゅっ'}
# つまる数え方（いってん・はって）。つまる数の一の位と、数え方の読み。漢字とかなが混ざると（「いっ回」）読みが揺れるので、全部かなにする
COUNTER = {'点': ((1, 8, 0), 'てん'), '回': ((1, 6, 8, 0), 'かい'), '個': ((1, 6, 8, 0), 'こ'), '周': ((1, 8, 0), 'しゅう'), '手': ((1, 8, 0), 'て'), '歳': ((1, 8, 0), 'さい'),
           'セット': ((1, 8, 0), 'セット'), 'か月': ((1, 6, 8, 0), 'かげつ')}
VOICED = {'本': ('ほん', 'ぽん', 'ぼん'), '票': ('ひょう', 'ぴょう', 'びょう'), '分': ('ふん', 'ぷん', 'ぷん'), '階': ('かい', 'かい', 'がい')}


def num(n):
    """漢数字（0 はゼロ）"""
    if n == 0:
        return 'ゼロ'
    out = ''
    for div, unit in ((10000, '万'), (1000, '千'), (100, '百'), (10, '十')):
        d, n = divmod(n, div)
        if d:
            out += (num(d) if div == 10000 else KANJI[d] if d > 1 else '') + unit
    return out + KANJI[n]


def counted(m):
    n, c = int(m.group(1)), m.group(2) or ''
    last, ten = n % 10, n // 10 % 10
    tens = (num(n // 100 * 100) if n >= 100 else '') + ((KANA[ten] if ten > 1 else '') + 'じゅう' if ten else '')
    if c == '人':
        return {1: 'ひとり', 2: 'ふたり'}.get(n, tens + 'よにん' if last == 4 else num(n) + '人')
    if c == 'つ' and 0 < n < 10:
        return TSU[n]
    if c in ('日', '日目') and n in DAY:
        return DAY[n] + c[1:]
    if c == '時' and last in (4, 7, 9):
        return tens + {4: 'よじ', 7: 'しちじ', 9: 'くじ'}[last]
    if c == '歳' and n == 20:
        return 'はたち'
    head = (num(n // 100 * 100) if n >= 100 else '') + (KANA[ten] if ten > 1 else '')      # 20 → 「に」＋「じゅっ」
    if c in COUNTER and n and last in COUNTER[c][0] and (last or ten):
        return (tens if last else head) + SMALL[last] + COUNTER[c][1]
    if c in VOICED and n:
        a, b, d = VOICED[c]
        if last in SMALL:
            return (head if last == 0 else tens) + SMALL[last] + b
        if last == 3 or (c == '分' and last == 4):
            return tens + {3: 'さん', 4: 'よん'}[last] + (d if last == 3 else 'ぷん')
    return num(n) + c


def numbers(t):
    t = t.translate(str.maketrans('０１２３４５６７８９＋', '0123456789+'))
    t = re.sub(r'(?<=[^\x00-\x7f]) +(?=[\d+−A-Z])|(?<=[\dA-Z]) +(?=[^\x00-\x7f])', '', t)      # 字幕の「1 枚」「A の扉」の空き
    t = re.sub(r'(\d+)[〜～](\d+)', r'\1から\2', t)
    t = re.sub(r'(\d+)×(\d+)', r'\1かける\2', t)
    t = re.sub(r'(\d{1,2}):(\d\d)', lambda m: m.group(1) + '時' + ('' if m.group(2) == '00' else str(int(m.group(2))) + '分'), t)
    t = re.sub(r'\+(?=\d)', 'プラス', t)
    t = re.sub(r'[−－-](?=\d)', 'マイナス', t)
    t = re.sub(r'(\d+)\.(\d+)', lambda m: num(int(m.group(1))) + 'てん' + ''.join(KANJI[int(x)] or 'ゼロ' for x in m.group(2)), t)
    t = t.replace('3メダル', 'サンメダル')
    return re.sub(r'(\d+)(日目|セット|か月|[人つ日時歳点回個周手本票分階])?', counted, t)


def speakable(t):
    return bool(re.search(r'[ぁ-んァ-ヶ一-龥]', re.sub(r'\{[^}]*\}|（[^）]*）', '', t)))


# ---------------- 台本に入れる行 ----------------

rows, sub_only, seen = [], [], set()
dropped = Counter()                       # 録らないと決めた場面（scope の区分が空）の本数


def scoped(sec, who, where):
    """場面の名前から、録る区分を決める。録らない場面は None"""
    if who == HOST or sec not in PLAN['scopeFrom']:
        return sec
    for pat, to in PLAN['scope']:
        if re.search(pat, where):
            return to or None
    PROBLEMS.append(f'録る区分が決まっていない場面：{where}（record_plan.json の scope に足す）')
    return None


def add(sec, who, where, text, at, key='', file='', force=False, read=None, note=''):
    """force：録音があっても入れる（録り直し）"""
    if who not in SPEAKER or who in PLAN['outCast'] or not isinstance(text, str) or not speakable(text):
        return
    if (who, text) in seen:
        dup = next((r for r in rows if r['who'] == who and r['text'] == text), None)
        if dup and file and file != dup['file']:
            dup['also'].append(file)      # 同じ文は 1 回だけ録り、両方の場所に入れる
        return
    if not force and is_recorded(who, text):
        return
    sec = scoped(sec, who, where)
    if not sec:
        dropped[where] += 1
        seen.add((who, text))
        return
    if read is None and SUBTITLE_ONLY.search(fixed_names(text)) and text not in PLAN['reading']:
        seen.add((who, text))
        sub_only.append(dict(sec=sec, who=who, where=where, text=text, at=at))
        return
    say = read if read is not None else reading(who, text)
    if not speakable(say):
        return
    seen.add((who, text))
    twin = next((r for r in rows if r['who'] == who and r['say'].rstrip('。') == say.rstrip('。')), None)
    if twin:                              # 字幕は違うが読む文は同じ（「〇〇くん」と「〇〇ちゃん」など）。1 回だけ録り、両方の字幕に付ける
        twin['same'].append(text)
        if file and file != twin['file']:
            twin['also'].append(file)
        return
    rows.append(dict(sec=sec, who=who, where=where, text=text, say=say, at=at, key=key, file=file, also=[], same=[], note=note))


def walk(o, at, hit, skip=()):
    """{s|speaker|by: 人, t|text: 文} を全部たどる"""
    if isinstance(o, dict):
        who, t = o.get('s', o.get('speaker')), o.get('t', o.get('text'))
        if isinstance(who, str) and isinstance(t, str):
            hit(who, t, at, o)
        for k, v in o.items():
            if k not in skip:
                walk(v, f'{at}/{k}', hit, skip)
    elif isinstance(o, list):
        for i, v in enumerate(o):
            walk(v, f'{at}/{v["id"] if isinstance(v, dict) and isinstance(v.get("id"), str) else i}', hit, skip)


def own(o, at, out, skip):
    """話す人が鍵になっている所：その人の文（s が無い行）を集める"""
    if isinstance(o, str):
        out.append((at, o))
    elif isinstance(o, dict):
        if 's' in o:
            return
        if isinstance(o.get('t'), str):
            out.append((at, o['t']))
            return
        for k, v in o.items():
            if k not in skip:
                own(v, f'{at}/{k}', out, skip)
    elif isinstance(o, list):
        for v in o:
            own(v, at, out, skip)


def by_person(sec, where, table, at, skip=()):
    for who, o in table.items():
        if who in SPEAKER:
            out = []
            own(o, f'{at}/{who}', out, skip)
            for p, t in out:
                add(sec, who, where, t, p)


def variants(t):
    """［男の主人公の時|女の主人公の時］を 2 つの文に分ける"""
    if '|' not in t:
        return [t]
    return list(OrderedDict.fromkeys(re.sub(r'[［\[]([^|］\]]*)\|([^］\]]*)[］\]]', lambda m: m.group(i), t) for i in (1, 2)))


FIRST = ('自己紹介', '開会式の反応', '有名人への一言', '仲良くなった後のあいさつ', '朝のあいさつ')


# ---- 録り直し ----
def rerecord():
    TV = {f"{m['dir']}/{s['file']}": (s['text'], f'tutorial_voice {i}.{k}') for i, m in J('tutorial_voice')['matches'].items() for k, s in m['steps'].items()}
    for k, v in J('announcer')['lines'].items():
        TV[f"{J('announcer')['dir']}/{v['file']}"] = (v['text'], f'announcer {k}')
    mi = J('match_intro')
    for g in ('day', 'kind'):
        for k, v in mi[g].items():
            TV.setdefault(v['file'], (v['text'], f'match_intro {g}.{k}'))
    for r in PLAN['rerecord']:
        who, f = r['who'], r['file']
        if who == HOST:
            hit = TV.get(f'audio/voice/{f}')
        elif '/hitokoto/' in f:
            k = os.path.basename(f)[:-4]
            hit = (HITOKOTO[who][k]['t'], f'hitokoto {k}') if k in HITOKOTO.get(who, {}) else None
        else:
            v = LINES.get(who, {})
            hit = next(((t, 'voice_lines') for t, cl in v.get('lines', {}).items() if f"{v['dir']}/{cl['file']}" == f'audio/voice/{f}'), None)
            if not hit:
                b = BASIC.get(who, {})
                hit = next(((cl['text'], f'voice {k}') for g in ('clips', 'extra') for k, cl in b.get(g, {}).items() if f"{b['dir']}/{cl['file']}" == f'audio/voice/{f}'), None)
        if not hit:
            PROBLEMS.append(f"録り直しの音源が見つからない：{SPEAKER[who]} {f}")
            continue
        note = r['why'] + (f"。組み込む時に字幕も「{r['newText']}」に直す" if r.get('newText') else '')
        text = hit[0]
        say = reading(who, r['newText']) if r.get('newText') else None
        if r.get('tone'):                 # 読み方の指定（[soft] など）。録り直しの向きがはっきりしている時だけ
            say = f"{r['tone']} {say or reading(who, text)}"
        add(r.get('sec', 'fix'), who, r['where'], text, hit[1], file=f, force=True, read=say, note=note)


# ---- オブザーバー ----
def observer(guides):
    skip = set(PLAN['skipGuides'])
    used = [i for d in J('lineup')['daily'].values() if isinstance(d, list) for i in d]
    for day, ids in ((k, v) for k, v in J('lineup')['daily'].items() if isinstance(v, list)):
        for mid in ids:
            if mid in skip:
                continue
            g = guides.get(mid)
            if not g:
                PROBLEMS.append(f'説明が読めない競技：DAY{day} {mid}')
                continue
            for s in g['steps']:
                if s['text']:
                    new = PLAN['newText'].get(f"{mid}.{s['id']}")
                    if new and new['was'] != s['text']:
                        PROBLEMS.append(f"字幕が変わったので record_plan.json の newText を見直す：{mid}.{s['id']}「{s['text']}」")
                        new = None
                    add('day5' if day == '5' else 'rules', HOST, f"DAY{day} {g['name']} の説明「{s['title'].splitlines()[0]}」", s['text'], f"{mid}.{s['id']}", key=f"{mid}.{s['id']}",
                        read=reading(HOST, new['text']) if new else None, note=f"組み込む時に字幕も「{new['text']}」に直す" if new else '')
    for mid in PLAN['abyssGuides']:
        for k in ('p1', 'p2', 'p3', 'p4', 'practice'):
            t = UI.get(f'tut.{mid}.{k}')
            if t and not J('tutorial_voice')['matches'].get(mid):
                add('abyssRules', HOST, f"奈落マッチ {UI.get(f'eng.{mid}.name', mid)} の説明", t, f'tut.{mid}.{k}', key=f'{mid}.{k}')
    for r in PLAN['hostKeys']:
        t = J('loc:' + r['table']).get(r['key'])
        if t is None:
            PROBLEMS.append(f"字幕が無くなった：{r['table']} {r['key']}")
            continue
        add('hostDay', HOST, r['where'], t, r['key'], key=r['key'])
    def ev(who, t, at, o):
        if who == HOST:
            sec, eid = 'hostDay', at.split('/')[1]
            if eid in PLAN['skipStory']:
                return
            add(sec, HOST, '毎朝の一言・奈落マッチの後・決勝の前' if not eid.startswith('I') else '隠しルートの出来事', t, f'story_events {at}')
    walk(J('story_events')['events'], '', ev)
    for name, sec, where in (('drama_1223', 'hostDay', '揉め事の放送・問い合わせ'), ('tvshow', 'hostDay', '合コンの夜の放送')):
        walk(J(name), '', lambda who, t, at, o: who == HOST and add(sec, HOST, where, t, f'{name} {at}'), ())
    P = J('night_events')['petition']
    for k in ('obsAsk', 'obsFew', 'obsOk', 'obsNone'):
        add('hostDay', HOST, '奈落棟の嘆願の返事', P[k], f'night_events petition.{k}')
    walk(J('wing_tour'), '', lambda who, t, at, o: who == HOST and add('hostTour', HOST, '生活棟の初めての案内', t, f'wing_tour {at}'))
    walk(J('ending_hero'), '', lambda who, t, at, o: who == HOST and add('ending', HOST, '授賞式', t, f'ending_hero {at}'))
    for who in CAST:
        add('hostName', HOST, '脱落の発表（{eliminated} に名前が入る。名前ごとに1本）', f'本日の脱落者は、{NAMES[who]}です。', f'story_events S01P:{who}', key=f'eliminated:{who}', note='今の字幕は「本日の脱落者は{eliminated}です。」。名前ごとに声を選ぶ小さな作りが要る')


# ---- フルボイスの場面（audio/voiceScope.ts と同じ範囲） ----
def full_scope():
    # 誕生日会を言い出す順番の人（core/birthday.ts）。順番の外の人は、この人たちが棟に1人もいない時だけの代役
    FIRST_ORG = re.findall(r"'(npc_\w+)'", src('src/core/birthday.ts').split('const ORGANIZERS')[1].split(']')[0].split('=')[1])
    I = J('introductions')['entries']
    F = J('fame')

    def put(sec, who, where, t, at):
        add(sec if sec == 'rareHost' else ('cast2a' if where in FIRST or sec == 'toCast2' or 'の自己紹介' in where or '自己紹介の後' in where else 'cast2b') if who in SECOND else sec, who, where, t, at)
    for who, e in I.items():
        if who in SPEAKER:
            put('full', who, '自己紹介', fixed_names(e['text']), f'introductions {who}')
    for who, k in CEREMONY:
        if who in SPEAKER:
            put('full', who, '開会式の反応', UI[k], k)
    for subj, lst in F['reactions'].items():
        sec = 'toCast2' if subj in SECOND else 'full'
        sn = '主人公' if subj == 'hero' else NAMES.get(subj, subj)
        if subj in PLAN['outCast']:
            continue
        for r in lst:
            put(sec, r['by'], f'{sn}の自己紹介への反応', r['text'], f'fame reactions.{subj}')
            if r.get('reply') and r['by'] not in PLAN['outCast']:
                put('full', subj, f"自己紹介の後、{NAMES[r['by']]}への返し", r['reply'], f'fame reactions.{subj}.reply')
    for lvl, d in F['generic'].items():
        for who, t in d.items():
            put('full', who, '有名人への一言', t, f'fame generic.{lvl}')
    for subj, sc in F['scenes'].items():
        if subj in PLAN['outCast']:
            continue
        for st in sc['steps']:
            for sp, l in st['lines'].items():
                put('toCast2' if subj in SECOND else 'full', subj if sp == '$subject' else sp, f'{NAMES[subj]}の自己紹介の後の掛け合い', l['text'], f'fame scenes.{subj}')
    # 主人公の職業への反応（自己紹介の時に毎回出る）
    for job, lst in J('job_reactions')['intro'].items():
        for x in lst:
            if x['by'] in SPEAKER:
                put('full', x['by'], '主人公の職業への反応', x['text'], f'job_reactions intro.{job}')
    AN = J('arrow_night')
    for who, s in AN['styles'].items():
        for k, v in s['lines'].items():
            put('arrow', who, 'アロー・ナイト', v['t'], f'arrow_night {k}')
    for k, v in AN['host'].items():
        put('arrow', 'npc_09_asahina', 'アロー・ナイトの司会', v['t'], f'arrow_night host.{k}')
    for g in ('hand', 'standby', 'hostBy', 'handLines'):
        for who, o in AN[g].items():
            for v in ([o] if 't' in o else o.values()):
                put('arrow', who, 'アロー・ナイト', v['t'], f'arrow_night {g}')
    B = J('birthday')
    for g, where in (('react', '誕生日を祝われた時'), ('organizers', '誕生日会の言い出し')):
        for who, o in B[g].items():
            out = []
            own(o, f'birthday {g}.{who}', out, ('q',))
            for p, t in out:
                put('rareHost' if g == 'organizers' and who not in FIRST_ORG else 'full', who, where, t, p)
    for who, p in J('life')['people'].items():
        if who in SPEAKER:
            walk(p.get('night'), f'life night.{who}', lambda s, t, at, o: put('full', s, '個室の夜', t, at))
            for k in ('refuse', 'again', 'fav'):
                for t in [x for x in (p.get('night') or {}).get(k, []) if isinstance(x, str)][:1]:
                    put('full', who, '個室の夜', t, f'life night.{who}.{k}')
    N = J('night_events')
    for ev, where in (('bluff', '夜のはったり勝負'), ('petition', '奈落棟の嘆願'), ('radio', '夜のラジオごっこ')):
        for g, o in N[ev].items():
            if isinstance(o, dict) and g != 'tell':      # tell は「嘘をつく時、〜する」という癖の説明（地の文）。台詞ではない
                own({w: v for w, v in o.items() if w in SPEAKER}, f'night_events {ev}.{g}', lst := [], ())
                for p, t in lst:
                    w = p.split('/')[1]
                    put('rareHost' if g == 'by' and w not in N[ev]['hosts'] else 'full', w, where, t, p)
    L = J('lover')
    for who, o in L['people'].items():
        if who in SPEAKER:
            out = []
            own(o, f'lover {who}', out, ('answers', 'intro', 'a', 'b', 'c', 'e', 'partner'))
            for p, t in out:
                put('full', who, '恋人の場面', t, p)
            walk(o, f'lover {who}', lambda s, t, at, _o: put('full', s, '恋人の場面', t, at))
    for who, o in L['tease'].items():
        if who in SPEAKER:
            put('full', who, '恋人ができた時の一言', o['t'], 'lover tease')
    walk(J('story_events')['events'], 'story_events', lambda s, t, at, o: s in NAMES and put('full', s, '秘密の出来事', t, at))
    for eid, e in J('talk_events')['events'].items():
        if eid.startswith('spec_'):
            walk(e, f'talk_events {eid}', lambda s, t, at, o: put('full', s, '特別な会話イベント', t, at))
    # 会話の入口と出口（any で鳴る）
    for who, o in J('greet_close')['characters'].items():
        for k, v in o.items():
            for x in v if isinstance(v, list) else [v]:
                if isinstance(x, dict) and x.get('ja'):
                    put('full', who, '仲良くなった後のあいさつ', x['ja'], f'greet_close {k}')
    for who, p in J('life_morning')['people'].items():
        for t in p.get('greet', []):
            put('full', who, '朝のあいさつ', t, 'life_morning greet')
    # 主人公の性別・双子の片方がいない時に差し替わる文
    scope = {(r['who'], r['text']) for r in rows} | {(r['who'], r['text']) for r in sub_only}
    known = defaultdict(set)
    for w, t in scope:
        known[t].add(w)
    for c in CAST:
        for t in REC[c][0]:
            known[t].add(c)
    origin = {(r['who'], r['text']): r['where'] for r in rows}
    def scene(w, t):
        return origin.get((w, t)) or ('個室の夜' if t in ROOM_TEXTS else '自己紹介' if t in OPENING_TEXTS else 'イベント')
    for g, label in (('m', '（男の主人公の時）'), ('f', '（女の主人公の時）')):
        for a, b in J('hero_alt')[g].items():
            for w in known.get(a, ()):
                if (w, a) in scope or a in FULL_TEXTS:
                    put('full', w, scene(w, a) + label, b, f'hero_alt {g}')
    for g, label in (('away', '（双子の片方がいない時）'), ('gone', '（双子の片方が脱落した後）')):
        for a, b in J('twin_alt')[g].items():
            for w in known.get(a, ()):
                if (w, a) in scope:
                    put('full', w, scene(w, a) + label, b, f'twin_alt {g}')


def texts_in(*os_):
    out = set()
    def eat(o):
        if isinstance(o, str): out.add(o)
        elif isinstance(o, list): [eat(v) for v in o]
        elif isinstance(o, dict): [eat(v) for v in o.values()]
    eat(list(os_))
    return out


ROOM_TEXTS = texts_in([p.get('night') for p in J('life')['people'].values()], J('lover')['people'])
OPENING_TEXTS = texts_in(J('introductions'), [J('fame')[k] for k in ('reactions', 'generic', 'scenes')], J('job_reactions')['intro'])


def full_texts():
    out = set()
    def eat(o):
        out.update(texts_in(o))
    for n in ('introductions', 'arrow_night', 'story_events', 'birthday', 'night_events', 'lover'): eat(J(n))
    for k in ('reactions', 'generic', 'scenes'): eat(J('fame')[k])
    eat(J('job_reactions')['intro'])
    for p in J('life')['people'].values(): eat(p.get('night'))
    for i, e in J('talk_events')['events'].items():
        if i.startswith('spec_'): eat(e)
    return out


FULL_TEXTS = full_texts()


# 2027-01-02 に足した一言（tools/hitokoto_0102/build.py）
MORE = {w: set(ks) for w, ks in json.load(open(os.path.join(REPO, 'tools/hitokoto_0102/added.json'), encoding='utf-8')).items()}


def hitokoto():
    for who, o in HITOKOTO.items():
        have = LINES.get(who, {}).get('hitokoto', {})
        if who in PLAN['outCast']:
            continue
        for k, e in o.items():
            f = have.get(k, {}).get('file')
            if e.get('off') or (f and os.path.exists(f'{ASSETS}audio/voice/{who}/{f}')):
                continue
            who_g = {'m': '（男の主人公の時）', 'f': '（女の主人公の時）'}.get(e.get('g'), '')
            r = PLAN['hitokotoLabel'].get(re.sub(r'(_[ncl])?\d*$', '', k), k)
            # 涙声・照れ声は、読み方の指定を付けて録る（文だけだと平らに読まれる）
            tone = {'cue_cry': '[crying] ', 'cue_shy': '[shy] '}.get(k[:7], '')
            add('hkMore' if k in MORE.get(who, ()) else 'cue' if k.startswith('cue_') else 'comp' if k.startswith('comp_') else 'hk2' if who in SECOND else 'fixHk', who, f'一言集 {r}{who_g}', e['t'], f'hitokoto {k}', key=k, file=f'{who}/hitokoto/{k}.mp3', force=True, read=tone + e['t'] if tone else None)


# ---- これから声を付ける大きな場面（voiceScope にはまだ無い。組み込む時に足す） ----
def new_scenes():
    for who, m in J('ending_mates')['mates'].items():
        if who not in SPEAKER:
            continue
        for kind, label in (('ally', '真同盟'), ('lover', '恋人')):
            for res, rl in (('happy', '優勝の5年後'), ('won', '相方が優勝'), ('lost', '2人とも敗退')):
                for l in ((m.get(kind) or {}).get(res) or {}).get('lines', []):
                    if l.get('s') not in ('mate', who) or l.get('ph'):
                        continue
                    for t in [l['t']] + ([l['f']] if l.get('f') else []):
                        add('ending', who, f'エンディング {label}・{rl}', t, f'ending_mates {who}.{kind}.{res}')
    T = J('ending_true')
    for g, label in (('room', 'オブザーバーの部屋'), ('decline', '王冠を断る'), ('accept', '席を引き受ける'), ('year', '一年後')):
        walk(T[g], g, lambda who, t, at, o: who in SPEAKER and add('trueEnd', who, f'トゥルーエンド {label}', t, f'ending_true {at}'))
    for t in T['omen']['prison']:
        add('trueEnd', HOST, 'トゥルーエンド 奈落棟の仮面の対戦者（正体はオブザーバー。同じ声で低く）', t['t'], 'ending_true omen.prison')
    by_person('trueEnd', 'トゥルーエンド 門で待つ人', T['gate'], 'ending_true gate')
    by_person('trueEnd', 'トゥルーエンド 門で待つ決勝の相手', T['rival'], 'ending_true rival')
    LN = {'duel': '奈落棟に2人だけの午後', 'table': '生活棟に2人の夜', 'arrive': '決勝前夜、相手が上がってきた時', 'up': '決勝前夜、主人公を迎える', 'night': '決勝前夜の別れぎわ', 'dawn': '決勝の朝', 'cam': '決勝前夜の告白部屋'}
    for who, p in J('late_nights')['people'].items():
        for k, label in LN.items():
            out = []
            own(p.get(k), f'late_nights {who}.{k}', out, ())
            for at, t in out:
                add('late', who, label, t, at)
    LS = J('life_scenes')
    for e in LS['pairs']:
        if e['id'] in PLAN['twinStory']:
            walk(e, f"life_scenes {e['id']}", lambda who, t, at, o: who in SECOND and add('cast2b', who, '双子の続きもの', t, at))
    X = J('drama_1223')
    for sc in X['scenes']:
        if sc.get('kind') == 'light':
            continue
        def hit(who, t, at, o, title=sc['title']):
            if who in NAMES:
                for v in variants(t):
                    add('drama', who, f'揉め事・良い出来事「{title}」', v, f"drama_1223 {sc['id']}{at}")
        walk(sc, '', hit, ('after',))
    for name, table in X['tables'].items():
        for who, lst in table.items():
            for l in lst:
                sp = l.get('s', who)
                if sp in NAMES:
                    for v in variants(l['t']):
                        add('drama', sp, '揉め事・良い出来事の返事', v, f'drama_1223 tables.{name}')


# ---- テレビの番組：名前や票数が入らない、毎朝くり返し出る進行の台詞だけ（show）。名場面へのコメントは字幕だけ ----
def tv():
    def hit(who, t, at, o):
        if who in PLAN['studio'] and '{' not in t:
            add('tv', who, '朝の番組の進行', t, f'tvshow {at}')
    walk(J('tvshow')['show'], 'show', hit)


# ---- 声を作り直す人：録音があっても、いま鳴る声を全部 ----
def recast():
    for who in PLAN['recast']:
        for k, e in HITOKOTO[who].items():
            if k.startswith(('cue_', 'comp_')):          # 頭に重ねる短い声とカンパニーの声は hitokoto() が全員ぶん足す
                continue
            r = PLAN['hitokotoLabel'].get(re.sub(r'(_[ncl])?\d*$', '', k), k)
            add('recast', who, f'一言集 {r}', e['t'], f'hitokoto {k}', key=k, file=f'{who}/hitokoto/{k}.mp3', force=True)
        b = BASIC[who]
        for g in ('extra', 'clips'):
            for k, cl in b.get(g, {}).items():
                add('recast', who, f'汎用の声 {k}', cl['text'], f'voice {k}', key=k, file=f"{b['dir'][12:]}/{cl['file']}", force=True)
        greet = {t for o in J('greet_close')['characters'].get(who, {}).values() for x in (o if isinstance(o, list) else [o]) if isinstance(x, dict) for t in [x.get('ja')]}
        greet |= set(J('life_morning')['people'][who].get('greet', []))
        for t, cl in LINES[who]['lines'].items():
            if t in FULL_TEXTS or t in greet:
                new = PLAN['recastText'].get(t)
                add('recast', who, 'フルボイスの場面・あいさつ', t, 'voice_lines', file=f"{LINES[who]['dir'][12:]}/{cl['file']}", force=True,
                    read=reading(who, new) if new else None, note=f'組み込む時に字幕も「{new}」に直す' if new else '')


# ---------------- 集計・書き出し ----------------

def rid(r):
    return hashlib.sha1(f"{r['who']}|{r['at'] if r['who'] == HOST else ''}|{r['text']}".encode()).hexdigest()[:7]


def collect():
    global PROBLEMS
    PROBLEMS = []
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'g.json')
        subprocess.run(['node', os.path.join(HERE, 'dump_observer.mjs'), p], cwd=REPO, check=True, stdout=subprocess.DEVNULL)
        g = json.load(open(p, encoding='utf-8'))
    for k, e in g['failed'].items():
        PROBLEMS.append(f'説明を読み出せない：{k} {e}')
    recast()
    rerecord()
    observer(g['guides'])
    full_scope()
    hitokoto()
    new_scenes()
    tv()
    for r in rows:
        r['id'] = rid(r)
        r['pending'] = PLAN['pending'].get(r['at'], '') if r['who'] == HOST else ''
        for bad, why in PLAN['oldWords'].items():
            if re.search(bad, r['say']):
                PROBLEMS.append(f"古い言い方「{re.search(bad, r['say']).group(0)}」（{why}）：{SPEAKER[r['who']]}「{r['say']}」 {r['at']}")
        if re.search(r'[{}|［_]', r['say']) or re.search(r'、[。！？]|[、。]{2}|^[、。！？]', r['say']):
            PROBLEMS.append(f"読み上げ文の形がおかしい：{SPEAKER[r['who']]}「{r['say']}」 {r['at']}")
    for k in set(PLAN['pending']) - {'note'} - {r['at'] for r in rows}:
        PROBLEMS.append(f'record_plan.json の pending の段が台本に無い：{k}')
    return rows, sub_only, PROBLEMS


def credits(n):
    return round(n * PLAN['creditPerChar'])


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('build', 'check'):
        sys.exit(__doc__)
    collect()
    import record_write
    sys.exit(getattr(record_write, sys.argv[1])(sys.argv[2], rows, sub_only, PROBLEMS, SPEAKER, PLAN, credits, dropped))
