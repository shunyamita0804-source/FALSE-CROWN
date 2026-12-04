/**
 * 新クラウン・インサイト：答えが分かったチームの人が、まだ解いている別チームの人に伏せ字を 1 文字教える（2026-12-03 本人）。
 * 1 問に、教えるのも教わるのも 1 回。ピースは動かない。試合の後は借りとして残る。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId, type NpcId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { rel } from '../src/core/state';
import { CIN_ENGINE as E, cinView, belief, type CinState, type CinView } from '../src/matches/cin';
import { answerCinRemark, applyCinSocial, cinWantsApproach, takeCinRemark } from '../src/core/cin_social';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];

function toAnswer(seed: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  expect(s.phase).toBe('answer');
  return { state, s };
}

describe('インサイト：別チームに 1 文字教える', () => {
  it('解いたチームの人だけが、まだ解いている別チームの 1 人に教えられる', () => {
    const { state, s } = toAnswer(21);
    const heroTeam = s.teams.find((x) => x.members.includes('hero'))!;
    const other = s.teams.find((x) => x !== heroTeam)!;
    const giver = other.members[0] as NpcId;
    const pieces = Object.fromEntries(P.map((p) => [p, state.actors[p].pieces]));
    // まだ解いていない間は教えられない
    expect(E.validate(s, giver, { t: 'gift', to: 'hero' })).toBe(false);
    other.adopted.push({ stage: s.stage, lane: 0, cid: null, text: null, ok: true });
    other.status = 'solved';
    // 同じチームの人には教えられない
    expect(E.validate(s, giver, { t: 'gift', to: other.members[1] })).toBe(false);
    expect(E.validate(s, giver, { t: 'gift', to: 'hero' })).toBe(true);
    const before = cinView(s, 'hero', 0).mask;
    E.submit(s, giver, { t: 'gift', to: 'hero' });
    const v = cinView(s, 'hero', 0);
    expect(v.giftsIn).toHaveLength(1);
    const g = v.giftsIn[0];
    expect([...before][g.idx]).toBe('○');
    expect([...v.mask][g.idx]).toBe(g.ch);
    // 教えた本人は 1 問に 1 回、教わる側も 1 問に 1 回
    expect(E.validate(s, giver, { t: 'gift', to: heroTeam.members[1] })).toBe(false);
    expect(E.validate(s, other.members[1], { t: 'gift', to: 'hero' })).toBe(false);
    expect(E.validate(s, other.members[1], { t: 'gift', to: heroTeam.members[1] })).toBe(true);
    // ピースは動かない
    for (const p of P) expect(state.actors[p].pieces).toBe(pieces[p]);
    // CPU の見立ても、その文字に合う候補へ寄る
    const b = belief(v, []);
    for (const [k, w] of b) if ([...k][g.idx] !== g.ch) expect(w).toBeLessThan(Math.max(...b.values()) + 1e-9);
    // 試合の後：教えた人は主人公に話しかけたい。信頼と好感が上がる
    const tr = rel(state, 'hero', giver).trust;
    s.socialDone = false;
    s.phase = 'done';
    applyCinSocial(state, s);
    expect(rel(state, 'hero', giver).trust).toBeGreaterThan(tr);
    expect(cinWantsApproach(state, giver)).toBe(true);
    const r = takeCinRemark(state, giver)!;
    expect(r.text).toMatch(/1文字|letter/);
    // 返事を選ぶ小さな出来事：返事で相手の気持ちが動き、返しの台詞がある
    expect(r.replies).toHaveLength(2);
    const like = rel(state, giver, 'hero').like;
    const re = answerCinRemark(state, giver, r.kind, r.replies[0]);
    expect(re).toMatch(/「|"/);
    expect(rel(state, giver, 'hero').like).toBeGreaterThan(like);
  });
});
