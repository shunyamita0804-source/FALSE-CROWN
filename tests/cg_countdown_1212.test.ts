/**
 * クラウン・ゲート：会場の時間で全員が決定しても、すぐ公開しない（画面側が残り 10 秒にし、締切で公開。2026-12-12 本人）。
 * 締切で主人公の「公開を見た」まで自動で出て公開が飛ばないこと。会場でない時（自動対戦）は今まで通りすぐ公開。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import type { CharId } from '../src/data/characters';
import { CG, type CgState } from '../src/matches/cg';

const P = ['hero', 'npc_01', 'npc_02', 'npc_03'] as CharId[];
const start = (live: boolean) => {
  const s = CG.init(P, Rng.from('cd'), {}) as CgState;
  for (const p of P) CG.submit(s, p, { t: 'ready' });
  expect(s.phase).toBe('talk');
  if (live) CG.live!(s);
  return s;
};

describe('クラウン・ゲート：全員決定から 10 秒のカウントダウン', () => {
  it('会場：全員が決定しても公開しない（allSet が立つ）。締切で主人公の手を出すとそろって公開', () => {
    const s = start(true);
    for (const p of P) CG.submit(s, p, { t: 'pick', gate: 'white' });
    for (const p of P) CG.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('talk');
    expect(s.allSet).toBe(true);
    // 締切（matchui：unhold → 主人公が待ちなら既定の手）
    CG.unhold!(s);
    expect(CG.pending(s)).toContain('hero');
    CG.submit(s, 'hero', CG.defaultMove(s, 'hero'));
    expect(s.phase).toBe('reveal');
    expect(s.history).toHaveLength(1);
    // 公開の段階では、まだ誰も「見た」になっていない（公開が飛ばない）
    expect(P.every((p) => !s.ready[p])).toBe(true);
    expect(s.allSet).toBe(false);
  });

  it('会場：10 秒の間に取り消して選び直せる', () => {
    const s = start(true);
    for (const p of P) CG.submit(s, p, { t: 'pick', gate: 'white' });
    for (const p of P) CG.submit(s, p, { t: 'ready' });
    expect(CG.validate(s, 'hero', { t: 'unready' })).toBe(true);
    CG.submit(s, 'hero', { t: 'unready' });
    CG.submit(s, 'hero', { t: 'pick', gate: 'red' });
    CG.unhold!(s);
    CG.submit(s, 'hero', CG.defaultMove(s, 'hero'));
    expect(s.phase).toBe('reveal');
    expect(s.history[0].picks.hero).toBe('red');
  });

  it('会場でない時（自動対戦）は全員の決定ですぐ公開', () => {
    const s = start(false);
    for (const p of P) CG.submit(s, p, { t: 'pick', gate: 'white' });
    for (const p of P) CG.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('reveal');
  });
});
