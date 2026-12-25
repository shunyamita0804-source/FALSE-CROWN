/**
 * 脱落者インタビュー（2026-12-11 本人「NPC が脱落する時は、脱落後にスタッフからインタビューを受けているイベントにしよう。
 * アップ絵も出す。メインマッチや奈落マッチを振り返る（順位とか、あの時〇〇だったとか）。友好度の高い人を応援するような、
 * 個性あふれたコメントにする。自由度が高いのでフルボイスは不要」）。
 *
 * ここは中身を決めるだけ（画面は app/elimInterview.ts）。台詞は data/elim_interview.json（人ごと、無い人は _default）。
 * 振り返りに使う事実は、その日の記録（state.today）と、それまでの日の記録（state.history）から取る：
 * - クラウン・マッチの順位、最下位か、救いの鍵で入れ替わって奈落棟に来たか（rescue.swapped）
 * - 奈落マッチの 1 位、すぐ上の人との点差（僅差・同点の決定戦・大差）
 * 応援する相手は、恋人（主人公なら恋人の状態、NPC どうしは付き合い）→ 主人公（友好度）→ いちばん仲のいい NPC（好意）の順に 2 人まで。
 * 嫌っている人がいれば一言だけ毒を吐く。誰もいなければ全体への一言。主人公補正はしない（友好度が低ければ主人公には触れない）。
 */
import { heroAlt } from '../npc/heroAlt';
import DATA from '../data/elim_interview.json';
import { partnersOf } from './dating';
import { callName as goukonCall } from './goukonTalk';
import { friendOf } from './friendship';
import { isLover } from './lover';
import { hashString } from './rng';
import { aliveIds, rel } from './state';
import type { CharId } from '../data/characters';
import type { GameState } from './types';

export const INTERVIEW = {
  /** 主人公を応援する友好度（0〜100）の下限（顔見知りの段から） */
  heroFriend: 20,
  /** NPC を応援する好意（-100〜100）の下限。DAY1・DAY2 の好意は 0〜35 ほどなので低め（自動対戦 24 人で確かめた） */
  npcLike: 10,
  /** 一言だけ毒を吐く好意の上限（これ以下）・敵意の下限（これ以上）。序盤はまず出ない（本当に嫌っている時だけ） */
  jabLike: -10,
  jabHostility: 20,
  /** 僅差とみなす点差：すぐ上の人の点の割合（と、最低の点差） */
  closeRate: 0.12,
  closeMin: 3,
  /** 主人公の退場を見送る人の友好度の下限・人数 */
  sendFriend: 20,
  sendMax: 2,
} as const;

export type LineKey =
  | 'open' | 'mainLow' | 'mainLast' | 'swapped' | 'prisonClose' | 'prisonTie' | 'prisonEven' | 'prisonFar'
  | 'cheerHero' | 'cheerFriend' | 'cheerLover' | 'jab' | 'cheerNone' | 'close' | 'sendHero';

type Entry = string | { t: string; e?: string };
interface Person extends Partial<Record<LineKey, Entry[]>> {}
interface Data {
  expr: Record<LineKey, string>;
  staff: Record<string, string>;
  hero: Record<string, string>;
  people: Record<string, Person>;
}
const D = DATA as unknown as Data;

export interface InterviewLine {
  /** 'staff'（番組スタッフ）・'narrator'・その人の ID */
  speaker: string;
  /** 差し込み済みの文。名前は {short:<ID>} のまま（app 側の fillLine で埋める） */
  text: string;
  expr?: string;
}

export interface InterviewFacts {
  who: CharId;
  main?: { id: string; rank: number; n: number; last: boolean };
  swapped?: { holder: CharId; target: CharId };
  prison?: { id: string; winner: CharId; above?: CharId; diff: number; tie: boolean; /** 点は同じで、決定戦なしに順位が決まった */ even: boolean; close: boolean };
  cheers: { to: CharId; kind: 'cheerLover' | 'cheerHero' | 'cheerFriend' }[];
  jab?: CharId;
}

const nm = (s: GameState, id: CharId) => (id === 'hero' ? s.hero.name : `{short:${id}}`);

/** 話す人から見た呼び方（ランスの「〇〇ちゃん」、マレーネの「〇〇くん」など。core/goukonTalk.ts の callName と同じ決まり） */
const callName = (s: GameState, speaker: CharId, target: CharId): string => goukonCall(s, speaker, target);

/** 競技の名前（奈落版の印は台詞では外す） */
export const plainMatchName = (name: string): string => name.replace(/（奈落版）$/, '');

