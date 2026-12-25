# 新クラウン・インサイトの日本語の問題（チームごとに違うヒント。2026-12-04 本人がカードで選択）。
# 使い方: python3 scripts/gen-cin-clues.py src/data/cin_questions.json
# 各段階で 3 チームに別々のヒント（clues[段階][枠]）。全チーム共通は伏せ字の文字数だけ。
# 枠の割り当ては探索で決める：1 チームだけのヒントでは 1 段階目に 5 個以上・2 段階目に 2〜4 個・3 段階目に 1〜2 個の候補が残り、
# 3 チームのヒントを合わせると 2 段階目で 1 個に決まる（他チームの情報に価値が出る）。字のヒントは 2 段階目からで、1 チームに 1 つまで。
# シルエットはチームごとに別の部分を拡大して見せる（scripts/cin_sil_crops_team.json）。
import json, sys, random, os
HERE = os.path.dirname(os.path.abspath(__file__))

# (id, 答え, 別の書き方, {記号: (ヒントの文, 種類)}, [(候補, 当てはまる記号)])。答えはすべての記号に当てはまる
W = [
('penguin','ペンギン',['ぺんぎん'],{'a':('動物','kind'),'b':('鳥のなかま','kind'),'c':('寒い所にいる','place'),'d':('水族館で見られる','place'),'e':('泳ぐのが得意','trait'),'f':('白と黒','look'),'g':('群れでくらす','trait'),'h':('子どもに人気','trait')},
 [('シロクマ','acdeh'),('アザラシ','acdeh'),('トナカイ','acg'),('フクロウ','ab'),('ダチョウ','abg'),('カワウソ','adeh'),('シマウマ','afg'),('ペリカン','abdg'),('カピバラ','aeh'),('ライオン','agh'),('アルパカ','agh'),('オオカミ','acg'),('ニワトリ','ab'),('マンボウ','ade')]),
('sunflower','ひまわり',['ヒマワリ','向日葵'],{'a':('植物','kind'),'b':('夏に咲く','season'),'c':('黄色い','look'),'d':('背が高くなる','look'),'e':('種を食べられる','use'),'f':('花びらがたくさん','look'),'g':('畑や花壇にある','place'),'h':('太陽の方を向く','trait')},
 [('あさがお','abg'),('たんぽぽ','acf'),('すいせん','acg'),('コスモス','adfg'),('きゅうり','abdg'),('かぼちゃ','abceg'),('なのはな','acg'),('ききょう','abg'),('あじさい','afg'),('とまと','abg')]),
('curry','カレーライス',['カレー'],{'a':('食べ物','kind'),'b':('スプーンで食べる','use'),'c':('辛いことがある','taste'),'d':('給食に出る','theme'),'e':('茶色い','look'),'f':('ごはんを使う','use'),'g':('インドから来た','theme'),'h':('家で作れる','use')},
 [('ハヤシライス','abefh'),('チキンライス','abdfh'),('キーマカレー','abcegh'),('スパゲッティ','adh'),('サンドイッチ','adh'),('ハンバーガー','ae'),('ホットケーキ','aeh'),('クリームパン','ae')]),
('snowman','ゆきだるま',['雪だるま','ユキダルマ'],{'a':('冬に見かける','season'),'b':('手で作る','action'),'c':('頭と胴体がある','look'),'d':('白い','look'),'e':('外にある','place'),'f':('子どもの遊び','theme'),'g':('春になると消える','trait'),'h':('丸い','look')},
 [('ゆきうさぎ','abdefg'),('すなのしろ','bef'),('ぬいぐるみ','bcf'),('しもばしら','adeg'),('マシュマロ','dh'),('どろだんご','befh'),('かざぐるま','bef'),('にんぎょう','bcf'),('ゆきげしき','adeg')]),
('library','としょかん',['図書館'],{'a':('町にある','place'),'b':('静かにする場所','trait'),'c':('本がたくさん','look'),'d':('借りて返す','action'),'e':('無料で入れる','trait'),'f':('学校にもある','place'),'g':('机といすがある','look'),'h':('建物','kind')},
 [('びょういん','abgh'),('えいがかん','abgh'),('ほんやさん','ach'),('きょうかい','abegh'),('じどうかん','aegh'),('きょうしつ','bfg'),('しょくどう','afgh'),('レンタルや','adh'),('ほけんしつ','bfgh'),('しやくしょ','aegh')]),
('taiyaki','たいやき',['タイヤキ','鯛焼き','鯛焼'],{'a':('甘い','taste'),'b':('あんこが入っている','taste'),'c':('魚の形','look'),'d':('温かい','taste'),'e':('屋台で売っている','place'),'f':('焼いて作る','action'),'g':('和菓子','kind'),'h':('手で持って食べる','use')},
 [('どらやき','abfgh'),('ようかん','abg'),('だいふく','abgh'),('おしるこ','abdg'),('たこやき','def'),('わたあめ','aeh'),('クレープ','aefh'),('ドーナツ','ah'),('せんべい','fgh'),('やきいも','adefh'),('カステラ','afh')]),
('ferris','かんらんしゃ',['観覧車','カンランシャ'],{'a':('遊園地にある','place'),'b':('並んで待つ','action'),'c':('ゆっくり回る','action'),'d':('高い所へ行く','trait'),'e':('乗り物','kind'),'f':('景色が見える','trait'),'g':('夜は光る','look'),'h':('とても大きい','look')},
 [('おばけやしき','ab'),('ティーカップ','abce'),('スカイツリー','bdfgh'),('ロープウェイ','bcdef'),('ポップコーン','ab'),('エレベーター','bde'),('ゆうらんせん','bcefg')]),
('onigiri','おにぎり',['おむすび','オニギリ'],{'a':('食べ物','kind'),'b':('手で作る','action'),'c':('お弁当に入る','use'),'d':('のりを巻く','action'),'e':('ごはんを使う','use'),'f':('三角の形','look'),'g':('中に具が入る','look'),'h':('コンビニで売っている','place')},
 [('おだんご','ab'),('ぎょうざ','abcg'),('のりまき','abcdegh'),('おいなり','abceh'),('からあげ','ach'),('にくまん','agh')]),
('mirror','かがみ',['鏡','カガミ'],{'a':('洗面所にある','place'),'b':('手に持つこともある','use'),'c':('自分の顔が見える','trait'),'d':('ガラスでできている','look'),'e':('光を返す','trait'),'f':('割れやすい','trait'),'g':('毎朝使う','use'),'h':('平ら','look')},
 [('コップ','abdfg'),('タオル','abg'),('めがね','bdfg'),('ブラシ','abg'),('おさら','dfgh'),('とけい','dg'),('テレビ','dh'),('おぼん','bh')]),
('muffler','マフラー',['まふらー'],{'a':('身につける','use'),'b':('冬に使う','season'),'c':('首に巻く','action'),'d':('毛糸で編める','look'),'e':('長い','look'),'f':('温かい','trait'),'g':('プレゼントにする','use'),'h':('布でできている','look')},
 [('スカーフ','acegh'),('ネクタイ','acegh'),('てぶくろ','abdfg'),('くつした','adfh'),('セーター','abdfg'),('ストール','acefgh'),('はらまき','adfh'),('エプロン','aeh')]),
('firefly','ほたる',['ホタル','蛍'],{'a':('生き物','kind'),'b':('虫','kind'),'c':('光る','trait'),'d':('水辺にいる','place'),'e':('夏の夜に見られる','season'),'f':('飛ぶ','trait'),'g':('きれいな川にいる','place'),'h':('小さい','look')},
 [('かえる','adeh'),('とんぼ','abdfh'),('めだか','adgh'),('くらげ','acd'),('ちょう','abfh'),('なまず','adg'),('いなご','abfh'),('すずめ','afh'),('うなぎ','adg')]),
('fullmoon','まんげつ',['満月','マンゲツ'],{'a':('夜に見かける','theme'),'b':('月の姿','nature'),'c':('丸い','look'),'d':('お月見','theme'),'e':('空に見える','place'),'f':('光る','trait'),'g':('15日ごろ','theme'),'h':('明るい','look')},
 [('しんげつ','abe'),('はんげつ','abef'),('みかづき','abefh'),('ほしぞら','aef'),('ゆうやけ','eh'),('あさやけ','eh'),('たいよう','cefh'),('おつきみ','adg')]),
('hide','かくれんぼ',['隠れん坊','カクレンボ'],{'a':('子どもの遊び','theme'),'b':('鬼がいる','trait'),'d':('外でも中でもできる','place'),'e':('数を数える','action'),'f':('道具がいらない','trait'),'g':('大人数で遊ぶ','trait'),'h':('見つける','action')},
 [('おにごっこ','abfg'),('けんけんぱ','af'),('じゃんけん','adfg'),('すなあそび','a'),('おままごと','ad'),('こおりおに','abfg'),('かげおくり','af'),('すいかわり','a'),('ぼうしとり','ag'),('はないちもんめ','afg')]),
('signal','しんごう',['信号','シンゴウ'],{'a':('道で見かける','place'),'b':('光る','trait'),'c':('赤・黄・青','look'),'d':('交差点にある','place'),'e':('電気で動く','trait'),'f':('車が止まる','trait'),'g':('柱の上にある','look'),'h':('毎日見る','theme')},
 [('かんばん','abeh'),('じはんき','abeh'),('こうばん','abd'),('がいとう','abegh'),('ふみきり','abef'),('バスてい','afh'),('でんせん','aegh')]),
('abacus','そろばん',['算盤','ソロバン'],{'a':('道具','kind'),'b':('計算に使う','use'),'c':('玉をはじく','action'),'d':('習い事','theme'),'e':('木でできている','look'),'f':('昔からある','theme'),'g':('四角い','look'),'h':('音が出る','trait')},
 [('でんたく','abg'),('ものさし','aeg'),('えんぴつ','ae'),('けんだま','aefh'),('おはじき','cfh'),('かなづち','aeh'),('ホチキス','ah'),('すいえい','d'),('けんどう','deh'),('しゅうじ','dfg')]),
('typhoon','たいふう',['台風','タイフウ'],{'a':('天気','theme'),'b':('風が強い','nature'),'c':('雨がたくさん降る','nature'),'d':('夏から秋に来る','season'),'e':('南の海で生まれる','nature'),'f':('番号がつく','trait'),'g':('渦を巻く','look'),'h':('学校が休みになることも','trait')},
 [('とっぷう','ab'),('こがらし','ab'),('かみなり','ad'),('ゆうだち','acd'),('おおゆき','ah'),('たつまき','abg'),('きりさめ','ac'),('おおあめ','ach'),('つゆいり','ac'),('あまぐも','ac'),('ぼうふう','ab'),('スコール','bc'),('おおしけ','ab')]),
('ninja','にんじゃ',['忍者','ニンジャ'],{'a':('昔の日本','theme'),'b':('刀を持つ','look'),'c':('かくれて動く','action'),'d':('手裏剣を投げる','action'),'e':('黒い服','look'),'f':('人','kind'),'g':('素早い','trait'),'h':('忍び込む','action')},
 [('さむらい','abf'),('とのさま','af'),('ひめさま','af'),('どろぼう','cefgh'),('けいさつ','fg'),('りょうし','f'),('かいとう','cefgh'),('たんてい','cf'),('ひきゃく','afg'),('ぶしょう','abf'),('ろうにん','abf')]),
('pencil','えんぴつ',['鉛筆','エンピツ'],{'a':('学校で使う','theme'),'b':('書く','action'),'c':('けずって使う','action'),'d':('木でできている','look'),'e':('細長い','look'),'f':('芯がある','look'),'g':('消しゴムで消せる','trait'),'h':('筆箱に入る','place')},
 [('チョーク','abe'),('けしごむ','ah'),('ものさし','adeh'),('ふでばこ','a'),('こくばん','ab'),('マーカー','befh'),('クレヨン','abeh'),('わりばし','cde')]),
('watermelon','すいか',['スイカ','西瓜'],{'a':('夏','season'),'b':('果物','kind'),'c':('緑と黒のしま','look'),'d':('中が赤い','look'),'e':('種がある','look'),'f':('大きい','look'),'g':('割って遊ぶ','action'),'h':('畑で育つ','place')},
 [('メロン','abefh'),('りんご','bde'),('いちご','abdh'),('みかん','be'),('ぶどう','abe'),('トマト','adeh'),('バナナ','b'),('キウイ','be'),('ゆかた','a')]),
]

