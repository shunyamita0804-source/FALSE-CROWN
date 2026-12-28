/**
 * NPC が開く集会（2026-12-28 本人「この形で作ってよい」。docs/gathering.md）。画面には触れない（流れは app/gathering.ts、台詞は data/gathering.json）。
 * - 糾弾集会（g）：約束破り・救いの鍵で落とされた・金庫から抜いた、という本当にあった事と、その相手への不満がそろった時に開く。
 * - 包囲網集会（s）：上位に入り続けている人を、好き嫌いと関係なく警戒する。1 位を 1 回取っただけでは狙われない。
 * 発起人は決めておかず、その棟にいる全員から、性格と理由の強さで選ぶ。対象も同じ決め方で、主人公だけ狙われやすく（狙われにくく）しない。
 * 夜の始まりに 1 回だけ決める（1 夜に大きな出来事は 1 つ。takeBig）。かばう人が必ず 1 人は出る。
 * 結果は、いまある関係の値だけを動かす。競技の中の NPC の動きは作り分けない。数はすべて仮の決め（D-3285）。
 */
import DATA from '../data/gathering.json';
import { HIDDEN, fillNames, twinOf, type CharId, type NpcId } from '../data/characters';
import { t as tx } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import { callS, fixCalls } from '../npc/lineCtx';
import { noteAfter } from './afterline';
import { afterOf, aloneToday } from './aftermath';
import { sameAlliance } from './bonds';
import { clockMinutes } from './clock';
import { addFriend, addRespect, friendOf, respectOf } from './friendship';
import { heroWing, wingNpcs } from './lifeScenes';
import { isLover, npcPartnerOf } from './lover';
import { factsOf } from './matchFacts';
import { bigTaken, takeBig } from './nightEvents';
import { Rng } from './rng';
import { addInfo, adjustRel, learn, rel, shortName } from './state';
import { goukonTonight } from './tvshow';
import type { GameState } from './types';

export const GATHER = {
  days: { from: 3, to: 6 },
  /** 1 大会の上限 */
  max: 2,
  /** 夕食の後から、アロー・ナイトなどが始まる前まで */
  from: 20 * 60 + 35,
  to: 21 * 60 + 25,
  /** 裏で伝えに来る時間（消灯まで。会えないままなら、消灯の前に必ず来る） */
  tellFrom: 21 * 60 + 45,
  /** いまの棟に、発起人と対象のほかに最低これだけ要る（NPC が対象の時は 1 人） */
  others: { hero: 2, npc: 1 },
  /** 出来事を引きずる日数（その日と翌日） */
  recent: 1,
  /** 開くかどうか：理由の強さに掛ける数。まだ 1 回も開かれていない終わりの方の日は少し上げ、2 回目は下げる */
  chance: { base: 0.78, motive: 0.3, late: 0.2, second: 0.75, max: 0.97 },
  /** 裏で名前まで教えてくれる仲（友好度の「知り合い」の線） */
  tellFriend: 20,
} as const;

export type GatherKind = 'g' | 's';
export type GatherWhy = 'swap' | 'broke' | 'steal' | 'siege';
export type Stance = 'yes' | 'no' | 'mid' | 'face';
export type HeroReply = 'explain' | 'sorry' | 'defy' | 'point' | 'quiet' | 'leave';
export type HeroSide = 'yes' | 'no' | 'quiet' | 'tell';

export interface GatherPlan {
  day: number;
  kind: GatherKind;
  why: GatherWhy;
  /** 発起人 */
  c: NpcId;
  /** 対象 */
  t: CharId;
  /** 傷ついた人（いれば） */
  v?: CharId;
  /** 何があったか（地の文） */
  fact: string;
  /** 発起人と対象以外の、その棟の人の立場。face＝口では賛成、本心は違う */
  sides: Partial<Record<NpcId, Stance>>;
  /** 開かれた（主人公がいなくても、時間が過ぎれば開かれた事になる） */
  done?: boolean;
  /** 主人公がその場にいた */
  seen?: boolean;
  /** 主人公が途中で出ていった */
  left?: boolean;
  /** 裏で伝えに来る人。names＝名前まで教える */
  teller?: { npc: NpcId; names: boolean; told?: boolean };
}
export interface GatherState { held: number[]; plan?: GatherPlan }

