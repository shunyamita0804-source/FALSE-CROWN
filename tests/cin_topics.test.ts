import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { CIN, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const start = (seed: number) => {
  const state = freshState(seed);
  return { state, slot: newSlot(state, 'cin', ALL_IDS.slice(0, 12) as CharId[], 'main') };
};
const topics = (s: CinState) => new Set((s.results ?? []).map((r) => r.q)).size;

describe('インサイトの題数（D-3277）', () => {
  it('新しい試合は2題で終わる', () => {
    const { state, slot } = start(51);
    runToEnd(state, slot);
    const s = slot.state as CinState;
    expect(s.phase).toBe('done');
    expect(topics(s)).toBe(2);
  });
  it('3題の頃に始めた途中のセーブは、始めた時の3題で終わる', () => {
    const conf = CIN.approved;
    const now = conf.questions;
    conf.questions = 3;
    let game: ReturnType<typeof start>;
    try { game = start(52); } finally { conf.questions = now; }
    runToEnd(game.state, game.slot);
    const s = game.slot.state as CinState;
    expect(s.phase).toBe('done');
    expect(topics(s)).toBe(3);
  });
});