# お題 × 答え 3 つ（2026-12-04 本人）。新しい答え W2 とお題 TOPICS は scripts/cin_topics.py
_T = {}
exec(open(os.path.join(HERE, 'cin_topics.py'), encoding='utf-8').read(), _T)
W = W + _T['W2']
TOPICS = _T['TOPICS']
# お題の追加（2026-12-14 本人「同じ問題が結構出る。文字のお題とカテゴリを増やして」）。scripts/cin_topics2.py
_T2 = {}
exec(open(os.path.join(HERE, 'cin_topics2.py'), encoding='utf-8').read(), _T2)
W = W + _T2['W3']
TOPICS = TOPICS + _T2['TOPICS2']
SLOT_LEN = [4, 6, 8]

def letters(ans):
  ch = list(ans); out = []
  # 最初と最後の字は「〜から始まる」「〜で終わる」で言う（同じ中身のヒントを 2 つ作らない）
  for i, c in enumerate(ch):
    if 0 < i < len(ch) - 1: out.append((f'{i+1}文字目は「{c}」', 'letter'))
  out.append((f'「{ch[0]}」から始まる', 'first'))
  out.append((f'「{ch[-1]}」で終わる', 'last'))
  return out

def fits(t, tags, clue):
  ch = list(t)
  import re
  m = re.match(r'^(\d+)文字目は「(.)」$', clue)
  if m: i = int(m.group(1)) - 1; return i < len(ch) and ch[i] == m.group(2)
  m = re.match(r'^「(.)」から始まる$', clue)
  if m: return ch[0] == m.group(1)
  m = re.match(r'^「(.)」で終わる$', clue)
  if m: return ch[-1] == m.group(1)
  return clue in tags

