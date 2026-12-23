import { describe, expect, it } from 'vitest';
import BANK from '../src/locales/ja/cbank_lines.json';
import DRAFT from '../src/data/pair_draft.json';

// 呼び方（「〇〇さん」「〇〇くん」）ごと差し込む台詞に、文の側でも「さん」を付けると「ロザリーさんさん」になる
describe('呼び方ごと差し込む台詞に「さん」を重ねない', () => {
  it('クラウン・バンク（{x} は cbkCall が呼び方ごと入れる）', () => {
    expect(JSON.stringify(BANK).match(/\{x\}(さん|ちゃん|くん)/g) ?? []).toEqual([]);
  });
  it('奈落マッチの組み決め（{w} は callName が呼び方ごと入れる）', () => {
    const { _note, ...lines } = DRAFT as Record<string, unknown>;
    expect(JSON.stringify(lines).match(/\{w\}(さん|ちゃん|くん)/g) ?? []).toEqual([]);
  });
});
