import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { aloneToday, mournOf } from '../src/core/aftermath';
import { CLOCK } from '../src/core/clock';
import { chatWants, dailyCap, npcGap } from '../src/core/approachChat';
import { lateDone, noteTrace, traceList, guardAsks, guardNightAsks } from '../src/core/lateNights';
import { LATE_ASKS, LATE_TALK, fillLate, lateFew, lateTalkDue, lateTopic, lateTrace, missedMost, noteLateTalk, type AskKey, type LateTalkKey } from '../src/core/lateTalks';
import { aliveIds, aliveNpcs, newGame, rel } from '../src/core/state';
import { POOL_NPCS, TWINS, type NpcId } from '../src/data/characters';
import data from '../src/data/late_talks.json';
import ja from '../src/locales/ja/late_nights.json';
import type { GameState, Phase } from '../src/core/types';

const at = async (day: number, phase: Phase, house: 'living' | 'prison', seed = 3): Promise<GameState> => {
  const s = newGame({ name: '太郎', gender: 'm', seed, castMode: 'random' });
  s.phase = 'morning';
  expect(await autoAdvance(s, day, phase, { free: false, keepHero: true })).toBe(true);
  if (s.actors.hero.house !== house) {
    const other = aliveNpcs(s).find((n) => s.actors[n].house === house);
    if (other) s.actors[other].house = s.actors.hero.house;
    s.actors.hero.house = house;
  }
  for (const n of aliveNpcs(s)) Object.assign(rel(s, n, 'hero'), { wary: 0, hostility: 0 });
  return s;
};
const clock = (s: GameState, h: number, m = 0): void => { s.phaseLeft = (WINDOW_END[s.phase as 'morning'] - h * 60 - m) * 1000 / CLOCK.minutesPerSecond; };
const WINDOW_END = { morning: 12 * 60, house: 18 * 60, night: 24 * 60 };
const mateOf = (s: GameState): NpcId => aliveNpcs(s).find((n) => s.actors[n].house === s.actors.hero.house)!;
/** その時刻から、話す事が無くなるまで話した鍵の順 */
const drain = (s: GameState, npc: NpcId): LateTalkKey[] => {
  const out: LateTalkKey[] = [];
  for (let i = 0; i < 20; i++) {
    const p = lateTalkDue(s, npc);
    if (!p) return out;
    out.push(p.key);
    noteLateTalk(s, p);
    expect(lateTalkDue(s, npc)).toBeNull(); // 続けては話さない
    s.flags[`lateTalkAt:${npc}`] = 0;
  }
  throw new Error('終わらない');
};

const PEOPLE = Object.entries(data.npcs) as unknown as [NpcId, Record<string, { lines: [string[], string]; replies?: [string[], string][] }>][];

describe('終盤の会話：台詞', () => {
  it('抽選に出る全員にあり、1つの箱に長すぎる文・知らない差し込みが無い', () => {
    for (const { id } of POOL_NPCS) expect(lateTopic(id as NpcId, 'g1'), id).toBeTruthy();
    expect(PEOPLE.length).toBe(22);
    for (const [id, keys] of PEOPLE) for (const [key, tp] of Object.entries(keys)) {
      for (const x of [tp.lines, ...(tp.replies ?? [])].flatMap(([b]) => b)) {
        expect(x.replace(/\{short:\w+\}/g, 'セバスチャン').length, `${id} ${key}: ${x}`).toBeLessThanOrEqual(50);
        for (const m of x.matchAll(/\{(\w+)\}/g)) expect({ g1: ['gone'], left: ['gone'], worry: ['x', 'y', 'xS', 'yS'] }[key] ?? ['you'], x).toContain(m[1]);
      }
    }
  });
  it('同じ文を2人が言わない', () => {
    const seen = new Map<string, string>();
    for (const [id, keys] of PEOPLE) for (const tp of Object.values(keys)) for (const x of [tp.lines, ...(tp.replies ?? [])].flatMap(([b]) => b)) {
      if (x.length < 12) continue;
      expect(seen.get(x), x).toBeUndefined();
      seen.set(x, id);
    }
  });
  it('奈落棟の話は、生活棟の部屋で今している事を言わない。夜と朝の言葉は時刻に合う', () => {
    for (const [id, keys] of PEOPLE) {
      const said = (k: string) => [keys[k].lines, ...(keys[k].replies ?? [])].flatMap(([b]) => b).join('\n');
      for (const k of ['cell', 'wait']) expect(said(k), id).not.toMatch(/リビング|食卓|窓の外|個室|廊下/);
      expect(said('worry'), id).not.toMatch(/今朝|今、下で/);
      for (const k of ['g1', 'left', 'secret', 'change']) expect(said(k), id).not.toMatch(/今朝|今夜|おはよう(?!」)/);
    }
  });
  it('選ぶ文がすべてある', () => {
    for (const [k, n] of Object.entries(LATE_ASKS)) for (let i = 1; i <= n; i++) expect((ja as Record<string, string>)[`lt.${k}.${i}`]).toBeTruthy();
    for (const [id, keys] of PEOPLE) for (const [k, tp] of Object.entries(keys)) expect(tp.replies?.length ?? 0, `${id} ${k}`).toBe(LATE_ASKS[k as AskKey] ?? 0);
  });
});

