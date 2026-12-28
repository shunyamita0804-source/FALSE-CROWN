/**
 * 日の範囲の中で、確率で起きる出来事（2026-12-28 本人、core/chanceEvents.ts・data/chance.json）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  asking, askOwner, ASK_MAX, CHANCE, CHANCE_DATA, CHANCE_RATE, chanceIs, chanceOf, chanceOwner, chancePeople, chanceToday, finishChance, firstWords, lotWinner, searchFound, setChanceSeen, type ChanceId,
} from '../src/core/chanceEvents';
import { clockMinutes, phaseDuration } from '../src/core/clock';
import { friendOf } from '../src/core/friendship';
import { bigTaken } from '../src/core/nightEvents';
import { newGame } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { NPC_BY_ID, NPC_IDS, POOL_IDS, type NpcId } from '../src/data/characters';
import { placeIn } from '../src/world/sim';

afterEach(() => setChanceSeen(() => false));
function game(seed: number, wing: 'living' | 'prison' = 'living'): GameState {
  const s = newGame({ gender: 'm', name: '試験', seed, cast: POOL_IDS.slice(0, 11) });
  for (const [i, a] of Object.values(s.actors).entries()) if (a) { a.house = a.id === 'hero' ? wing : i % 3 === 0 ? 'prison' : 'living'; placeIn(s, a.id, a.house === 'prison' ? 'prison_cells' : 'dining'); }
  return s;
}
/** DAY2〜9 を通す。毎日 1 人ずつ減り、主人公は wingOf の棟にいる。seen＝起きた物を見届ける割合 */
function tour(seed: number, wingOf: (day: number) => 'living' | 'prison', look: (n: number) => boolean = () => true): { day: number; id: ChanceId }[] {
  const s = game(seed), out: { day: number; id: ChanceId }[] = [];
  let n = 0;
  for (let day = 2; day <= 9; day++) {
    s.day = day;
    const alive = NPC_IDS.filter((x) => s.actors[x]?.alive);
    if (day > 2) s.actors[alive[seed % alive.length]].alive = false;
    s.actors.hero.house = wingOf(day);
    for (const phase of ['morning', 'house', 'night'] as const) {
      s.phase = phase;
      s.phaseLeft = phaseDuration(phase);
      const x = chanceToday(s);
      if (!x || x.done || out.some((q) => q.day === day)) continue;
      out.push({ day, id: x.id });
      if (look(n++)) finishChance(s, x.id); else x.done = true;
    }
  }
  return out;
}

describe('いつ何が起きるか', () => {
  it('どの大会でも、DAY8 までに 3 つ以上起き、1 日 1 つまで・決めた日の範囲の中・DAY9 からは起きない', () => {
    let sum = 0;
    const N = 200, count: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      const got = tour(1000 + i, (d) => ((i + d) % 4 === 0 ? 'prison' : 'living'));
      expect(got.length, `seed ${1000 + i}`).toBeGreaterThanOrEqual(3);
      expect(got.length).toBeLessThanOrEqual(6);
      expect(new Set(got.map((x) => x.day)).size).toBe(got.length);
      expect(new Set(got.map((x) => x.id)).size).toBe(got.length);
      for (const x of got) { const d = CHANCE.find((q) => q.id === x.id)!; expect(x.day).toBeGreaterThanOrEqual(d.from); expect(x.day).toBeLessThanOrEqual(d.to); count[x.id] = (count[x.id] ?? 0) + 1; }
      sum += got.length;
    }
    console.log('平均', sum / N, count);
    // どれも、ときどきは起きる
    for (const d of CHANCE) expect(count[d.id] ?? 0, d.id).toBeGreaterThan(N * 0.04);
  });
  it('見逃した物は数に入らず、別の日にまた起きる', () => {
    let more = 0;
    for (let i = 0; i < 60; i++) more += tour(i, () => 'living', (n) => n > 0).length - tour(i, () => 'living').length;
    expect(more).toBeGreaterThan(0);
  });
  it('開き直しても同じ。前の大会で見た物より、まだ見ていない物が出やすい', () => {
    expect(tour(5, () => 'living')).toEqual(tour(5, () => 'living'));
    const hits = (): number => Array.from({ length: 150 }, (_x, i) => tour(i, () => 'living').filter((x) => x.id === 'bell' || x.id === 'lost').length).reduce((a, b) => a + b, 0);
    const before = hits();
    setChanceSeen((id) => id === 'bell' || id === 'lost');
    expect(hits()).toBeLessThan(before * 0.9);
  });
  it('夜の大きな出来事が決まっている夜は選ばず、選んだ夜は枠を取る', () => {
    let taken = 0;
    for (let i = 0; i < 80; i++) {
      const s = game(i);
      s.day = 4; s.phase = 'night'; s.phaseLeft = phaseDuration('night');
      if (i % 2) { s.flags['big:4'] = 'party'; expect(chanceToday(s)).toBeUndefined(); continue; }
      const x = chanceToday(s);
      if (x) { taken++; expect(bigTaken(s)).toBe(true); expect(chanceIs(s, x.id)).toBe(false); while (clockMinutes(s) < CHANCE.find((d) => d.id === x.id)!.at[0]) s.phaseLeft -= 60_000; expect(chanceIs(s, x.id)).toBe(true); }
    }
    expect(taken).toBeGreaterThan(20);
    expect(CHANCE_RATE.odds.night).toBeLessThan(0.5);
  });
});

