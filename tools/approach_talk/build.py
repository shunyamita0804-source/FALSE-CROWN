#!/usr/bin/env python3
"""NPC から話しかけてくる雑談の台本（このフォルダの *.txt）を src/data/approach_talk.json にまとめる。

使い方: python3 -I tools/approach_talk/build.py

台本の書き方（1 行 1 つ。# で始まる行は話題の始まり）
  !<返事の id> <文>              共通の返事（common.txt）
  @<npc id>                      ここからその人の台本
  # <話題 id> <kind> [tier=20] [time=morning|day|night|wear] [wing=living|prison] [res=good|mid|bad|prison] [hero=good|bad] [like=like|wary] [late=1|0]
                                 [minDay=2] [house=1] [meal=1] [pm=1]
     time  morning＝起きてから 11:00 まで（館の朝。DAY1 には無い）／day＝11:00〜夕食／night＝夕食 19:30 から／wear＝部屋着の時間 21:30 から
     minDay＝この日から（「昨夜」は 2、「毎日」「毎朝」「何日も」は 3）
     house＝館の棟（冷蔵庫・遊戯室・談話室など）をもう見た後（DAY1 はメインマッチの後から）
     meal＝今いる棟でもう食事をした後（棟が決まった日は夕食の後、翌朝からはいつでも）
     pm＝今日の監獄マッチがまだ（メインマッチの後〜18:00。「今夜の試合」の話）
  > <台詞> | <表情>              相手の台詞（表情は省略可。（ で始まる台詞は地の文）
  ? <返事の文> | <友好度>         主人公の返事（台本ごとの文）
  ?= <共通の返事 id> | <友好度>   主人公の返事（共通の文）
  < <台詞> | <表情>              直前の返事への反応
  <m <台詞> | <表情>             同じ反応の、主人公が男性の時だけの差し替え（口説きを友達の調子に。声は無くなる）
  % <競技 id> <台詞> | <表情>     直近の競技の話に足す、競技ごとの一言
差し込み: {you} 主人公の名前／{match} 競技名／{when} 今日・昨日／{rank} 順位／{gone} 去った人／{who} 話題の人／{n} 残りの人数／{day} 次の日
"""
import json, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / 'src' / 'data' / 'approach_talk.json'
KINDS = {'self', 'house', 'recap', 'next', 'gone', 'gossip', 'hero', 'probe', 'vote'}

def split_expr(body):
    if ' | ' in body:
        a, b = body.rsplit(' | ', 1)
        return a.strip(), b.strip()
    return body.strip(), ''

def main():
    replies = {}
    npcs = {}
    cur_npc = None
    topic = None
    errors = []
    for f in sorted(HERE.glob('*.txt')):
        for no, raw in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            line = raw.rstrip()
            if not line.strip() or line.startswith('//'):
                continue
            where = f'{f.name}:{no}'
            tag, _, body = line.partition(' ')
            if tag.startswith('!'):
                replies[tag[1:]] = body.strip()
            elif tag.startswith('@'):
                cur_npc = tag[1:]
                npcs.setdefault(cur_npc, {'topics': [], 'flavor': {}})
                topic = None
            elif tag == '#':
                parts = body.split()
                tid, kind = parts[0], parts[1]
                if kind not in KINDS:
                    errors.append(f'{where}: kind {kind}')
                topic = {'id': tid, 'kind': kind, 'lines': [], 'replies': []}
                when = {}
                for kv in parts[2:]:
                    k, v = kv.split('=')
                    if k == 'tier':
                        topic['tier'] = int(v)
                    elif k == 'late':
                        when['late'] = v == '1'
                    elif k == 'minDay':
                        when['minDay'] = int(v)
                    elif k in ('house', 'meal', 'pm'):
                        when[k] = v == '1'
                    else:
                        when[k] = v
                if when:
                    topic['when'] = when
                if any(t['id'] == tid for t in npcs[cur_npc]['topics']):
                    errors.append(f'{where}: dup {tid}')
                npcs[cur_npc]['topics'].append(topic)
            elif tag == '>':
                t, e = split_expr(body)
                topic['lines'].append([t, e] if e else [t])
            elif tag in ('?', '?='):
                t, fv = split_expr(body)
                r = {'id': t if tag == '?=' else f"r{len(topic['replies']) + 1}", 'react': [], 'f': int(fv or 0)}
                if tag == '?':
                    r['label'] = t
                elif t not in replies:
                    errors.append(f'{where}: reply {t}')
                topic['replies'].append(r)
            elif tag == '<':
                t, e = split_expr(body)
                topic['replies'][-1]['react'].append([t, e] if e else [t])
            elif tag == '<m':
                # 主人公が男性の時だけ、直前の返事への反応をこちらに差し替える（口説きの調子を友達の調子に。女性の時は < のまま）
                t, e = split_expr(body)
                topic['replies'][-1].setdefault('reactM', []).append([t, e] if e else [t])
            elif tag == '%':
                mid, _, rest = body.partition(' ')
                t, e = split_expr(rest)
                npcs[cur_npc]['flavor'][mid] = [t, e] if e else [t]
            else:
                errors.append(f'{where}: ? {line[:30]}')
    for n, d in npcs.items():
        for tp in d['topics']:
            if not tp['lines']:
                errors.append(f'{n}/{tp["id"]}: no lines')
            for r in tp['replies']:
                if not r['react']:
                    errors.append(f'{n}/{tp["id"]}/{r["id"]}: no react')
    if errors:
        print('\n'.join(errors)); sys.exit(1)
    data = {'_note': 'NPC から話しかけてくる雑談の話題（core/approachChat.ts）。元は tools/approach_talk/*.txt、build.py で作る。声なし。', 'replies': replies, 'npcs': npcs}
    # 参加者の名前は直接書かず {short:id} にする（改名に追従。tests/npc_names.test.ts）
    names = json.loads((ROOT / 'src/data/npc_names.json').read_text(encoding='utf-8'))['characters']
    text = json.dumps(data, ensure_ascii=False, indent=1)
    for cid, e in sorted(names.items(), key=lambda kv: -len(kv[1]['ja']['short'])):
        short = e['ja']['short']
        if short:
            text = text.replace(short, '{short:%s}' % cid)
    # 12-23 以降、json を直接直した台詞（ロザリーの人柄・リチャードの「君」・競技の一言など）が台本に戻っていない。
    # そのまま書き出すと古い文に戻るので、消える文があれば止める（2026-12-24）
    if OUT.exists() and '--force' not in sys.argv:
        def texts(x):
            if isinstance(x, dict): return set().union(*map(texts, x.values())) if x else set()
            if isinstance(x, list): return set().union(*map(texts, x)) if x else set()
            return {x} if isinstance(x, str) else set()
        lost = sorted(texts(json.loads(OUT.read_text(encoding='utf-8'))) - texts(data))
        if lost:
            print('\n'.join(lost[:20]))
            sys.exit(f'今の json にあって台本に無い文が {len(lost)} 件。台本へ写してから流すか、json を直接直す（承知の上なら --force）')
    OUT.write_text(text + '\n', encoding='utf-8')
    print(f'{OUT}: {sum(len(d["topics"]) for d in npcs.values())} topics, {len(npcs)} npcs')

main()
