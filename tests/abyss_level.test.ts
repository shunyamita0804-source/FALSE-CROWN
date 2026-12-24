import { describe, expect, it } from 'vitest';
import { buildCtx, engineOf } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { NPC_IDS, type CharId } from '../src/data/characters';
import type { Difficulty } from '../src/data/config';
import { freshState } from './helpers';

/** 2 人の奈落マッチ（DAY9・10）で、相手の難易度だけを変えて、主人公（ふつうの強さで動かす）が残る率を数える。席は 1 戦ごとに入れ替える */
function survive(id: string, d: Difficulty, n: number): number {
  const G = freshState(7);
  const E = engineOf(id);
  let win = 0;
  for (let i = 0; i < n; i++) {
    const rng = Rng.from(i * 7 + 3);
    const pair: CharId[] = ['hero', rng.shuffle([...NPC_IDS])[0]];
    const s = E.init(i % 2 ? pair.reverse() : pair, Rng.from(i + 1), {});
    while (!E.done(s)) {
      const p = E.pending(s)[0];
      const m = E.ai(E.view(s, p), buildCtx({ ...G, difficulty: p === 'hero' ? 'normal' : d }, p, id, rng));
      E.submit(s, p, E.validate(s, p, m) ? m : E.defaultMove(s, p));
    }
    if (E.ranking(s)[0][0] === 'hero') win++;
  }
  return win / n;
}

describe('奈落マッチの難易度', () => {
  // 前は、この 3 つで難易度を変えても残る率がほとんど動かなかった（2026-12-24）
  it.each(['p02', 'p05', 'q02'])('%s：やさしいは、むずかしいより残りやすい', (id) => {
    const easy = survive(id, 'easy', 120);
    const hard = survive(id, 'hard', 120);
    expect(easy - hard).toBeGreaterThan(0.12);
    expect(hard).toBeGreaterThan(0.15);
  });
});
