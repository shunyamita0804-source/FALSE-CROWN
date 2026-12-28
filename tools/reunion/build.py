#!/usr/bin/env python3
"""終盤（DAY7〜11）の場面の台本（この場所の txt）→ src/data/reunion.json

- 直すのは txt。直したら `python3 tools/reunion/build.py` で作り直す（json は直接書き換えない）。
- 書き方：`@短い名前` でその人の台詞が始まる。`鍵 1つ目の箱/2つ目の箱`（/ で台詞の箱を分ける。1つの箱に1文か短い2文）。
- 差し込み：{you}＝主人公 {youS}＝主人公＋さん（呼び捨ての人はそのまま） {x}{xS}＝話に出る相手 {a}{b}＝競技の短い名前
- 鍵の意味と、いつ出すかは docs/late_volume.md。
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'src', 'data', 'reunion.json')
sys.path.insert(0, os.path.join(HERE, '..', 'match_talk'))
from build import IDS  # noqa: E402

ALLY = ['cin', 'ark', 'ls', 'comp', 'tb']
FOE = ['cin', 'ark', 'cg', 'ls', 'cbank', 'tb', 'park', 'pk', 'fort']
TOP = ['cin', 'ark', 'cg', 'ls', 'comp', 'cbank', 'tb', 'park', 'pk', 'fort']
KEYS = [f'{m}+' for m in ALLY] + [f'{m}-' for m in FOE] + [f'{m}1' for m in TOP] + (
    'open openC th re jo end ch chC two stay riv toR toRw go win lose say eva both mine his all fear lie meL meH ask trYou trNone trGone dIn card dWin dLose prz').split()


def main():
    people = {}
    for f in ('a', 'b', 'c', 'd'):
        who = None
        for no, raw in enumerate(open(os.path.join(HERE, f'{f}.txt'), encoding='utf-8'), 1):
            line = raw.strip()
            if not line or line.startswith('#'):
                continue
            at = f'{f}.txt:{no}'
            if line.startswith('@'):
                if line[1:] not in IDS:
                    sys.exit(f'{at} 知らない人: {line}')
                who = people.setdefault(IDS[line[1:]], {})
                continue
            key, _, body = line.partition(' ')
            if who is None or key not in KEYS or not body:
                sys.exit(f'{at} 読めない行: {line}')
            if key in who:
                sys.exit(f'{at} 同じ鍵が2回: {key}')
            who[key] = [x.strip() for x in body.split('/')]
    for name, i in IDS.items():
        miss = [k for k in KEYS if k not in people.get(i, {})]
        if miss:
            sys.exit(f'{name} 足りない鍵: {miss}')
    note = '終盤の場面の台詞（決勝の朝の再会・大画面の応援・振り返り・看守の取引・王冠の前の2人）。元は tools/reunion/*.txt。直接書き換えない'
    json.dump({'note': note, 'people': {i: {k: people[i][k] for k in KEYS} for i in IDS.values()}}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    boxes = [b for p in people.values() for v in p.values() for b in v]
    print(len(people), '人', len(boxes), '箱', sum(map(len, boxes)), '字', '最長', sorted(boxes, key=len)[-3:])


if __name__ == '__main__':
    main()
