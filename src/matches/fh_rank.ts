/** フォールス・ハンド：ラウンドの前と後の残り枚数・順位（開示の画面が使う計算、2026-12-23） */
import type { CharId } from '../data/characters';
import { FH_TOTAL, type FhRound, type FhView } from './fh';

/** ラウンドが始まる前の残り枚数（round より前の結果だけを足す） */
export function leftBefore(v: Pick<FhView, 'log'>, p: CharId, round: number): number {
  let n = FH_TOTAL;
  for (const r of v.log) if (r.round < round) for (const b of r.bouts) n -= b.gain[p] ?? 0;
  return Math.max(0, n);
}
const gainIn = (r: FhRound, p: CharId): number => r.bouts.reduce((k, b) => k + (b.gain[p] ?? 0), 0);

export interface FhRankRow { id: CharId; before: number; after: number; from: number; to: number; outNow: boolean; outBefore: boolean }
/**
 * そのラウンドの前と後の順位。並びは競技の決まりと同じ（上がったラウンド → 残り枚数 → 優先順位）。
 * 優先順位は view に無いので、同じ値の人どうしは今の順位表（v.rows）の並びを使う。
 * 勝った主人公がもう 1 枚を選ぶ前でも、2 枚減った後の枚数で比べる（公開される枚数と同じ）
 */
export function rankMoves(v: Pick<FhView, 'log' | 'players' | 'rows' | 'outAt'>, r: FhRound): FhRankRow[] {
  const base = v.players.map((id) => {
    const before = leftBefore(v, id, r.round);
    const after = Math.max(0, before - gainIn(r, id));
    return { id, before, after, outBefore: before === 0, outNow: before > 0 && after === 0 };
  });
  const seat = (id: CharId) => v.rows.findIndex((x) => x.id === id);
  const outRound = (id: CharId) => v.outAt[id] ?? r.round;
  const order = (left: (x: (typeof base)[number]) => number) => [...base]
    .sort((a, b) => (left(a) ? 100 + left(a) : outRound(a.id)) - (left(b) ? 100 + left(b) : outRound(b.id)) || seat(a.id) - seat(b.id)).map((x) => x.id);
  const was = order((x) => x.before);
  const now = order((x) => x.after);
  return base.map((x) => ({ ...x, from: was.indexOf(x.id) + 1, to: now.indexOf(x.id) + 1 })).sort((a, b) => a.to - b.to);
}
