/**
 * 新クラウン・インサイトの試合の後（core/cin_social.ts）：密約の結果・支払い・生活の話題。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId, type NpcId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { CIN_ENGINE, type CinState } from '../src/matches/cin';
import { applyCinSocial, dueCinChat, takeCinRemark } from '../src/core/cin_social';
import { rel } from '../src/core/state';
import { expireDeals } from '../src/npc/negotiation';
import { heroLoans, repayLoan } from '../src/core/bonds';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];

function played(seed: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  runToEnd(state, slot);
  const s = slot.state as CinState;
  return { state, s };
}

describe('インサイトの試合の後', () => {
  it('違う答えを伝えた密約は裏切り（信頼が下がり、話題になる）。払う義務は生まれない', () => {
    const { state, s } = played(7);
    const other = P.find((p) => p !== 'hero' && s.team[p] !== s.team.hero) as NpcId;
    s.socialDone = false;
    s.deals = [{ a: 'hero', b: other, kind: 'share', q: 0, pay: { by: 'hero', pieces: 2 } }];
    s.dealOut = [{ q: 0, from: other, to: 'hero', kind: 'lied' }];
    for (const k of Object.keys(state.flags)) if (k.startsWith('cinRemark')) delete state.flags[k];
    const before = rel(state, 'hero', other).trust;
    applyCinSocial(state, s);
    expect(rel(state, 'hero', other).trust).toBeLessThan(before);
    expect(heroLoans(state, other)).toHaveLength(0);
    expect(Object.values(state.infos).some((i) => i.kind === 'betrayal' && i.about[0] === other && i.about[1] === 'hero')).toBe(true);
    const r = takeCinRemark(state, other);
    expect(r?.text).toBeTruthy();
    // 一度だけ
    expect(takeCinRemark(state, other)).toBeNull();
  });

  it('相手が守った時だけ、見返りのピースを今日の消灯までに払う約束になる（主人公は話して払う）', () => {
    const { state, s } = played(8);
    const other = P.find((p) => p !== 'hero' && s.team[p] !== s.team.hero) as NpcId;
    s.socialDone = false;
    s.deals = [{ a: 'hero', b: other, kind: 'share', q: 0, pay: { by: 'hero', pieces: 2 } }];
    s.dealOut = [{ q: 0, from: other, to: 'hero', kind: 'kept' }];
    applyCinSocial(state, s);
    const owed = heroLoans(state, other);
    expect(owed).toHaveLength(1);
    expect(owed[0].payOnSuccess).toBe(2);
    state.actors.hero.pieces = Math.max(state.actors.hero.pieces, 2);
    const theirs = state.actors[other].pieces;
    expect(repayLoan(state, owed[0])).toBe(true);
    expect(state.actors[other].pieces).toBe(theirs + 2);
  });

  it('NPC が払う側：期限に払うか、踏み倒して裏切りになる（どちらかに必ず決まる）', () => {
    const { state, s } = played(9);
    const a = P.find((p) => p !== 'hero') as NpcId;
    const b = P.find((p) => p !== 'hero' && s.team[p] !== s.team[a]) as NpcId;
    s.socialDone = false;
    s.deals = [{ a, b, kind: 'share', q: 0, pay: { by: a, pieces: 2 } }];
    s.dealOut = [{ q: 0, from: b, to: a, kind: 'kept' }];
    applyCinSocial(state, s);
    const d = state.deals.find((z) => z.note === 'cin:pay' && z.from === a)!;
    expect(d).toBeTruthy();
    expireDeals(state);
    expect(['fulfilled', 'broken']).toContain(d.status);
  });

  it('元チームの 2 人のやり取りは、2 人とも主人公の近くにいる時だけ', () => {
    let found = false;
    for (let seed = 10; seed < 30 && !found; seed++) {
      const { state } = played(seed);
      expect(dueCinChat(state, () => false)).toBeNull();
      // 全員を主人公と同じ部屋に置く
      for (const a of Object.values(state.actors)) a.pos.room = state.actors.hero.pos.room;
      const c = dueCinChat(state, () => true);
      if (!c) continue;
      found = true;
      expect(c.lineA).toMatch(/「/);
      expect(c.lineB).toMatch(/「/);
    }
    expect(found).toBe(true);
  });
});
