/**
 * 双子（ノワール・ニヴェール、2 周目から参加）の始まりの関係。2026-12-23。
 * - 2 人は必ずそろって出て、初日から組んでいる。好意・信頼も初めから高い（2026-12-09 本人の要望）
 * - 2026-12-24 本人：2 人は最初から真同盟（friendship.ts isTrueAlly）。互いに嘘をつかず裏切らない。片方だけの引き抜き・離脱も無く、誘えば 2 人そろって入る（bonds.ts joinAlliance）
 * - 棟が分かれる・出来事で姉妹の気持ちが揺れる場面は残る
 * state.ts の newGame から呼ばれるので、bonds.ts（negotiation → 競技の登録）は読み込まない。読み込むと、state.ts を最初に読むテストで循環する。
 * 同盟の形は bonds.ts joinAlliance と同じ（2 人だけが知っている事実の情報つき。tests/second_cast.test.ts で照合）
 */
import { TWINS } from '../data/characters';
import type { TwinGap } from '../npc/heroAlt';
import { t } from '../i18n/i18n';
import { addInfo, adjustRel, learn, shortName, uid } from './state';
import type { GameState } from './types';

export const TWIN_START = { like: 48, trust: 44, wary: -20 } as const;

export function applyTwins(s: GameState): void {
  const [a, b] = TWINS;
  if (!s.actors[a] || !s.actors[b]) return;
  adjustRel(s, a, b, TWIN_START);
  adjustRel(s, b, a, TWIN_START);
  const names = [a, b].map((id) => shortName(s, id)).join(t('bonds.sep'));
  const info = addInfo(s, { kind: 'fact', text: t('bonds.trueInfo', { names }), truth: true, about: [a, b], source: a, value: 2, tags: ['alliance', 'life'] });
  (s.alliances ??= []).push({ id: uid(s, 'ally'), members: [a, b], day: s.day, infoId: info.id });
  for (const id of [a, b]) learn(s, id, info.id, 'self', 1);
}

/** 双子が離れているか：gone＝どちらかが脱落した、away＝2 人の棟が分かれている、null＝同じ棟にいる（または、この回に出ていない） */
export function twinGap(s: GameState): TwinGap | null {
  const [a, b] = TWINS.map((id) => s.actors[id]);
  if (!a || !b) return null;
  if (!a.alive || !b.alive) return 'gone';
  return (a.house === 'prison') !== (b.house === 'prison') ? 'away' : null;
}
