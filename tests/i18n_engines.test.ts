/**
 * 昔からの競技の名前・説明・ルール、国旗の名前、途中経過の文が、英語の時は英語で出る（日本語の時は元のまま）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { FLAGS } from '../src/data/flags';
import { Rng } from '../src/core/rng';
import { quizText, stageText } from '../src/i18n/data';
import { setLang } from '../src/i18n/i18n';
import { CATALOG, MATCHES } from '../src/matches/registry';
import { genPuzzle, TIEBREAK } from '../src/matches/tiebreak';

const JP = /[぀-ヿ一-鿿]/;
afterEach(() => setLang('ja'));

describe('競技の名前とルールの英語', () => {
  it('日本語の時は元の文のまま', () => {
    expect(MATCHES.p01.name).toBe('数字の鎖');
    expect(MATCHES.p01.rules[0]).toMatch(/4×4 の盤面/);
    expect(FLAGS[0].name).toBe('日本');
    expect(stageText('ラウンド 1 / 6　第 1 問')).toBe('ラウンド 1 / 6　第 1 問');
  });
  it('英語の時：奈落マッチ・遊戯室の遊び・共通決定戦の名前、説明、ルールに日本語が残らない', async () => {
    await setLang('en');
    const ids = Object.keys(MATCHES).filter((id) => /^(p\d\d|q\d\d|s\d\d|h0[12])$/.test(id));
    expect(ids.length).toBeGreaterThan(18);
    for (const e of [...ids.map((id) => MATCHES[id]), TIEBREAK]) {
      expect(e.name, e.id).not.toMatch(JP);
      expect(e.summary, e.id).not.toMatch(JP);
      for (const r of e.rules) expect(r, e.id).not.toMatch(JP);
    }
    for (const c of CATALOG) expect(c.name, c.id).not.toMatch(JP);
    for (const f of FLAGS) expect(f.name, f.id).not.toMatch(JP);
  });
  it('英語の時：途中経過の文', async () => {
    await setLang('en');
    expect(stageText('ラウンド 1 / 6　第 1 問')).toBe('Round 1 / 6 · Q1');
    expect(stageText('休憩（次はラウンド 3）')).toBe('Break (next: Round 3)');
    expect(stageText('ラウンド 1 / 8　記憶と回答')).toBe('Round 1 / 8 · Memorize & answer');
    expect(stageText('終了')).toBe('Finished');
    expect(stageText('ラウンド 1 / 8　出題セットの選択')).toBe('Round 1 / 8 · Choosing the question set');
    for (const l of ['セット 1 / 3　2 巡目', 'ステージ 2 / 6', '第 3 巡 / 12', '相談（次は第 4 巡）', '推理 2 / 8', '3 手目', '1 枚目をめくる', '第 2 回の答え合わせ', '腕立て', '結果']) expect(stageText(l), l).not.toMatch(JP);
  });
  it('英語の時：共通決定戦の問題文・選択肢・解説に日本語が残らない（300 問）', async () => {
    const rng = new Rng({ s: 20261201 });
    const ps = Array.from({ length: 300 }, () => genPuzzle(rng));
    expect(quizText(ps[0].text)).toBe(ps[0].text);
    await setLang('en');
    for (const p of ps) for (const x of [p.text, p.why, ...p.choices]) expect(quizText(x), x).not.toMatch(JP);
    expect(stageText('秘密の数を決める')).toBe('Set your secret number');
  });
});
