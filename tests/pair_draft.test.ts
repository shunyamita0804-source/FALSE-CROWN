import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, engineOf, newSlot, runToEnd } from '../src/core/runner';
import { rel } from '../src/core/state';
import { Rng } from '../src/core/rng';
import { draftOpts, draftReply, draftScore, resolveDraft } from '../src/matches/pairdraft';
import { settleDraftPromises } from '../src/npc/pairPledge';
import { pairMatchPlayers } from '../src/core/lineup';
import { commit, PAIR_PLEDGE } from '../src/npc/negotiation';
import type { GameState } from '../src/core/types';
import { freshState, simulate } from './helpers';

const four = () => ALL_IDS.filter((x) => x !== 'hero').slice(0, 4) as CharId[];

describe('奈落マッチの組み決め', () => {
  it('指名から組：両思いが先、残りの 2 人が組。両思いが無ければ、指名の多い人が先に取る', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'] as unknown as CharId[];
    const hint = { a: 1, b: 0.6, c: 0.3, d: 0 };
    expect(resolveDraft([a, b, c, d], { a: b, b: a, c: a, d: a }, hint)).toEqual({ pairs: [[a, b], [c, d]], mutual: [[a, b]] });
    expect(resolveDraft([a, b, c, d], { a: b, b: c, c: b, d: a }, hint).pairs).toEqual([[b, c], [a, d]]);
    // 両思いなし：b が 2 票で、b の指名先 c と組む
    expect(resolveDraft([a, b, c, d], { a: b, b: c, c: d, d: b }, hint).pairs).toEqual([[b, c], [a, d]]);
  });

  it('Q03：4 人は組み決めの相方と 3 ラウンドとも組む', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = simulate('q03', seed, four(), draftOpts(four(), four()));
      const st = r.slot.state as { pairs: [CharId, CharId | null][][]; draft: { past: unknown[] } };
      expect(st.draft.past.length).toBe(1);
      const key = (round: [CharId, CharId | null][]) => round.map((p) => [...p].sort().join('-')).sort().join('|');
      expect(new Set(st.pairs.map(key)).size).toBe(1);
      expect(r.ranking.flat().length).toBe(4);
    }
  });

  it('Q05：始めと組替えの所で 2 回組み決めをし、前半・後半の組に入る', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = simulate('q05', seed, four(), draftOpts(four(), four()));
      const st = r.slot.state as { halves: CharId[][][]; draft: { past: { pairs: CharId[][] }[] } };
      expect(st.draft.past.length).toBe(2);
      expect(st.halves[0].map((x) => [...x].sort().join('-')).sort()).toEqual(st.draft.past[0].pairs.map((x) => [...x].sort().join('-')).sort());
      expect(st.halves[1].map((x) => [...x].sort().join('-')).sort()).toEqual(st.draft.past[1].pairs.map((x) => [...x].sort().join('-')).sort());
      // 組替えでは前半の相方とは組めない
      const before = new Set(st.draft.past[0].pairs.map((x) => [...x].sort().join('-')));
      expect(st.draft.past[1].pairs.some((x) => before.has([...x].sort().join('-')))).toBe(false);
      expect(r.ranking.flat().length).toBe(4);
    }
  });

  it('組み決めの無い呼び方（練習・3 人）は今まで通り', () => {
    const r = simulate('q03', 3, four());
    expect((r.slot.state as { draft?: unknown }).draft).toBeUndefined();
    const r3 = simulate('q03', 3, four().slice(0, 3), draftOpts(undefined, four().slice(0, 3)));
    expect((r3.slot.state as { draft?: unknown }).draft).toBeUndefined();
  });

  it('関係と約束が指名に効く（仲のいい人・約束した人を選びやすい）', () => {
    const s = freshState(9);
    const [me, x, y] = four();
    const players = four();
    const d = { hint: Object.fromEntries(players.map((p) => [p, 0.5])), asked: [] as { from: CharId; to: CharId; ans: 'yes' | 'maybe' | 'no' }[] };
    for (const p of players) rel(s, me, p).like = 0;
    rel(s, me, x).like = 60;
    const ctx = buildCtx(s, me, 'q03', Rng.from(1));
    expect(draftScore(ctx, x, d, false)).toBeGreaterThan(draftScore(ctx, y, d, false));
    expect(draftReply(players, d, ctx, x)).toBe('yes');
  });

  it('本番と同じ作り方（newSlot＋draftOpts）で最後まで進む', () => {
    const s = freshState(4);
    const slot = newSlot(s, 'q05', four(), 'prison', draftOpts(undefined, four()));
    runToEnd(s, slot);
    expect(engineOf('q05').done(slot.state)).toBe(true);
  });

  /** 今日の奈落マッチが Q03 で、four() の 4 人が奈落棟にいる日 */
  const pairDay = (seed: number): GameState => {
    const s = freshState(seed);
    s.day = 1;
    s.lineup!.prison[0] = 'q03';
    s.today.mainRanking = [...ALL_IDS];
    for (const id of ALL_IDS) s.actors[id].house = four().includes(id) ? 'prison' : 'living';
    return s;
  };

  it('自由時間に同じ奈落マッチの 2 人が交わした協力の約束は「組もう」の約束になる（メダルも渡る）', () => {
    const s = pairDay(5);
    const [a, b] = four();
    expect(pairMatchPlayers(s)).toEqual(four());
    s.actors[a].pieces = 3;
    const deal = commit(s, { kind: 'pledge', from: a, to: b, payNow: 2, payOnSuccess: 0, untilDay: s.day + 2 })!;
    expect(deal.note).toBe(PAIR_PLEDGE);
    expect(s.actors[a].pieces).toBe(1);
    // 2 人 1 組でない奈落マッチの日は印を付けない
    s.lineup!.prison[0] = 'p01';
    expect(pairMatchPlayers(s)).toBeNull();
  });

  it('約束した相手を指名しなかった方が裏切りとして残る（守った 2 人は信用が上がる）', () => {
    const s = pairDay(6);
    const [a, b, c, d] = four();
    commit(s, { kind: 'pledge', from: a, to: b, payNow: 0, payOnSuccess: 0, untilDay: s.day });
    commit(s, { kind: 'pledge', from: c, to: d, payNow: 0, payOnSuccess: 0, untilDay: s.day });
    const before = rel(s, a, b).trust;
    const slotState = { draft: { past: [{ picks: { [a]: b, [b]: a, [c]: a, [d]: c }, pairs: [], mutual: [], asked: [{ from: d, to: c, ans: 'yes' }] }] } };
    settleDraftPromises(s, slotState, four());
    expect(rel(s, a, b).trust).toBeGreaterThan(before);
    const betrayals = Object.values(s.infos).filter((i) => i.kind === 'betrayal');
    // c は d との約束を破った（根回しの「組む」とは重ねない）
    expect(betrayals.map((i) => i.about.join('>'))).toEqual([`${c}>${d}`]);
    expect(s.actors[d].knows[betrayals[0].id]).toBeTruthy();
  });
});
