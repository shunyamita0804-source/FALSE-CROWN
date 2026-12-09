/**
 * クラウン・マッチの「準備中」の日の代わり（本人の指示 2026-12-03：DAY1・DAY2 のクラウン・マッチは新しい案が届くまで非表示）。
 * 競技は遊ばない。棟分けだけを、全員に同じ規則で決める：所持メダルの多い順、同じなら DAY1 のアセンブルパズルの順位
 * （state.tiePriority）、それも無ければ抽選。主人公の補正はしない。
 * ルール説明・作戦時間・競技の画面は出さず、集合の後すぐ結果発表へ進む（app/game.ts の rules）。
 */
import type { CharId } from '../data/characters';
import type { MatchEngine } from './types';

export const HOLD_ID = 'hold';

export interface HoldState { players: CharId[]; order: CharId[] }

export const HOLD: MatchEngine<HoldState, null, HoldState> = {
  id: HOLD_ID,
  name: 'クラウン・マッチ（準備中）',
  kind: 'main',
  minPlayers: 2,
  maxPlayers: 12,
  summary: 'この日のクラウン・マッチは準備中です。所持メダルの多い順（同じならアセンブルパズルの順位）で棟分けします。',
  rules: ['この日のクラウン・マッチは準備中です。', '所持メダルの多い順に順位をつけ、同じ時はアセンブルパズルの順位で決めます。下位の人が奈落棟へ移ります。'],
  init(players, rng, opts) {
    const given = Array.isArray(opts?.order) ? (opts!.order as CharId[]).filter((p) => players.includes(p)) : [];
    const rest = rng.shuffle(players.filter((p) => !given.includes(p)));
    return { players: [...players], order: [...given, ...rest] };
  },
  pending: () => [],
  stage: () => ({ label: '準備中' }),
  validate: () => false,
  defaultMove: () => null,
  submit: () => { throw new Error('準備中のクラウン・マッチには手を出せません'); },
  view: (s) => s,
  ai: () => null,
  done: () => true,
  scores: () => ({}),
  ranking: (s) => s.order.map((p) => [p]),
};
