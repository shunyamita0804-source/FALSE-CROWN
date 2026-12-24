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
import { castScene, DRAMA_SCENES } from '../src/core/drama';
import { pendingPairs } from '../src/core/lifeScenes';
import { sleptLiving } from '../src/core/lastNight';
import { Rng } from '../src/core/rng';
import { newGame } from '../src/core/state';
import LIFE_1216 from '../src/data/life_scenes_1216.json';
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

describe('「昨日の夜、部屋に来た」は、前の夜に生活棟にいた人の話だけ', () => {
  const day = (prison: string[]) => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 77, castMode: 'random' });
    s.day = 2;
    s.history = [{ day: 1, main: 'cin', mainRanking: [], mainScores: {}, prisonGame: 'q05', prisonRanking: prison, prisonScores: {}, eliminated: [], rewards: {} }] as never;
    return s;
  };
  it('前の夜に奈落棟にいた人は false、DAY1 は全員 false', () => {
    expect(sleptLiving(day(['hero']), 'hero')).toBe(false);
    expect(sleptLiving(day(['npc_25_rex']), 'hero')).toBe(true);
    expect(sleptLiving({ ...day([]), day: 1 }, 'hero')).toBe(false);
  });
  it('前の夜に部屋へ来た・部屋にいたと言う出来事には、必ず条件が付いている', () => {
    const said = /(昨日|昨夜|\{ago0\})[^。]{0,8}(部屋に来|部屋に いた|部屋にいた|俺の部屋|わたしの部屋の前|僕の部屋)|昨日の夜さ、.*部屋に来/;
    const missing: string[] = [];
    for (const sc of DRAMA_SCENES) if (said.test(JSON.stringify(sc)) && !sc.when?.slept) missing.push(sc.id);
    for (const p of (LIFE_1216 as unknown as { pairs: { id: string; slept?: string[] }[] }).pairs) if (said.test(JSON.stringify(p)) && !p.slept) missing.push(p.id);
    expect(missing).toEqual([]);
  });
  it('前の夜に奈落棟にいた主人公には、レックスの作り話は起きない', () => {
    const sc = DRAMA_SCENES.find((x) => x.id === 'S5')!;
    const run = (prison: string[]) => {
      let n = 0;
      const { history } = day(prison);
      const X = sc.roles!.X.from!;
      for (let i = 0; i < 20; i++) {
        const cast = ['npc_25_rex', ...X, 'npc_24_watt'] as NpcId[];
        const s = newGame({ gender: 'f', name: '試験 太郎', seed: i + 1, cast });
        s.day = 2; s.phase = 'house'; s.history = history;
        for (const a of Object.values(s.actors)) if (a) a.house = 'living';
        if (castScene(s, sc, {}, Rng.derive(i, 'slept'))) n++;
      }
      return n;
    };
    expect(run([])).toBeGreaterThan(0);
    expect(run(['hero'])).toBe(0);
    expect(run(['npc_25_rex'])).toBe(0);
  });
});

describe('会話を終えると押した後', () => {
  it('前の台詞の後始末が、コマンドの並びを戻さない・次の台詞の続きを消さない', () => {
    const src = readFileSync('src/ui/talk.ts', 'utf8');
    const pump = src.slice(src.indexOf('const pumpBeats = '), src.indexOf('/** 1 つの文字列の中の改行ごとに'));
    expect(pump).toMatch(/if \(gen !== beatGen\) return;\s+beatQ\.length = 0;/);
    expect([...pump.matchAll(/^.*classList\.remove\('beat-wait'\).*$/gm)].every((m) => m[0].includes('if (!leaving)'))).toBe(true);
  });
});

describe('「女の子」の話は、同じ棟に別の女性がいる時だけ', () => {
  it('奈落棟が男だけの日には、アレンとレックスの言い合いは起きない', () => {
    const has = (inPrison: string[]) => {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5, cast: ['npc_17_allen', 'npc_25_rex', 'npc_16_yulia', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_24_watt', 'npc_26_monica'] });
      s.day = 7; s.phase = 'house';
      for (const a of Object.values(s.actors)) if (a) a.house = inPrison.includes(a.id) ? 'prison' : 'living';
      return pendingPairs(s).some((x) => x.scene.id === 'pair_allen_rex');
    };
    expect(has(['hero', 'npc_17_allen', 'npc_25_rex'])).toBe(false);
    expect(has(['hero', 'npc_17_allen', 'npc_25_rex', 'npc_16_yulia'])).toBe(true);
  });
});
