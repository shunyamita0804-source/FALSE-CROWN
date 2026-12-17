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
  it('ワット・レックス・モニカの笑い・驚きも中身の無い声（12-17：無いと返事の声が無音）', () => {
    for (const x of ['へへ。', 'ふひっ。', 'ひっ!?', 'う、うわっ。', 'えっ、ええっ？', 'へっ。', 'あぁ!?', 'えへへっ。']) expect(isTagHk(x), x).toBe(true);
    // 新しい3人の笑顔・驚き・にやつきには、頭に重ねられる声が1つ以上ある
    const has = (id: string, emo: string) => Object.entries(CH[id]).some(([k, e]) => new RegExp(`^emo_${emo}\\d*$`).test(k) && isTagHk(e.t));
    for (const emo of ['smile', 'surprise', 'smirk']) expect(has('npc_24_watt', emo), `watt ${emo}`).toBe(true);
    expect(has('npc_25_rex', 'smile')).toBe(true);
    expect(has('npc_25_rex', 'anger')).toBe(true);
    expect(has('npc_26_monica', 'smile')).toBe(true);
  });
  it('全員、ふつうの顔に使える中身の無い声が1つ以上ある', () => {
    for (const [id, v] of Object.entries(CH)) {
      const tags = Object.entries(v).filter(([k, e]) => /^emo_normal\d*$/.test(k) && isTagHk(e.t));
      expect(tags.length, id).toBeGreaterThan(0);
    }
  });
});