type Key = 'call' | GatherWhy | 'end' | 'r_ok' | 'r_ng' | 'r_sorry' | 'r_defy' | 'r_point' | 'r_quiet' | 'r_leave' | 'c_yes' | 'c_no'
  | 'yes_g' | 'yes_s' | 'no_g' | 'no_s' | 'mid' | 't_g' | 't_thx' | 't_hurt' | 't_told' | 'tell' | 'real' | 'face' | 'me' | 'tend' | 'af_c' | 'af_d' | 'af_t';
const NPCS = (DATA as unknown as { npcs: Record<string, Record<Key, [string[], string]>> }).npcs;
export const hasGatherLines = (npc: CharId): boolean => !!NPCS[npc];

type Hid = Record<'honesty' | 'promise' | 'scheming' | 'rational' | 'risk' | 'warmth' | 'pride' | 'dominance' | 'followership', number>;
/** 性格（0〜1） */
const h = (id: CharId, k: keyof Hid): number => ((HIDDEN[id as NpcId] as unknown as Partial<Hid>)?.[k] ?? 5) / 10;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

export const gatherOf = (s: GameState): GatherState => (s.gathering ??= { held: [] });
/** 今日の分（決まっていなければ null） */
export const gatherToday = (s: GameState): GatherPlan | null => { const p = s.gathering?.plan; return p && p.day === s.day ? p : null; };

/** 台詞を、その人の呼び方で名前を入れて箱に分ける */
export function gatherLine(s: GameState, npc: NpcId, key: Key, v: { t?: CharId; a?: CharId[]; b?: CharId[] } = {}): [boxes: string[], expr: string] {
  const [boxes, expr] = NPCS[npc][key];
  const names = (ids: CharId[]): string => ids.map((x) => callS(npc, shortName(s, x))).join(tx('gth.and'));
  const vars: Record<string, string> = { t: v.t ? names([v.t]) : '', a: names(v.a ?? []), b: names(v.b ?? []) };
  return [boxes.map((x) => fillNames(fixCalls(npc, Object.entries(vars).reduce((y, [k, n]) => y.split(`{${k}}`).join(n), lineText(x))))), expr];
}

// ---------------- だれが、だれに、なぜ ----------------

/** 仲間なので、相手を名指しして集会を開く事はない */
const bound = (s: GameState, a: CharId, b: CharId): boolean =>
  sameAlliance(s, a, b) || twinOf(a) === b || (b === 'hero' ? isLover(s, a) || friendOf(s, a) >= 50 : npcPartnerOf(s, a as NpcId) === b);

/** 自分から開きやすい性格か（0〜1）。主導性・負けず嫌いは開き、温厚で慎重な人・人に合わせる人は、よほどの時だけ */
export function drive(id: NpcId, kind: GatherKind): number {
  const push = 0.35 * h(id, 'dominance') + 0.25 * h(id, 'pride') + (kind === 'g' ? 0.25 * (h(id, 'promise') + h(id, 'honesty')) / 2 + 0.15 * h(id, 'scheming') : 0.25 * h(id, 'scheming') + 0.15 * h(id, 'rational'));
  const hold = 0.2 * h(id, 'followership') + 0.15 * (h(id, 'warmth') + 1 - h(id, 'risk')) / 2;
  return clamp01((push - hold) * 1.6);
}

/** 相手への不満のしるしの数。NPC どうしの値は小さくしか動かない（200 大会の実測）ので、元の案（信頼 25 以下など）より手前に線を置く */
export function grudge(s: GameState, a: CharId, b: CharId): number {
  const r = rel(s, a, b);
  return [r.trust <= 40, r.like <= 0, r.wary >= 34, r.hostility >= 3].filter(Boolean).length;
}

interface Cause { why: GatherWhy; t: CharId; v?: CharId; fact: string; knows?: (n: NpcId) => boolean; w: number }

