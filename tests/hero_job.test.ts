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
    expect(jobsFor({ second: false, special: false }).map((j) => j.id)).toEqual(['sales', 'student', 'stylist', 'magician']);
    expect(jobsFor({ second: true, special: false }).length).toBe(8);
    expect(jobsFor({ second: true, special: true }).length).toBe(10);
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
