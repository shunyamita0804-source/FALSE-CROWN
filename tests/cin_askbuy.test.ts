/**
 * 新クラウン・インサイト：仲間にヒントを買ってきてもらう（2026-12-03 本人）。
 * 頼まれた人は手番の外でも受付で買い、チームに報告できる。記録（チャット）に「頼む」「買う」「報告」が残る。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CIN_ENGINE as E, type CinMove, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];

describe('インサイト：仲間にヒントを頼む', () => {
  it('頼む → 頼まれた人が買って報告する', () => {
    const state = freshState(11);
    const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
    const s = slot.state as CinState;
    // 準備を飛ばして第 1 問の相談へ
    for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
      const p = E.pending(s)[0];
      if (!p) break;
      E.submit(s, p, E.defaultMove(s, p));
    }
    expect(s.phase).toBe('answer');
    const mate = s.teams.find((x) => x.members.includes('hero'))!.members.find((m) => m !== 'hero')!;
    expect(E.validate(s, 'hero', { t: 'askbuy', to: mate })).toBe(true);
    E.submit(s, 'hero', { t: 'askbuy', to: mate });
    // 同じ段階で二度は頼めない
    expect(E.validate(s, 'hero', { t: 'askbuy', to: mate })).toBe(false);
    const v = E.view(s, mate) as CinView;
    expect(v.askedBy).toBe('hero');
    expect(E.validate(s, mate, { t: 'buy' })).toBe(true);
    E.submit(s, mate, { t: 'buy' });
    const mv = E.ai(E.view(s, mate), buildCtx(state, mate, 'cin', rngOf(state))) as CinMove;
    expect(mv.t).toBe('report');
    expect(E.validate(s, mate, mv)).toBe(true);
    E.submit(s, mate, mv);
    const kinds = s.log.filter((x) => x.q === 0).map((x) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(['ask', 'buy', 'report']));
  });
});
