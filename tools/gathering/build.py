#!/usr/bin/env python3
"""NPC が開く集会（糾弾・包囲網）の台本（この場所の txt）→ src/data/gathering.json

- 直すのは txt。直したら `python3 tools/gathering/build.py` で作り直す（json は直接書き換えない）。声は付かない（字幕だけ）。
- 書き方：`@短い名前` でその人の台詞が始まる。`鍵 1つ目の文/2つ目の文 :表情`（/ で台詞の箱を分ける。表情は省くと下の FACE）。
- 差し込み：{t}＝話の対象 {a}＝本気で賛成した人 {b}＝口だけ賛成した人。どれも、話す人の呼び方（さん・ちゃん・くん・呼び捨て）が付いて入るので「さん」を書かない。
- 対象は、主人公の事も NPC の事もある。対象がその場にいる事もいない事もある（包囲網で NPC が対象の時はいない）ので、yes_ no_ は「{t}」を他人の事として話す。
- 鍵（いつ出すかは src/app/gathering.ts）
  発起人：call 呼び集める／swap broke steal siege 言い分（救いの鍵で落とした・約束破り・金庫・強い人への警戒）／end 締め
  　主人公が対象の時の返事への反応：r_ok 弁明が通った r_ng 通らない r_sorry 謝罪 r_defy 開き直り r_point 逆に指摘された r_quiet 黙って聞いた r_leave 途中で出ていった
  　主人公が参加者の時：c_yes 賛成された c_no 反対された
  参加者：yes_g yes_s 賛成（糾弾・包囲網）／no_g no_s かばう・反対／mid どちらでもない
  対象の NPC：t_g 糾弾された時／t_thx 主人公がかばった t_hurt 主人公が責めた t_told 主人公が後で知らせた
  夜に主人公へ伝えに来る人：tell 切り出し／real {a}は本気／face {b}は口だけ／me その場では自分も頷いた／tend 締め
  次に話しかけた時の一言：af_c 発起人／af_d 主人公をかばった人／af_t 主人公がかばった相手（日が変わる事もあるので「この前」と書く）
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'match_talk'))
from build import FACES, IDS  # noqa: E402  人の短い名前と、使ってよい表情は match_talk と同じ

OUT = os.path.join(HERE, '..', '..', 'src', 'data', 'gathering.json')
FACE = {
    'call': 'normal', 'swap': 'wary', 'broke': 'wary', 'steal': 'wary', 'siege': 'think', 'end': 'normal',
    'r_ok': 'surprise', 'r_ng': 'wary', 'r_sorry': 'surprise', 'r_defy': 'anger', 'r_point': 'sad', 'r_quiet': 'think', 'r_leave': 'surprise',
    'c_yes': 'smile', 'c_no': 'think', 'yes_g': 'wary', 'yes_s': 'think', 'no_g': 'anger', 'no_s': 'normal', 'mid': 'think',
    't_g': 'sad', 't_thx': 'smile', 't_hurt': 'sad', 't_told': 'surprise',
    'tell': 'normal', 'real': 'wary', 'face': 'think', 'me': 'sad', 'tend': 'normal', 'af_c': 'think', 'af_d': 'normal', 'af_t': 'smile',
}
SLOTS = {'real': {'a'}, 'face': {'b'}, **{k: {'t'} for k in ('swap', 'broke', 'steal', 'siege', 'yes_g', 'yes_s', 'no_g', 'no_s')}}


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
            text, face = body, FACE[key]
            head, sep, tail = body.rpartition(' :')
            if sep:
                text, face = head.strip(), tail.strip()
            if face not in FACES:
                sys.exit(f'{at} 知らない表情: {face}')
            boxes = [x.strip() for x in text.split('/')]
            used = set(re.findall(r'\{(\w+)\}', text))
            if not all(boxes) or used - SLOTS.get(key, set()):
                sys.exit(f'{at} 空の箱か、使えない差し込み: {line}')
            if re.search(r'\{\w+\}(さん|ちゃん|くん)', text):
                sys.exit(f'{at} 呼び方は自動で付く: {line}')
            people[name][key] = [boxes, face]
    return people


def main():
    people = read()
    if set(people) != set(IDS):
        sys.exit(f'いない人がある: {set(IDS) - set(people)}')
    for name, keys in people.items():
        if set(keys) != set(FACE):
            sys.exit(f'{name} 足りない鍵: {sorted(set(FACE) - set(keys))}')
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'_note': 'tools/gathering/build.py で作る。直すのは tools/gathering/*.txt', 'npcs': {IDS[n]: k for n, k in people.items()}}, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(len(people), '人', sum(len(v[0]) for k in people.values() for v in k.values()), '箱')


if __name__ == '__main__':
    main()
