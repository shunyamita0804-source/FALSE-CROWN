import { describe, expect, it } from 'vitest';
import { sentenceAt, subSentences } from '../src/ui/subSentences';
import tv from '../src/data/tutorial_voice.json';

describe('説明の字幕は 1 つの枠に 1 文（2026-12-22）', () => {
  it('「。」で分け、閉じかっこと強調の印は前の文に付ける', () => {
    expect(subSentences('赤と青の門には定員があります。ただし、[[約束が守られるとは限りません]]。最後は「あなた」です。')).toEqual([
      '赤と青の門には定員があります。',
      'ただし、[[約束が守られるとは限りません]]。',
      '最後は「あなた」です。',
    ]);
    expect(subSentences('[[一つ。二つ]]です。')).toEqual(['[[一つ。二つ]]です。']);
    expect(subSentences('「行こう。」と言った。次へ。')).toEqual(['「行こう。」と言った。', '次へ。']);
  });
  it('声の進みに合わせて、文字数の割合で文が替わる', () => {
    const text = 'あいう。かきくけこさしすせそ。';
    expect(sentenceAt(text, 0)).toBe('あいう。');
    expect(sentenceAt(text, 0.2)).toBe('あいう。');
    expect(sentenceAt(text, 0.5)).toBe('かきくけこさしすせそ。');
    expect(sentenceAt(text, 1)).toBe('かきくけこさしすせそ。');
  });
  it('収録の字幕は、分けても文字が欠けない', () => {
    const m = (tv as { matches: Record<string, { steps?: Record<string, { text?: string }> }> }).matches;
    let n = 0;
    for (const v of Object.values(m)) for (const st of Object.values(v.steps ?? {})) {
      if (typeof st?.text !== 'string' || !st.text) continue;
      n++;
      expect(subSentences(st.text).join('')).toBe(st.text.replace(/\s+(?=\S)/g, (x, i) => (st.text!.slice(0, i).match(/[。！？!?」』）)】\]]$/) ? '' : x)));
    }
    expect(n).toBeGreaterThan(50);
  });
});
