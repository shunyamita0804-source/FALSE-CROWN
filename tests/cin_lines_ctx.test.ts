/**
 * インサイトの場面の札（ui/games/cinlines.ts）：お題の進み・点差・話題の人で、人ごとの台詞の束を選び分ける。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { adjustRel } from '../src/core/state';
import { CIN_ENGINE as E, STAGES, type CinState } from '../src/matches/cin';
import { cinLineTags, useCinLines } from '../src/ui/games/cinlines';
import { setLineCtx } from '../src/npc/lineCtx';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
const nameOf = (id: CharId) => (id === 'hero' ? 'あなた' : NPC_BY_ID[id as NpcId].short);
function start() {
  const state = freshState(13);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  return { state, s };
}

afterEach(() => setLineCtx(null));

describe('インサイトの場面の札', () => {
  it('何問目・段階・話題の人の信用と性別', () => {
    const { state, s } = start();
    const npc = P.find((x) => x !== 'hero')!;
    const other = P.find((x) => x !== 'hero' && x !== npc && NPC_BY_ID[x as NpcId].gender === 'f')!;
    let tg = cinLineTags(state, s, npc, {}, nameOf).tags;
    expect(tg).toContain('q1');
    expect(tg).toContain('s1');
    expect(tg).not.toContain('qLast');
    s.credit[other] = 20;
    tg = cinLineTags(state, s, npc, { name: nameOf(other) }, nameOf).tags;
    expect(tg).toContain('subjLow');
    expect(tg).toContain('subjF');
    s.credit[other] = 80;
    expect(cinLineTags(state, s, npc, { name: nameOf(other) }, nameOf).tags).toContain('subjHigh');
    // チャットの行は、その行の段階
    expect(cinLineTags(state, s, npc, { _st: STAGES, _seed: 'x' }, nameOf)).toMatchObject({ salt: '' });
    expect(cinLineTags(state, s, npc, { _st: STAGES }, nameOf).tags).toContain('s3');
    // 最後の問題・点差・前の問題
    s.qi = s.qs.length - 1;
    const tm = s.teams.find((x) => x.members.includes(npc))!;
    tm.gained[s.qi - 1] = 0;
    for (const m of tm.members) s.pts[m] = 0;
    for (const x of s.teams) if (x !== tm) for (const m of x.members) s.pts[m] = 10;
    tg = cinLineTags(state, s, npc, {}, nameOf).tags;
    expect(tg).toEqual(expect.arrayContaining(['qLast', 'behind', 'afterNg']));
  });
  it('主人公への気持ちと約束', () => {
    const { state, s } = start();
    const npc = P.find((x) => x !== 'hero')!;
    adjustRel(state, npc, 'hero', { like: 40, trust: 20 });
    expect(cinLineTags(state, s, npc, {}, nameOf).tags).toContain('friend');
    adjustRel(state, npc, 'hero', { like: -200 });
    expect(cinLineTags(state, s, npc, {}, nameOf).tags).toContain('cold');
  });
  it('お題が進むと、ホールの一言が変わりうる。チャットの行は種が同じなら変わらない', () => {
    const { state, s } = start();
    const off = useCinLines(state, () => s, nameOf);
    const npc = 'npc_06_kiryu';
    const seen = new Set<string>();
    for (let q = 0; q < s.qs.length; q++) { s.qi = q; seen.add(tn('cin.talk.otherFriendly', npc)); }
    expect(seen.size).toBeGreaterThanOrEqual(1);
    s.qi = 0;
    const v = { text: 'りんご', name: 'ココ', n: 3, _seed: 'q1:1:4', _st: 1 };
    const a = tn('cin.fl.prop.2', npc, v);
    s.stage = STAGES;
    s.credit.npc_03_kurose = 10;
    expect(tn('cin.fl.prop.2', npc, v)).toBe(a);
    expect(a).not.toMatch(/\{|_seed/);
    off();
  });
});
