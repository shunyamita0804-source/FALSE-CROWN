"""record_script.py の書き出しと照合（1 人ずつ・優先順の貼り付け文、合計、機械用の控え）。"""
import csv, json, os, re, shutil
from collections import OrderedDict, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
HOST = 'host_observer'
CTRL = '控え_照合用.json'   # 照合に使う控え。人は開かなくてよい
MINE = ('貼り付け',)          # 作り直す時に空にするフォルダ


def chars(rs):
    return sum(len(r['say']) for r in rs)


def table(rows, head, path):
    with open(path, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(head)
        w.writerows(rows)


def chunks(rs, limit):
    out, cur, n = [], [], 0
    for r in rs:
        if cur and n + len(r['say']) > limit:
            out.append(cur)
            cur, n = [], 0
        cur.append(r)
        n += len(r['say'])
    if len(out) and n < limit * 0.3:      # 短い端切れは前の 1 本に足す
        out[-1] += cur
    elif cur:
        out.append(cur)
    return out


def plan_rows(rows, PLAN, SPEAKER, credits):
    """区分ごとの本数・字数・クレジット・ここまでの合計。声づくりの分は、その人が初めて出る区分に足す"""
    by = OrderedDict((s['id'], []) for s in PLAN['sections'])
    for r in rows:
        by[r['sec']].append(r)
    out, total, made = [], 0, set()
    for i, s in enumerate(PLAN['sections'], 1):
        rs = by[s['id']]
        new = {r['who'] for r in rs if r['who'] in PLAN['newVoice']} - made
        made |= new
        hold = PLAN['day5Chars'] if s['id'] == 'day5' and not rs else 0      # まだ決まっていない競技のための空き
        cr = credits(chars(rs) + hold) + len(new) * PLAN['designCredit']
        total += round(cr * (1 + PLAN['retake']))
        out.append(dict(no=i, **s, rows=rs, n=len(rs), chars=chars(rs), credit=cr, total=total, design=len(new)))
    return out


def build(out, rows, sub_only, problems, SPEAKER, PLAN, credits):
    os.makedirs(out, exist_ok=True)
    for d in MINE:
        shutil.rmtree(os.path.join(out, d), ignore_errors=True)
    secs = plan_rows(rows, PLAN, SPEAKER, credits)
    order = {w: i for i, w in enumerate([HOST] + [w for w in SPEAKER if w != HOST])}
    of = {s['id']: s for s in secs}
    kind = lambda r: '_確認待ち' if r['pending'] else '_一言' if r['at'].startswith('hitokoto ') else ''
    batches = defaultdict(lambda: defaultdict(list))      # 便 → （人、貼り付けの分け方）
    for s in secs:
        for r in s['rows']:
            batches[s['batch']][(r['who'], kind(r))].append(r)
    big, files = [], []
    for b in sorted(batches):
        folder = f'第{b}便'
        os.makedirs(os.path.join(out, '貼り付け', folder))
        groups = batches[b]
        for who in {w for w, _ in groups}:                # 一言が数本だけの人は、フルボイスの貼り付けにまとめる
            if 0 < chars(groups.get((who, '_一言'), [])) < 60 and (who, '') in groups:
                groups[(who, '')] = groups.pop((who, '_一言')) + groups[(who, '')]
        for who, tail in sorted((k for k in groups if groups[k]), key=lambda k: (order[k[0]], ('_一言', '', '_確認待ち').index(k[1]))):
            parts = chunks(groups[(who, tail)], PLAN['pasteLimit'])
            for i, part in enumerate(parts, 1):
                name = SPEAKER[who] + tail + (f'_{i}' if len(parts) > 1 else '') + '.txt'
                files.append((folder, name))
                with open(os.path.join(out, '貼り付け', folder, name), 'w', encoding='utf-8') as f:
                    f.write('\n\n'.join(r['say'] for r in part) + '\n')
                for k, r in enumerate(part, 1):
                    sec = of[r['sec']]
                    big.append([b, name, k, SPEAKER[who], sec['no'], sec['name'], r['id'], r['where'], r['say'], r['text'], ' / '.join([r['file']] + r['also']) if r['file'] else '', r['at'], '。'.join(x for x in ('【確認待ち】' + r['pending'] if r['pending'] else '', r['note'], 'この字幕にも使う：' + ' / '.join(r['same']) if r['same'] else '') if x)])
    table(big, ['便', '貼り付けのファイル', '何番目', '人', '順', '区分', 'ID', '鳴る所', '読み上げ文（貼る文）', '今の字幕', '録り直す音源（audio/voice/ 以下）', '字幕の場所', 'メモ'], os.path.join(out, '01_台本_全部.csv'))
    table([[s['no'], s['batch'], s['name'], s['n'], s['chars'], s['credit'], s['total'], '入る' if s['total'] <= PLAN['budget'] else '足りない', s['why']] for s in secs],
          ['順', '便', '区分', '本数', '字数', 'クレジット', 'ここまでの合計（やり直し2割込み）', f"{PLAN['budget']}に", 'なぜこの順か'], os.path.join(out, '02_合計_優先順.csv'))
    pr = []
    for who in sorted({r['who'] for r in rows}, key=lambda w: order[w]):
        rs = [r for r in rows if r['who'] == who]
        in_budget = [r for s in secs if s['total'] <= PLAN['budget'] for r in s['rows'] if r['who'] == who]
        pr.append([SPEAKER[who], '新しく作る' if who in PLAN['newVoice'] else '今と同じ声', len(rs), chars(rs), credits(chars(rs)) + (PLAN['designCredit'] if who in PLAN['newVoice'] else 0), len(in_budget), chars(in_budget)])
    table(pr, ['人', '声', '本数', '字数', 'クレジット', '12万で録る本数', '12万で録る字数'], os.path.join(out, '03_合計_人ごと.csv'))
    table([[SPEAKER[r['who']], r['where'], r['text'], r['at']] for r in sub_only], ['人', '鳴る所', '字幕', '字幕の場所'], os.path.join(out, '04_字幕だけ_名前が入れ替わる文.csv'))
    keep = [{k: r[k] for k in ('id', 'sec', 'who', 'text', 'say', 'at', 'file', 'also', 'same')} for r in rows]
    json.dump(keep, open(os.path.join(out, CTRL), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    readme(out, rows, secs, pr, files, sub_only, PLAN, credits)
    for s in secs:
        print(f"{s['no']:2d} {s['name']}  {s['n']}本 {s['chars']}字 {s['credit']} → {s['total']}")
    print(f'合計 {len(rows)}本 {chars(rows)}字 / 字幕だけ {len(sub_only)}本')
    return report(problems)


def md(head, body):
    return '\n'.join('| ' + ' | '.join(str(c) for c in r) + ' |' for r in [head, ['---'] * len(head)] + body)


def readme(out, rows, secs, people, files, sub_only, PLAN, credits):
    """説明書。数字と表は、いまの台本から入れる（文は record_readme.md）"""
    t = open(os.path.join(HERE, 'record_readme.md'), encoding='utf-8').read()
    k = lambda n: f'{n:,}'
    batch, before = [], 0
    for b in sorted({s['batch'] for s in secs}):
        ss = [s for s in secs if s['batch'] == b]
        batch.append([f'第{b}便', k(sum(s['n'] for s in ss)), k(sum(s['chars'] for s in ss)), sum(1 for f, _ in files if f == f'第{b}便'), k(ss[-1]['total'] - before), k(ss[-1]['total'])])
        before = ss[-1]['total']
    total = secs[-1]['total']
    cut = [s for s in reversed(secs) if s['batch'] > 1][:5]
    drama = next(s for s in secs if s['id'] == 'drama')
    wait = [r for r in rows if r['pending']]
    over = next((s for s in secs if s['total'] > PLAN['budget']), None)
    fill = {
        'CUT': ' → '.join(str(s['no']) for s in cut), 'FIRST': sum(1 for s in secs if s['batch'] == 1), 'DRAMA': k(round(drama['credit'] * (1 + PLAN['retake']))), 'DRAMA_NO': drama['no'],
        'LINE': f"枠を超えます。録れるのは {over['no'] - 1} までです。" if over else '全部録っても枠に収まります。やり直しが2割を超えた時は、下から削ります。',
        'WAIT_N': len(wait), 'WAIT': md(['所', '読み上げ文', '待っている事'], [[r['where'], r['say'], r['pending']] for r in wait]) if wait else 'ありません。',
        'N': k(len(rows)), 'CHARS': k(chars(rows)), 'FILES': len(files), 'TOTAL': k(total), 'BUDGET': k(PLAN['budget']), 'LEFT': k(PLAN['budget'] - total), 'SUBONLY': len(sub_only),
        'BATCHES': md(['便', '本数', '字数', '貼り付けの数', 'クレジット（やり直し2割込み）', 'ここまでの合計'], batch),
        'SECTIONS': md(['順', '便', '区分', '本数', '字数', 'クレジット', 'ここまでの合計（2割込み）', 'なぜこの順か'], [[s['no'], s['batch'], s['name'], k(s['n']), k(s['chars']), k(s['credit']), k(s['total']), s['why']] for s in secs]),
        'PEOPLE': md(['人', '声', '本数', '字数', 'クレジット（やり直しは別）'], [[p[0], p[1], k(p[2]), k(p[3]), k(p[4])] for p in people]),
    }
    for a, v in fill.items():
        t = t.replace('{{' + a + '}}', str(v))
    with open(os.path.join(out, '00_説明.md'), 'w', encoding='utf-8') as f:
        f.write(t)


def report(problems):
    print(f'気になる所 {len(problems)}件')
    for p in problems:
        print(' -', p)
    return 1 if problems else 0


def check(out, rows, sub_only, problems, SPEAKER, PLAN, credits):
    old = {r['id']: r for r in json.load(open(os.path.join(out, CTRL), encoding='utf-8'))}
    now = {r['id']: r for r in rows}
    same = [i for i in old if i in now and all(old[i][k] == now[i][k] for k in ('say', 'file', 'also', 'same'))]
    moved = [i for i in old if i in now and i not in same]
    gone, new = [old[i] for i in old if i not in now], [now[i] for i in now if i not in old]
    pasted = pasted_text(out)
    lost = [r for r in old.values() if not pasted.get(r['say'])]
    print(f'台本 {len(old)}本のうち、今の字幕と同じ {len(same)}本 / 読み方か使う所だけ違う {len(moved)}本 / 今の字幕に無い {len(gone)}本 / 新しく要る {len(new)}本 / 貼り付けに無い {len(lost)}本')
    by_at = defaultdict(list)
    for r in new:
        by_at[(r['who'], r['at'])].append(r)
    for r in gone:
        to = by_at.get((r['who'], r['at']))
        print(f"  消えた {SPEAKER[r['who']]}「{r['text']}」{r['at']}" + (f" → 今は「{to.pop(0)['text']}」" if to else ''))
    for r in (x for v in by_at.values() for x in v):
        print(f"  増えた {SPEAKER[r['who']]}「{r['text']}」{r['at']}")
    for i in moved:
        print(f"  読み方 {SPEAKER[old[i]['who']]}「{old[i]['say']}」→「{now[i]['say']}」")
    bad = report(problems)
    return 1 if gone or new or moved or lost or bad else 0


def pasted_text(out):
    """貼り付けの txt に入っている文（空行区切り）"""
    got = defaultdict(int)
    for d, _, fs in os.walk(os.path.join(out, '貼り付け')):
        for f in fs:
            for t in re.split(r'\n\s*\n', open(os.path.join(d, f), encoding='utf-8').read().strip()):
                got[t] += 1
    return got
