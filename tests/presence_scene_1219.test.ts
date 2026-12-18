/**
 * 2026-12-19 本人の指摘：「ワットとココが話し込んでいる」の知らせの直後に、女性トイレの中からココの声（出られない）。
 * 話し込む場面（app/lifeScenes.ts）に留めている人を、ほかの出来事（トイレ）に呼ばない：sceneUntil の間は engaged
 */
import { describe, expect, it } from 'vitest';
import { engaged } from '../src/world/presence';
import type { GameState } from '../src/core/types';

describe('話し込む場面に留めている人は、ほかの出来事に出ていることにする', () => {
  const st = (sceneUntil?: number) => ({ simTime: 1000, actors: { npc_03_kurose: { sceneUntil } } }) as unknown as GameState;
  it('留めている間は engaged', () => {
    expect(engaged('npc_03_kurose', st(4000))).toBe(true);
  });
  it('留めが切れた・無い時は engaged でない', () => {
    expect(engaged('npc_03_kurose', st(900))).toBe(false);
    expect(engaged('npc_03_kurose', st())).toBe(false);
  });
});
