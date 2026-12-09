/**
 * 参加者の知名度と、自己紹介の時の周りの反応（本人の依頼 2026-11-30、data/fame.json）。
 * 表示だけ。関係の数値、NPC の判断、勝敗には使わない。顔ぶれが変わっても、その周にいる人だけで組み立てる。
 */
import table from '../data/fame.json';
import { fillNames, type CharId, type NpcId } from '../data/characters';
import { dataText } from '../i18n/data';
import { Rng } from './rng';

export type Fame = 'famous' | 'known' | 'none';
/** anon：相手を無名と見る一言（有名度のある主人公には出さない） */
/** off：使わない（理由を書く。録音済みの台詞は文を残すので、消さずにこれで止める） */
/** hero：主人公への反応のうち、主人公がこの性別の時だけ言う（色恋寄りの一言。ランス・セリーヌ、2026-12-09） */
interface ReactEntry { by: string; text: string; e?: string; reply?: string; re?: string; anon?: boolean; off?: string; hero?: 'm' | 'f' }
/** 自己紹介の直後に必ず入る決まった掛け合いの 1 段（data/fame.json の scenes） */
interface SceneStep {
  id: string;
  /** 言う人の候補（並べた順）。'$subject' は自己紹介した本人、'$<段の id>' はその段を言った人 */
  by: string[] | string;
  /** first＝候補の先頭からいる人、random＝いる人から乱数 */
  mode?: 'first' | 'random';
  /** この段が成り立つのに要る段（どれかが欠けたら、この段も出さない） */
  need?: string[];
  /** 誰の方を向いて言うか（段の id）。無ければ自己紹介した本人 */
  to?: string;
  lines: Record<string, { text: string; e?: string; v?: string }>;
}
interface FameTable {
  rules: {
    maxByFame: Record<Fame, number>; knownSecondChance: number; noneChance: number; maxPerReactor: number; knownGenericChance: number;
    /** 人ごとの反応の上限（maxPerReactor より優先） */
    reactorCap?: Record<string, number>;
    /** 一般の反応（generic）を言わせない人 */
    genericSkip?: Partial<Record<'famous' | 'known', string[]>>;
  };
  people: Record<string, { fame: Fame; tag?: string }>;
  reactions: Record<string, ReactEntry[]>;
  generic: Record<'famous' | 'known', Record<string, string>>;
  scenes?: Record<string, { after?: number; steps: SceneStep[] }>;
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
  reply?: { text: string; expr?: string; src?: string };
  /** 元の文（日本語、差し込み前）。台詞ごとの声を引く */
  src?: string;
  /** 声（voice.json の extra のキー）。決まった掛け合いで録ってある台詞だけ */
  voice?: string;
  /** 誰の方を向いて言うか（無ければ自己紹介した本人） */
  to?: CharId;
  /** 決まった掛け合い（scenes）の段。件数の上限（maxByFame・maxPerReactor）は数えない */
  scene?: true;
}

/**
 * 決まった掛け合い（scenes）。その場にいる人だけで組み立てる。
 * 言う人は first の段から先に決め（問いかけ役・答え役を、乱数の段に取られないように）、そのあと random の段。1 人が言うのは 1 段だけ（本人の段は除く）。
 * need の段が欠けた段は出さない（欠けると、それを need にしている段も順に出なくなる）。
 */
