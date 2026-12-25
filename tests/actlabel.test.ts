import { describe, expect, it } from 'vitest';
import { fitActLabel } from '../src/ui/actlabel';

describe('右下の行動ボタンの文字', () => {
  it('短い言葉は1行', () => {
    expect(fitActLabel('話す')).toEqual({ lines: ['話す'], size: 'big', n: 2 });
    expect(fitActLabel('調べる')).toEqual({ lines: ['調べる'], size: 'big', n: 3 });
    expect(fitActLabel('席に着く')).toEqual({ lines: ['席に着く'], size: 'mid', n: 4 });
  });
  it('輪に入らない言葉は、切れ目のよい所で2行', () => {
    expect(fitActLabel('演台に立つ')).toEqual({ lines: ['演台に', '立つ'], size: 'mid', n: 3 });
    expect(fitActLabel('位置につく').lines).toEqual(['位置に', 'つく']);
    expect(fitActLabel('盤を広げる').lines).toEqual(['盤を', '広げる']);
    expect(fitActLabel('一緒に寝たい').lines).toEqual(['一緒に', '寝たい']);
    expect(fitActLabel('競技を始める').lines).toEqual(['競技を', '始める']);
    expect(fitActLabel('Take the podium')).toEqual({ lines: ['Take the ', 'podium'], size: 'long', n: 5 });
  });
  it('英語の1語は途中で切らない', () => { expect(fitActLabel('Terminal').lines).toEqual(['Terminal']); });
  it('分けても言葉は変わらない', () => {
    for (const s of ['演台に立つ', 'Open the board', '切れ目無文字列', '']) expect(fitActLabel(s).lines.join('')).toBe(s);
  });
});
