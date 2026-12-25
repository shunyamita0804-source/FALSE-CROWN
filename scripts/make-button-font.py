#!/usr/bin/env python3
"""右下の丸いボタンなど、大きく見せる短い言葉の字（Shippori Mincho B1 ExtraBold、OFL）を、使う字だけにして作る。

入れる字：日本語の文のうち 8 文字までの物と、カンパニーの 20 文字までの物（帯の言葉）、かな・数字・記号。
ボタンに新しい言葉を足して tests/button_font.test.ts が落ちたら、これを流す。入っていない字は、端末の明朝で出る。
  python3 -m venv /tmp/v && /tmp/v/bin/pip install fonttools brotli
  (cd /tmp && npm pack @fontsource/shippori-mincho-b1 @fontsource/noto-serif-jp と展開)
  /tmp/v/bin/python scripts/make-button-font.py <shippori-mincho-b1 の files> <noto-serif-jp の files>
「！」と「？」だけは Noto Serif JP Black（Shippori は斜めの筆の形で、行の中で浮く）。
"""
import json, pathlib, sys
from fontTools.ttLib import TTFont
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/assets/fonts'
ship, noto = map(pathlib.Path, sys.argv[1:3])
chars = set()
for f in sorted((ROOT / 'src/locales/ja').glob('*.json')):
    for k, v in json.loads(f.read_text()).items():
        if isinstance(v, str) and len(v.replace('\n', '')) <= (20 if k.startswith('comp.') else 8):
            chars |= set(v)
for v in json.loads((ROOT / 'src/locales/ja/comp_lines.json').read_text()).values():
    chars |= set(v.get('bl', '')) if isinstance(v, dict) else set()  # 失敗した時の叫び（顔のアップの帯に出る）
chars |= {chr(c) for c in range(0x3041, 0x30FF)} | set('0123456789０１２３４５６７８９％%　 、。・…ー〜「」（）＋−×')
chars -= set('\n！？')


def make(src, use, dst):
    font = TTFont(src)
    opt = subset.Options(flavor='woff2', layout_features=['*'], notdef_outline=True)
    s = subset.Subsetter(opt)
    s.populate(text=''.join(sorted(use)))
    s.subset(font)
    font.flavor = 'woff2'
    font.save(OUT / dst)
    have = set(map(chr, font.getBestCmap()))
    print(dst, len(have), (OUT / dst).stat().st_size)
    return have


have = make(ship / 'shippori-mincho-b1-japanese-800-normal.woff2', chars, 'button_mincho.woff2')
make(ship / 'shippori-mincho-b1-latin-800-normal.woff2', {chr(c) for c in range(0x20, 0x7F)} - set('!?'), 'button_mincho_latin.woff2')
make(noto / 'noto-serif-jp-japanese-900-normal.woff2', set('！？'), 'button_mincho_mark.woff2')
miss = {c for c in chars if c not in have and ord(c) > 0x7F}
print('字の無い物', ''.join(sorted(miss)))
(ROOT / 'src/data/button_font_chars.json').write_text(json.dumps({'_note': 'scripts/make-button-font.py が書く。ボタンの字に入っている字', 'chars': ''.join(sorted(have))}, ensure_ascii=False, indent=1) + '\n')
