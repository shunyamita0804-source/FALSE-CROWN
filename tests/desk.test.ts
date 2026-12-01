/**
 * 管理人の窓口（受付室）と、クラウン・ゲートの「混み具合の目安」（本人の選択 2026-12-01）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, NPC_IDS, type NpcId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { crowdLevel, deskPay } from '../src/core/desk';
import { CG, CG_DESK, deskKey, type CgState, type CgView } from '../src/matches/cg';
import { freshState } from './helpers';

const NPC = NPC_IDS as NpcId[];

function setup(seed: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cg', ALL_IDS, 'free');
  const s = slot.state as CgState;
  for (const p of s.players) CG.submit(s, p, { t: 'ready' });
  return { state, slot, s };
}

describe('管理人の窓口', () => {
  it('混み具合の段階：定員まで 2 人以上あけば余裕、あと 1 人かちょうど定員はぎりぎり、超えたらあふれそう', () => {
    expect(crowdLevel(0, 3)).toBe('room');
    expect(crowdLevel(1, 3)).toBe('room');
    expect(crowdLevel(2, 3)).toBe('tight');
    expect(crowdLevel(3, 3)).toBe('tight');
    expect(crowdLevel(4, 3)).toBe('over');
    expect(crowdLevel(0, 2)).toBe('room');
    expect(crowdLevel(1, 2)).toBe('tight');
  });

  it('代金は管理人へ。足りなければ何も動かない（借金にしない）', () => {
    const state = freshState(1);
    state.actors.hero.pieces = 1;
    expect(deskPay(state, 'hero', 2, 'test')).toBe(false);
    expect(state.actors.hero.pieces).toBe(1);
    expect(deskPay(state, 'hero', 1, 'test')).toBe(true);
    expect(state.actors.hero.pieces).toBe(0);
  });

  it('ゲート：買った時点の登録人数から目安が出る。1 ラウンド 1 回、ほかの人には見えない、名前は入らない', () => {
    const { state, s } = setup(2);
    state.actors.hero.pieces = 3;
    // 赤（R1 定員 3）に 4 人、青（定員 5）に 1 人
    for (const p of NPC.slice(0, 4)) CG.submit(s, p, { t: 'pick', gate: 'red' });
    CG.submit(s, NPC[4], { t: 'pick', gate: 'blue' });
    CG.submit(s, 'hero', { t: 'desk', left: 90_000 });
    CG.settle!(state, s);
    expect(state.actors.hero.pieces).toBe(3 - CG_DESK.cost);
    const v = CG.view(s, 'hero') as CgView;
    expect(v.intel).toHaveLength(1);
    expect(v.intel[0].levels).toEqual({ red: 'over', blue: 'room' });
    expect(JSON.stringify(v.intel)).not.toMatch(/npc_/);
    expect(CG.validate(s, 'hero', { t: 'desk' })).toBe(false);
    expect((CG.view(s, NPC[0]) as CgView).intel).toHaveLength(0);
    // 何度反映しても二重に払わない
    CG.settle!(state, s);
    expect(state.actors.hero.pieces).toBe(3 - CG_DESK.cost);
  });

  it('ゲート：所持が足りなければ目安はもらえない', () => {
    const { state, s } = setup(3);
    state.actors.hero.pieces = 0;
    CG.submit(s, 'hero', { t: 'desk' });
    CG.settle!(state, s);
    const v = CG.view(s, 'hero') as CgView;
    expect(v.intel[0].void).toBe(true);
    expect(v.intel[0].levels).toBeUndefined();
    expect(s.desk![deskKey(0, 'hero')].paid).toBeFalsy();
  });

  it('CPU だけで最後まで：NPC も買いに行く。払った分だけ参加者の所持が減り、マイナスにならない', () => {
    let bought = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const state = freshState(seed);
      const total = ALL_IDS.reduce((a, p) => a + state.actors[p].pieces, 0);
      const slot = newSlot(state, 'cg', ALL_IDS, 'free');
      runToEnd(state, slot);
      const s = slot.state as CgState;
      const paid = Object.values(s.desk ?? {}).filter((r) => r.paid).length;
      bought += paid;
      expect(ALL_IDS.every((p) => state.actors[p].pieces >= 0)).toBe(true);
      expect(ALL_IDS.reduce((a, p) => a + state.actors[p].pieces, 0)).toBe(total - paid * CG_DESK.cost);
    }
    expect(bought).toBeGreaterThan(0);
    // 毎回ほぼ全員が買うほど多くはない（1 試合 12 人 × 5 ラウンド）
    expect(bought / 16).toBeLessThan(12);
    console.log(`desk purchases per match: ${(bought / 16).toFixed(1)}`);
  });
});