/** 振り返りと応援に使う事実 */
export function interviewFacts(s: GameState, who: CharId): InterviewFacts {
  const f: InterviewFacts = { who, cheers: [] };
  const mr = s.today.mainRanking ?? [];
  const mi = mr.indexOf(who);
  if (mi >= 0) f.main = { id: '', rank: mi + 1, n: mr.length, last: mi === mr.length - 1 };
  // 今の救いの鍵の記録（rescueDay）を見る。rescue は古いセーブの記録
  const old = s.today.rescue;
  const r = s.today.rescueDay?.uses.find((u) => u.swapped === who) ?? (old?.status === 'used' && old.swapped === who ? old : undefined);
  if (r?.target && r.holder !== who) f.swapped = { holder: r.holder, target: r.target };
  const pr = s.today.prisonRanking ?? [];
  const pi = pr.indexOf(who);
  if (pi > 0) {
    const sc = s.today.prisonScores ?? {};
    const above = pr[pi - 1];
    const mine = sc[who] ?? 0;
    const theirs = sc[above] ?? mine;
    const diff = Math.max(0, Math.round(theirs - mine));
    // 同点でも、細かい成績やパズルの順位で決まった日は「決定戦」とも「完敗」とも言わない（2026-12-25 通し）
    const tie = diff === 0 && !!s.today.broke?.some((g) => g.includes(who) && g.includes(above));
    const even = !tie && diff === 0 && sc[who] !== undefined && sc[above] !== undefined;
    f.prison = { id: '', winner: pr[0], above, diff, tie, even, close: diff > 0 && diff <= Math.max(INTERVIEW.closeMin, Math.abs(theirs) * INTERVIEW.closeRate) };
  }
  // 応援：恋人 → 主人公 → いちばん仲のいい NPC（2 人まで）
  const others = aliveIds(s).filter((x) => x !== who);
  const lover = isLover(s, who) ? 'hero' : partnersOf(s, who).find((x) => others.includes(x));
  if (lover) f.cheers.push({ to: lover, kind: 'cheerLover' });
  if (lover !== 'hero' && others.includes('hero') && friendOf(s, who) >= INTERVIEW.heroFriend) f.cheers.push({ to: 'hero', kind: 'cheerHero' });
  const npcs = others.filter((x) => x !== 'hero' && x !== lover);
  const liked = npcs.map((x) => ({ x, v: rel(s, who, x).like })).sort((a, b) => b.v - a.v || (a.x < b.x ? -1 : 1));
  if (f.cheers.length < 2 && liked[0] && liked[0].v >= INTERVIEW.npcLike) f.cheers.push({ to: liked[0].x, kind: 'cheerFriend' });
  // 毒：いちばん嫌いな NPC（応援する人は除く。奈落マッチの感想で褒めたばかりの相手も除く。2026-12-25 通し）
  const praised = new Set<CharId>([f.prison?.winner, f.prison?.above].filter((x): x is CharId => !!x));
  const foe = npcs
    .filter((x) => !f.cheers.some((c) => c.to === x) && !praised.has(x))
    .map((x) => { const q = rel(s, who, x); return { x, v: q.like - q.hostility }; })
    .sort((a, b) => a.v - b.v || (a.x < b.x ? -1 : 1))[0];
  if (foe) {
    const q = rel(s, who, foe.x);
    if (q.like <= INTERVIEW.jabLike || q.hostility >= INTERVIEW.jabHostility) f.jab = foe.x;
  }
  return f;
}

/** 人ごとの台詞（無い鍵は _default）。同じ大会・同じ人・同じ鍵なら同じ文 */
function pick(s: GameState, who: CharId, key: LineKey, salt = ''): { text: string; expr: string } {
  const own = D.people[who]?.[key];
  const list = own?.length ? own : D.people._default[key] ?? [];
  const e = list[hashString(`${s.seed}:elimIv:${who}:${key}:${salt}`) % Math.max(1, list.length)];
  if (!e) return { text: '', expr: D.expr[key] };
  return typeof e === 'string' ? { text: e, expr: D.expr[key] } : { text: e.t, expr: e.e ?? D.expr[key] };
}

const fill = (text: string, v: Record<string, string | number | undefined>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (v[k] === undefined ? m : String(v[k])));

/**
 * NPC の脱落者インタビューの台詞の並び。mainName・prisonName は競技の表示名（app が engine から渡す）。
 */
