/** NPC が開く集会（core/gathering.ts。docs/gathering.md）。決め方・立場・結果と、台詞の点検 */
import { describe, expect, it } from 'vitest';
import data from '../src/data/gathering.json';
import { POOL_NPCS, type CharId, type NpcId } from '../src/data/characters';
import { CLOCK } from '../src/core/clock';
import { afterOf } from '../src/core/aftermath';
import { takeAfter } from '../src/core/afterline';
import { addFriend, friendOf, respectOf } from '../src/core/friendship';
import {
  GATHER, counterProof, gatherCandidates, gatherCast, gatherDue, gatherLine, gatherToday, heroReplies, makePlan, pickTeller, planGathering, resolveAway, resolveOnHero, resolveTell, resolveWithHero, sideIds, strongRun, tellerDue,
  type GatherPlan,
} from '../src/core/gathering';
import { bigTaken } from '../src/core/nightEvents';
import { aliveNpcs, rel } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { freshState } from './helpers';

const wing = (day = 4, seed = 5, n = 5): { s: GameState; m: NpcId[] } => {
  const s = freshState(seed);
  s.day = day;
  s.phase = 'night';
  const all = aliveNpcs(s), m = all.slice(0, n);
  for (const id of all) s.actors[id].house = m.includes(id) ? 'living' : 'prison';
  s.actors.hero.house = 'living';
  s.tv = { ...(s.tv ?? {}), goukon: { day: 2 } } as never;
  return { s, m };
};
const clock = (s: GameState, m: number): void => { s.phaseLeft = (CLOCK.curfew - m) * 1000 / CLOCK.minutesPerSecond; };
const swapped = (s: GameState, a: CharId, b: CharId, c: CharId): void => { afterOf(s).haps.push({ id: `t${afterOf(s).haps.length}`, day: s.day, kind: 'swapped', a, b, c }); };
const rank = (s: GameState, day: number, first: CharId, second: CharId): void => { s.history.push({ day, mainRanking: [first, second, ...(['hero', ...aliveNpcs(s)] as CharId[]).filter((x) => x !== first && x !== second)] } as never); };
const plan = (s: GameState, kind: 'g' | 's', c: NpcId, t: CharId): GatherPlan => { const p = makePlan(s, { kind, why: kind === 'g' ? 'swap' : 'siege', c, t, fact: '', motive: 1 }); s.gathering = { held: [], plan: p }; return p; };

describe('集会：いつ・だれが開くか', () => {
  it('きっかけも強い人も無ければ開かれない。日は DAY3〜6、奈落棟の夜には無い', () => {
    const { s, m } = wing();
    expect(gatherCandidates(s)).toEqual([]);
    expect(planGathering(s)).toBeNull();
    swapped(s, m[0], m[1], m[2]);
    expect(gatherCandidates(s).length).toBeGreaterThan(0);
    s.actors.hero.house = 'prison';
    expect(gatherCandidates(s)).toEqual([]);
    for (const day of [2, 7]) { const w = wing(day); swapped(w.s, w.m[0], w.m[1], w.m[2]); expect(planGathering(w.s)).toBeNull(); }
  });
  it('1 位を 1 回取っただけでは狙われない。2 回で候補になり、何人かが強いと見ている時だけ', () => {
    const { s, m } = wing();
    for (const n of m) rel(s, n, 'hero').threat = 60;
    rank(s, 1, 'hero', m[0]);
    rank(s, 2, m[1], m[2]);
    expect(strongRun(s, 'hero').strong).toBe(false);
    expect(gatherCandidates(s)).toEqual([]);
    rank(s, 3, 'hero', m[3]);
    expect(strongRun(s, 'hero')).toMatchObject({ wins: 2, strong: true });
    expect(gatherCandidates(s).every((x) => x.t === 'hero' && x.kind === 's')).toBe(true);
    expect(gatherCandidates(s).length).toBeGreaterThan(0);
    for (const n of m) rel(s, n, 'hero').threat = 0;
    expect(gatherCandidates(s)).toEqual([]);
  });
  it('親友・恋人は、主人公を名指しする集会を開かない', () => {
    const { s, m } = wing();
    swapped(s, 'hero', m[1], m[2]);
    expect(gatherCandidates(s).some((x) => x.c === m[1])).toBe(true);
    s.friend = { ...(s.friend ?? {}), [m[1]]: 60 } as never;
    expect(gatherCandidates(s).some((x) => x.c === m[1])).toBe(false);
  });
  it('1 大会に 2 回まで・同じ夜のほかの大きな出来事とは重ならない・何度聞いても同じ', () => {
    let made = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { s, m } = wing(4, seed);
      swapped(s, m[0], m[1], m[2]);
      const p = planGathering(s);
      expect(planGathering(s)).toEqual(p);
      if (!p) continue;
      made++;
      expect(bigTaken(s)).toBe(true);
      expect(gatherDue(s)).toBeNull();
      clock(s, GATHER.from + 1);
      expect(gatherDue(s)).toBe(p);
      resolveAway(s, p);
      expect(gatherDue(s)).toBeNull();
      const w = wing(4, seed);
      swapped(w.s, w.m[0], w.m[1], w.m[2]);
      w.s.gathering = { held: [3, 3] };
      expect(planGathering(w.s)).toBeNull();
      w.s.gathering = undefined;
      w.s.flags['big:4'] = 'arrow';
      expect(planGathering(w.s)).toBeNull();
    }
    expect(made).toBeGreaterThan(10);
  });
});

