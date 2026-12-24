/**
 * 英語版の仕組み：訳の点検の道具（scripts/locale/en.mjs）、原文で引く訳、名前を先に埋めた文の拾い方、訳が無い時の代わり。
 * 「全部訳してあるか」はここでは見ない（日本語を足すたびに落ちると困るため）。残りは en.mjs status で数える。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { LINES } from '../src/i18n/en';
import { hasLine, lineIf, lineText, plainMarks } from '../src/i18n/data';
import { getLang, setLang } from '../src/i18n/i18n';
import { fillNames } from '../src/data/characters';
import { tn, ME, YOU } from '../src/npc/speech';
import { splitSentences } from '../src/core/sentences';
// @ts-expect-error 道具は素の JavaScript
import { load, problem } from '../scripts/locale/en.mjs';

type Row = { file: string; key?: string; ja: string; en?: string; stale: boolean };
afterEach(() => setLang('ja'));

describe('訳のファイル', () => {
  it('入っている訳に、日本語・全角の記号・原文に無い差し込み口・使わない言葉が残っていない', () => {
    const bad = (load().rows as Row[]).filter((r) => r.en !== undefined && /残って|原文に無い|ではなく|にしない/.test(problem(r.ja, r.en) ?? ''));
    expect(bad.map((r) => `${r.file} ${r.key ?? r.ja}：${problem(r.ja, r.en)}`)).toEqual([]);
  });
  it('点検は、足りない差し込み口と使わない言葉を見つける', () => {
    expect(problem('{n} メダル払う', 'Pay {n} medals')).toBeNull();
    expect(problem('{n} メダル払う', 'Pay medals')).toMatch(/\{n\}/);
    expect(problem('{n} メダル払う', 'Pay {n} pieces')).toMatch(/medal/);
    expect(problem('{you}はどう思う？', 'What do you think?')).toBeNull();
    expect(problem('おはよう。', 'おはよう。')).toMatch(/日本語/);
  });
});

describe('英語で引く', () => {
  it('日本語の時は原文のまま、英語の時は訳。訳が無い文は原文（lineIf は undefined）', async () => {
    const ja = Object.keys(LINES).find((k) => !k.includes('{'))!;
    expect(lineText(ja)).toBe(ja);
    await setLang('en');
    expect(getLang()).toBe('en');
    expect(lineText(ja)).toBe(LINES[ja]);
    expect(lineIf('まだ訳していない文です。')).toBeUndefined();
    expect(lineText('まだ訳していない文です。')).toBe('まだ訳していない文です。');
    expect(hasLine('まだ訳していない文です。')).toBe(false);
  });
  it('名前や数を先に埋めた文でも、元の文の訳を見つけて同じ所へ埋める', async () => {
    await setLang('en');
    expect(lineText('今日の奈落組がいちばん警戒しているのは……アレックス、あなただよ。')).toBe('The one the Abyss group is most wary of today is... you, アレックス.');
    expect(fillNames('{short:npc_16_yulia}は「平気」と言って笑ってみせた。')).toBe('Yulia smiled and said, "I\'m fine."');
  });
  it('決まった文字の少ない原文（「{a}と{b}」など）は、たまたま「と」が入った文には合わない', async () => {
    await setLang('en');
    expect(lineIf('……分け方で揉めないといいですね')).toBeUndefined();
    expect(lineIf('Curry and riceだと14文字なんだよね。')).toBeUndefined();
  });
  it('プログラムで足した全角の印は、英語の時だけ半角になる。日本語の残る文は触らない', async () => {
    expect(plainMarks('「あ」（い）')).toBe('「あ」（い）');
    await setLang('en');
    expect(plainMarks('Hmm, 「Lots of books」 alone（2）')).toBe('Hmm, "Lots of books" alone (2)');
    expect(plainMarks('「あ」（い）')).toBe('「あ」（い）');
  });
  it('呼び方と一人称は you と I になる', async () => {
    expect(ME('npc_26_monica')).toBe('モニカ');
    await setLang('en');
    expect(ME('npc_26_monica')).toBe('I');
    expect(YOU.npc_25_rex).toBe('You');
    expect(tn('cin.chat.noIdea', 'npc_25_rex')).toMatch(/^[\x20-\x7e]+$/);
  });
  it('英語の文も 1 文ずつに分かれる', () => {
    expect(splitSentences('Good morning. Did you sleep well? I did!')).toEqual(['Good morning.', 'Did you sleep well?', 'I did!']);
  });
});
