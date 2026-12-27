#!/usr/bin/env python3
"""題名・日付・「第○回」・勝ちの発表など、場面の山に出す字（Shippori Mincho B1 SemiBold、OFL）を、使う字だけにして作る。

入れる字：画面の文のうち 12 文字までの物（「。」の無い物）、題名の画面の言葉、参加者の名前、かな・数字・記号。
言葉を足して tests/title_font.test.ts が落ちたら、これを流す。入っていない字は、端末の明朝で出る。
  python3 -m venv /tmp/v && /tmp/v/bin/pip install fonttools brotli
  (cd /tmp && npm pack @fontsource/shippori-mincho-b1 と展開)
  /tmp/v/bin/python scripts/make-title-font.py <shippori-mincho-b1 の files>
"""
import json, pathlib, re, sys
from fontTools.ttLib import TTFont
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/assets/fonts'
ship = pathlib.Path(sys.argv[1])
MAX = 12
chars = set()
for f in sorted((ROOT / 'src/locales/ja').glob('*.json')):
    for k, v in json.loads(f.read_text()).items():
        if isinstance(v, str) and '。' not in v and len(re.sub(r'\{[^}]*\}|\s', '', v)) <= MAX:
            chars |= set(re.sub(r'\{[^}]*\}', '', v))
for f in sorted((ROOT / 'src/ui').rglob('*.ts')):
    for m in re.finditer(r'"((?:[^"\\\n]|\\.)*)"|\'((?:[^\'\\\n]|\\.)*)\'|`((?:[^`\\]|\\.)*)`', f.read_text()):
        v = re.sub(r'\$\{[^}]*\}|\s', '', m[1] or m[2] or m[3] or '')
        if '。' not in v and len(v) <= MAX:
            chars |= set(v)
# 主人公の名前（本人が打つ）に多い字。優勝者の名前の中で、1 文字だけ別の書体になるのを減らす
chars |= set('佐藤鈴木高橋田中伊渡辺山本村小林加吉佐々松井口斎清阿部森池石川前岡長谷近後坂遠青西福太三浦原竹金子和上野武杉千葉菅河久保工岩桜内新宮大塚平丸今安柴服樋宇水島崎横市永星関矢荒秋土尾北南東沢澤栗梅堀飯馬成黒白赤倉広浜濱片桐桑堤滝瀧篠荻望月古賀熊相早須神奥根萩笠'
             '舜也翔大悠真斗陽蓮湊樹颯朝陸海空拓哉健一二郎次太介輔助俊隆剛誠仁智勇優希望結衣葵凛咲花美香奈菜愛莉彩楓琴音乃々実由紀恵子織里沙佳菜絵理麻衣友直幸和正義明昭弘浩宏博康孝秀英雄夫男生亮涼司史章文彦晃晴春夏秋冬雪光輝龍竜虎豪志信雅裕祐佑貴之尚敏哲修純淳潤駿隼律怜玲瑠璃瑛瑞穂萌芽詩歩遥心桃杏芹蒼碧航渉匠創奏響弥')
chars = {c for c in chars if ord(c) > 0x7F}
chars |= {chr(c) for c in range(0x3041, 0x30FF)} | set('０１２３４５６７８９％　、。・…ー—〜「」『』（）＋−×！？')


def make(src, use, dst):
    font = TTFont(src)
    for tb in font['cmap'].tables:  # 副題の「～」（全角チルダ）は字が無いので、波線「〜」の形を当てる
        if 0x301C in tb.cmap:
            tb.cmap.setdefault(0xFF5E, tb.cmap[0x301C])
    s = subset.Subsetter(subset.Options(flavor='woff2', layout_features=['kern', 'palt', 'liga'], notdef_outline=True))
    s.populate(text=''.join(sorted(use)))
    s.subset(font)
    font.flavor = 'woff2'
    font.save(OUT / dst)
    have = set(map(chr, font.getBestCmap()))
    print(dst, len(have), (OUT / dst).stat().st_size)
    return have


have = make(ship / 'shippori-mincho-b1-japanese-600-normal.woff2', chars, 'title_mincho.woff2')
make(ship / 'shippori-mincho-b1-latin-600-normal.woff2', {chr(c) for c in range(0x20, 0x7F)}, 'title_mincho_latin.woff2')
print('字の無い物', ''.join(sorted(chars - have)))
(ROOT / 'src/data/title_font_chars.json').write_text(json.dumps({'_note': 'scripts/make-title-font.py が書く。題名の字に入っている字', 'chars': ''.join(sorted(have))}, ensure_ascii=False, indent=1) + '\n')