describe('集会：立場と結果', () => {
  it('かばう人が必ず 1 人は出る。対象の NPC は、糾弾の時だけその場にいる', () => {
    for (let seed = 1; seed <= 40; seed++) for (const kind of ['g', 's'] as const) for (const onHero of [true, false]) {
      const { s, m } = wing(5, seed, 3 + seed % 3);
      const p = plan(s, kind, m[0], onHero ? 'hero' : m[1]);
      expect(sideIds(p, 'no').length, `${seed}`).toBeGreaterThan(0);
      expect(sideIds(p, 'yes', 'no', 'mid', 'face')).toHaveLength(m.length - (onHero ? 1 : 2));
      expect(gatherCast(p).includes(m[1])).toBe(onHero || kind === 'g');
    }
  });
  it('謝るのは糾弾の時だけ、指摘は根拠がある時だけ選べる', () => {
    const { s, m } = wing();
    expect(heroReplies(s, plan(s, 's', m[0], 'hero'))).toEqual(['explain', 'defy', 'quiet', 'leave']);
    const g = plan(s, 'g', m[0], 'hero');
    expect(heroReplies(s, g)).not.toContain('point');
    swapped(s, m[0], m[3], m[2]);
    expect(counterProof(s, m[0])).toBeTruthy();
    expect(heroReplies(s, g)).toContain('point');
  });
  it('うまく返すと尊敬度が上がり、警戒の増え方が半分になる。発起人とかばった人に、次の一言が残る', () => {
    const run = (reply: 'explain' | 'quiet', ok: boolean) => { const { s, m } = wing(); const p = plan(s, 'g', m[0], 'hero'); const w = rel(s, m[0], 'hero').wary; resolveOnHero(s, p, reply, ok); return { s, m, p, wary: rel(s, m[0], 'hero').wary - w }; };
    const good = run('explain', true), bad = run('explain', false);
    expect(respectOf(good.s, good.m[1])).toBeGreaterThan(respectOf(bad.s, bad.m[1]));
    expect(good.wary).toBeLessThan(bad.wary);
    expect(takeAfter(good.s, good.p.c)?.id).toBe('gathering');
    expect(takeAfter(good.s, sideIds(good.p, 'no')[0])?.id).toBe('gathering');
    expect(good.s.gathering!.held).toEqual([4]);
  });
  it('裏で伝えに来るのは、親しい人なら名前まで、いなければかばった人が名前を伏せて', () => {
    const { s, m } = wing();
    const p = plan(s, 'g', m[0], 'hero');
    expect(pickTeller(s, p)).toEqual({ npc: sideIds(p, 'no').sort()[0], names: false });
    const close = sideIds(p, 'yes', 'face', 'mid')[0] ?? sideIds(p, 'no')[0];
    s.friend = { ...(s.friend ?? {}), [close]: 30 } as never;
    expect(friendOf(s, close)).toBe(30);
    resolveOnHero(s, p, 'leave', false);
    expect(p.teller).toEqual({ npc: close, names: true });
    // 途中で出ていくと、だれがどちらだったかは手帳に残らない。伝えに来た人の話で残る
    const known = () => Object.keys(s.actors.hero.knows).filter((id) => s.infos[id].tags.includes('gathering')).length;
    expect(known()).toBe(0);
    clock(s, GATHER.tellFrom - 5);
    expect(tellerDue(s)).toBeNull();
    clock(s, GATHER.tellFrom + 5);
    expect(tellerDue(s)).toBe(close);
    resolveTell(s, p);
    expect(known()).toBe(1);
    expect(tellerDue(s)).toBeNull();
  });
  it('NPC が対象：かばえば本人との仲が深まり、責めれば離れる。伝えに来る人は出ない', () => {
    const run = (side: 'yes' | 'no') => { const { s, m } = wing(); for (const n of m) addFriend(s, 'hero', n, 2); const p = plan(s, 'g', m[0], m[1]); const b = rel(s, m[1], 'hero').trust; resolveWithHero(s, p, side); expect(gatherToday(s)!.teller).toBeUndefined(); return rel(s, m[1], 'hero').trust - b; };
    expect(run('no')).toBeGreaterThan(0);
    expect(run('yes')).toBeLessThan(0);
  });
});

describe('集会：台詞', () => {
  const people = Object.entries(data.npcs) as unknown as [NpcId, Record<string, [string[], string]>][];
  it('抽選に出る全員にあり、箱が長すぎない・同じ文を 2 人が言わない・使わない言葉が無い', () => {
    for (const { id } of POOL_NPCS) expect(people.some(([n]) => n === id), id).toBe(true);
    const seen = new Set<string>();
    for (const [id, keys] of people) for (const [k, [boxes]] of Object.entries(keys)) for (const x of boxes) {
      expect(x.replace(/\{\w\}/g, 'セバスチャン').length, `${id} ${k}: ${x}`).toBeLessThanOrEqual(56);
      expect(x, `${id} ${k}`).not.toMatch(/票|脱落投票|脅威には見えない|値踏み|昨日|昨夜/);
      if (x.length >= 12) { expect(seen.has(x), x).toBe(false); seen.add(x); }
    }
  });
  it('名前は、話す人の呼び方で入る（差し込みが残らない）', () => {
    const { s, m } = wing();
    for (const [id, keys] of people) for (const k of Object.keys(keys)) for (const t of ['hero', m[0]] as CharId[]) {
      const [boxes] = gatherLine(s, id, k as 'call', { t, a: [m[1], m[2]], b: [m[3]] });
      expect(boxes.join(''), `${id} ${k}`).not.toMatch(/\{|さんさん|undefined/);
    }
  });
});