function sceneReactions(subject: CharId, here: Set<CharId>, rng: Rng, heroName: string): Reaction[] {
  const sc = FAME.scenes?.[subject];
  if (!sc) return [];
  const who = new Map<string, string>();
  const taken = new Set<string>();
  const resolve = (st: SceneStep) => {
    if (typeof st.by === 'string') return;
    const cands = st.by.filter((id) => here.has(id as CharId) && !taken.has(id) && st.lines[id]);
    if (!cands.length) return;
    const id = st.mode === 'random' ? rng.pick(cands) : cands[0];
    who.set(st.id, id);
    taken.add(id);
  };
  for (const st of sc.steps) if (st.mode !== 'random') resolve(st);
  for (const st of sc.steps) if (st.mode === 'random') resolve(st);
  for (const st of sc.steps) {
    if (typeof st.by !== 'string') continue;
    const id = st.by === '$subject' ? subject : who.get(st.by.slice(1));
    if (id) who.set(st.id, id);
  }
  // need の欠けた段を、変わらなくなるまで落とす
  let changed = true;
  while (changed) {
    changed = false;
    for (const st of sc.steps) if (who.has(st.id) && (st.need ?? []).some((n) => !who.has(n))) { who.delete(st.id); changed = true; }
  }
  const out: Reaction[] = [];
  for (const st of sc.steps) {
    const id = who.get(st.id);
    if (!id) continue;
    const key = id === subject && st.lines.$subject ? '$subject' : id;
    const l = st.lines[key];
    if (!l) continue;
    const text = fill(dataText('fame', `scene.${subject}.${st.id}.${key}`, l.text), heroName).replace(/\{\$([a-z0-9_]+)\}/g, (all, sid: string) => {
      const p = who.get(sid);
      return p ? fillNames(`{short:${p}}`) : all;
    });
    const to = st.to ? (who.get(st.to) as CharId | undefined) : undefined;
    out.push({ by: id as NpcId, text, expr: l.e, voice: l.v, to, scene: true, src: l.text });
  }
  return out;
}

/** その人が自己紹介の反応を言える回数（rules.reactorCap があればそれ、無ければ maxPerReactor） */
const reactorCap = (id: string) => FAME.rules.reactorCap?.[id] ?? FAME.rules.maxPerReactor;
const genericSkipped = (fame: 'famous' | 'known', id: string) => !!FAME.rules.genericSkip?.[fame]?.includes(id);

const fill = (s: string, heroName: string) => fillNames(s).replace(/\{player\}/g, heroName);

/**
 * subject の自己紹介の後に出る反応。
 * 決まった反応のうち、その場にいる人のものから、知名度に応じた件数（maxByFame）を選ぶ。
 * used を渡すと、言った回数が maxPerReactor に届いた人は外し、回数の少ない人から選ぶ（同じ人ばかり反応しないように）。選んだ人の回数は used に足す。
 * 決まった反応が 1 件も使えない時、有名人（famous）はその場の誰か 1 人が一般の反応を言う。少し有名（known）は knownGenericChance の確率で同じく。
 */