/** 糾弾のきっかけになる、本当にあった事（今日と昨日） */
export function causes(s: GameState): Cause[] {
  const out: Cause[] = [], since = s.day - GATHER.recent;
  const nm = (x: CharId): string => shortName(s, x);
  for (const x of afterOf(s).haps) {
    if (x.day < since) continue;
    if (x.kind === 'swapped') out.push({ why: 'swap', t: x.a, v: x.b, w: 0.12, fact: tx('gth.fact.swap', { a: nm(x.a), b: nm(x.b), c: x.c ? nm(x.c) : '' }) });
    else if (x.kind === 'broke') out.push({ why: 'broke', t: x.a, v: x.b, w: 0.25, fact: tx('gth.fact.broke', { a: nm(x.a), b: nm(x.b) }) });
  }
  // 約束破り・踏み倒し：知っている人だけが言える
  for (const i of Object.values(s.infos)) {
    if (i.kind !== 'betrayal' || !i.truth || i.day < since || !i.about[0]) continue;
    if (out.some((c) => c.why === 'broke' && c.t === i.about[0] && c.v === i.about[1])) continue;
    out.push({ why: 'broke', t: i.about[0], v: i.about[1], w: 0.25, fact: tx('gth.fact.broke', { a: nm(i.about[0]), b: i.about[1] ? nm(i.about[1]) : '' }), knows: (n) => !!s.actors[n].knows[i.id] });
  }
  // クラウン・バンク：試合の後の答え合わせで、抜いた回数が全員に出る（その日だけ）
  for (const id of ['hero', ...wingNpcs(s)] as CharId[]) {
    const f = factsOf(s, 'main', s.day, id).find((x) => x.k === 'stole');
    if (f) out.push({ why: 'steal', t: id, w: 0.05 + 0.03 * Math.min(4, f.n ?? 1), fact: tx('gth.fact.steal', { a: nm(id), n: f.n ?? 1 }) });
  }
  return out;
}

/** 毎日のクラウン・マッチの順位（今日まで） */
const boards = (s: GameState): CharId[][] => [...s.history.filter((x) => x.day < s.day).map((x) => x.mainRanking), ...(s.today.mainRanking ? [s.today.mainRanking] : [])].filter((x) => x?.length);
/** 強い優勝候補か。1 位が 2 回以上、または直近 3 戦で 2 回以上、上位 2 人に入った */
export function strongRun(s: GameState, id: CharId): { wins: number; top2: number; strong: boolean } {
  const b = boards(s);
  const wins = b.filter((r) => r[0] === id).length, top2 = b.slice(-3).filter((r) => r.indexOf(id) >= 0 && r.indexOf(id) < 2).length;
  return { wins, top2, strong: wins >= 2 || top2 >= 2 };
}

interface Cand { kind: GatherKind; why: GatherWhy; c: NpcId; t: CharId; v?: CharId; fact: string; motive: number }

/** いま集会を開きそうな人と理由を、強い順に。時刻・回数は見ない */
export function gatherCandidates(s: GameState): Cand[] {
  if (!s.actors.hero.alive || heroWing(s) !== 'living') return [];
  const lone = aloneToday(s), here = wingNpcs(s).filter((n) => n !== lone && hasGatherLines(n));
  const inWing = (x: CharId): boolean => x === 'hero' || here.includes(x as NpcId);
  const enough = (t: CharId): boolean => here.filter((n) => n !== t).length - 1 >= (t === 'hero' ? GATHER.others.hero : GATHER.others.npc);
  const out: Cand[] = [];
  for (const x of causes(s)) {
    if (!inWing(x.t) || !enough(x.t)) continue;
    for (const c of here) {
      if (c === x.t || bound(s, c, x.t) || (x.knows && !x.knows(c))) continue;
      const g = grudge(s, c, x.t), own = c === x.v;
      // 自分が当事者でなければ、不満が 2 つ以上か、傷ついた人と近い時だけ
      const bond = x.v && x.v !== c ? clamp01(rel(s, c, x.v).like / 30 + (sameAlliance(s, c, x.v) ? 0.6 : 0)) : 0;
      if (!own && g < 2 && bond < 0.3) continue;
      out.push({ kind: 'g', why: x.why, c, t: x.t, v: x.v, fact: x.fact, motive: 0.12 + 0.5 * drive(c, 'g') + (own ? 0.35 : 0.3 * bond) + 0.08 * g + x.w });
    }
  }
  for (const t of ['hero', ...here] as CharId[]) {
    const run = strongRun(s, t);
    if (!run.strong || !enough(t)) continue;
    // 何人も強いと見ている時だけ
    if (here.filter((n) => n !== t && rel(s, n, t).threat >= 25).length < 2) continue;
    for (const c of here) {
      if (c === t || bound(s, c, t)) continue;
      out.push({ kind: 's', why: 'siege', c, t, fact: run.wins >= 2 ? tx('gth.fact.wins', { a: shortName(s, t), n: run.wins }) : tx('gth.fact.top', { a: shortName(s, t), n: run.top2 }),
        motive: 0.55 * drive(c, 's') + 0.25 * clamp01((rel(s, c, t).threat - 25) / 40) + 0.08 * Math.min(3, run.wins) + 0.04 * run.top2 });
    }
  }
  return out.sort((a, b) => b.motive - a.motive || a.c.localeCompare(b.c) || a.t.localeCompare(b.t));
}

