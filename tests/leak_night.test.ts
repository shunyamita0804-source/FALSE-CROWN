/** 水漏れの夜（core/leakNight.ts）：起きる条件・入れてくれる人・話の中身が本当の事だけか・友好度・翌日に漏れる話 */
import { describe, expect, it } from 'vitest';
import { newGame, rel, shortName } from '../src/core/state';
import { HIDDEN, NPC_BY_ID, type NpcId } from '../src/data/characters';
import { ROMANCE } from '../src/core/washEvents';
import { CHANCE, chanceOf } from '../src/core/chanceEvents';
import { MARRIED, loverPerson, setNpcLovers } from '../src/core/lover';
import { friendOf } from '../src/core/friendship';
import { afterDue, takeAfter } from '../src/core/afterline';
import { MATCHES } from '../src/matches/registry';
import {
  LEAK, LEAK_DATA, clashes, finishLeak, heartTold, hostHeart, leakActive, leakAnswer, leakDue, leakEnter, leakHosts, leakLines, leakMorning, leakNeed, leakOf, leakPossible, leakRefuse, leakTalk, looseness,
  loveChoices, matchReply, ownMatch, playedWith, startLeak, waryChoices, waryOf,
} from '../src/core/leakNight';
import type { GameState } from '../src/core/types';

function night(seed: number, gender: 'm' | 'f', day = 4): GameState {
  const s = newGame({ seed, gender, name: 'ハル' } as Parameters<typeof newGame>[0]);
  s.day = day;
  const ids = Object.keys(s.actors);
  const order = (k: number) => ids.map((_, i) => ids[(i + k) % ids.length]) as GameState['today']['mainRanking'] & string[];
  s.history = [['cin', 0], ['ark', 5], ['cg', 9]].slice(0, day - 1).map(([m, k], i) => ({ day: i + 1, main: m as string, mainRanking: order(k as number), mainScores: {}, prisonGame: null, prisonRanking: [], prisonScores: {}, eliminated: [], rewards: {} }) as unknown as GameState['history'][number]);
  s.today.mainRanking = order(3) as never;
  s.phase = 'curfew';
  chanceOf(s).today = { day, id: 'leak' };
  return s;
}
const all = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((k) => (['m', 'f'] as const).map((g) => night(k * 97, g)));

describe('台詞', () => {
  it('22人分あり、恋の札は、その人がなりうる状態の分だけそろっている', () => {
    const people = LEAK_DATA.people as Record<string, { lines: Record<string, unknown> }>;
    expect(Object.keys(people)).toHaveLength(22);
    for (const [n, p] of Object.entries(people)) {
      const single = !MARRIED.has(n) && (ROMANCE[n] ?? 0) > 0;
      if (single && n !== 'npc_16_yulia') expect(p.lines.oPair, n).toBeTruthy();
      if (MARRIED.has(n) || loverPerson(n as NpcId)?.partner) expect(p.lines.oOut, n).toBeTruthy();
      if (!MARRIED.has(n)) { expect(p.lines.xL, n).toBeTruthy(); expect(p.lines.xC, n).toBeTruthy(); }
      if (p.lines.oCrush) expect(p.lines.lClash, n).toBeTruthy();
    }
  });
  it('差し込みが残らず、名前がそのまま出る', () => {
    const s = all[0];
    for (const [n, p] of Object.entries(LEAK_DATA.people)) for (const k of Object.keys(p!.lines)) {
      const o = Object.keys(s.actors).filter((x) => x !== n && x !== 'hero') as NpcId[];
      for (const [text] of leakLines(s, n as NpcId, k, { x: o[0], y: o[1], h: o[2], match: 'cin', today: true })!) {
        expect(text, `${n} ${k}`).not.toMatch(/[{}]|さんさん|undefined|あの日/);
        expect(text.length, `${n} ${k}`).toBeGreaterThan(1);
      }
    }
  });
});

describe('起きる夜', () => {
  it('DAY3〜6 の夜だけ。生活棟に同性がいない日・主人公が奈落棟の日は起きない', () => {
    expect(CHANCE.find((c) => c.id === 'leak')).toMatchObject({ from: 3, to: 6, phase: 'night', wing: 'living' });
    const s = night(5, 'm');
    expect(leakPossible(s) && leakDue(s)).toBe(true);
    for (const n of leakHosts(s)) s.actors[n].house = 'prison';
    expect(leakPossible(s)).toBe(false);
    const p = night(5, 'f'); p.actors.hero.house = 'prison';
    expect(leakPossible(p)).toBe(false);
  });
  it('泊まれる相手は同性だけ。始まったら1大会に1回', () => {
    for (const s of all) {
      expect(leakHosts(s).every((n) => NPC_BY_ID[n].gender === s.hero.gender)).toBe(true);
      const o = Object.keys(s.actors).find((n) => n !== 'hero' && NPC_BY_ID[n as NpcId].gender !== s.hero.gender) as NpcId;
      expect(leakAnswer(s, o)).toBe('gender');
    }
    const s = night(9, 'f'); startLeak(s);
    expect(leakActive(s) && !leakDue(s)).toBe(true);
  });
  it('情の深い人ほど入れてくれやすい。誰でも友好度を上げれば入れてくれるが、敵意があれば断る', () => {
    const s = night(9, 'm');
    for (const n of leakHosts(s)) {
      expect(leakNeed(s, n)).toBeLessThanOrEqual(LEAK.need.max);
      s.friend = { ...s.friend, [n]: 60 };
      rel(s, n, 'hero').hostility = 0;
      expect(leakAnswer(s, n)).toBe('yes');
      rel(s, n, 'hero').hostility = 50;
      expect(leakAnswer(s, n)).toBe('no');
    }
  });
});

