import { describe, expect, it } from 'vitest';
import { ZUKAN_SECOND, zukanAllKeys, zukanCount, zukanEntries } from '../src/core/zukan';
import { POOL_IDS } from '../src/data/characters';

describe('図鑑（12-06）', () => {
  it('1 周目の全員に出来事があり、題名が空の物がない', () => {
    for (const n of POOL_IDS) {
      const es = zukanEntries(n);
      expect(es.length).toBeGreaterThan(10);
      for (const e of es) expect(e.title, e.key).not.toBe('');
      expect(new Set(es.map((e) => e.key)).size).toBe(es.length);
    }
  });
  it('人どうしの出来事は、出てくる全員の一覧に載り、相手が付く', () => {
    const a = zukanEntries('npc_07_tachibana').find((e) => e.key === 'pair:pair_dany_julius');
    const b = zukanEntries('npc_02_kanzaki').find((e) => e.key === 'pair:pair_dany_julius');
    expect(a?.with).toEqual(['npc_02_kanzaki']);
    expect(b?.with).toEqual(['npc_07_tachibana']);
  });
  it('見た数を数える', () => {
    expect(zukanCount('npc_07_tachibana', ['trouble:npc_07_tachibana', 'pair:pair_dany_julius', 'x']).seen).toBe(2);
    expect(zukanAllKeys().length).toBeGreaterThan(200);
  });
  it('2 周目の枠は 4 人', () => expect(ZUKAN_SECOND.length).toBe(4));
});
