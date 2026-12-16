import { describe, expect, it } from 'vitest';
import { FIRST_LOCKED_IDS, lockedCast, unlocksBy } from '../src/core/castUnlock';
import { CAST_SIZE, POOL_IDS, drawCast } from '../src/data/characters';

describe('1 周目の初回ロック（2026-12-16 本人）', () => {
  it('ロックは 5 人（レオン・ヘレナ・ランス・セリーヌ・マレーネ）で、みんな抽選の候補にいる', () => {
    expect([...FIRST_LOCKED_IDS].sort()).toEqual(['npc_02_kanzaki', 'npc_15_helena', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene']);
    for (const id of FIRST_LOCKED_IDS) expect(POOL_IDS).toContain(id);
  });

  it('きっかけごとに解放される人。解放済みの人は二度入らない', () => {
    expect(unlocksBy('confess', []).sort()).toEqual(['npc_18_lance', 'npc_19_celine']);
    expect(unlocksBy('confess', ['npc_18_lance'])).toEqual(['npc_19_celine']);
    expect(unlocksBy('puzzle1', undefined)).toEqual(['npc_02_kanzaki']);
    expect(unlocksBy('confSkip', [])).toEqual(['npc_15_helena']);
    expect(unlocksBy('meal', [])).toEqual(['npc_20_marlene']);
    expect(lockedCast(FIRST_LOCKED_IDS)).toEqual([]);
  });

  it('ロック中の人は抽選に入らない。候補が足りない間だけ、足りない分をロック中の人から埋める', () => {
    const locked = lockedCast([]);
    const free = POOL_IDS.filter((id) => !locked.includes(id));
    for (let seed = 1; seed < 60; seed++) {
      const c = drawCast(seed, locked);
      expect(c).toHaveLength(CAST_SIZE);
      for (const id of free.slice(0, CAST_SIZE)) if (free.length <= CAST_SIZE) expect(c).toContain(id);
      expect(c.filter((id) => locked.includes(id)).length).toBe(Math.max(0, CAST_SIZE - free.length));
    }
  });

  it('解放した人は次の抽選から入る（足りていればロック中の人は出ない）', () => {
    const locked = lockedCast(['npc_02_kanzaki', 'npc_20_marlene']);
    const seen = new Set<string>();
    for (let seed = 1; seed < 200; seed++) for (const id of drawCast(seed, locked)) seen.add(id);
    expect(seen.has('npc_02_kanzaki')).toBe(true);
    expect(seen.has('npc_20_marlene')).toBe(true);
    for (const id of locked) expect(seen.has(id)).toBe(false);
  });

  it('ロックが無い時の抽選は今までと同じ', () => {
    for (let seed = 1; seed < 20; seed++) expect(drawCast(seed, [])).toEqual(drawCast(seed));
  });
});
