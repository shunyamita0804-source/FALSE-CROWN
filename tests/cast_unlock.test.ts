import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIRST_LOCKED_IDS, SECOND_CAST, lockedCast, lockedSecond, secondUnlocksBy, unlocksBy } from '../src/core/castUnlock';
import { CAST_SIZE, NPC_BY_ID, POOL_IDS, drawCast } from '../src/data/characters';

describe('1 周目の初回ロック（2026-12-16 本人）', () => {
  it('ロックは 7 人（レオン・マイク・フェリックス・ヘレナ・ランス・セリーヌ・マレーネ、12-18 にマイク・フェリックス）で、みんな抽選の候補にいる', () => {
    expect([...FIRST_LOCKED_IDS].sort()).toEqual(['npc_02_kanzaki', 'npc_06_kiryu', 'npc_10_kujo', 'npc_15_helena', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene']);
    for (const id of FIRST_LOCKED_IDS) expect(POOL_IDS).toContain(id);
  });

  it('初回の「はじめから」は抽選なしの固定 11 人（男 5・女 6、モニカ・ロザリーは入る）', () => {
    const locked = [...lockedCast([]), ...lockedSecond([])];
    const first = drawCast(1, locked);
    expect(first).toHaveLength(CAST_SIZE);
    for (let seed = 2; seed < 60; seed++) expect(drawCast(seed, locked)).toEqual(first);
    expect(first.filter((id) => NPC_BY_ID[id].gender === 'm')).toHaveLength(5);
    expect(first.filter((id) => NPC_BY_ID[id].gender === 'f')).toHaveLength(6);
    expect(first).toContain('npc_26_monica');
    expect(first).toContain('npc_11_kisaragi');
    for (const id of locked) expect(first).not.toContain(id);
  });

  it('きっかけごとに解放される人。解放済みの人は二度入らない', () => {
    expect(unlocksBy('confess', []).sort()).toEqual(['npc_18_lance', 'npc_19_celine']);
    expect(unlocksBy('confess', ['npc_18_lance'])).toEqual(['npc_19_celine']);
    expect(unlocksBy('puzzle1', undefined)).toEqual(['npc_02_kanzaki']);
    expect(unlocksBy('confSkip', [])).toEqual(['npc_15_helena']);
    expect(unlocksBy('meal', [])).toEqual(['npc_20_marlene']);
    expect(unlocksBy('gameRoom', [])).toEqual(['npc_06_kiryu']);
    expect(unlocksBy('abyss', [])).toEqual(['npc_10_kujo']);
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

describe('告白の解放は、本人へ直接の告白だけ（2026-12-22 本人）', () => {
  it('告白部屋で「気になっている人」を答えても解放しない。恋人になってほしいと切り出す所だけが呼ぶ', () => {
    const calls = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).filter((f) => readFileSync(`src/${f}`, 'utf8').includes("unlockCastBy('confess')"));
    expect(calls.map((f) => f.replace(/\\/g, '/'))).toEqual(['app/lover.ts']);
  });
});
