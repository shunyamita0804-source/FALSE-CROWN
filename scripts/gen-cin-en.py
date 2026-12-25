# 新クラウン・インサイトの英語の問題（2026-12-25、英語版）。
# 使い方: python3 scripts/gen-cin-en.py src/data/cin_questions.json
# 言葉は scripts/cin_topics_en.txt。ヒントの割り当て（チームごとに違うヒント・残る候補の数）は日本語と同じ gen-cin-clues.py の assign を使う。
import json, os, re, sys
from concurrent.futures import ProcessPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
KIND = {'k': 'kind', 'p': 'place', 't': 'trait', 'l': 'look', 'a': 'action', 'u': 'use', 's': 'season', 'm': 'theme', 'f': 'taste', 'n': 'nature'}

# 答えのありそうさ。日本語は全部 0.5。英語は候補が多めなので、自動対戦の当たる早さが日本語に近くなる値にした（docs/cin.md）
W_ANS = {4: 0.6, 6: 0.8, 8: 0.8}

G = {'__name__': 'gen_cin_clues', '__file__': os.path.join(HERE, 'gen-cin-clues.py')}
exec(open(G['__file__'], encoding='utf-8').read(), G)

# 字のヒント（台詞の "" の中に入るので、字は囲まない）。形を変えたら src/matches/cin.ts の clueFits・reportChoices も直す
def letters(ans):
  ch = ans.upper()
  out = [(f'Letter {i + 1} is {ch[i]}', 'letter') for i in range(1, len(ch) - 1)]
  return out + [(f'Starts with {ch[0]}', 'first'), (f'Ends with {ch[-1]}', 'last')]

def fits(t, tags, clue):
  t = t.upper()
  m = re.match(r'^Letter (\d+) is (.)$', clue)
  if m: return t[int(m.group(1)) - 1:int(m.group(1))] == m.group(2)
  m = re.match(r'^Starts with (.)$', clue)
  if m: return t[0] == m.group(1)
  m = re.match(r'^Ends with (.)$', clue)
  if m: return t[-1] == m.group(1)
  return clue in tags

G['letters'], G['fits'], G['topic_of'] = letters, fits, lambda qid: None

def read(path):
  topics, words = [], []
  for no, line in enumerate(open(path, encoding='utf-8'), 1):
    line = line.strip()
    if not line or line[0] == '#': continue
    if line[0] == '@':
      tid, name = line[1:].split(' ', 1)
      topics.append((tid, name, []))
    elif line[0] == '=':
      head, *hints = [x.strip() for x in line[1:].split('|')]
      m = re.match(r'^(\w+)(?: \((.*)\))?$', head)
      attrs = {}
      for i, h in enumerate(hints):
        kind, text = h.split(':', 1)
        attrs['abcdefgh'[i]] = (text, KIND[kind])
      qid = 'en_' + m.group(1).lower()
      words.append((qid, m.group(1), [x.strip() for x in (m.group(2) or '').split(',') if x.strip()], attrs, []))
      topics[-1][2].append(qid)
    elif line[0] == '>':
      for c in line[1:].split(','):
        w, ks = c.strip().split(':')
        words[-1][4].append((w, ks))
    else: sys.exit(f'{path}:{no}: 読めない行')
  return topics, words

def check(topics, words):
  bad, by = [], {w[0]: w for w in words}
  if len(by) != len(words): bad.append('同じ答えの問題が 2 つある')
  for tid, _name, ids in topics:
    if [len(by[x][1]) for x in ids] != G['SLOT_LEN']: bad.append(f'{tid}: 答えの文字数が 4・6・8 でない {ids}')
  for qid, ans, al, attrs, cands in words:
    if len(attrs) < 6: bad.append(f'{qid}: ヒントが足りない')
    if len(set(a[0] for a in attrs.values())) != len(attrs): bad.append(f'{qid}: 同じヒントが 2 つ')
    if len(cands) < 5: bad.append(f'{qid}: 候補が足りない')
    seen = [ans.lower()] + [a.lower() for a in al]
    for w, ks in cands:
      if len(w) != len(ans) or not w.isalpha(): bad.append(f'{qid}: 候補「{w}」の文字数')
      if w.lower() in seen: bad.append(f'{qid}: 候補「{w}」が重なっている')
      if any(k not in attrs for k in ks): bad.append(f'{qid}: 候補「{w}」の記号 {ks}')
      seen.append(w.lower())
  if bad: sys.exit('\n'.join(bad))

def build(w):
  qid, ans, al, attrs, cands = w
  clues, sc, stats, u1, u2 = G['assign'](qid, ans, attrs, cands)
  cc = [{'t': ans, 'fit': [0, 0, 0], 'tags': [a[0] for a in attrs.values()], 'w': W_ANS[len(ans)]}]
  cc += [{'t': t, 'fit': [0, 0, 0], 'tags': [attrs[k][0] for k in ks], 'w': 0.8} for (t, ks) in cands]
  q = {'id': qid, 'genre': 'word', 'level': 2, 'answer': ans, 'aliases': al,
    'stages': [{'mask': '○' * len(ans), 'hint': '', 'cat': ''} for _ in range(3)], 'clues': clues, 'cands': cc}
  return q, f'{qid:14} score={sc:5.1f} 1チームの残り={stats} 3チーム合わせ {u1}/{u2}'

if __name__ == '__main__':
  p = sys.argv[1]
  topics, words = read(os.path.join(HERE, 'cin_topics_en.txt'))
  check(topics, words)
  with ProcessPoolExecutor() as ex: done = list(ex.map(build, words))
  print('\n'.join(x[1] for x in done), file=sys.stderr)
  d = json.load(open(p, encoding='utf-8'))
  d['en'] = [x[0] for x in done]
  d['topics']['en'] = [{'id': tid, 'name': name, 'qs': ids} for tid, name, ids in topics]
  dd = {}
  for w in words:
    for h, cat in w[3].values():
      if h not in dd.setdefault(cat, []): dd[cat].append(h)
  d['dict']['en'] = dd
  d['_note'] = re.sub(r'英語は旧 12 問のまま（.*?）。', '英語は scripts/gen-cin-en.py で作る（日本語の訳ではなく、4・6・8 文字の英単語から作り直した物。作りは同じ）。', d['_note'])
  open(p, 'w', encoding='utf-8').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
