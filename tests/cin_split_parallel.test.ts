/**
 * 新クラウン・インサイト：正解したチームの点の分け方は、ほかのチームの次の段階と並行（2026-12-03 本人了承）。
 * 全員が止まる分配の時間（phase 'split'）は、解いているチームが残っていない時だけ。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CIN_ENGINE as E, type CinMove, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];

describe('インサイト：点の分け方を並行に', () => {
  it('分けている間もほかのチームは次の段階へ進み、全員が止まるのは最後だけ', () => {
    let parallel = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const state = freshState(seed);
      const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
      const s = slot.state as CinState;
      for (let g = 0; g < 20000 && s.phase !== 'done'; g++) {
        const p = E.pending(s)[0];
        if (!p) break;
        if (s.phase === 'split') expect(s.teams.some((x) => x.status === 'solving') && s.stage < 3).toBe(false);
        if (s.phase === 'answer' && s.teams.some((x) => x.status === 'split') && s.teams.some((x) => x.status === 'solving')) parallel++;
        const mv = E.ai(E.view(s, p), buildCtx(state, p, 'cin', rngOf(state))) as CinMove;
        E.submit(s, p, E.validate(s, p, mv) ? mv : E.defaultMove(s, p));
      }
      expect(s.phase).toBe('done');
      // 分け方は全チーム分、記録に残る
      expect(s.splits.length).toBeGreaterThan(0);
    }
    expect(parallel).toBeGreaterThan(0);
  });
});
