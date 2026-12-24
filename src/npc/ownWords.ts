/**
 * 手帳の文（s.infos の text）を、その人が主人公に話す時の形に直す（2026-12-24 通しの確認）。
 * 手帳の文は第三者の書き方なので、そのまま読むと、ロザリーが「ノワールは…ロザリーに回していた」、
 * ココが「ココ・ダニーは同盟を組んでいる」と、自分を名前で呼んでしまう。
 * - 自分のいる同盟は「自分は○○と組んでいる」の形（talk.selfAllySay）
 * - ほかは、自分の名前を一人称に、主人公の名前を二人称に置きかえる
 */
import { shortName } from '../core/state';
import type { GameState, Info } from '../core/types';
import type { CharId } from '../data/characters';
import { ME, tn, YOU } from './speech';

const put = (x: string, name: string, to: string): string => x.split(`${name}さん`).join(name).split(name).join(to);

export function inOwnWords(s: GameState, npc: CharId, i: Pick<Info, 'text' | 'tags' | 'about'>): string {
  const own = shortName(s, npc);
  if (i.tags?.includes('alliance') && i.about?.includes(npc)) {
    const others = i.about.filter((x) => x !== npc).map((x) => shortName(s, x)).join('・');
    if (others) return tn('talk.selfAllySay', npc, { others });
  }
  let x = put(i.text, own, ME(npc));
  // 主人公の名前は自由に付けられるので、ほかの人の名前の一部になる短い名前では置きかえない
  const me = s.hero.name;
  if (i.about?.includes('hero') && me.length >= 2 && !Object.keys(s.actors).some((id) => id !== 'hero' && shortName(s, id).includes(me))) x = put(x, me, YOU[npc] ?? 'あなた');
  return x;
}