# お題の言い換えでしかないヒント（2026-12-11 本人の実機：お題「虫」で、チーム C の赤の 1 つ目のヒントが「虫」だった）。
# お題は全チームに見えているので、同じ中身のヒントは何も絞れない。ここに挙げた言葉と、候補の全部に当てはまる言葉はヒントに使わない
TOPIC_SAME = {
  '夏のもの': ['夏'], '冬のもの': ['冬', '冬に使う', '冬に見かける'], '甘いもの': ['甘い'], 'ごはん': ['食べ物'],
  '遊園地': ['遊園地にある'], '乗り物': ['乗り物'], '学校': ['学校で使う'], '空のもの': ['空に見える'],
  '動物園': ['動物', '動物園にいる'], '大昔の生き物': ['大昔の生き物'], '虫': ['虫', '生き物'], '音楽': ['音楽'],
  '行事': ['行事', '日本の行事'], '町': ['町にある'], 'スポーツ': ['スポーツ'], '昔の日本': ['昔の日本'],
}

TOPIC_SAME.update(_T2['TOPIC_SAME2'])

def topic_of(qid):
  for (_tid, name, ids) in TOPICS:
    if qid in ids: return name
  return None

def assign(qid, ans, attrs, cands):
  n = len(ans)
  pool = [(ans, [a[0] for a in attrs.values()])] + [(t, [attrs[k][0] for k in ks]) for (t, ks) in cands if len(t) == n]
  sem = [a for a in attrs.values()]
  # お題の言い換えは使わない（お題は全員に見えているので何も絞れない）。
  # 候補の全部に当てはまるだけの言葉（「人」など）は外さない：遊ぶ人には候補の一覧は見えず、「人」でも十分に絞れるため
  tp = topic_of(qid)
  if tp is not None:
    same = set(TOPIC_SAME.get(tp, []))
    sem2 = [a for a in sem if a[0] not in same]
    if len(sem2) >= 6: sem = sem2
    else: print(f'{qid}: お題の言い換えを外すとヒントが足りない（そのまま）', file=sys.stderr)
  let = letters(ans)
  memo = {}
  def cnt(cl):
    k = tuple(sorted(cl))
    if k not in memo: memo[k] = sum(1 for (t, tg) in pool if all(fits(t, tg, c) for c in cl))
    return memo[k]
  broad = [a for a in sem if cnt([a[0]]) >= 4]
  # 広いヒントが 3 つに足りない時（お題の言い換えを外した問題）は、残す候補の多い順に足す
  if len(broad) < 3: broad += sorted([a for a in sem if a not in broad], key=lambda a: -cnt([a[0]]))[:3 - len(broad)]
  rng = random.Random(qid)
  best = None
  for _ in range(15000):
    s0 = rng.sample(broad, 3)
    rest = [a for a in sem if a not in s0]
    rng.shuffle(rest)
    lets = rng.sample(let, 3)
    slots = []
    ok = True
    used = set(x[0] for x in s0)
    for j in range(3):
      opts = [x for x in rest if x[0] not in used]
      a1 = opts[0] if opts else None
      if not a1: ok = False; break
      used.add(a1[0])
      # 3 段階目は字のヒントか、残りの言葉
      opts2 = [x for x in rest if x[0] not in used]
      a2 = lets[j] if (rng.random() < 0.55 or not opts2) else opts2[0]
      used.add(a2[0])
      slots.append([s0[j], a1, a2])
    if not ok: continue
    sc = 0
    for sl in slots:
      c1, c2, c3 = cnt([sl[0][0]]), cnt([x[0] for x in sl[:2]]), cnt([x[0] for x in sl])
      sc += (0 if c1 >= 5 else (5 - c1) * 6) + (0 if 2 <= c2 <= 4 else 8 * min(abs(c2 - 2), abs(c2 - 4))) + (0 if c3 <= 2 else (c3 - 2) * 5)
    u1 = cnt([sl[0][0] for sl in slots]); u2 = cnt([x[0] for sl in slots for x in sl[:2]])
    sc += (0 if u1 >= 2 else 6) + (0 if u2 == 1 else (u2 - 1) * 4)
    for a in range(3):
      for b in range(a + 1, 3):
        p2 = cnt([x[0] for x in slots[a][:2] + slots[b][:2]])
        sc += 0 if p2 <= 2 else (p2 - 2) * 2
    sc += rng.random() * 0.01
    if best is None or sc < best[0]: best = (sc, slots)
  sc, slots = best
  stats = [(cnt([sl[0][0]]), cnt([x[0] for x in sl[:2]]), cnt([x[0] for x in sl])) for sl in slots]
  return [[{'h': slots[j][k][0], 'cat': slots[j][k][1]} for j in range(3)] for k in range(3)], sc, stats, cnt([sl[0][0] for sl in slots]), cnt([x[0] for sl in slots for x in sl[:2]])