export function introReactions(subject: CharId, present: CharId[], seed: number, opts: { used?: Map<string, number>; heroName?: string; heroFame?: Fame; heroGender?: 'm' | 'f' } = {}): Reaction[] {
  const R = FAME.rules;
  const used = opts.used;
  const heroName = opts.heroName ?? '';
  const count = (id: string) => used?.get(id) ?? 0;
  const ok = (id: string) => !used || count(id) < reactorCap(id);
  const rng = Rng.derive(seed, `fame:${subject}`);
  const here = new Set(present.filter((x) => x !== 'hero' && x !== subject));
  // 主人公の反応は、2周目の職業（少し有名）でも変えない（本人の決め）。無名と見る一言だけ外す
  const heroKnown = subject === 'hero' && (opts.heroFame ?? 'none') !== 'none';
  const fame = subject === 'hero' ? (opts.heroFame === 'famous' ? 'famous' : 'none') : fameOf(subject);
  // 有名な職業の主人公（課金の特別な職業、2026-12-04 本人）：初対面の反応の代わりに、有名人への反応を 2 人まで
  if (subject === 'hero' && fame === 'famous') return famousHero(here, rng, used, ok, count, heroName);
  let n = R.maxByFame[fame];
  if (fame === 'known' && n > 1 && !rng.chance(R.knownSecondChance)) n = 1;
  // 無名の人への第一印象は毎回ではない（主人公には必ず）
  if (fame === 'none' && subject !== 'hero' && !rng.chance(R.noneChance)) n = 0;
  // 決まった掛け合いのある人は、それを先に出し、通常の反応は after 件まで（掛け合いで言った人は外す）
  const scene = sceneReactions(subject, here, rng, heroName);
  const sceneBy = new Set(scene.map((r) => r.by as string));
  for (const r of scene) if (r.by !== subject) used?.set(r.by, count(r.by) + 1);
  const after = FAME.scenes?.[subject]?.after;
  if (after != null) n = Math.min(n, after);
  if (FAME.scenes?.[subject] && n === 0) return scene;
  const list = (FAME.reactions[subject] ?? []).map((r, i) => ({ ...r, i })).filter((r) => !r.off && here.has(r.by as CharId) && ok(r.by) && !sceneBy.has(r.by) && !(heroKnown && r.anon) && !(r.hero && opts.heroGender && r.hero !== opts.heroGender) && !(r.hero && !opts.heroGender));
  // 乱数で混ぜてから、言った回数の少ない人を先に（同じ回数なら乱数の順）
  const picked = rng.shuffle(list).map((r, k) => ({ r, k })).sort((a, b) => count(a.r.by) - count(b.r.by) || a.k - b.k).map((x) => x.r).slice(0, n);
  const bump = (id: string) => used?.set(id, count(id) + 1);
  if (picked.length) {
    return [...scene, ...picked.sort((a, b) => a.i - b.i).map((r) => {
      bump(r.by);
      const out: Reaction = { by: r.by as NpcId, text: fill(dataText('fame', `react.${subject}.${r.i}`, r.text), heroName), expr: r.e, src: r.text };
      if (r.reply && subject !== 'hero') out.reply = { text: fill(dataText('fame', `reply.${subject}.${r.i}`, r.reply), heroName), expr: r.re, src: r.reply };
      return out;
    })];
  }
  if (scene.length) return scene;
  if (fame === 'none' || !here.size) return [];
  if (fame === 'known' && !rng.chance(R.knownGenericChance)) return [];
  const pool = FAME.generic[fame];
  const cands = [...here].filter((id) => pool[id] && ok(id) && !genericSkipped(fame, id));
  if (!cands.length) return [];
  const least = Math.min(...cands.map(count));
  const by = rng.pick(cands.filter((id) => count(id) === least)) as NpcId;
  bump(by);
  const who = `{short:${subject}}`;
  return [{ by, text: fill(dataText('fame', `generic.${fame}.${by}`, pool[by]).replace(/\{who\}/g, who), heroName), src: pool[by] }];
}

function famousHero(here: Set<CharId>, rng: Rng, used: Map<string, number> | undefined, ok: (id: string) => boolean, count: (id: string) => number, heroName: string): Reaction[] {
  const pool = FAME.generic.famous;
  const cands = rng.shuffle([...here].filter((id) => pool[id] && ok(id) && !genericSkipped('famous', id))).sort((a, b) => count(a) - count(b)).slice(0, FAME.rules.maxByFame.famous);
  return cands.map((by) => {
    used?.set(by, count(by) + 1);
    return { by: by as NpcId, text: fill(dataText('fame', `generic.famous.${by}`, pool[by]).replace(/\{who\}/g, heroName), heroName), src: pool[by] };
  });
}

/** 自己紹介の順に、全員分の反応を決める（同じ人が言いすぎないよう、回数を数えながら） */
export function introReactionPlan(order: CharId[], present: CharId[], seed: number, heroName = '', heroFame: Fame = 'none', heroGender?: 'm' | 'f'): Map<CharId, Reaction[]> {
  const used = new Map<string, number>();
  const plan = new Map<CharId, Reaction[]>();
  for (const id of order) plan.set(id, introReactions(id, present, seed, { used, heroName, heroFame, heroGender }));
  return plan;
}
