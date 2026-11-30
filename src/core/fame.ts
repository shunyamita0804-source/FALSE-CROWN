/**
 * 参加者の知名度と、自己紹介の時の周りの反応（本人の依頼 2026-11-30、data/fame.json）。
 * 表示だけ。関係の数値、NPC の判断、勝敗には使わない。顔ぶれが変わっても、その周にいる人だけで組み立てる。
 */
import table from '../data/fame.json';
import { fillNames, type CharId, type NpcId } from '../data/characters';
import { dataText } from '../i18n/data';
import { Rng } from './rng';

export type Fame = 'famous' | 'known' | 'none';
interface FameTable {
  rules: { maxReactions: number; knownGenericChance: number };
  people: Record<string, { fame: Fame; tag?: string }>;
  reactions: Record<string, { by: string; text: string }[]>;
  generic: Record<'famous' | 'known', string[]>;
}
export const FAME = table as unknown as FameTable;

export const fameOf = (id: CharId): Fame => (id === 'hero' ? 'none' : FAME.people[id]?.fame ?? 'none');

/** 名札の補足（有名・少し有名の人だけ）。無名なら null */
export function fameTag(id: CharId): { fame: Fame; tag: string } | null {
  const p = id === 'hero' ? null : FAME.people[id];
  if (!p || p.fame === 'none' || !p.tag) return null;
  return { fame: p.fame, tag: dataText('fame', `tag.${id}`, p.tag) };
}

export interface Reaction { by: NpcId; text: string }

/**
 * subject の自己紹介の後に出る反応（0〜maxReactions 件）。
 * 決まった反応のうち、その場にいる人のものを乱数の順で最大 maxReactions 件。
 * 決まった反応が 1 件も使えない時、有名人（famous）はその場の誰か 1 人が一般の反応を言う。少し有名（known）は knownGenericChance の確率で同じく。
 */
export function introReactions(subject: CharId, present: CharId[], seed: number): Reaction[] {
  if (subject === 'hero') return [];
  const rng = Rng.derive(seed, `fame:${subject}`);
  const here = new Set(present.filter((x) => x !== 'hero' && x !== subject));
  const list = (FAME.reactions[subject] ?? []).map((r, i) => ({ ...r, i })).filter((r) => here.has(r.by as CharId));
  const picked = rng.shuffle(list).slice(0, FAME.rules.maxReactions);
  if (picked.length) {
    return picked.sort((a, b) => a.i - b.i).map((r) => ({ by: r.by as NpcId, text: fillNames(dataText('fame', `react.${subject}.${r.i}`, r.text)) }));
  }
  const fame = fameOf(subject);
  if (fame === 'none' || !here.size) return [];
  if (fame === 'known' && !rng.chance(FAME.rules.knownGenericChance)) return [];
  const pool = FAME.generic[fame];
  const gi = rng.int(0, pool.length - 1);
  const by = rng.pick([...here]) as NpcId;
  return [{ by, text: fillNames(dataText('fame', `generic.${fame}.${gi}`, pool[gi])) }];
}