def build_words():
  qs = []
  for (qid, ans, al, attrs, cands) in W:
    for (t, ks) in cands:
      for k in ks: assert k in attrs, (qid, t, k)
    clues, sc, stats, u1, u2 = assign(qid, ans, attrs, cands)
    print(f'{qid:10} {ans:8} score={sc:5.1f} 1チームの残り(1/2/3段階)={stats} 3チーム合わせ 1段階={u1} 2段階={u2}', file=sys.stderr)
    cc = [{'t': ans, 'fit': [0, 0, 0], 'tags': [a[0] for a in attrs.values()], 'w': 0.5}]
    cc += [{'t': t, 'fit': [0, 0, 0], 'tags': [attrs[k][0] for k in ks], 'w': 0.8} for (t, ks) in cands]
    mask = '○' * len(ans)
    qs.append({'id': qid, 'genre': 'word', 'level': 2, 'answer': ans, 'aliases': al,
      'stages': [{'mask': mask, 'hint': '', 'cat': ''} for _ in range(3)], 'clues': clues, 'cands': cc})
  return qs

def build_sil(old):
  gen = {}
  exec(open(os.path.join(HERE, 'gen-cin-questions.py'), encoding='utf-8').read().split("if __name__=='__main__':")[0], gen)
  SIL, SIL_EXTRA = gen['SIL'], gen['SIL_EXTRA']
  crops = json.load(open(os.path.join(HERE, 'cin_sil_crops_team.json'), encoding='utf-8'))
  qs = []
  for (nm, ans, al, k1, k2) in SIL:
    ch = list(ans)
    last = f'「{ch[-1]}」で終わる'
    sec = f'2文字目は「{ch[1]}」' if len(ch) > 2 else last
    first = f'「{ch[0]}」から始まる'
    # 1 段階目はどのチームも分類（見える部分が違う）。2・3 段階目は見た目のヒントと字を、チームごとに別の順で
    clues = [[{'h': k1, 'cat': 'kind'}] * 3,
             [{'h': last, 'cat': 'last'}, {'h': sec, 'cat': 'letter'}, {'h': k2, 'cat': 'look'}],
             [{'h': first, 'cat': 'first'}, {'h': k2, 'cat': 'look'}, {'h': sec if sec != last else first, 'cat': 'letter'}]]
    same = [x for x in SIL if x[3] == k1 and x[0] != nm]
    cc = [{'t': ans, 'fit': [0, 0, 0], 'tags': [k1, k2], 'w': 0.5}] + [{'t': x[1], 'fit': [0, 0, 0], 'tags': [k1] + ([k2] if x[4] == k2 else []), 'w': 0.9} for x in same] + [{'t': t, 'fit': [0, 0, 0], 'tags': [k1], 'w': 0.7} for t in SIL_EXTRA.get(k1, []) if t != ans]
    seen = set(); c2 = []
    for c in cc:
      if c['t'] in seen: continue
      seen.add(c['t']); c2.append(c)
    q0 = next(q for q in old if q['id'] == 'sil_' + nm)
    qs.append({'id': 'sil_' + nm, 'genre': 'silhouette', 'level': 2, 'answer': ans, 'aliases': al,
      'stages': [{'mask': '○' * len(ans), 'hint': '', 'cat': ''} for _ in range(3)], 'clues': clues, 'cands': c2,
      'pic': q0['pic'], 'crops': crops[nm]})
  return qs