/** 集まった人の立場。いちばん対象に近い人は、必ずかばう */
export function sidesOf(s: GameState, c: NpcId, t: CharId, kind: GatherKind, others: NpcId[], rng: Rng): Partial<Record<NpcId, Stance>> {
  const lean = (n: NpcId): number => {
    if (bound(s, n, t)) return 9;
    const a = rel(s, n, t), b = rel(s, n, c);
    const hero = t === 'hero' ? friendOf(s, n) / 40 + respectOf(s, n) / 120 : 0;
    const view = kind === 'g' ? 0.8 * h(n, 'warmth') - 0.6 * h(n, 'promise') - a.hostility / 15 : 0.6 * h(n, 'warmth') + 0.4 * h(n, 'pride') - 0.4 * h(n, 'scheming') - (a.threat - 30) / 25;
    return (a.like - b.like) / 20 + (a.trust - b.trust) / 25 + view + hero - (sameAlliance(s, n, c) ? 1 : 0) - 0.5 * h(n, 'followership') + rng.next() * 0.8 - 0.4;
  };
  const row = others.map((n) => ({ n, x: lean(n) })).sort((p, q) => q.x - p.x || p.n.localeCompare(q.n));
  const out: Partial<Record<NpcId, Stance>> = {};
  row.forEach(({ n, x }, i) => { out[n] = i === 0 ? 'no' : i === row.length - 1 && x < 9 ? 'yes' : x > 0.6 ? 'no' : x > 0.2 ? 'mid' : 'yes'; });
  // 表では賛成して、本心は違う人（対象にいちばん近い賛成の人）。主人公と親しい人か、本心を隠せる人
  const near = row.find((r) => out[r.n] === 'yes');
  if (near && ((t === 'hero' && friendOf(s, near.n) >= GATHER.tellFriend) || rng.next() < 0.2 + 0.4 * h(near.n, 'scheming'))) out[near.n] = 'face';
  return out;
}

export const sideIds = (p: GatherPlan, ...k: Stance[]): NpcId[] => (Object.entries(p.sides) as [NpcId, Stance][]).filter(([, v]) => k.includes(v)).map(([n]) => n);
/** その場にいる NPC（対象の NPC は、糾弾の時だけ一緒にいる） */
export const gatherCast = (p: GatherPlan): NpcId[] => [p.c, ...(p.kind === 'g' && p.t !== 'hero' ? [p.t as NpcId] : []), ...(Object.keys(p.sides) as NpcId[])];

/** 理由を人数分の立場まで決めた形にする */
export function makePlan(s: GameState, x: Cand): GatherPlan {
  const lone = aloneToday(s), others = wingNpcs(s).filter((n) => n !== x.c && n !== x.t && n !== lone && hasGatherLines(n));
  return { day: s.day, kind: x.kind, why: x.why, c: x.c, t: x.t, ...(x.v ? { v: x.v } : {}), fact: x.fact, sides: sidesOf(s, x.c, x.t, x.kind, others, Rng.derive(s.seed, `gather:side:${s.day}`)) };
}

