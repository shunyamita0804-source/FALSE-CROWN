/** 大事な場面の全画面（2026-12-23）で、点と順位を正しく出すための計算 */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import type { FhView } from '../src/matches/fh';
import { standRows } from '../src/matches/stand_rows';
import { leftBefore, rankMoves } from '../src/matches/fh_rank';

const [A, B, C] = ['hero', 'npc_02_kanzaki', 'npc_03_kurose'] as CharId[];

describe('奈落マッチのラウンド結果', () => {
  it('前の順位で並べ、点が入った後の順位と行き先が出る', () => {
    const r = standRows([A, B, C], { [A]: 10, [B]: 20, [C]: 5 }, { [A]: 30, [B]: 25, [C]: 6 });
    expect(r.map((x) => x.id)).toEqual([B, A, C]);
    expect(r.map((x) => [x.from, x.to])).toEqual([[1, 2], [2, 1], [3, 3]]);
    expect(r.map((x) => x.next)).toEqual([1, 0, 2]);
  });
  it('同点は同じ順位で、並びは動かない', () => {
    const r = standRows([A, B], { [A]: 0, [B]: 0 }, { [A]: 6, [B]: 6 });
    expect(r.map((x) => [x.from, x.to, x.next])).toEqual([[1, 1, 0], [1, 1, 1]]);
  });
});

describe('フォールス・ハンドの順位の入れ替わり', () => {
  const round = { round: 0, bouts: [{ a: A, b: B, ca: 'red', cb: 'blue', winner: A, gain: { [A]: 2, [B]: 0 }, deal: null }], idle: [C], out: [] };
  const v = { me: A, players: [A, B, C], left: { [A]: 10, [B]: 12, [C]: 12 }, log: [round], outAt: {},
    rows: [{ id: A, rank: 1, left: 10, out: null }, { id: B, rank: 2, left: 12, out: null }, { id: C, rank: 2, left: 12, out: null }] } as unknown as FhView;
  it('ラウンドの前の残り枚数は、減った分を戻した数', () => {
    expect([A, B, C].map((p) => leftBefore(v, p, 0))).toEqual([12, 12, 12]);
  });
  it('残りが減った人が上がる', () => {
    const rows = rankMoves(v, v.log[0]);
    const a = rows.find((x) => x.id === A)!;
    expect([a.before, a.after, a.to]).toEqual([12, 10, 1]);
    expect(new Set(rows.map((x) => x.to)).size).toBe(3);
  });
});
