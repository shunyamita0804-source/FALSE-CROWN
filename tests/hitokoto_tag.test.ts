import { describe, expect, it } from 'vitest';
import hk from '../src/data/hitokoto.json';
import { isTagHk } from '../src/audio/hkTag';

const CH = (hk as unknown as { characters: Record<string, Record<string, { t: string }>> }).characters;

describe('台詞の頭に重ねる一言（中身の無い声だけ）', () => {
  it('中身のある一言は外す（12-14 ココの「そうなんですね」）', () => {
    expect(isTagHk('そうなんですね。')).toBe(false);
    expect(isTagHk('いいこと聞いちゃった。')).toBe(false);
    expect(isTagHk('少し、考えさせて。')).toBe(false);
    expect(isTagHk('はい。')).toBe(true);
    expect(isTagHk('えへへ。')).toBe(true);
    expect(isTagHk('うーん……。')).toBe(true);
    expect(isTagHk('えっ!?')).toBe(true);
  });
  it('全員、ふつうの顔に使える中身の無い声が1つ以上ある', () => {
    for (const [id, v] of Object.entries(CH)) {
      const tags = Object.entries(v).filter(([k, e]) => /^emo_normal\d*$/.test(k) && isTagHk(e.t));
      expect(tags.length, id).toBeGreaterThan(0);
    }
  });
});
