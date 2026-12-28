#!/usr/bin/env python3
"""仲介（第三者を通した交渉）の台本（*.txt）→ src/data/mediate.json（決まりは src/core/mediate.ts、説明は docs/mediate.md）

@人
印 文/文…|表情   … 「/」で区切った所で、押して次へ進む。{x}＝話題の相手、{you}＝主人公。b1・b2 は吹き出しなので表情は無い
仲介役として：cant 引き受けない / sure 見込みあり / unsure 見込みが薄い / fee 礼を求める / jeal・jealGo 恋人のやきもち / go 行ってくる / b1 相手への吹き出し /
  okA 組むと言わせた / okP 次の競技だけ / ng 断られた / miss 会えなかった / face 主人公が約束を破った後 / sorry 紹介した相手が主人公を裏切った後
主人公へ頼みに来る時：plead / got 受けた / no 断った / cOk 条件が通った / cNo 通らなかった
話題の相手として：b2 仲介役への吹き出し / open 会いに来た主人公へ / boastQ 盛られた話を確かめる / fix 正直に言われた / pass 見送る / yes 組む / nah 主人公がやめた / thx 主人公が受けた後 / oath 盛った約束が守られなかった後
"""
import glob, json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
FACES = {'normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'}
KEYS = 'cant sure unsure go b1 b2 okA okP ng miss face sorry plead got no cOk cNo open boastQ fix pass yes nah thx oath'.split()
# 礼を求める人・恋人になれる人だけの印（決まりは src/core/mediate.ts の FEE、src/data/lover.json の people）
FEE = {'npc_04_mido', 'npc_10_kujo', 'npc_25_rex', 'npc_19_celine'}
LOVERS = set(json.load(open(os.path.join(here, '../../src/data/lover.json'), encoding='utf-8'))['people'])

people, who = {}, None
for f in sorted(glob.glob(os.path.join(here, '*.txt'))):
    for raw in open(f, encoding='utf-8'):
        l = raw.strip()
        if not l:
            continue
        if l[0] == '@':
            name = l[1:].strip()
            who = people.setdefault(name, {})
            continue
        k, r = l.split(' ', 1)
        if k in ('b1', 'b2'):
            who[k] = [[r]]
            continue
        text, _, e = r.rpartition('|')
        if e not in FACES or not text:
            sys.exit(f'表情が無い: {name} {l}')
        if k in who:
            sys.exit(f'印が2つある: {name} {k}')
        who[k] = [[x, e] for x in text.split('/')]
for p, x in people.items():
    want = set(KEYS) | ({'fee'} if p in FEE else set()) | ({'jeal', 'jealGo'} if p in LOVERS else set())
    if set(x) != want:
        sys.exit(f'{p} の印が違う: 足りない {want - set(x)} 余り {set(x) - want}')
json.dump({'people': people}, open(os.path.join(here, '../../src/data/mediate.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(people), '人', sum(len(x) for x in people.values()), '個')
