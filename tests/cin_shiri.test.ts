/**
 * エミリーとのしりとり（core/cin_shiri.ts。2026-12-04 本人）。
 */
import { describe, expect, it } from 'vitest';
import { SHIRI_WORDS, emilyTurn, heroWords, lastKana, shiriAgain, shiriStart, wordOf } from '../src/core/cin_shiri';
import { t } from '../src/i18n/i18n';

describe('しりとり', () => {
  it('続ける字：ー は一つ前、小さい字は大きく', () => {
    expect(lastKana('るびー')).toBe('び');
    expect(lastKana('かぼちゃ')).toBe('や');
    expect(lastKana('きんぎょ')).toBe('よ');
  });
  it('どの言葉の終わりからでも続けられる（「ん」以外）', () => {
    const starts = new Set(SHIRI_WORDS.map((w) => w[1][0]));
    for (const w of SHIRI_WORDS) { const k = lastKana(w[1]); if (k !== 'ん') expect(starts.has(k), w[1]).toBe(true); }
  });
  it('主人公の選択肢は、続く字で始まり、出た言葉を使わない', () => {
    const st = shiriStart(0);
    const { words, lose } = heroWords(st, 'x');
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) { expect(w[1][0]).toBe('り'); expect(lastKana(w[1])).not.toBe('ん'); }
    if (lose) expect(lastKana(lose[1])).toBe('ん');
  });
  it('長く続けても、エミリーの言葉は正しくつながり、文はすべてある', () => {
    for (let g = 0; g < 30; g++) {
      let st = shiriStart(0);
      for (let i = 0; i < 40 && !st.over; i++) {
        const { words } = heroWords(st, `${g}:${i}`);
        const turn = words.length ? emilyTurn(st, words[0][1], `${g}:${i}`, false, 0) : emilyTurn(st, 'giveUp', `${g}:${i}`, false, 0);
        for (const l of turn.lines) expect(t(l.key, { w: 'X', k: 'X', h: 1, e: 1 }), l.key).not.toBe(l.key);
        const next = turn.next;
        if (!next.over && !next.cheat && words.length) {
          const last = next.used[next.used.length - 1];
          expect(last[0]).toBe(lastKana(words[0][1]));
          expect(next.k).toBe(lastKana(last));
        }
        if (next.cheat) st = emilyTurn(next, 'call', `${g}:${i}:c`, false, 0).next;
        else st = next;
      }
      expect(st.h + st.e).toBeLessThanOrEqual(1);
    }
  });
  it('わざと「ん」で負けると、エミリーは気づいて好意が上がる', () => {
    const st = { ...shiriStart(0), k: 'み', used: ['しりとり'] };
    const turn = emilyTurn(st, 'みかん', 's', false, 0);
    expect(turn.next.e).toBe(1);
    expect(turn.ask).toBe('n.shiriAgain');
    expect(turn.like).toBeGreaterThanOrEqual(3);
    expect(turn.lines.some((l) => l.key.startsWith('cin.pm.n.s.heroNKind'))).toBe(true);
  });
  it('一時停止して、もう 1 回もできる', () => {
    const p = emilyTurn(shiriStart(0), 'pause', 's', false, 0);
    expect(p.next.paused).toBe(true);
    const a = shiriAgain({ ...p.next, over: true }, true, 's', 1);
    expect(a.ask).toBe('n.shiri');
    expect(wordOf(a.next.used[0])).toBeTruthy();
  });
});
