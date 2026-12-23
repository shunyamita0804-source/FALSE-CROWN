/**
 * DAY10 クラウン・フォートの結果を、試合の外の関係へ残す（matches/registry.ts の withSocial から、手を出すたびに呼ばれる）。
 * 【仮】まだ何も残さない。相談での嘘・約束の結果などを足す時は、flags の印で 1 回だけにする（手本 core/match_social.ts の applyPkSocial）。
 */
import type { FortState } from '../matches/fort';
import type { GameState } from './types';

export function applyFortSocial(_g: GameState, _s: FortState): void { /* 砦の本体と一緒に入れる */ }