describe('中身の決まり', () => {
  it('持ち主・差出人は同じ棟の人。3 人外すとあきらめる。当てると早いほど仲が深まる', () => {
    for (const id of ['lost', 'letter'] as const) {
      const s = game(3);
      s.day = 4;
      const owner = chanceOwner(s, id)!;
      expect(s.actors[owner].house).toBe('living');
      const others = NPC_IDS.filter((n) => s.actors[n]?.alive && s.actors[n].house === 'living' && n !== owner);
      chanceOf(s).ask = { id, owner, tried: [], day: 4 };
      expect(askOwner(s, others[0])).toBe('miss');
      const f = friendOf(s, owner);
      expect(askOwner(s, owner)).toBe('hit');
      expect(friendOf(s, owner)).toBeGreaterThan(f);
      expect(asking(s)).toBeUndefined();
      chanceOf(s).ask = { id, owner, tried: [], day: 4 };
      const r = others.slice(0, ASK_MAX).map((n) => askOwner(s, n));
      expect(r.at(-1)).toBe('end');
      chanceOf(s).ask = { id, owner, tried: [], day: 4 };
      s.day = 5;
      expect(asking(s)).toBeUndefined();
    }
  });
  it('くじは主人公も 1 人分。点検で見つかるのは 3 割ほど', () => {
    let hero = 0, bad = 0;
    for (let i = 0; i < 600; i++) { const s = game(i); s.day = 3; const c = chancePeople(s, 'lots', 3); expect(c.length).toBe(3); if (lotWinner(s, c) === 'hero') hero++; if (searchFound(s, c[0])) bad++; }
    expect(hero / 600).toBeGreaterThan(0.17); expect(hero / 600).toBeLessThan(0.33);
    expect(bad / 600).toBeGreaterThan(0.22); expect(bad / 600).toBeLessThan(0.38);
  });
});

describe('台本', () => {
  it('22 人全員にあり、名前の直書き・使わない言い方・長すぎる文・その場に無い物が無い', () => {
    const people = Object.entries(CHANCE_DATA.people) as [NpcId, Record<string, [string, string?]>][];
    expect(people.map(([n]) => n).sort()).toEqual([...POOL_IDS].sort());
    const names = Object.values(NPC_BY_ID).map((x) => x.short), bad: string[] = [];
    for (const [n, p] of people) for (const [k, [x, e]] of Object.entries(p)) {
      for (const m of x.matchAll(/\{(\w+)\}/g)) if (m[1] !== 'you') bad.push(`${n} ${k} 印 ${x}`);
      for (const q of names) if (x.includes(q) && q !== NPC_BY_ID[n].short) bad.push(`${n} ${k} 名前 ${x}`);
      if (/脅威には見え|値踏み|脱落の投票|——|→/.test(x)) bad.push(`${n} ${k} 言い方 ${x}`);
      if (x.length > 64) bad.push(`${n} ${k} 長い ${x.length} ${x}`);
      if (/^(search|cold|blanket|hat)/.test(k) && /リビング|書斎|談話室|遊戯室|冷蔵庫|ソファ/.test(x)) bad.push(`${n} ${k} 奈落棟に無い物 ${x}`);
      if (k.endsWith('A') && /昨日|昨夜|さっき|今朝/.test(x)) bad.push(`${n} ${k} いつ言うか決まらない ${x}`);
      if (k === 'dark') { const w = firstWords(x); if (w.length > 32 || w.length < 4) bad.push(`${n} 暗闇の声 ${w}`); }
      if (k !== 'letter' && k !== 'lost' && !e) bad.push(`${n} ${k} 表情`);
    }
    expect(bad).toEqual([]);
  });
});