describe('終盤の会話：いつ話すか', () => {
  it('5人以上いる日は出ない', async () => {
    const s = await at(7, 'night', 'living');
    expect(lateFew(s)).toBe(false);
    for (const n of aliveNpcs(s)) expect(lateTalkDue(s, n)).toBeNull();
  }, 60_000);
  it('棟と時刻に合う話だけが、1回ずつ、間をあけて出る', async () => {
    for (const [day, phase, house, h, want] of [
      [9, 'house', 'living', 15, ['worry', 'left', 'first', 'change']],
      [9, 'house', 'prison', 15, ['if', 'cell', 'wait']],
      [10, 'house', 'prison', 15, ['cell', 'wait']],
      [9, 'night', 'living', 20, ['left', 'secret', 'change']],
      [9, 'night', 'living', 21, ['do', 'left', 'secret', 'change']],
      [10, 'morning', 'living', 9, ['quiet', 'home', 'first']],
    ] as const) {
      const s = await at(day, phase, house);
      clock(s, h);
      const npc = mateOf(s);
      if (TWINS.includes(npc as (typeof TWINS)[number])) continue;
      s.flags[`griefTold:${day}`] = true;
      s.actors.hero.pos.room = s.actors[npc].pos.room = house === 'prison' ? 'prison_cells' : 'dining';
      expect(drain(s, npc), `DAY${day} ${phase} ${house} ${h}時`).toEqual(want);
    }
  }, 180_000);
  it('決勝前夜と決勝の朝', async () => {
    const s = await at(10, 'night', 'living');
    const npc = aliveNpcs(s)[0];
    s.actors[npc].house = 'living';
    s.actors.hero.pos.room = s.actors[npc].pos.room = 'dining';
    clock(s, 21);
    expect(drain(s, npc)).toEqual(['fear', 'do', 'after', 'secret', 'change', 'left']);
    s.day = 11; s.phase = 'morning';
    clock(s, 8, 30);
    expect(drain(s, npc)).toEqual(['final']);
    clock(s, 10);
    expect(drain(s, npc)).toEqual(['last']);
  }, 60_000);
  it('脱落の翌日に一人で過ごす人は、一度話すと、その日はふだんどおりに戻る', async () => {
    const s = await at(10, 'morning', 'living');
    clock(s, 9);
    const npc = mateOf(s), gone = Object.values(s.actors).find((a) => a.eliminatedDay === 9)!.id as NpcId;
    s.flags['mournWho:10'] = npc;
    expect(mournOf(s)?.npc).toBe(npc);
    expect(aloneToday(s)).toBe(npc);
    expect(chatWants(s, npc, true)).toBe(false);
    const p = lateTalkDue(s, npc)!;
    expect(p.key).toBe(TWINS.includes(npc as (typeof TWINS)[number]) && TWINS.includes(gone as (typeof TWINS)[number]) ? 'g1t' : 'g1');
    expect(p.vars.gone).toBe(gone);
    noteLateTalk(s, p);
    expect(aloneToday(s)).toBeNull();
    expect(lateTalkDue(s, npc)).toBeNull();
  }, 60_000);
  it('警戒している相手は打ち明け話をせず、突き放す一言が1回だけ', async () => {
    const s = await at(9, 'night', 'living');
    clock(s, 21);
    const npc = mateOf(s);
    rel(s, npc, 'hero').hostility = LATE_TALK.hostility + 5;
    expect(drain(s, npc)).toEqual(['cold']);
  }, 60_000);
  it('去った人は、いちばん好きだった人。人の少ない日は、相手から来る回数の上限と間がゆるむ', async () => {
    const s = await at(9, 'house', 'living');
    const npc = mateOf(s);
    const gone = missedMost(s, npc)!;
    expect(s.actors[gone].alive).toBe(false);
    for (const a of Object.values(s.actors)) if (!a.alive && a.id !== 'hero') expect(rel(s, npc, a.id).like).toBeLessThanOrEqual(rel(s, npc, gone).like);
    const cap = dailyCap(s, npc), gap = npcGap(s, npc);
    s.day = 7;
    expect(cap).toBeGreaterThan(dailyCap(s, npc));
    expect(gap).toBeLessThan(npcGap(s, npc));
  }, 60_000);
  it('名前は、その人の呼び方で入る', async () => {
    const s = await at(9, 'house', 'living');
    const [x, y] = Object.values(s.actors).filter((a) => a.id !== 'hero').map((a) => a.id as NpcId);
    for (const [id, keys] of PEOPLE) for (const [k, tp] of Object.entries(keys)) for (const b of [tp.lines, ...(tp.replies ?? [])].flatMap(([q]) => q)) {
      if (id === x || id === y) continue;
      expect(fillLate(s, id, b, { gone: x, x, y }), `${id} ${k}`).not.toMatch(/[{}]|さんさん|ちゃんさん|くんさん|さんちゃん|さんくん/);
    }
  }, 60_000);
});

describe('1人で残った時間', () => {
  it('見て回れるのは、もういない人だけ。見た人は次に出ない', async () => {
    const s = await at(10, 'morning', 'prison');
    const a = traceList(s, 'cell');
    expect(a.length).toBe(3);
    for (const id of a) { expect(s.actors[id].alive).toBe(false); expect(lateTrace(id, 'trC').length).toBeGreaterThan(0); expect(lateTrace(id, 'trD').length).toBeGreaterThan(0); }
    noteTrace(s, 'cell', a[0]);
    expect(traceList(s, 'cell')).not.toContain(a[0]);
    expect(traceList(s, 'seat')).toContain(a[0]);
    expect(aliveIds(s).length).toBe(3);
  }, 60_000);
  it('看守との話は、2回目から選ぶ文が変わる', async () => {
    const s = await at(9, 'morning', 'prison');
    expect(guardAsks(s)).toEqual(['gone', 'up', 'quiet']);
    lateDone(s, 'guard'); lateDone(s, 'guardNight');
    s.day = 10;
    expect(guardAsks(s)).toEqual(['past', 'side', 'quiet']);
    expect(guardNightAsks(s)).toEqual(['up', 'when', 'lie']);
  }, 60_000);
});