/** 夜の始まりに 1 回。今夜開くかを決めて覚える（大きな出来事の枠を取る） */
export function planGathering(s: GameState): GatherPlan | null {
  const g = gatherOf(s);
  if (g.plan?.day === s.day) return g.plan;
  if (s.day < GATHER.days.from || s.day > GATHER.days.to || g.held.length >= GATHER.max || bigTaken(s) || goukonTonight(s)) return null;
  const list = gatherCandidates(s);
  if (!list.length) return null;
  const rng = Rng.derive(s.seed, `gather:${s.day}`), C = GATHER.chance;
  // 上の方の候補から、理由の強さに応じて選ぶ（いつも同じ人が開くのを避ける）
  const near = list.filter((x) => x.motive >= list[0].motive - 0.12);
  const x = near[Math.floor(rng.next() * near.length)];
  const p = Math.min(C.max, (C.base + C.motive * x.motive + (!g.held.length && s.day >= 5 ? C.late : 0)) * (g.held.length ? C.second : 1));
  if (rng.next() >= p) return null;
  g.plan = makePlan(s, x);
  takeBig(s, 'gathering');
  return g.plan;
}

/** 集会が始まる時間か（決まっていて、まだ開かれていない） */
export function gatherDue(s: GameState): GatherPlan | null {
  const p = gatherToday(s);
  if (!p || p.done || s.phase !== 'night' || !gatherAlive(s, p)) return null;
  const m = clockMinutes(s);
  return m >= GATHER.from && m < GATHER.to ? p : null;
}
export const gatherAlive = (s: GameState, p: GatherPlan): boolean => [p.t, ...gatherCast(p)].every((x) => s.actors[x]?.alive && s.actors[x].house !== 'prison');

// ---------------- 主人公のふるまいと結果 ----------------

/** 発起人の側にも、主人公が知っている落ち度があるか（ある時だけ「逆に指摘する」が出る） */
export function counterProof(s: GameState, c: NpcId): string | null {
  const nm = (x: CharId): string => shortName(s, x);
  const x = [...afterOf(s).haps].reverse().find((k) => k.a === c && (k.kind === 'broke' || k.kind === 'swapped') && k.day >= s.day - 3);
  if (x) return x.kind === 'broke' ? tx('gth.proof.broke', { a: nm(c), b: nm(x.b) }) : tx('gth.proof.swap', { a: nm(c), b: nm(x.b) });
  const i = Object.values(s.infos).find((k) => k.kind === 'betrayal' && k.truth && k.about[0] === c && s.actors.hero.knows[k.id]);
  if (i) return i.about[1] ? tx('gth.proof.broke', { a: nm(c), b: nm(i.about[1]) }) : null;
  const f = factsOf(s, 'main', s.day, c).find((k) => k.k === 'stole');
  return f ? tx('gth.proof.steal', { a: nm(c), n: f.n ?? 1 }) : null;
}

/** 主人公が選べる返事。包囲網には謝る事が無く、指摘は根拠がある時だけ */
export function heroReplies(s: GameState, p: GatherPlan): HeroReply[] {
  return ['explain', ...(p.kind === 'g' ? ['sorry' as const] : []), ...(p.kind === 'g' && counterProof(s, p.c) ? ['point' as const] : []), 'defy', 'quiet', 'leave'];
}

/** 弁明が通るか。発起人とのこれまでの付き合いと、かばう人の数で決まる */
export function explainWorks(s: GameState, p: GatherPlan): boolean {
  const q = 0.25 + friendOf(s, p.c) / 160 + respectOf(s, p.c) / 160 + 0.1 * sideIds(p, 'no').length + 0.1 * h(p.c, 'rational') + (p.kind === 's' ? 0.05 : 0);
  return Rng.derive(s.seed, `gather:explain:${p.day}`).next() < Math.min(0.85, q);
}