export function npcInterview(s: GameState, who: CharId, names: { main?: string; prison?: string }): InterviewLine[] {
  const f = interviewFacts(s, who);
  const me = nm(s, who);
  const call = (id?: CharId) => (id ? callName(s, who, id) : undefined);
  const staffName = (id?: CharId) => (id ? `${nm(s, id)}さん` : undefined);
  const main = names.main ? plainMatchName(names.main) : undefined;
  const pmatch = names.prison ? plainMatchName(names.prison) : undefined;
  const out: InterviewLine[] = [];
  const say = (key: LineKey, v: Record<string, string | number | undefined> = {}, salt = '') => {
    const p = pick(s, who, key, salt);
    if (p.text) out.push({ speaker: who, text: fill(heroAlt(p.text), v), expr: p.expr });
  };
  const staff = (key: string, v: Record<string, string | number | undefined> = {}) => out.push({ speaker: 'staff', text: fill(D.staff[key], { name: me, ...v }) });

  out.push({ speaker: 'narrator', text: fill(D.staff.intro, { name: me }) });
  staff('open');
  say('open');
  // クラウン・マッチ（救いの鍵で入れ替わった時は、そちらを話す）
  if (f.swapped) {
    staff('swapped', { holder: staffName(f.swapped.holder), target: staffName(f.swapped.target) });
    say('swapped', { holder: call(f.swapped.holder), target: call(f.swapped.target) });
  } else if (f.main && main) {
    staff(f.main.last ? 'mainLast' : 'main', { match: main, rank: f.main.rank, n: f.main.n });
    say(f.main.last ? 'mainLast' : 'mainLow', { match: main, rank: f.main.rank, n: f.main.n });
  }
  // 奈落マッチ
  if (f.prison && pmatch) {
    const v = { pmatch, winner: call(f.prison.winner), above: call(f.prison.above), diff: f.prison.diff };
    const sv = { pmatch, winner: staffName(f.prison.winner), above: staffName(f.prison.above), diff: f.prison.diff };
    if (f.prison.tie) { staff('prisonTie', sv); say('prisonTie', v); }
    else if (f.prison.even) { staff('prisonEven', sv); say('prisonEven', v); }
    else if (f.prison.close) { staff('prisonClose', sv); say('prisonClose', v); }
    else { staff('prisonFar', sv); say('prisonFar', v); }
  }
  // 残る人へ
  staff('cheer');
  if (!f.cheers.length) say('cheerNone');
  for (const c of f.cheers) say(c.kind, { w: call(c.to) }, c.to);
  if (f.jab) say('jab', { w: call(f.jab) }, f.jab);
  say('close');
  out.push({ speaker: 'narrator', text: fill((D.staff as unknown as { outroBy: Record<string, string> }).outroBy[who] ?? D.staff.outro, { name: me }) });
  return out;
}

export type HeroLastWord = 'regret' | 'fun' | 'cheer';
export const HERO_WORDS: HeroLastWord[] = ['regret', 'fun', 'cheer'];

/** 主人公の退場：この大会の振り返り（日ごと）。主人公の脱落の時に使う */
export function heroRecap(s: GameState, names: (id: string) => string): InterviewLine[] {
  const out: InterviewLine[] = [{ speaker: 'narrator', text: D.hero.intro }, { speaker: 'staff', text: fill(D.hero.open, { name: s.hero.name }) }];
  const days = [...s.history.filter((h) => h.day < s.day), { day: s.day, main: '', mainRanking: s.today.mainRanking ?? [], prisonGame: null as string | null, prisonRanking: s.today.prisonRanking ?? [] }];
  for (const h of days) {
    const mr = h.mainRanking.indexOf('hero');
    const pr = h.prisonRanking.indexOf('hero');
    const main = h.day === s.day ? names('main') : plainMatchName(names(h.main));
    const prison = h.day === s.day ? names('prison') : h.prisonGame ? plainMatchName(names(h.prisonGame)) : '';
    if (mr < 0) continue;
    const base = fill(D.hero.dayMain, { day: h.day, match: main, rank: mr + 1, n: h.mainRanking.length });
    const tail = pr >= 0 ? fill(pr === h.prisonRanking.length - 1 ? D.hero.dayPrisonOut : D.hero.dayPrison, { pmatch: prison, rank: pr + 1, n: h.prisonRanking.length }) : '';
    out.push({ speaker: 'narrator', text: base + tail });
  }
  out.push({ speaker: 'staff', text: D.hero.ask });
  return out;
}

/** 主人公の最後のひと言（選んだ答え）とスタッフの返し */
export function heroLastWord(w: HeroLastWord): InterviewLine[] {
  return [
    { speaker: 'hero', text: D.hero[`say_${w}`], expr: w === 'regret' ? 'sad' : 'smile' },
    { speaker: 'staff', text: D.hero[`re_${w}`] },
  ];
}
export const heroWordLabel = (w: HeroLastWord): string => D.hero[`opt_${w}`];

/** 主人公を見送る人（友好度の高い順に 2 人まで。いなければ誰も来ない＝補正なし） */
export function heroSendOff(s: GameState): InterviewLine[] {
  const lover = aliveIds(s).find((x) => x !== 'hero' && isLover(s, x));
  const fans = aliveIds(s)
    .filter((x) => x !== 'hero' && friendOf(s, x) >= INTERVIEW.sendFriend)
    .sort((a, b) => (b === lover ? 1 : 0) - (a === lover ? 1 : 0) || friendOf(s, b) - friendOf(s, a) || (a < b ? -1 : 1))
    .slice(0, INTERVIEW.sendMax);
  if (!fans.length) return [{ speaker: 'narrator', text: D.hero.noSend }];
  const out: InterviewLine[] = [{ speaker: 'narrator', text: D.hero.send }];
  for (const x of fans) {
    const p = pick(s, x, x === lover ? 'cheerLover' : 'sendHero');
    out.push({ speaker: x, text: fill(heroAlt(p.text), { w: callName(s, x, 'hero') }), expr: p.expr });
  }
  out.push({ speaker: 'narrator', text: D.hero.outro });
  return out;
}
