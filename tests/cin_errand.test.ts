/**
 * インサイト：受付へヒントを買いに行った仲間が戻った時（2026-12-10 本人「戻ってきても誰も共有したことがない。
 * 戻ったら勝手に共有するか、何も言わない場合は問い詰めるを。嘘ついて誰かと会ってるだけのパターンも」）。
 * core/cin_errand.ts（型の決め方）と matches/cin.ts の back（how つき）・問い詰めの件 errand を確かめる。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { errandChances, errandOutcome } from '../src/core/cin_errand';
import { grillAnswer } from '../src/core/cin_grill';
import { CIN_ENGINE as E, cinGuilt, grillTopics, type CinMove, type CinState, type CinView, type ErrandKind } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 13) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const tm = s.teams.find((x) => x.members.includes('hero'))!;
  const mate = tm.members.find((m) => m !== 'hero')!;
  const other = s.players.find((x) => x !== 'hero' && s.team[x] !== tm.id)!;
  return { state, s, tm, mate, other };
}
function goAndBack(s: CinState, mate: CharId, how: ErrandKind, withId?: CharId) {
  E.submit(s, 'hero', { t: 'askbuy', to: mate });
  E.submit(s, mate, { t: 'buy' });
  const mv = { t: 'back', how, ...(withId ? { with: withId } : {}) } satisfies CinMove;
  expect(E.validate(s, mate, mv)).toBe(true);
  E.submit(s, mate, mv);
}

describe('インサイト：受付から戻った時', () => {
  it('伝える：戻ってすぐ本当のヒントを報告できる', () => {
    const { s, mate } = start();
    goAndBack(s, mate, 'share');
    const v = E.view(s, mate) as CinView;
    expect(v.bought).toBeTruthy();
    expect(E.validate(s, mate, { t: 'report', text: v.bought!, lane: 0, aside: true })).toBe(true);
    E.submit(s, mate, { t: 'report', text: v.bought!, lane: 0, aside: true });
    expect(s.log.slice(-2).map((x) => x.kind)).toEqual(['back', 'report']);
    // 同じ段階で二度は戻れない
    expect(E.validate(s, mate, { t: 'back', how: 'share' })).toBe(false);
  });

  it('黙っている：問い詰めの件になり、認めるとヒントがチームの報告に入る', () => {
    const { state, s, mate } = start();
    goAndBack(s, mate, 'quiet');
    const topics = grillTopics(s, 'hero');
    const x = topics.find((y) => y.kind === 'errand' && y.who === mate);
    expect(x).toBeTruthy();
    expect(cinGuilt(s, x!)).toMatchObject({ guilty: true, what: 'hide' });
    // 返事は性格・信頼しだい。認めた形で出す
    const o = grillAnswer(state, s, 'hero', x!, 'hard');
    expect(['admit', 'deny', 'deflect', 'offended']).toContain(o.reply);
    const mv = { t: 'grill', sid: x!.id, tone: 'hard', reply: 'admit', react: 'thanks', info: 'hide', text: cinGuilt(s, x!).text } satisfies CinMove;
    expect(E.validate(s, 'hero', mv)).toBe(true);
    E.submit(s, 'hero', mv);
    expect(s.reports.some((r) => r.who === mate && r.q === s.qi && r.stage === s.stage)).toBe(true);
    // 黙っている人は、自分から報告しない
    expect((E.view(s, mate) as CinView).errand).toBe('quiet');
  });

  it('会っていただけ：買っていない（メダルは使わない）。「買えなかった」の件として問い詰められる', () => {
    const { s, mate, other } = start();
    goAndBack(s, mate, 'met', other);
    expect(s.buys.filter((b) => b.who === mate && b.q === s.qi && b.stage === s.stage).every((b) => b.void)).toBe(true);
    const x = grillTopics(s, 'hero').find((y) => y.kind === 'errand' && y.who === mate)!;
    expect(x.text).toBe('nobuy');
    expect(cinGuilt(s, x)).toMatchObject({ guilty: true, what: 'met', other });
  });

  it('本当に買えなかった：同じ見た目の件だが、やましくない', () => {
    const { s, mate } = start();
    goAndBack(s, mate, 'nobuy');
    const x = grillTopics(s, 'hero').find((y) => y.kind === 'errand' && y.who === mate)!;
    expect(x.text).toBe('nobuy');
    expect(cinGuilt(s, x).guilty).toBe(false);
  });

  it('偽のヒントをつかまされた：別チームの人から聞いたヒントとして報告する（本物ではない）', () => {
    const { s, mate, other } = start();
    goAndBack(s, mate, 'duped', other);
    const e = s.errands!.find((y) => y.who === mate)!;
    expect(e.text).toBeTruthy();
    E.submit(s, mate, { t: 'report', text: e.text!, lane: e.lane, aside: true });
    const r = s.log[s.log.length - 1];
    expect(r.kind).toBe('report');
    expect(r.reason).toBe('heard');
    expect((E.view(s, mate, e.lane) as CinView).bought).toBeNull();
  });

  it('型の決め方：多くは伝えるが、黙る・嘘・会っていただけも起きる。主人公に嘘をつかない人は主人公の頼みで嘘・黙りをしない', () => {
    const count: Record<string, number> = {};
    for (let seed = 1; seed <= 60; seed++) {
      const { state, s, tm } = start(seed);
      for (const m of tm.members.filter((x) => x !== 'hero')) {
        // 組んでいる別チームの人がいる形も混ぜる
        const o = s.players.find((x) => x !== 'hero' && s.team[x] !== tm.id)!;
        if (seed % 2) s.deals.push({ a: m, b: o, kind: 'share', q: s.qi });
        const k = errandOutcome(state, s, m, 'hero', false).kind;
        count[k] = (count[k] ?? 0) + 1;
      }
    }
    const total = Object.values(count).reduce((a, b) => a + b, 0);
    expect(count.share / total).toBeGreaterThan(0.4);
    for (const k of ['quiet', 'lie', 'met']) expect(count[k] ?? 0, k).toBeGreaterThan(0);
    const honest = errandChances(NPC_BY_ID['npc_17_allen' as NpcId].personality, 20, true, true, false);
    expect(honest.lie + honest.quiet + honest.met).toBe(0);
  });
});
