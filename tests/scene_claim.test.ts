import { describe, expect, it } from 'vitest';
import { claimCast, claimed } from '../src/core/sceneHold';

describe('時刻の決まった出来事が待っている人は、話し込みに留めない', () => {
  it('待っている間だけ印がつき、待つのをやめたら短い間に消える', () => {
    claimCast(['npc_03_kurose'], 10_000);
    expect(claimed(['npc_02_kanzaki', 'npc_03_kurose'], 10_500)).toBe(true);
    expect(claimed(['npc_02_kanzaki'], 10_500)).toBe(false);
    expect(claimed(['npc_03_kurose'], 12_000)).toBe(false);
  });
  it('別の大会を始めて時計が戻っても、前の印は効かない', () => {
    claimCast(['npc_03_kurose'], 9_000_000);
    expect(claimed(['npc_03_kurose'], 1_000)).toBe(false);
  });
});