describe('話の中身は本当の事だけ', () => {
  it('競技：順位どおりの返し方をする', () => {
    for (const s of all) for (const n of leakHosts(s)) for (const p of playedWith(s, n)) {
      const me = p.ranking.indexOf('hero'), you = p.ranking.indexOf(n), half = (p.ranking.length - 1) / 2;
      const k = matchReply(p, n);
      expect(k === 'mHi').toBe(me < half && you < half);
      expect(k === 'mLo').toBe(me > half && you > half);
      if (k === 'mUp') expect(you).toBeLessThan(me);
      if (k === 'mDn') expect(me).toBeLessThan(you);
      const o = ownMatch(s, n, p);
      if (o) { expect(o.p.id).not.toBe(p.id); expect(o.key === 'mOwnB').toBe(o.p.ranking.indexOf(n) / (o.p.ranking.length - 1) <= 0.34); expect(MATCHES[o.p.id]).toBeTruthy(); }
    }
  });
  it('怖い人・好きな人：話し手と主人公は候補に入らず、4人まで', () => {
    for (const s of all) for (const n of leakHosts(s)) {
      const w = waryOf(s, n)!;
      const c = waryChoices(s, n, w);
      expect(c).toContain(w); expect(c).not.toContain(n); expect(c.length).toBeLessThanOrEqual(4); expect(new Set(c).size).toBe(c.length);
      expect(loveChoices(s).every((x) => NPC_BY_ID[x].gender !== s.hero.gender && !MARRIED.has(x))).toBe(true);
    }
  });
  it('恋：館の恋人がいれば隠さず、同じ人の名前を出すとぶつかる。知らない相手には素直な人しか話さない', () => {
    let pairs = 0;
    for (const s of all) for (const n of leakHosts(s)) {
      const x = loveChoices(s).find((y) => !s.flags[`npcLover_${y}`]);
      if (!x || !LEAK_DATA.people[n]!.lines.oPair || s.flags[`npcLover_${n}`]) continue;
      const c = structuredClone(s); setNpcLovers(c, n, x);
      expect(hostHeart(c, n)).toEqual({ key: 'oPair', x });
      expect(clashes(c, n, x)).toBe(!!LEAK_DATA.people[n]!.lines.lClash);
      c.friend = { ...c.friend, [n]: 0 };
      expect(heartTold(c, n).key).toBe(HIDDEN[n]!.honesty >= LEAK.honest ? 'oPair' : 'oDodge');
      pairs++;
    }
    expect(pairs).toBeGreaterThan(5);
  });
});

describe('友好度と、漏れる話', () => {
  it('泊まるだけで上がり、受け答えでもう少し変わる（1日の上限を使い切っていても）', () => {
    const s = night(9, 'm');
    const n = leakHosts(s)[0];
    startLeak(s); leakEnter(s, n);
    const f0 = friendOf(s, n);
    for (const k of ['wary', 'love', 'reply', 'q']) leakTalk(s, n, 1, k);
    const f1 = friendOf(s, n);
    expect(f1).toBeGreaterThan(f0);
    finishLeak(s);
    expect(friendOf(s, n)).toBeGreaterThan(f1);
    expect(friendOf(s, n) - f0).toBeLessThanOrEqual(8);
    expect(leakActive(s)).toBe(false);
    expect(Object.keys(s.flags).filter((k) => /^leak(Wet|Futon|Fold):/.test(k))).toEqual([]);
  });
  it('口が軽いのはモニカ。約束を守る人・仲のいい人ほど漏れにくい', () => {
    const s = night(9, 'f');
    expect(looseness(s, 'npc_26_monica')).toBe(0.9);
    for (const n of leakHosts(s)) { const a = looseness({ ...s, friend: { ...s.friend, [n]: 0 } }, n); const b = looseness({ ...s, friend: { ...s.friend, [n]: 90 } }, n); expect(b).toBeLessThanOrEqual(a); }
  });
  it('漏れた時だけ、聞いた人と本人が切り出し、その後に漏らした人が認める。打ち明けていなければ何も起きない', () => {
    let leaked = 0, kept = 0;
    for (const base of all) for (const n of leakHosts(base)) for (const open of [true, false]) {
      const s = structuredClone(base);
      startLeak(s); leakEnter(s, n);
      const x = loveChoices(s)[0], y = waryChoices(s, n, null).find((c) => c !== x)!;
      if (open) Object.assign(leakOf(s)!, { love: x, wary: y });
      finishLeak(s);
      s.day++; s.phase = 'morning'; s.afterLines = {};
      leakMorning(s);
      const l = leakOf(s)!;
      if (!open) { expect(l.leakedTo).toBeUndefined(); continue; }
      if (!l.leakedTo) { kept++; expect(afterDue(s, x)).toBeUndefined(); continue; }
      leaked++;
      expect(afterDue(s, n)).toBeUndefined();
      expect(takeAfter(s, x)!.text).toContain(shortName(s, n));
      expect(afterDue(s, n)?.id).toBe('leak:caught');
      const heard = l.leakedTo !== x ? takeAfter(s, l.leakedTo) : null;
      if (heard) expect(heard.text).toContain(shortName(s, x));
    }
    expect(leaked).toBeGreaterThan(5); expect(kept).toBeGreaterThan(5);
  });
  it('ソファで寝た翌日は、断った人がひとこと言う', () => {
    const s = night(9, 'f');
    const n = leakHosts(s)[0];
    startLeak(s); leakRefuse(s, n); finishLeak(s);
    s.day++; s.phase = 'morning'; s.afterLines = {};
    leakMorning(s);
    expect(afterDue(s, n)?.id).toBe('leak:sofa');
  });
});
