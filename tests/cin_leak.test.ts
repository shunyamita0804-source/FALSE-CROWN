/**
 * 新クラウン・インサイト（2026-12-03 本人の実機の指摘）：
 * 休憩中（前のお題の結果・順位を見ている時）に、次のお題の答え・伏せ字・ヒントが見えてはいけない。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CIN_ENGINE as E, cinQuestion, type CinMove, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];

describe('インサイト：答えの漏れ', () => {
  it('休憩中の画面に次のお題の答えが出ない', () => {
    const state = freshState(21);
    const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
    const s = slot.state as CinState;
    let breaks = 0;
    for (let g = 0; g < 6000 && s.phase !== 'done'; g++) {
      if (s.phase === 'break') {
        breaks++;
        // お題ごとに答えが 3 つ（qs[お題 × 3 + 答え]）
        const next = [0, 1, 2].map((l) => cinQuestion(s.lang, s.qs[s.qi * 3 + l]));
        for (const p of ['hero', ...P.slice(1)] as CharId[]) {
          const v = E.view(s, p) as CinView;
          const prev = cinQuestion(s.lang, s.qs[(s.qi - 1) * 3 + v.lane]);
          const dump = JSON.stringify(v);
          for (const n of next) expect(dump.includes(`"${n.answer}"`)).toBe(false);
          expect(v.answer).toBe(prev.answer);
          expect(v.qid).toBe(prev.id);
        }
      }
      const p = E.pending(s)[0];
      if (!p) break;
      let mv = E.ai(E.view(s, p), buildCtx(state, p, 'cin', rngOf(state))) as CinMove;
      if (!E.validate(s, p, mv)) mv = E.defaultMove(s, p) as CinMove;
      E.submit(s, p, mv);
    }
    expect(breaks).toBeGreaterThan(0);
  });
});
