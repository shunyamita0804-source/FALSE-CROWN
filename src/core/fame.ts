/**
 * 参加者の知名度と、自己紹介の時の周りの反応（本人の依頼 2026-11-30、data/fame.json）。
 * 表示だけ。関係の数値、NPC の判断、勝敗には使わない。顔ぶれが変わっても、その周にいる人だけで組み立てる。
 */
import table from '../data/fame.json';
import { fillNames, type CharId, type NpcId } from '../data/characters';
import { dataText } from '../i18n/data';
import { Rng } from './rng';

export type Fame = 'famous' | 'known' | 'none';
interface ReactEntry { by: string; text: string; e?: string; reply?: string; re?: string }
interface FameTable {
  rules: { maxByFame: Record<Fame, number>; knownSecondChance: number; noneChance: number; maxPerReactor: number; knownGenericChance: number };
  people: Record<string, { fame: Fame; tag?: string }>;
  reactions: Record<string, ReactEntry[]>;
  generic: Record<'famous' | 'known', Record<string, string>>;
}
export const FAME = table as unknown as FameTable;

export const fameOf = (id: CharId): Fame => (id === 'hero' ? 'none' : FAME.people[id]?.fame ?? 'none');

/** 名札の補足（有名・少し有名の人だけ）。無名なら null */
export function fameTag(id: CharId): { fame: Fame; tag: string } | null {
  const p = id === 'hero' ? null : FAME.people[id];
  if (!p || p.fame === 'none' || !p.tag) return null;
  return { fame: p.fame, tag: dataText('fame', `tag.${id}`, p.tag) };
}

export interface Reaction {
  by: NpcId;
  text: string;
  /** 言う人の表情（無ければ通常） */
  expr?: string;
  /** 言われた本人の返し（主人公への反応には無い） */
  reply?: { text: string; expr?: string };
}

const fill = (s: string, heroName: string) => fillNames(s).replace(/\{player\}/g, heroName);

/**
 * subject の自己紹介の後に出る反応。
 * 決まった反応のうち、その場にいる人のものから、知名度に応じた件数（maxByFame）を選ぶ。
 * used を渡すと、言った回数が maxPerReactor に届いた人は外し、回数の少ない人から選ぶ（同じ人ばかり反応しないように）。選んだ人の回数は used に足す。
 * 決まった反応が 1 件も使えない時、有名人（famous）はその場の誰か 1 人が一般の反応を言う。少し有名（known）は knownGenericChance の確率で同じく。
 */
export function introReactions(subject: CharId, present: CharId[], seed: number, opts: { used?: Map<string, number>; heroName?: string } = {}): Reaction[] {
  const R = FAME.rules;
  const used = opts.used;
  const heroName = opts.heroName ?? '';
  const count = (id: string) => used?.get(id) ?? 0;
  const ok = (id: string) => !used || count(id) < R.maxPerReactor;
  const rng = Rng.derive(seed, `fame:${subject}`);
  const here = new Set(present.filter((x) => x !== 'hero' && x !== subject));
  const fame = fameOf(subject);
  let n = R.maxByFame[fame];
  if (fame === 'known' && n > 1 && !rng.chance(R.knownSecondChance)) n = 1;
  // 無名の人への第一印象は毎回ではない（主人公には必ず）
  if (fame === 'none' && subject !== 'hero' && !rng.chance(R.noneChance)) n = 0;
  const list = (FAME.reactions[subject] ?? []).map((r, i) => ({ ...r, i })).filter((r) => here.has(r.by as CharId) && ok(r.by));
  // 乱数で混ぜてから、言った回数の少ない人を先に（同じ回数なら乱数の順）
  const picked = rng.shuffle(list).map((r, k) => ({ r, k })).sort((a, b) => count(a.r.by) - count(b.r.by) || a.k - b.k).map((x) => x.r).slice(0, n);
  const bump = (id: string) => used?.set(id, count(id) + 1);
  if (picked.length) {
    return picked.sort((a, b) => a.i - b.i).map((r) => {
      bump(r.by);
      const out: Reaction = { by: r.by as NpcId, text: fill(dataText('fame', `react.${subject}.${r.i}`, r.text), heroName), expr: r.e };
      if (r.reply && subject !== 'hero') out.reply = { text: fill(dataText('fame', `reply.${subject}.${r.i}`, r.reply), heroName), expr: r.re };
      return out;
    });
  }
  if (fame === 'none' || !here.size) return [];
  if (fame === 'known' && !rng.chance(R.knownGenericChance)) return [];
  const pool = FAME.generic[fame];
  const cands = [...here].filter((id) => pool[id] && ok(id));
  if (!cands.length) return [];
  const least = Math.min(...cands.map(count));
  const by = rng.pick(cands.filter((id) => count(id) === least)) as NpcId;
  bump(by);
  const who = `{short:${subject}}`;
  return [{ by, text: fill(dataText('fame', `generic.${fame}.${by}`, pool[by]).replace(/\{who\}/g, who), heroName) }];
}

/** 自己紹介の順に、全員分の反応を決める（同じ人が言いすぎないよう、回数を数えながら） */
export function introReactionPlan(order: CharId[], present: CharId[], seed: number, heroName = ''): Map<CharId, Reaction[]> {
  const used = new Map<string, number>();
  const plan = new Map<CharId, Reaction[]>();
  for (const id of order) plan.set(id, introReactions(id, present, seed, { used, heroName }));
  return plan;
}
