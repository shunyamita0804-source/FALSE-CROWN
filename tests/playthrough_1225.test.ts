/**
 * 2026-12-25 オープニングから結末までの通しで見つけた、つながりの不具合の型。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import { CLOCK } from '../src/core/clock';
import { useNewDay1 } from '../src/core/day1proto';
import { factMem } from '../src/core/matchFacts';
import { IMPRESSIONS, takeImpression } from '../src/core/matchTalk';
import { newGame } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { LIVING_TALK, linePool, say, type LineKey } from '../src/npc/lines';

const IDS = Object.keys(NPC_BY_ID) as NpcId[];
const KEYS: LineKey[] = ['smalltalk', 'greeting', 'greetAgain'];

describe('時計の止まらない「選ぶ窓」は、段が替わったら閉じられる', () => {
  // インサイトの休憩で、相手の話に返事をしないまま次のお題へ進むと、返事の窓が画面の下に残り、後から出てきた
  it.each(['cinhall', 'parkhall', 'questhall', 'arkchasehall', 'cqhall'])('%s', (f) => {
    const src = readFileSync(`src/ui/games/${f}.ts`, 'utf8');
    const open = [...src.matchAll(/\{ ?pauses: false([^}]*)\}/g)].filter((m) => !/cancel|expire/.test(m[1]));
    expect(open.map((m) => src.slice(Math.max(0, m.index - 160), m.index))).toEqual([]);
  });
});

describe('奈落棟にいる人は、生活棟でしか言えない事を言わない', () => {
  it('どの人にも、奈落棟で言える文が残っている', () => {
    const bad = IDS.flatMap((id) => KEYS.filter((k) => { const p = linePool(id, k); return p.length && p.every((x) => LIVING_TALK.test(x)); }).map((k) => `${id} ${k}`));
    expect(bad).toEqual([]);
  });
  it('雑談・あいさつに、窓・リビング・遊戯室などの話が出ない', () => {
    const bad: string[] = [];
    for (const id of IDS) for (const k of KEYS) for (let i = 0; i < 12; i++) {
      const s = { day: 3, phase: 'night', phaseLeft: 1e5, seed: 11 + i, counter: i, lineHist: {}, today: {}, actors: { [id]: { house: 'prison' } } } as unknown as GameState;
      const x = say(s, id, k);
      if (LIVING_TALK.test(x)) bad.push(`${id} ${x}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('いっしょに奈落マッチへ出た主人公に、どんな競技だったかを説明しない', () => {
  const opening = (heroIn: boolean, match: string) => {
    const got: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const s = useNewDay1(newGame({ gender: 'f', name: '試験 太郎', seed: seed * 97, castMode: 'random' }));
      const npc = (Object.keys(s.actors) as NpcId[]).filter((x) => (x as string) !== 'hero' && IMPRESSIONS[x]);
      const [a, b, c] = npc;
      s.day = 1; s.phase = 'night'; s.phaseLeft = (CLOCK.curfew - CLOCK.merge) * 1000;
      const out = heroIn ? ['hero', a, b, c] : [a, b, c];
      s.today.mainRanking = [...npc.filter((x) => !out.includes(x)), ...(heroIn ? [] : ['hero' as const]), ...out] as never;
      s.today.prisonRanking = out as never;
      for (const x of out) s.actors[x as NpcId].house = 'prison';
      s.actors[c].alive = false;
      factMem(s).prison = { day: 1, match, by: {} } as never;
      const r = takeImpression(s, a);
      if (r?.key === `abyss.${match}`) got.push(`${a}|${r.lines.map((x) => x[0]).join('|')}`);
    }
    return got;
  };
  it('出ていた主人公には感想だけ、出ていない主人公には説明から話す', () => {
    const same = opening(true, 'q05'), other = opening(false, 'q05');
    expect(same.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    expect(same.every((x) => x.split('|').length === 2)).toBe(true);
    expect(other.every((x) => x.split('|').length === 3)).toBe(true);
  });
  it('二人組の競技は、組んだ相手かもしれないので話さない', () => {
    expect(opening(true, 'q03')).toEqual([]);
    expect(opening(false, 'q03').length).toBeGreaterThan(0);
  });
  it('感想の文は全員「説明 → 感想」の 2 文', () => {
    for (const [id, p] of Object.entries(IMPRESSIONS)) for (const [k, ls] of Object.entries(p.abyss)) if (/^[pq]\d/.test(k)) for (const [bs] of ls) expect(bs.length, `${id} ${k}`).toBe(2);
  });
});