const key = (p: GatherPlan, what: string): string => `gather:${p.day}:${what}`;
/** 開かれた：みんなの見方が動く。soft＝対象がうまく返して、賛成した人の警戒が半分になった */
function spread(s: GameState, p: GatherPlan, soft: boolean, seen: boolean): void {
  const k = soft ? 0.5 : 1, t = p.t;
  p.done = true;
  p.seen = seen;
  gatherOf(s).held.push(p.day);
  for (const n of [p.c, ...sideIds(p, 'yes')]) adjustRel(s, n, t, p.kind === 'g' ? { trust: Math.round(-6 * k), wary: Math.round(8 * k), hostility: Math.round(4 * k) } : { trust: Math.round(-3 * k), wary: Math.round(8 * k), threat: Math.round(8 * k) });
  for (const n of sideIds(p, 'mid')) adjustRel(s, n, t, { wary: 2 });
  for (const n of sideIds(p, 'no')) {
    adjustRel(s, n, t, { like: 3, trust: 3 });
    adjustRel(s, p.c, n, { like: -2, trust: -3 });
    adjustRel(s, n, p.c, { wary: 3 });
  }
  if (t !== 'hero' && (p.kind === 'g' || sideIds(p, 'face').length)) {
    // 対象の NPC：糾弾はその場で聞き、包囲網は口だけ賛成した人から後で聞く
    adjustRel(s, t, p.c, { like: -8, trust: -8, hostility: 6 });
    for (const n of sideIds(p, 'yes')) adjustRel(s, t, n, { like: -4, trust: -3 });
    for (const n of sideIds(p, 'no', 'face')) adjustRel(s, t, n, { like: 5, trust: 4 });
  }
  const list = (ids: CharId[]): string => ids.map((x) => shortName(s, x)).join('・');
  const text = tx(`gth.info.${p.kind}`, { d: p.day, c: shortName(s, p.c), t: shortName(s, t), yes: list([p.c, ...sideIds(p, 'yes', 'face')]), no: list(sideIds(p, 'no')) });
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: [p.c, t], source: 'public', value: 2, tags: ['night', 'gathering'] });
  for (const n of gatherCast(p)) learn(s, n, info.id, 'self', 1);
  if (seen && !p.left) learn(s, 'hero', info.id, 'self', 1);
}

/** 裏で伝えに来る人：口だけ賛成した親しい人 → その場にいた親しい人（名前まで教える）→ かばった人（名前は伏せる） */
export function pickTeller(s: GameState, p: GatherPlan): GatherPlan['teller'] {
  if (p.t !== 'hero') return undefined;
  const by = (ids: NpcId[]): NpcId | undefined => [...ids].sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b))[0];
  const face = by(sideIds(p, 'face')), close = by(sideIds(p, 'face', 'no', 'mid', 'yes'));
  if (face && friendOf(s, face) >= GATHER.tellFriend) return { npc: face, names: true };
  if (close && friendOf(s, close) >= GATHER.tellFriend) return { npc: close, names: true };
  const kind = by(sideIds(p, 'no'));
  return kind ? { npc: kind, names: false } : undefined;
}

/** 主人公が対象の集会が終わった */
export function resolveOnHero(s: GameState, p: GatherPlan, reply: HeroReply, worked: boolean): void {
  p.left = reply === 'leave';
  const all = gatherCast(p), yes = [p.c, ...sideIds(p, 'yes', 'face')];
  spread(s, p, reply === 'point' || reply === 'sorry' || (reply === 'explain' && worked), true);
  if (reply === 'explain' && worked) for (const n of all) addRespect(s, n, 4, key(p, 'explain'));
  if (reply === 'point') {
    for (const n of all) if (n !== p.c) { addRespect(s, n, 5, key(p, 'point')); adjustRel(s, n, p.c, { trust: -4, wary: 4 }); }
    adjustRel(s, p.c, 'hero', { like: -4, hostility: 3 });
  }
  if (reply === 'sorry') {
    for (const n of all) if (h(n, 'warmth') >= 0.6 || n === p.v) adjustRel(s, n, 'hero', { like: 3, trust: 3 });
    adjustRel(s, p.c, 'hero', { hostility: -4 });
  }
  if (reply === 'defy') for (const n of all) {
    if (h(n, 'pride') >= 0.7 || h(n, 'risk') >= 0.7) addRespect(s, n, 4, key(p, 'defy'));
    else adjustRel(s, n, 'hero', { like: -3, hostility: 2 });
  }
  if (reply === 'quiet') for (const n of all) if (h(n, 'rational') >= 0.7) addRespect(s, n, 2, key(p, 'quiet'));
  if (reply === 'leave') for (const n of yes) adjustRel(s, n, 'hero', { trust: -2, wary: 2 });
  for (const n of sideIds(p, 'no')) {
    addFriend(s, 'hero', n, 2, key(p, `def:${n}`));
    noteAfter(s, n, { id: 'gathering', tone: 'light', lines: afterText(n, 'af_d') });
  }
  noteAfter(s, p.c, { id: 'gathering', tone: 'awkward', lines: afterText(p.c, 'af_c') });
  p.teller = pickTeller(s, p);
}

