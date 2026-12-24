/**
 * 一言集（data/hitokoto.json）のうち、中身のある言い方が「今の出来事」に合うか（2026-12-24 本人「ボイスの一言が合わない箇所を洗い出して適切に」）。
 * あいさつ・第一声・別れ際は字幕を声の文にそろえるので、字幕とは必ず合う。しかし
 * 「今日もいい試合だったな。」を大会の初日や競技の前に言う、奈落棟に落ちた相手に「今日、かっこよかったよ？」と言う、
 * 朝の 9 時半に「早いですね。」、大勢いる所で「あれ、ひとり？」のように、場面と合わないことがあった。
 * 合わない言い方を候補から外す（残りの、中身の軽いあいさつが選ばれる）。
 */
import { clockMinutes } from '../core/clock';
import type { GameState } from '../core/types';
import type { CharId, NpcId } from '../data/characters';

export interface HkNow {
  day: number;
  /** 時計（分） */
  m: number;
  /** 今日のクラウン・マッチが終わったか */
  played: boolean;
  /** 主人公が今、奈落棟にいるか */
  heroLow: boolean;
  /** 今日、だれかが脱落したか */
  lost: boolean;
  /** 同じ部屋に、2 人のほかにだれかいるか */
  others: boolean;
}

const RULES: [RegExp, (n: HkNow) => boolean][] = [
  // 早起きをほめる言い方は 8 時まで
  [/早い(です)?(な|ね|のね)/, (n) => n.m < 480],
  // 「今日も」「昨日」は 2 日目から
  [/今日も|昨日/, (n) => n.day >= 2],
  // 一日の終わりのねぎらい（競技の話）は、その日のクラウン・マッチの後だけ。だれかが脱落した夜は、明るくほめない
  [/試合|がんば(った|って)|頑張(った|って)|よくやった|かっこよかった|すごかった|悪くなかった|しぶとかった|いい顔して|長かった|もう終わりか/, (n) => n.played],
  [/試合|がんばった|頑張った|よくやった|かっこよかった|すごかった|悪くなかった|いい顔して|いっぱい/, (n) => !n.lost && !n.heroLow],
  [/ひとり？/, (n) => !n.others],
  [/夜ごはん食べた/, (n) => n.m >= 19 * 60],
  // 消灯の近くに「またあとで」とは言わない
  [/あとで|後で/, (n) => n.m < 22 * 60 && n.m >= 300],
  [/会えた、うれしい|やったー、会えた/, (n) => !n.lost],
];
export const hkTimelyText = (text: string, n: HkNow): boolean => RULES.every(([re, ok]) => !re.test(text) || ok(n));

export function hkNow(s: GameState, npc: NpcId): HkNow {
  const room = s.actors[npc]?.pos.room;
  const ids = Object.keys(s.actors) as CharId[];
  return {
    day: s.day, m: clockMinutes(s), played: !!s.today?.mainRanking?.length, heroLow: s.actors.hero.house === 'prison',
    lost: ids.some((x) => s.actors[x].eliminatedDay === s.day),
    others: ids.some((x) => x !== 'hero' && x !== npc && s.actors[x].alive && s.actors[x].pos.room === room),
  };
}
export const hkTimely = (s: GameState, npc: NpcId) => { const n = hkNow(s, npc); return (text: string): boolean => hkTimelyText(text, n); };
