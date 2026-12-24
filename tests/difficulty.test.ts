import { describe, expect, it } from 'vitest';
import { mainOpts } from '../src/core/day1proto';
import { Rng } from '../src/core/rng';
import { buildCtx, engineOf, newSlot, runToEnd } from '../src/core/runner';
import { newGame } from '../src/core/state';
import type { CharId } from '../src/data/characters';
import type { Difficulty } from '../src/data/config';
import DATA from '../src/data/difficulty.json';
import { levelStats } from '../src/data/difficulty';

/** 難易度の3段（docs/difficulty.md） */
const LEVELS: Difficulty[] = ['easy', 'normal', 'hard'];
const game = (difficulty: Difficulty, seed = 1) => newGame({ gender: 'm', name: 'A', seed, castMode: 'random', difficulty });

describe('難易度の3段', () => {
  it('ふつうは能力をそのまま返し、運はどの段でも変えず、1〜10 に収める', () => {
    const stats = { ...Object.values(game('normal').actors)[1].stats, luck: 5 };
    for (const id of Object.keys(DATA.stats)) {
      expect(levelStats(stats, id, 'normal')).toBe(stats);
      for (const d of LEVELS) {
        const x = levelStats(stats, id, d);
        expect(x.luck).toBe(5);
        for (const v of Object.values(x)) { expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(10); }
      }
    }
  });

  it('ふつうの段の数字は、倍率なら 1、足す数なら 0（前からの動きのまま）', () => {
    const rows = [DATA.cg.normal, DATA.tb.normal, DATA.cbank.normal, DATA.ls.normal, DATA.asm.normal].flatMap((x) => Object.values(x));
    for (const v of rows) expect([0, 1]).toContain(v);
    expect(DATA.lie.normal).toBe(1);
  });

  it('主人公の代わりに打つ考えは、どの難易度でもふつう。NPC は選んだ難易度', () => {
    for (const d of LEVELS) {
      const s = game(d), npc = Object.keys(s.actors).find((x) => x !== 'hero') as CharId;
      expect(buildCtx(s, 'hero', 'park', new Rng(1)).level).toBe('normal');
      expect(buildCtx(s, npc, 'park', new Rng(1)).level).toBe(d);
    }
  });

  it('クラウン・パーク：やさしいは、むずかしいより下の2人に入りにくい', () => {
    const bad = (d: Difficulty) => {
      let n = 0;
      for (let i = 0; i < 80; i++) {
        const s = game(d, 50_000 + i), r = Rng.derive(s.seed, 'diffsim');
        const players = r.shuffle(['hero', ...r.shuffle(Object.keys(s.actors).filter((x) => x !== 'hero')).slice(0, 4)]) as CharId[];
        for (const a of Object.keys(s.actors) as CharId[]) if (!players.includes(a)) s.actors[a].alive = false;
        s.tiePriority = [...players];
        const slot = newSlot(s, 'park', players, 'main', mainOpts(s, 'park'));
        runToEnd(s, slot);
        if (engineOf('park').ranking(slot.state).flat().indexOf('hero') >= 3) n++;
      }
      return n;
    };
    expect(bad('easy')).toBeLessThan(bad('hard'));
  }, 120_000);
});
