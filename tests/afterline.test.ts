import { describe, expect, it } from 'vitest';
import { noteAfter, takeAfter } from '../src/core/afterline';
import { newGame } from '../src/core/state';

const game = () => {
  const s = newGame(7);
  s.day = 3;
  const npc = Object.keys(s.actors).find((x) => x !== 'hero')!;
  return { s, npc };
};

describe('出来事の後の最初の一言', () => {
  it('軽い出来事は 1 回だけ、翌日まで', () => {
    const { s, npc } = game();
    noteAfter(s, npc, { id: 'a', tone: 'light', lines: [['ふふ、いくじなし♡', 'smirk']] });
    expect(takeAfter(s, npc)).toMatchObject({ text: 'ふふ、いくじなし♡', expr: 'smirk' });
    expect(takeAfter(s, npc)).toBeNull();
    noteAfter(s, npc, { id: 'b', tone: 'light', lines: [['x']] });
    s.day += 2;
    expect(takeAfter(s, npc)).toBeNull();
  });
  it('重い出来事は 1 日 1 回、3 日間。同じ文はくり返さない', () => {
    const { s, npc } = game();
    noteAfter(s, npc, { id: 'h', tone: 'heavy', lines: [['1'], ['2'], ['3']] });
    const got: (string | undefined)[] = [];
    for (let d = 0; d < 4; d++) { got.push(takeAfter(s, npc)?.text); expect(takeAfter(s, npc)).toBeNull(); s.day++; }
    expect(got).toEqual(['1', '2', '3', undefined]);
  });
  it('新しい出来事を優先し、重い途中の軽い出来事だけ、その後に戻る', () => {
    const { s, npc } = game();
    noteAfter(s, npc, { id: 'h', tone: 'heavy', lines: [['重1'], ['重2']] });
    expect(takeAfter(s, npc)?.text).toBe('重1');
    noteAfter(s, npc, { id: 'l', tone: 'light', lines: [['軽']] });
    expect(takeAfter(s, npc)?.text).toBe('軽');
    s.day++;
    expect(takeAfter(s, npc)?.text).toBe('重2');
    noteAfter(s, npc, { id: 'h', tone: 'heavy', lines: [['重1'], ['重2']] });
    noteAfter(s, npc, { id: 'w', tone: 'awkward', lines: [['気まずい']] });
    expect(takeAfter(s, npc)?.text).toBe('気まずい');
    expect(takeAfter(s, npc)).toBeNull();
  });
});
