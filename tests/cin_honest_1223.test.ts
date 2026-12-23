/**
 * インサイト 2026-12-22〜23 本人の通しの指摘：
 * - 考えた答えが後で×になっただけなのに「受付で教えてくれた答え、違ってましたよね。忘れませんから」と言われた
 *   → 嘘にするのは「渡した時に違うと知っていた」物だけ。言い方も、受付・呼び出し／答え・ヒントで分ける
 * - 翌日にインサイトの噂が残る → DAY1 のうちだけ
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, POOL_IDS, type CharId, type NpcId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { applyCinHelp, CIN_HELP, cinHelpsOf } from '../src/core/cin_help';
import { applyCinSocial, cinWantsApproach, dueCinChat, takeCinRemark } from '../src/core/cin_social';
import { restExchange } from '../src/core/cin_rest';
import { rel } from '../src/core/state';
import { bondOf, CIN_ENGINE as E, cinLaneQuestion, type CinState } from '../src/matches/cin';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 21) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
  expect(s.phase).toBe('answer');
  return { state, s, o: s.players.find((x) => x !== 'hero' && s.team[x] !== s.team.hero)! as NpcId };
}
const mine = (s: CinState, p: CharId) => s.teams.find((t) => t.members.includes(p))!;
const finish = (s: CinState) => { for (const tm of s.teams) if (tm.status === 'solving') { tm.status = 'out'; tm.gained[s.qi] = 0; } s.phase = 'done'; };

describe('わざとでない外れは嘘にしない', () => {
  it('渡した後で自分のチームが×になっても嘘ではない。相手は少し感謝し、怒りも裏切りの記録も残らない', () => {
    const { state, s, o } = start();
    E.submit(s, 'hero', { t: 'xtell', to: o, text: 'ぜったいちがう', face: true, lane: 0, at: 'call' });
    // その後、自分のチームが同じ言葉を出して×
    (mine(s, 'hero').lanes[0].miss ??= []).push('ぜったいちがう');
    expect(cinHelpsOf(s, 0)[0].kind).toBe('thinkMiss');
    expect(restExchange(s, 0, o)?.kind).toBe('thx');
    const before = rel(state, o, 'hero').trust;
    const infos = Object.keys(state.infos).length;
    finish(s);
    applyCinSocial(state, s);
    expect(rel(state, o, 'hero').trust).toBeGreaterThan(before);
    expect(Object.keys(state.infos).length).toBe(infos);
    expect(String(state.flags[`cinRemark:${o}`])).not.toContain('heroLied');
  });
  it('NPC が考えていた案が外れた時も同じ', () => {
    const { s, o } = start();
    E.submit(s, o, { t: 'xtell', to: 'hero', text: 'ぜったいちがう', face: true, lane: 0 });
    (mine(s, o).lanes[0].miss ??= []).push('ぜったいちがう');
    expect(cinHelpsOf(s, 0)[0].kind).toBe('thinkMiss');
    // わざと別の案を言った時は嘘
    E.submit(s, o, { t: 'xtell', to: 'hero', text: 'わざとちがう', face: true, lane: 1, lie: true });
    expect(cinHelpsOf(s, 0)[1].kind).toBe('lie');
  });
  it('渡した時にもう×だった言葉・当てた後の違う言葉は嘘', () => {
    const { s, o } = start();
    (mine(s, 'hero').lanes[0].miss ??= []).push('ぜったいちがう');
    E.submit(s, 'hero', { t: 'xtell', to: o, text: 'ぜったいちがう', face: true, lane: 0 });
    mine(s, 'hero').lanes[1].status = 'solved';
    E.submit(s, 'hero', { t: 'xtell', to: o, text: 'ほかのことば', face: true, lane: 1 });
    expect(cinHelpsOf(s, 0).map((x) => x.kind)).toEqual(['lie', 'lie']);
  });
  it('組んだ相手：当てる前に伝えた案が外れただけなら、約束破りにも嘘にもしない。この試合の信用も大きくは下がらない', () => {
    const { s, o } = start();
    E.submit(s, 'hero', { t: 'deal', to: o });
    const b = bondOf(s, 'hero', o);
    E.submit(s, 'hero', { t: 'xtell', to: o, text: 'ぜったいちがう', face: true, lane: 0 });
    mine(s, 'hero').adopted.push({ stage: 1, lane: 0, cid: null, text: cinLaneQuestion(s, 0).answer, ok: true });
    s.phase = 'split';
    for (const tm of s.teams) tm.status = 'out';
    const tm = mine(s, 'hero');
    tm.status = 'split';
    tm.split = { pool: 20, offer: null, resp: {}, offers: {}, final: null, how: null, nextId: 1 };
    for (let g = 0; g < 20 && s.phase === 'split'; g++) { const p = E.pending(s)[0]; E.submit(s, p, E.defaultMove(s, p)); }
    expect((s.dealOut ?? []).filter((d) => d.from === 'hero')).toEqual([]);
    expect(bondOf(s, 'hero', o)).toBeGreaterThanOrEqual(b);
  });
  it('聞いたヒントをそのまま伝えた物は、偽物でも嘘にしない。作り話のヒントは嘘', () => {
    const { s, o } = start();
    const [x, y] = s.players.filter((p) => p !== 'hero' && p !== o && s.team[p] !== s.team.hero);
    const fake = 'でたらめな言葉';
    E.submit(s, x, { t: 'xhint', to: 'hero', text: fake, face: true, lane: 0 });
    E.submit(s, 'hero', { t: 'xhint', to: o, text: fake, face: true, lane: 0 });
    E.submit(s, 'hero', { t: 'xhint', to: y, text: 'べつの作り話', face: true, lane: 1 });
    expect(cinHelpsOf(s, 0).map((h) => h.kind)).toEqual(['lie', 'hintMiss', 'lie']);
    expect(CIN_HELP.hintMiss.trust!).toBeGreaterThan(0);
  });
});

describe('言い方と、話題に残る日', () => {
  const lied = (at?: 'desk' | 'call') => {
    const { state, s, o } = start();
    mine(s, 'hero').lanes[0].status = 'solved';
    E.submit(s, 'hero', { t: 'xtell', to: o, text: 'ぜったいちがう', face: true, lane: 0, ...(at ? { at } : {}) });
    finish(s);
    applyCinHelp(state, s);
    applyCinSocial(state, s);
    return { state, o };
  };
  it('呼び出しで渡した嘘に「受付で」と言わない', () => {
    const a = lied('call');
    const ra = takeCinRemark(a.state, a.o)!;
    expect(ra.kind).toBe('heroLied');
    expect(ra.text).not.toContain('受付');
    expect(ra.text).toContain('呼び出し');
    expect(takeCinRemark(...(Object.values(lied('desk')) as [never, never]))!.text).toContain('受付');
  });
  it('全員の台詞に差し込みの漏れがない', () => {
    for (const id of POOL_IDS) for (const k of ['cin.rm.heroLied', 'cin.rm.theyLied', 'cin.rm.heroKept', 'cin.rm.theyKept', 'cin.ch.dealLied.a']) {
      const text = tn(k, id, { name: 'アキ', where: '呼び出しの時に', what: 'ヒント' });
      expect(text, `${k} ${id}`).not.toMatch(/\{\w+\}|受付/);
    }
  });
  it('夜を越したら、インサイトの話題は出ない', () => {
    const { state, o } = lied('call');
    expect(cinWantsApproach(state, o)).toBe(true);
    state.day += 1;
    expect(cinWantsApproach(state, o)).toBe(false);
    expect(takeCinRemark(state, o)).toBeNull();
    expect(dueCinChat(state, () => true)).toBeNull();
  });
});
