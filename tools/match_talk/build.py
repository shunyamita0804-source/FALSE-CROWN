#!/usr/bin/env python3
"""棟の会話の「試合の感想・いま館で起きている事」の台本（この場所の txt）→ src/data/match_impressions.json

- 直すのは txt。直したら `python3 tools/match_talk/build.py` で作り直す（json は直接書き換えない）。
- cin〜fort.txt  ＝メインの競技の感想（ファイル名が競技の id。競技を足す時は、同じ形の txt を 1 つ足して MAIN に id を書く）
- abyss.txt      ＝奈落マッチ（出た人の感想・出る前・生活棟から見ている人）
- hero.txt       ＝主人公の結果について／now.txt＝いま館で起きている事／small.txt＝NPC どうしの立ち話（頭の上の吹き出し）
- 書き方：`@短い名前` でその人の台詞が始まる。`鍵 1つ目の文/2つ目の文 :表情`（/ で台詞の箱を分ける。表情は省くと下の FACE）。
  立ち話だけ `鍵 聞く|打ち解けた返事|素っ気ない返事`。
- 差し込み：{you}＝主人公 {youS}＝主人公＋さん（呼び捨ての人はそのまま） {x}{xS}＝話に出る相手 {n}＝数 {match}＝競技の名前
- 鍵の意味は各 txt の頭。どの鍵をいつ出すかは src/core/matchTalk.ts。
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'src', 'data', 'match_impressions.json')
MAIN = ['cin', 'ark', 'cg', 'ls', 'comp', 'cbank', 'tb', 'park', 'pk', 'fort']
IDS = {
    'レオン': 'npc_02_kanzaki', 'ココ': 'npc_03_kurose', 'リチャード': 'npc_04_mido', 'クロエ': 'npc_05_shiraishi', 'マイク': 'npc_06_kiryu',
    'ダニー': 'npc_07_tachibana', 'エミリー': 'npc_09_asahina', 'フェリックス': 'npc_10_kujo', 'ロザリー': 'npc_11_kisaragi', 'ヘレナ': 'npc_15_helena',
    'ユリア': 'npc_16_yulia', 'アレン': 'npc_17_allen', 'ランス': 'npc_18_lance', 'セリーヌ': 'npc_19_celine', 'マレーネ': 'npc_20_marlene',
    'ワット': 'npc_24_watt', 'レックス': 'npc_25_rex', 'モニカ': 'npc_26_monica', 'ユリウス': 'npc_02_julius', 'ノワール': 'npc_21_noir',
    'ニヴェール': 'npc_22_niveal', 'セバスチャン': 'npc_23_sebastian',
}
FACES = {'normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'}
FACE = {
    'smile': 't star teamTop lived gems lot bestDay took allinWin gift doc withHero allLived solo bedHero heroWith lead top back boss rise pal',
    'smirk': 'hid heroBoss infHero inf sabWin stole beatHero caught caughtHero',
    'sad': 'fired down dog l left fell out none sabLose allinLose edge gone last outL outN',
    'think': 'fooled heroInf crashHero crash crashWith heroLie heroStole lied boom clashHero clash heroSab died lock teamLow noLot preA preL wait few',
}
DEFAULT = {k: f for f, ks in FACE.items() for k in ks.split()}
# 主人公も同じ日に奈落マッチへ出る時の「out」は、チップが尽きた「out」と別の表情
DEFAULT_BY_FILE = {('hero', 'out'): 'think'}


def read(name):
    people, who = {}, None
    for no, raw in enumerate(open(os.path.join(HERE, f'{name}.txt'), encoding='utf-8'), 1):
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        at = f'{name}.txt:{no}'
        if line.startswith('@'):
            if line[1:] not in IDS:
                sys.exit(f'{at} 知らない人: {line}')
            who = people.setdefault(IDS[line[1:]], {})
            continue
        key, _, body = line.partition(' ')
        if who is None or not body:
            sys.exit(f'{at} 読めない行: {line}')
        add_line(who, name, key, body.strip(), at)
    if set(people) != set(IDS.values()):
        sys.exit(f'{name}.txt いない人がある: {set(IDS.values()) - set(people)}')
    return people


def add_line(who, name, key, body, at):
    if name == 'small':
        parts = [x.strip() for x in body.split('|')]
        if len(parts) != 3 or not all(parts) or key in who:
            sys.exit(f'{at} 立ち話は「聞く|打ち解けた返事|素っ気ない返事」を 1 つずつ: {body}')
        who[key] = parts
        return
    face = DEFAULT_BY_FILE.get((name, key), DEFAULT.get(key, 'normal'))
    head, sep, tail = body.rpartition(' :')
    if sep:
        body, face = head.strip(), tail.strip()
    if face not in FACES:
        sys.exit(f'{at} 知らない表情: {face}')
    boxes = [x.strip() for x in body.split('/')]
    if not all(boxes):
        sys.exit(f'{at} 空の箱: {body}')
    who.setdefault(key, []).append([boxes, face])


def main():
    main_ = {m: read(m) for m in MAIN}
    side = {n: read(n) for n in ('abyss', 'hero', 'now', 'small')}
    npcs = {i: {'main': {m: main_[m][i] for m in MAIN}, **{n: side[n][i] for n in side}} for i in IDS.values()}
    # 全員に同じ鍵がそろっているか（1 人だけ無い鍵は書き忘れ）
    for n, table in {**main_, **side}.items():
        every = set().union(*(set(v) for v in table.values()))
        for i, v in table.items():
            if every - set(v):
                sys.exit(f'{n}.txt {i} に無い鍵: {sorted(every - set(v))}')
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'_note': 'tools/match_talk/build.py で作る。直すのは tools/match_talk/*.txt', 'npcs': npcs}, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(sum(len(x) if n != 'small' else 1 for n, t in {**main_, **side}.items() for v in t.values() for x in v.values()), '本')


if __name__ == '__main__':
    main()
