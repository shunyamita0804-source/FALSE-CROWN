// 会議での相方の考え方（matches/cgmeet.ts。2026-12-23 本人の依頼）：卓に出た話だけから読む・強さと人柄で深さが変わる・作り話をしない
import { describe, expect, it } from 'vitest';
import type { AiCtx } from '../src/matches/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { deskLine, depthOf, easygoing, evOfPlan, outlook, planFor, readingOf, readSplit, tableOf, targetOf, willGoDesk, type Claim } from '../src/matches/cgmeet';
import type { RoundConf } from '../src/matches/cg';

const c = { red: { cap: 2, pts: 4 }, blue: { cap: 3, pts: 2 }, white: 1 } as RoundConf;
const ids = Object.keys(NPC_BY_ID) as NpcId[];
const deep = ids.find((x) => depthOf(x) === 'deep')!;
const mid = ids.find((x) => depthOf(x) === 'mid')!;
const shallow = ids.find((x) => depthOf(x) === 'shallow')!;
const X = ids.filter((x) => ![deep, mid, shallow].includes(x)) as CharId[];
const say = (about: CharId, gate: 'red' | 'blue' | 'white', src: CharId, teller: CharId = about): Claim => ({ about, gate, src, teller });
const ctx = (m: NpcId): AiCtx => ({ personality: NPC_BY_ID[m].personality, friendship: () => 40 }) as unknown as AiCtx;
const rows = (order: CharId[], total: (i: number) => number) => order.map((id, i) => ({ id, rank: i + 1, total: total(i), gap: 0, byPriority: false }));

describe('会議での相方の考え方', () => {
  it('強い人・ふつうの人・弱い人がいて、賭けたがりの人だけが情報なしで始める', () => {
    expect([deep, mid, shallow].every(Boolean)).toBe(true);
    expect(ids.some(easygoing)).toBe(true);
    expect(ids.every(easygoing)).toBe(false);
  });
  it('食い違いは、同じ人に別の門が出た時だけ。読むまで人数に数えない', () => {
    const t = tableOf([say(X[0], 'red', 'hero'), say(X[0], 'white', deep), say(X[1], 'blue', 'hero')], X.slice(0, 4));
    expect(t.rows[0].conflict).toBe(true);
    expect(t.known).toEqual({ red: 0, blue: 1, white: 0 });
    expect(t.unknown).toBe(3);
    expect(tableOf([say(X[0], 'red', 'hero'), say(X[0], 'white', deep)], X.slice(0, 4), { [X[0]]: 'red' }).known.red).toBe(1);
  });
  it('深く読む人は良い門を本命と見て、ふつうの人は自分が聞いた方を信じ、弱い人は分からないと言う。受付の話があればそれに合わせる', () => {
    const claims = (m: CharId) => [say(X[0], 'red', 'hero'), say(X[0], 'white', m)];
    const row = (m: CharId) => tableOf(claims(m), X).rows[0];
    expect(readSplit(row(deep), deep, c)).toEqual({ gate: 'red', why: 'guess' });
    expect(readSplit(row(mid), mid, c)).toEqual({ gate: 'white', why: 'guess' });
    expect(readSplit(row(shallow), shallow, c)).toBeNull();
    expect(readSplit(row(mid), mid, c, { red: 'over', blue: 'room' })).toEqual({ gate: 'red', why: 'desk' });
  });
  it('台詞は 4 つまで。誰からも聞いていなければ、人数や空きの話をしない', () => {
    const none = readingOf(deep, c, tableOf([], X), { round: 0, rounds: 5, rows: rows(['hero', deep, ...X.slice(0, 6)], () => 0) });
    expect(none).toEqual([]);
    const t = tableOf([say(X[0], 'red', 'hero'), say(X[0], 'white', deep), say(X[1], 'red', 'hero'), say(X[2], 'blue', 'hero')], X.slice(0, 7));
    const b = readingOf(deep, c, t, { round: 0, rounds: 5, rows: rows(['hero', deep, ...X.slice(0, 7)], () => 0) });
    expect(b.map((x) => x.key)).toEqual(['mt_split', 'mt_read', 'mt_full', 'mt_unknown']);
    // 点が低い時は、分からない人数より点数の話
    const low = readingOf(deep, c, t, { round: 2, rounds: 5, rows: rows(['hero', ...X.slice(0, 7), deep], (i) => 10 - i) });
    expect(low[low.length - 1].key).toBe('mt_behind');
    expect(low.length).toBeLessThanOrEqual(4);
  });
  it('受付の混み具合で見込みと案が変わる', () => {
    const t = tableOf([say(X[0], 'white', 'hero')], X.slice(0, 5));
    expect(outlook(c, 'red', 1, t, { red: 'over' }).p).toBeLessThan(outlook(c, 'red', 1, t, { red: 'room' }).p);
    const tot = Object.fromEntries(['hero', mid, ...X].map((x) => [x, 0]));
    const free = planFor(ctx(mid), mid, ['hero', mid], c, t, tot, { red: 'room', blue: 'room' })!;
    const busy = planFor(ctx(mid), mid, ['hero', mid], c, t, tot, { red: 'over', blue: 'over' })!;
    expect(Object.values(free.terms)).toContain('red');
    expect(Object.values(busy.terms)).toEqual(['white', 'white']);
  });
  it('全員 0 点の時に「点が足りない」と言わない。材料が無ければ「数えたら」とも言わない', () => {
    for (const m of ids) {
      const tot = Object.fromEntries(['hero', ...ids].map((x) => [x, 0]));
      expect(planFor(ctx(m), m, ['hero', m], c, tableOf([], X), tot)!.reason).not.toBe('need');
      expect(planFor(ctx(m), m, ['hero', m], c, tableOf([], X), tot)!.reason).not.toBe('crowd');
    }
  });
  it('誘導の相手は、危ない門に行くと分かっている人だけ', () => {
    const t = tableOf([say(X[0], 'red', 'hero'), say(X[1], 'blue', 'hero')], X.slice(0, 6));
    expect(targetOf(c, { hero: 'red', [mid]: 'white' }, t, () => true)?.x).toBe(X[0]);
    expect(targetOf(c, { hero: 'white', [mid]: 'white' }, t, () => true)).toBeNull();
    expect(targetOf(c, { hero: 'red', [mid]: 'white' }, t, () => false)).toBeNull();
    expect(evOfPlan(c, { hero: 'white' }, t).hero.ev).toBe(1);
  });
  it('混み具合の言い方と、受付に行くか（メダルは本人が払う）', () => {
    expect(deskLine({ red: 'over', blue: 'room' })).toEqual({ key: 'mt_crowd', gate: 'red' });
    expect(deskLine({ red: 'tight', blue: 'room' })).toEqual({ key: 'mt_room', gate: 'blue' });
    expect(deskLine({ red: 'room', blue: 'room' })).toEqual({ key: 'mt_room', gate: 'red' });
    expect(deskLine({ red: 'tight', blue: 'tight' })).toEqual({ key: 'mt_crowd', gate: 'red' });
    expect(willGoDesk(mid, 0, 1)).toBe(false);
    const greedy = ids.find((x) => NPC_BY_ID[x].personality.greed >= 70);
    if (greedy) { expect(willGoDesk(greedy, 2, 1)).toBe(false); expect(willGoDesk(greedy, 6, 1)).toBe(true); }
  });
});
