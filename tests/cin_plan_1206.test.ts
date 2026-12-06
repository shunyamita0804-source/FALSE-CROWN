/**
 * くじの後のチーム発表と作戦の時間（2026-12-06 本人）：全員がくじを引いたら作戦の時間（plan）、全員の準備完了でお題へ。
 * 作戦の時間は別チームの人と組める（同じチームとは組まない）。お題はまだ見せない。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
describe('インサイト：チーム発表と作戦の時間', () => {
  it('くじ→作戦の時間→お題', () => {
    const slot = newSlot(freshState(7), 'cin', P, 'main', { priority: [...P] });
    const s = slot.state as CinState;
    E.live?.(s);
    for (let g = 0; g < 50 && s.phase === 'brief'; g++) { const p = E.pending(s)[0]; E.submit(s, p, E.defaultMove(s, p)); }
    expect(s.phase).toBe('prep');
    // 11 人が引いても、まだ準備
    for (const p of P.slice(1)) E.submit(s, p, { t: 'draw' });
    expect(s.phase).toBe('prep');
    E.submit(s, P[0], { t: 'draw' });
    expect(s.phase).toBe('plan');
    expect(E.stage(s).time).toBe(120_000);
    const v = E.view(s, 'hero') as CinView;
    expect(v.qid).toBeFalsy();
    // 組めるのは別チームの人だけ
    const mate = P.find((p) => p !== 'hero' && s.team[p] === s.team.hero)!;
    const other = P.find((p) => s.team[p] && s.team[p] !== s.team.hero)!;
    expect(E.validate(s, 'hero', { t: 'deal', to: mate } as never)).toBe(false);
    expect(E.validate(s, 'hero', { t: 'deal', to: other } as never)).toBe(true);
    for (const p of P) E.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('answer');
  });
  it('時間切れで準備完了を押していない人がくじを引いた時も作戦の時間へ', () => {
    const slot = newSlot(freshState(8), 'cin', P, 'main', { priority: [...P] });
    const s = slot.state as CinState;
    E.live?.(s);
    for (let g = 0; g < 50 && s.phase === 'brief'; g++) { const p = E.pending(s)[0]; E.submit(s, p, E.defaultMove(s, p)); }
    for (const p of P.slice(1)) E.submit(s, p, { t: 'draw' });
    E.submit(s, P[0], E.defaultMove(s, P[0]));
    expect(s.phase).toBe('plan');
  });
});
