/**
 * 推理信用度は、答えが 1 つ○になった時点で上がる（2026-12-10 本人「A だけ正解した時にも、もう上がるように。
 * 小さい答えでも正解を取れば信用度を上げやすくなる」）。分け前の話し合いは今まで通りお題の終わり。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, cinQuestion, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
describe('インサイト：部分正解で信用度が上がる', () => {
  it('赤だけ○のラウンドで、提案者と賛成した人の信用度がその場で上がる。お題の終わりに二重には上がらない', () => {
    const state = freshState(41);
    const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
    const s = slot.state as CinState;
    E.live?.(s);
    for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
    const tm = s.teams.find((x) => x.members.includes('hero'))!;
    const m = tm.members;
    const text = cinQuestion(s.lang, s.qs[s.qi * 3]).answer;
    const before = { ...s.credit };
    s.acts = {};
    E.submit(s, m[0], { t: 'propose', text, conf: 2, lane: 0 });
    const cid = tm.cands.find((c) => c.lane === 0 && c.text === text)!.id;
    E.submit(s, m[1], { t: 'support', cid, conf: 2, lane: 0 });
    E.submit(s, m[2], { t: 'support', cid, conf: 3, lane: 0 });
    for (const p of m.slice(0, 3)) E.submit(s, p, { t: 'final' });
    expect(tm.lanes[0].status).toBe('solved');
    expect(s.phase).toBe('answer');
    expect(s.credit[m[0]]).toBe(before[m[0]] + 15);
    expect(s.credit[m[1]]).toBe(before[m[1]] + 3);
    expect(s.credit[m[3]]).toBe(before[m[3]]);
    const after = s.credit[m[0]];
    // お題を終わらせても、赤の分はもう上げない
    for (let g = 0; g < 50 && s.phase === 'answer'; g++) E.timeUp?.(s);
    const again = s.creditLog.filter((x) => x.who === m[0] && x.kind === 'acceptedCorrect' && x.q === 0);
    expect(again.length).toBe(1);
    expect(s.credit[m[0]]).toBeLessThanOrEqual(after);
  });
});
