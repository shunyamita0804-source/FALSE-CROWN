#!/usr/bin/env python3
"""終盤（残り4人以下）の館の会話の台本（この場所の txt）→ src/data/late_talks.json

- 直すのは txt。直したら `python3 tools/late_talks/build.py` で作り直す（json は直接書き換えない）。
- a.txt＝1周目の前半9人、b.txt＝1周目の後半9人と2周目の4人。声は付かない（字幕だけ）。
- 書き方：`@短い名前` でその人の台詞が始まる。`鍵 1つ目の文/2つ目の文 :表情`（/ で台詞の箱を分ける。表情は省くと下の FACE）。
  「（」で始まる箱は地の文。返事を選ぶ話題は `鍵 本文|返事1への反応|返事2への反応(|返事3への反応)`。
- 差し込み：{you}＝主人公 {gone}＝脱落した人 {x}{y}＝いま奈落棟にいる2人（{xS}{yS}＝その人の呼び方で「さん」など）
- 鍵（いつ出すかは src/core/lateTalks.ts）
  g1 脱落の翌日、一人で過ごしている人が話し始める（g1t＝脱落したのが双子の片方の時。双子だけ）
  first quiet home(返事3)＝朝／worry＝生活棟の午後、奈落棟の2人の話／left＝去った人／secret change(返事3)＝いつでも／do(返事2)＝夜のリビングで一緒に何かをする
  fear(返事3) after＝決勝前夜／final last＝決勝の朝／cell if(返事2) wait＝奈落棟に2人の午後／cold＝主人公を警戒している
  trC trD＝脱落した人の房・食卓の席を主人公が見た時の地の文（1人で残った時の場面）
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'match_talk'))
from build import FACES, IDS  # noqa: E402  人の短い名前と、使ってよい表情は match_talk と同じ

OUT = os.path.join(HERE, '..', '..', 'src', 'data', 'late_talks.json')
ASKS = {'home': 3, 'change': 3, 'fear': 3, 'do': 2, 'if': 2}
TRACES = {'trC', 'trD'}
PLAIN = {'g1', 'first', 'quiet', 'worry', 'left', 'secret', 'after', 'final', 'last', 'cell', 'wait', 'cold'}
TWINS = {'ノワール', 'ニヴェール'}
FACE = {
    'g1': 'sad', 'g1t': 'sad', 'first': 'think', 'quiet': 'normal', 'home': 'smile', 'worry': 'think', 'left': 'sad', 'secret': 'think', 'change': 'think', 'do': 'smile',
    'fear': 'think', 'after': 'smile', 'final': 'normal', 'last': 'normal', 'cell': 'normal', 'if': 'sad', 'wait': 'think', 'cold': 'wary', 'trC': 'normal', 'trD': 'normal',
}
REPLY_FACE = {'home': ['smile', 'smile', 'normal'], 'change': ['smile', 'smile', 'think'], 'fear': ['smile', 'smile', 'normal'], 'do': ['smile', 'normal'], 'if': ['normal', 'smile']}

NAME = re.compile('(?<![ァ-ヶー])(' + '|'.join(sorted(IDS, key=len, reverse=True)) + ')(?![ァ-ヶー])')


def boxes(text, face, at):
    head, sep, tail = text.rpartition(' :')
    if sep:
        text, face = head.strip(), tail.strip()
    if face not in FACES:
        sys.exit(f'{at} 知らない表情: {face}')
    out = [x.strip() for x in text.split('/')]
    if not all(out):
        sys.exit(f'{at} 空の箱: {text}')
    # 参加者の名前は、出す時に入れる（表示名は言語や改名で変わる。tests/npc_names.test.ts）
    return [[NAME.sub(lambda m: f'{{short:{IDS[m[0]]}}}', x) for x in out], face]


def read():
    people, name = {}, None
    for file in ('a.txt', 'b.txt'):
        for no, raw in enumerate(open(os.path.join(HERE, file), encoding='utf-8'), 1):
            line, at = raw.strip(), f'{file}:{no}'
            if not line or line.startswith('#'):
                continue
            if line.startswith('@'):
                name = line[1:]
                if name not in IDS or name in people:
                    sys.exit(f'{at} 知らない人か、2回目: {line}')
                people[name] = {}
                continue
            key, _, body = line.partition(' ')
            if name is None or not body or key not in FACE or key in people[name]:
                sys.exit(f'{at} 読めない行か、同じ鍵が2つ: {line}')
            parts = [x.strip() for x in body.split('|')]
            if len(parts) - 1 != ASKS.get(key, 0):
                sys.exit(f'{at} 返事の数が違う: {key} は {ASKS.get(key, 0)} つ')
            topic = {'lines': boxes(parts[0], FACE[key], at)}
            if len(parts) > 1:
                topic['replies'] = [boxes(p, f, at) for p, f in zip(parts[1:], REPLY_FACE[key])]
            people[name][key] = topic
    return people


def main():
    people = read()
    if set(people) != set(IDS):
        sys.exit(f'いない人がある: {set(IDS) - set(people)}')
    for name, keys in people.items():
        want = PLAIN | set(ASKS) | TRACES | ({'g1t'} if name in TWINS else set())
        if set(keys) != want:
            sys.exit(f'{name} 足りない鍵か余分な鍵: {sorted(set(keys) ^ want)}')
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'_note': 'tools/late_talks/build.py で作る。直すのは tools/late_talks/*.txt', 'npcs': {IDS[n]: k for n, k in people.items()}}, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(sum(len(t['lines'][0]) + sum(len(r[0]) for r in t.get('replies', [])) for k in people.values() for t in k.values()), '箱')


if __name__ == '__main__':
    main()