/** 次に話しかけた時の一言。続けて出す箱を 1 つの台詞にまとめる（出す側で 1 文ずつに分かれる） */
const afterText = (n: NpcId, k: 'af_c' | 'af_d' | 'af_t'): [string, string][] => [[NPCS[n][k][0].join(''), NPCS[n][k][1]]];

/** 主人公が参加者だった集会が終わった。caught＝対象へ知らせたのを発起人に見られた */
export function resolveWithHero(s: GameState, p: GatherPlan, side: HeroSide): { caught: boolean } {
  const t = p.t as NpcId;
  spread(s, p, side === 'no', true);
  let caught = false;
  if (side === 'yes' || side === 'tell') addFriend(s, 'hero', p.c, 2, key(p, 'side'));
  if (side === 'yes' && p.kind === 'g') { adjustRel(s, t, 'hero', { like: -5, trust: -5, hostility: 3 }); addFriend(s, 'hero', t, -2, key(p, 'hurt')); }
  if (side === 'no') {
    adjustRel(s, p.c, 'hero', { like: -3, trust: -3, wary: 4 });
    for (const n of sideIds(p, 'no')) addRespect(s, n, 3, key(p, 'stand'));
    if (p.kind === 'g') thank();
    noteAfter(s, p.c, { id: 'gathering', tone: 'awkward', lines: afterText(p.c, 'af_c') });
  }
  if (side === 'tell') {
    thank();
    adjustRel(s, t, p.c, { wary: 6, trust: -4 });
    caught = Rng.derive(s.seed, `gather:caught:${p.day}`).next() < 0.15 + 0.3 * h(p.c, 'scheming');
    if (caught) {
      adjustRel(s, p.c, 'hero', { like: -5, trust: -8, wary: 8 });
      noteAfter(s, p.c, { id: 'gathering', tone: 'awkward', lines: afterText(p.c, 'af_c') });
    }
  }
  return { caught };
  function thank(): void {
    adjustRel(s, t, 'hero', { like: 6, trust: 6 });
    addFriend(s, 'hero', t, 2, key(p, 'thanks'));
    addRespect(s, t, 5, key(p, 'thanks'));
    if (side === 'no') noteAfter(s, t, { id: 'gathering', tone: 'light', lines: afterText(t, 'af_t') });
  }
}

/** 主人公がいないまま時間が過ぎた：主人公抜きで開かれた。対象が主人公なら、夜に伝えに来る */
export function resolveAway(s: GameState, p: GatherPlan): void {
  spread(s, p, false, false);
  p.teller = pickTeller(s, p);
}
/** 開けなくなった（出る人がいなくなった等）。回数に数えない */
export function dropGathering(s: GameState): void { if (s.gathering) delete s.gathering.plan; }

/** 伝えに来るのを待っている人 */
export function tellerDue(s: GameState): NpcId | null {
  const p = gatherToday(s), t = p?.teller;
  if (!p?.done || !t || t.told || s.phase !== 'night' || !s.actors[t.npc]?.alive || clockMinutes(s) < GATHER.tellFrom) return null;
  return t.npc;
}
export function resolveTell(s: GameState, p: GatherPlan): void {
  const t = p.teller!;
  t.told = true;
  addFriend(s, 'hero', t.npc, 2, key(p, 'told'));
  if (!t.names) return;
  const face = sideIds(p, 'face');
  const text = tx(face.length ? 'gth.info.toldFace' : 'gth.info.told', { d: p.day, x: shortName(s, t.npc), a: [p.c, ...sideIds(p, 'yes').filter((n) => n !== t.npc)].map((n) => shortName(s, n)).join('・'), b: face.map((n) => shortName(s, n)).join('・') });
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: [p.c, 'hero'], source: t.npc, value: 2, tags: ['night', 'gathering', 'told'] });
  learn(s, 'hero', info.id, t.npc, 1);
}
