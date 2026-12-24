/** 仲良し段のあいさつ（2026-12-03 本人の決定：友好度 40 で入り、30 を下回ったら戻る） */
import { describe, expect, it } from 'vitest';
import { CLOSE_TIER, addFriend, friendOf, initFriendship, isClose } from '../src/core/friendship';
import { closeIds, closeLine, varyGreet } from '../src/npc/closegreet';
import data from '../src/data/greet_close.json';
import { freshState } from './helpers';
import { PERSONA_POOLS } from '../src/npc/lineCtx';
import { tn } from '../src/npc/speech';

describe('仲良し段のあいさつ', () => {
  it('50（打ち解けた段）で入り、45 を下回るまで戻らない（2026-12-06 の距離感。前は 40/30）', () => {
    const s = freshState(1);
    initFriendship(s);
    const npc = 'npc_03_kurose';
    s.friend![npc] = CLOSE_TIER.up - 1;
    expect(isClose(s, npc)).toBe(false);
    expect(closeLine(s, npc, 'morning')).toBeNull();
    addFriend(s, 'hero', npc, 6);
    expect(friendOf(s, npc)).toBeGreaterThanOrEqual(CLOSE_TIER.up);
    expect(closeLine(s, npc, 'morning')?.src).toBe('おはよー！ えへへ、今日いちばんに会えちゃった。');
    s.friend![npc] = CLOSE_TIER.down;
    expect(isClose(s, npc)).toBe(true);
    addFriend(s, 'hero', npc, -15);
    expect(isClose(s, npc)).toBe(false);
  });

  it('候補 18 人（2026-12-17 ワットを足した）の 5 場面がそろい、名前の差し込みが無い', () => {
    expect(closeIds().sort()).toEqual(['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_12_kuze', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica', 'npc_02_julius', 'npc_21_noir', 'npc_22_niveal', 'npc_23_sebastian'].sort());
    for (const c of Object.values((data as unknown as { characters: Record<string, Record<string, { ja: string; en: string }>> }).characters)) {
      expect(Object.keys(c).sort()).toEqual(['again', 'callout', 'exit', 'hello', 'morning']);
      for (const v of Object.values(c)) {
        expect(v.ja && v.en).toBeTruthy();
        expect(v.ja + v.en).not.toMatch(/[{}]/);
      }
    }
  });

  it('同じ一言が続かない：仲良しは 1 回おき・1 日おき、恋人はいつも一言集から（2026-12-24）', () => {
    const s = freshState(1);
    initFriendship(s);
    const npc = 'npc_05_shiraishi';
    s.friend![npc] = 60;
    expect(isClose(s, npc)).toBe(true);
    expect([0, 1, 2, 3].map((n) => varyGreet(s, npc, 'again', n))).toEqual([false, true, false, true]);
    s.day = 3;
    expect(varyGreet(s, npc, 'morning')).toBe(false);
    s.day = 4;
    expect(varyGreet(s, npc, 'morning')).toBe(true);
    s.lover = { id: npc, missed: {}, solved: [], seen: [] };
    s.day = 3;
    expect(varyGreet(s, npc, 'again', 0)).toBe(true);
    expect(varyGreet(s, npc, 'exit')).toBe(false);
  });
});

it('2 人で話す時の最初の一言は、何番目かを決めて順に回せる（同じ文が続かない）', () => {
  for (const [npc, f] of Object.entries(PERSONA_POOLS)) {
    if (!f['pt.open']) continue;
    const got = [0, 1, 2].map((_pick) => tn('pt.open', npc, { _pick }));
    expect(new Set(got).size, npc).toBe(3);
  }
});