def dict_of(qs):
  d = {}
  for q in qs:
    for st in q['clues']:
      for c in st:
        if c['cat'] in ('letter', 'first', 'last'): continue
        d.setdefault(c['cat'], [])
        if c['h'] not in d[c['cat']]: d[c['cat']].append(c['h'])
  for (qid, ans, al, attrs, cands) in W:
    for (h, cat) in attrs.values():
      d.setdefault(cat, [])
      if h not in d[cat]: d[cat].append(h)
  return d

if __name__ == '__main__':
  p = sys.argv[1]
  d = json.load(open(p, encoding='utf-8'))
  old = d['ja']
  qs = build_words() + build_sil(old)
  d['ja'] = qs
  by = {q['id']: q for q in qs}
  bad = []
  for (tid, name, ids) in TOPICS:
    for j, qid in enumerate(ids):
      if qid not in by: bad.append(f'{tid}: {qid} がない'); continue
      if len(by[qid]['answer']) != SLOT_LEN[j]: bad.append(f"{tid}: {qid}「{by[qid]['answer']}」は {len(by[qid]['answer'])} 文字（{SLOT_LEN[j]} 文字の枠）")
    if sum(1 for qid in ids if qid.startswith('sil_')) > 1: bad.append(f'{tid}: シルエットが 2 つ以上')
  used = [qid for (_, _, ids) in TOPICS for qid in ids]
  dup = sorted(set(x for x in used if used.count(x) > 1))
  if dup: bad.append(f'2 つのお題で使っている答え: {dup}')
  ans = [by[q]['answer'] for q in used if q in by]
  dupa = sorted(set(x for x in ans if ans.count(x) > 1))
  if dupa: bad.append(f'同じ答えの問題が 2 つ: {dupa}')
  if bad: print('\n'.join(bad), file=sys.stderr); sys.exit(1)
  d.setdefault('topics', {})['ja'] = [{'id': tid, 'name': name, 'qs': ids} for (tid, name, ids) in TOPICS]
  dd = dict_of(qs)
  for k, v in d['dict']['ja'].items():
    if k in dd:
      for x in v:
        if x not in dd[k]: dd[k].append(x)
    else: dd[k] = v
  d['dict']['ja'] = dd
  d['_note'] = ('新クラウン・インサイトの問題。日本語は scripts/gen-cin-clues.py で作る（チームごとに違うヒント、2026-12-04 本人）。'
    'clues[段階][枠] は各チームのヒント（枠とチームの対応は試合と問題ごとに入れ替える。matches/cin.ts の slotOf）。全チーム共通は伏せ字の文字数だけ。'
    'cands は CPU の推理の母数（tags はその候補に当てはまるヒント、w はありそうさ）。fit は画面側でチームのヒントから計算する。'
    'genre が silhouette の問題は pic（public/assets/cin/sil/ の絵）と crops[段階][枠]（チームごとに別の部分。scripts/cin_sil_crops_team.json）を持つ。シルエットは 1 試合に 2 問まで。'
    '英語は scripts/gen-cin-en.py で作る（日本語の訳ではなく、4・6・8 文字の英単語から作り直した物。作りは同じ）。level は目安で、出題には使わない。')
  open(p, 'w', encoding='utf-8').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
