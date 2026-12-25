/** 英語の時も声は日本語のまま鳴らす（本人の決定 2026-12-25）。画面の英語から日本語の原文を引けるか */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jaOf } from '../src/i18n/i18n';
import { lineText } from '../src/i18n/data';
import { setLang, t } from '../src/i18n/i18n';

describe('英語の台詞の声', () => {
  beforeAll(async () => { await setLang('en'); });
  afterAll(async () => { await setLang('ja'); });
  it('訳した台詞から原文を引く', () => {
    const ja = 'モニカ、一回も盗んでないよ？', en = lineText(ja);
    expect(en).not.toBe(ja);
    expect(jaOf(en)).toBe(ja);
  });
  it('名前を後から埋めた台詞でも引く', () => {
    const ja = '{x}は大丈夫だよ、信じてあげようよ。', en = lineText(ja).replace('{x}', 'Rex');
    expect(en).toContain('Rex');
    expect(jaOf(en)).toBe(ja);
  });
  it('一文ずつ出した時は、その順番の文を引く', () => {
    lineText('……すまない。使わせてもらう。');
    expect(jaOf("...I'm sorry.")).toBe('……すまない。');
  });
  it('鍵で引いた台詞と、原文の分からない文', () => {
    expect(jaOf(t('ls.say.plan.stay'))).toMatch(/[ぁ-ん]/);
    expect(jaOf('No such line exists.')).toBeUndefined();
  });
});
