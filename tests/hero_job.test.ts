/**
 * 主人公の職業（core/heroJob.ts、2026-12-04 本人）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { HERO_JOBS, applyJobStart, heroFame, heroFameLevel, jobsFor } from '../src/core/heroJob';
import { friendOf, respectOf } from '../src/core/friendship';
import { NPC_IDS } from '../src/data/characters';

describe('主人公の職業', () => {
  it('はじめは 4 つ。2 周目で格上げの 4 つ、特別な職業 2 つが増える。格上げは元の職業を持つ', () => {
    expect(jobsFor({ second: false, special: false }).map((j) => j.id)).toEqual(['sales', 'student', 'stylist', 'neet']);
    expect(jobsFor({ second: true, special: false }).length).toBe(8);
    expect(jobsFor({ second: true, special: true }).length).toBe(12);
    for (const j of HERO_JOBS.filter((x) => x.tier === 2)) expect(HERO_JOBS.some((b) => b.id === j.base && b.tier === 1), j.id).toBe(true);
  });

  it('有名度：はじめの職業 0、格上げ 1、特別 2。上乗せは特別な職業だけ、一度だけ', () => {
    const s = freshState(1);
    const n = NPC_IDS.find((x) => s.actors[x]?.alive)!;
    s.flags.heroJob = 'elite';
    expect(heroFameLevel(s)).toBe(1);
    expect(heroFame(s)).toBe('known');
    const f0 = friendOf(s, n);
    applyJobStart(s);
    expect(friendOf(s, n)).toBe(f0);
    s.flags.heroJob = 'artist';
    expect(heroFame(s)).toBe('famous');
    const r0 = respectOf(s, n);
    applyJobStart(s);
    applyJobStart(s);
    expect(friendOf(s, n)).toBe(f0 + 5);
    expect(respectOf(s, n)).toBe(r0 + 5);
  });
});

describe('主人公の性別で変わる職業名', () => {
  it('女性ならキャバ嬢・石油王の娘・女優。無い所は同じ', async () => {
    const { HERO_JOBS, jobText } = await import('../src/core/heroJob');
    const j = (id: string) => HERO_JOBS.find((x) => x.id === id)!;
    expect(jobText(j('host'), 'label', 'f')).toBe('伝説のキャバ嬢');
    expect(jobText(j('host'), 'label', 'm')).toBe('伝説のナンバーワンホスト');
    expect(jobText(j('oilheir'), 'label', 'f')).toBe('石油王の娘');
    expect(jobText(j('oilheir'), 'line', 'f')).toBe(jobText(j('oilheir'), 'line', 'm'));
    expect(jobText(j('actor'), 'short', 'f')).toBe('女優');
    expect(jobText(j('sales'), 'label', 'f')).toBe('会社員（営業）');
  });
});

describe('脱獄犯（2026-12-04 本人OK）', () => {
  it('監獄棟に落ちた最初の夜だけ独り言。続けて監獄棟にいる間は言わない。ほかの職業は言わない', async () => {
    const { prisonNightLine, HERO_JOBS } = await import('../src/core/heroJob');
    const s = freshState(2);
    s.flags.heroJob = 'neet2';
    s.actors.hero.house = 'prison';
    s.day = 2;
    expect(prisonNightLine(s)).toBe('……また、檻の中か。');
    s.day = 3;
    expect(prisonNightLine(s)).toBe(null);
    s.day = 5;
    expect(prisonNightLine(s)).not.toBe(null);
    s.flags.heroJob = 'sales';
    s.day = 8;
    expect(prisonNightLine(s)).toBe(null);
    expect(HERO_JOBS.find((j) => j.id === 'neet2')!.introReact![0].by).toBe('npc_08_dojima');
  });
});
