/**
 * ゲームの管理人の窓口（受付室。ゲームホールの上の扉の先）の共通の部品。
 *
 * 本人の決定（2026-12-01）：競技中の個人どうしのメダルのやり取りは無し。メダルは管理人に払って、ヒントや少しの有利を受ける。
 * 管理人はオブザーバーの下で働く係員（受付係の絵 characters/reception_clerk）。オブザーバー本人ではない。
 * どの競技でも使えるように、ここには競技に依らないもの（代金の払い方・混み具合の段階・効果音の名前）だけを置く。
 * 何を売るか・何回までかは各競技が決める（クラウン・ゲートは matches/cg.ts の desk）。
 * NPC も同じ値段・同じ回数で使える（主人公だけの救済にしない）。
 * 2026-12-15 本人の決定（メダルの使い道と配分の全体設計、docs/medals.md）：
 * - 1 試合で窓口に使えるのは合計 CONFIG.economy.deskCapPerMatch（3）枚まで。お金持ちが勝ちを買えないように。
 * - 売るのは情報か少しの有利（時間・位置・道具）だけ。値段は 1 枚か 2 枚。点数・順位・脱落の免除は売らない。
 * - 受付へ歩く姿は見えるが、何を買ったかは周りに見えない。
 * DOM にも Phaser にも依存しない。
 */
import type { CharId, NpcId } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import { CONFIG } from '../data/config';
import type { GameState } from './types';
import { rngOf, transfer } from './state';

/** 今の試合の窓口の記録の鍵（試合の外は日ごと） */
function deskKey(state: GameState): string {
  const m = state.match;
  return m ? `${m.day}:${m.kind}:${m.id}` : `day:${state.day}`;
}

/** この試合で、その人が窓口に使ったメダル */
export function deskSpent(state: GameState, who: CharId): number {
  const d = state.deskSpent;
  return d && d.key === deskKey(state) ? d.by[who] ?? 0 : 0;
}

/** この試合で、その人があと窓口に使えるメダル（上限まで。手持ちは見ない） */
export function deskRoom(state: GameState, who: CharId): number {
  return Math.max(0, (state.match?.id === 'tb' ? 6 : CONFIG.economy.deskCapPerMatch) - deskSpent(state, who));
}

/** 窓口で買えない理由（手持ち不足・この試合の上限）。買えるなら null */
export function deskBlock(state: GameState, who: CharId, cost: number): 'short' | 'cap' | null {
  if (cost > deskRoom(state, who)) return 'cap';
  if ((state.actors[who]?.pieces ?? 0) < cost) return 'short';
  return null;
}

/** 管理人へ払う（借金にしない。足りない・この試合の上限を超える時は false で、何も動かない） */
export function deskPay(state: GameState, who: CharId, cost: number, reason: string): boolean {
  if (!Number.isInteger(cost) || cost < 0) return false;
  if (cost === 0) return true;
  if (deskBlock(state, who, cost)) return false;
  if (!transfer(state, who, 'host', cost, reason)) return false;
  const key = deskKey(state);
  if (!state.deskSpent || state.deskSpent.key !== key) state.deskSpent = { key, by: {} };
  state.deskSpent.by[who] = (state.deskSpent.by[who] ?? 0) + cost;
  return true;
}

/**
 * NPC が窓口で買うか（性格しだい。欲の強い人は手持ちを残し、賭けに出る人は買う）。
 * base はその品の買いやすさ（0〜1）。買えない時（手持ち・上限）は false。払いはしない（deskPay は呼び出し側）
 */
export function npcWantsDesk(state: GameState, who: CharId, cost: number, base: number): boolean {
  if (who === 'hero' || deskBlock(state, who, cost)) return false;
  const P = NPC_BY_ID[who as NpcId]?.personality;
  const greed = P?.greed ?? 50, risk = P?.risk ?? 50;
  // 欲の強い人ほど、払った後に残したい枚数が多い（0〜2 枚）
  const keep = greed >= 70 ? 2 : greed >= 45 ? 1 : 0;
  if ((state.actors[who]?.pieces ?? 0) - cost < keep) return false;
  const p = base + (risk - 50) / 200 - (greed - 50) / 250;
  return rngOf(state).chance(Math.max(0.02, Math.min(0.95, p)));
}

/** 混み具合の段階：余裕（定員まで 2 人以上あく）／ぎりぎり（あと 1 人か、ちょうど定員）／あふれそう（定員を超えている） */
export type CrowdLevel = 'room' | 'tight' | 'over';

export function crowdLevel(count: number, cap: number): CrowdLevel {
  if (count > cap) return 'over';
  return count >= cap - 1 ? 'tight' : 'room';
}

/** 目安から見た「定員に収まる見込み」（買った時点の目安。締切までに人は動くので、競技側で今の見込みと混ぜて使う） */
export const CROWD_FIT: Record<CrowdLevel, number> = { room: 0.85, tight: 0.5, over: 0.15 };
