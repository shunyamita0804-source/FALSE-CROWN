/**
 * ゲームの管理人の窓口（受付室。ゲームホールの上の扉の先）の共通の部品。
 *
 * 本人の決定（2026-12-01）：競技中の個人どうしのメダルのやり取りは無し。メダルは管理人に払って、ヒントや少しの有利を受ける。
 * 管理人はオブザーバーの下で働く係員（受付係の絵 characters/reception_clerk）。オブザーバー本人ではない。
 * どの競技でも使えるように、ここには競技に依らないもの（代金の払い方・混み具合の段階・効果音の名前）だけを置く。
 * 何を売るか・何回までかは各競技が決める（クラウン・ゲートは matches/cg.ts の desk）。
 * NPC も同じ値段・同じ回数で使える（主人公だけの救済にしない）。
 * DOM にも Phaser にも依存しない。
 */
import type { CharId } from '../data/characters';
import type { GameState } from './types';
import { transfer } from './state';

/** 管理人へ払う（借金にしない。足りなければ false で、何も動かない） */
export function deskPay(state: GameState, who: CharId, cost: number, reason: string): boolean {
  if (!Number.isInteger(cost) || cost < 0) return false;
  if (cost === 0) return true;
  if ((state.actors[who]?.pieces ?? 0) < cost) return false;
  return transfer(state, who, 'host', cost, reason);
}

/** 混み具合の段階：余裕（定員まで 2 人以上あく）／ぎりぎり（あと 1 人か、ちょうど定員）／あふれそう（定員を超えている） */
export type CrowdLevel = 'room' | 'tight' | 'over';

export function crowdLevel(count: number, cap: number): CrowdLevel {
  if (count > cap) return 'over';
  return count >= cap - 1 ? 'tight' : 'room';
}

/** 目安から見た「定員に収まる見込み」（買った時点の目安。締切までに人は動くので、競技側で今の見込みと混ぜて使う） */
export const CROWD_FIT: Record<CrowdLevel, number> = { room: 0.85, tight: 0.5, over: 0.15 };
