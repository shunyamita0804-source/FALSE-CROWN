/**
 * 手帳「アイテム」タブに出す中身（描画から独立）。
 * メダルの出入りは transfer() が残した記録（fact 'transfer'）だけから組み立て、救いの鍵は日ごとの記録から読む。
 * 開くだけで状態は変えない。
 */
import { CONFIG } from '../data/config';
import type { CharId } from '../data/characters';
import { medals } from './rescue';
import type { ReversalKey } from './reversal';
import type { GameState, Phase } from './types';

export interface PieceEntry {
  day: number;
  phase: Phase;
  /** 記録の理由（報酬、取引、支払いなど） */
  reason: string;
  /** 入手は正、支出は負 */
  delta: number;
  /** 相手（主催者との出入りなら null） */
  other: CharId | null;
  /** この出入りの後の残高 */
  after: number;
}

export interface PieceLedger {
  balance: number;
  /** 大会の始めの所持数 */
  initial: number;
  /** 新しい順 */
  entries: PieceEntry[];
  totalIn: number;
  totalOut: number;
}

/** id の人のメダルの出入り。残高は今の所持数から逆にたどる（記録の外で数が変わっても、今の残高と食い違わない） */
export function pieceLedger(state: GameState, id: CharId = 'hero'): PieceLedger {
  const raw: Omit<PieceEntry, 'after'>[] = [];
  for (const f of state.facts) {
    if (f.type !== 'transfer' || !f.data) continue;
    const from = f.data.from as CharId | 'host';
    const to = f.data.to as CharId | 'host';
    const amount = Number(f.data.amount ?? 0);
    if (!amount || (from !== id && to !== id) || from === to) continue;
    const delta = to === id ? amount : -amount;
    const otherSide = to === id ? from : to;
    raw.push({ day: f.day, phase: f.phase, reason: f.text, delta, other: otherSide === 'host' ? null : otherSide });
  }
  const balance = state.actors[id].pieces;
  let after = balance;
  const entries: PieceEntry[] = [];
  for (let i = raw.length - 1; i >= 0; i--) {
    entries.push({ ...raw[i], after });
    after -= raw[i].delta;
  }
  return {
    balance,
    initial: raw.length ? after : CONFIG.economy.initialPieces,
    entries,
    totalIn: raw.filter((e) => e.delta > 0).reduce((n, e) => n + e.delta, 0),
    totalOut: raw.filter((e) => e.delta < 0).reduce((n, e) => n - e.delta, 0),
  };
}

export type MedalStatus = 'held' | 'used' | 'unused' | 'lost';

export interface MedalEntry {
  /** 手に入れた日 */
  day: number;
  status: MedalStatus;
  /** 使った日、救った人、代わりに奈落棟へ行った人（使った時だけ） */
  usedDay?: number;
  target?: CharId;
  swapped?: CharId;
}

/** id の人が得た救いの鍵（新しい順）。使えるのはもらったその日だけ。日をまたいだら失効、脱落すると失う */
export function medalsOf(state: GameState, id: CharId = 'hero'): MedalEntry[] {
  const alive = !!state.actors[id]?.alive;
  return medals(state)
    .filter((m) => m.holder === id)
    .map((m) => ({
      day: m.day,
      status: m.status === 'used' ? 'used' : m.status === 'expired' || m.day !== state.day ? 'unused' : alive ? 'held' : 'lost',
      usedDay: m.usedDay,
      target: m.target,
      swapped: m.swapped,
    }) as MedalEntry)
    .sort((a, b) => b.day - a.day);
}

/** 主人公の逆転の鍵（手に入れていなければ null）。脱落すると失う */
export function reversalOf(state: GameState): (ReversalKey & { view: 'held' | 'used' | 'expired' | 'lost' }) | null {
  const k = state.reversal;
  return k ? { ...k, view: k.status === 'held' && !state.actors.hero?.alive ? 'lost' : k.status } : null;
}
