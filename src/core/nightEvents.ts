/**
 * 夜の大きめのイベント 3 つ（2026-12-04 本人「この形で作る」。叩きは共有フォルダ special_events_1203/）。
 * - ナイト・ブラフ：嘘つきのゲーム。賭けは明日の皿洗い（メダルは賭けない）。見抜いた人の「嘘の癖」が手帳に残る
 * - 直談判（奈落棟だけ）：食事の改善をオブザーバーに要求する。署名するか、交換条件を誰が引き受けるか
 * - 深夜ラジオ：その日に脱落者が出た夜、一人ずつ「今日の一言」。主人公の一言が、その場の人の好意と噂に残る
 * 共通の決まり（本人「何人か対応できる形に」）：言い出し役は hosts の順で主人公の棟にいる人、誰もいなければ棟で一番合う性格の人。
 * 1 夜に大きな出来事は 1 つ（誕生日会・アロー・ナイトを含む。takeBig）。それぞれ大会で 1 回、断ったら別の夜にまた誘われる。
 * 競技の勝ち負けや NPC の作戦には効かない。台詞は data/night_events.json（声なし）、流れは app/nightEvents.ts。
 */
import { noteOutcome } from './afterEvents';
import { aloneToday } from './aftermath';
import data from '../data/night_events.json';
import { HIDDEN, NPC_IDS, twinOf, type CharId, type NpcId } from '../data/characters';
import { SPEECH_STYLE, YOU } from '../npc/speech';
import { addFriend, addRespect } from './friendship';
import { addInfo, adjustRel, learn, rel, shortName } from './state';
import { heroWing, wingNpcs } from './lifeScenes';
import { partyTonight } from './birthday';
import { clockMinutes } from './clock';
import { Rng } from './rng';
import type { GameState } from './types';

export type NightKind = 'petition' | 'radio' | 'bluff';
/** 起きる時刻（分）。1 夜に 1 つなので、重なった時は先に始まった方 */
export const NIGHT: Record<NightKind, { from: number; to: number; minNpcs: number }> = {
  petition: { from: 19 * 60 + 15, to: 19 * 60 + 55, minNpcs: 2 },
  radio: { from: 22 * 60 + 30, to: 23 * 60 + 10, minNpcs: 3 },
  bluff: { from: 22 * 60, to: 22 * 60 + 50, minNpcs: 3 },
};
export const NIGHT_ORDER: NightKind[] = ['petition', 'radio', 'bluff'];

type Hidden = { honesty: number; scheming: number; suspicion: number; followership: number; warmth: number; risk: number; dominance: number; promise: number; pride: number };
const hid = (id: NpcId): Hidden => (HIDDEN[id] ?? {}) as unknown as Hidden;
const v = (id: NpcId, k: keyof Hidden) => hid(id)[k] ?? 5;
const styleOf = (id: CharId): string => SPEECH_STYLE[id] ?? 'casual';

type L3 = Record<string, string>;
type Lines = { invite?: string; rules?: string; end?: string; open?: string[]; ask?: string };
export const NIGHT_DATA = data as unknown as {
  bluff: { hosts: NpcId[]; by: Record<string, Lines>; style: Record<string, Lines>; room: Record<'living' | 'prison', string>; props: Record<'living' | 'prison', string>; claimQ: string; claim: Record<'living' | 'prison', string>; claimStyle: Record<string, string[]>; callTrust: string; callDoubt: string; resultRight: string; resultWrong: string; heroQ: string; heroTrue: string; heroBluff: string; heroTrueLine: string; heroBluffLine: string; caught: string; fooled: string; doubtedTrue: string; believed: string; winHero: string; loseHero: string; midHero: string; tell: Record<string, string> };
  petition: { hosts: NpcId[]; by: Record<string, Lines>; style: Record<string, Lines>; signQ: string; sign: string; noSign: string; signYes: L3; signNo: L3; screen: string; obsAsk: string; obsFew: string; takeQ: string; takeHero: string; takeHost: string; takeNone: string; hostTakes: L3; heroTakes: string; obsOk: string; obsNone: string; after: Record<'won' | 'none' | 'few', string> };
  radio: { hosts: NpcId[]; by: Record<string, Lines>; style: Record<string, Lines>; word: Record<string, string[]>; heroQ: string; heroChoices: { id: RadioWord; label: string }[]; heroLine: Record<RadioWord, string>; react: Record<RadioWord, string> };
};
export type RadioWord = 'praise' | 'honest' | 'silent';

export interface NightPlan {
  kind: NightKind;
  wing: 'living' | 'prison';
  host: NpcId;
  room: string;
  /** 一緒にいる人（言い出し役を含む、主人公を除く） */
  people: NpcId[];
  /** 深夜ラジオ：今日いなくなった人 */
  x?: NpcId;
  key: string;
}

const bigKey = (s: GameState) => `big:${s.day}`;
/** 今夜、大きな出来事がもう決まっている（誕生日会を含む）。mine を渡すと、自分で取っておいた枠は空いている扱い */
export const bigTaken = (s: GameState, mine?: string): boolean => (!!s.flags[bigKey(s)] && s.flags[bigKey(s)] !== mine) || !!partyTonight(s);
export const takeBig = (s: GameState, what: string): void => { s.flags[bigKey(s)] = what; };

/** 言い出し役が誰もいない時に代わる人の決め方（その出来事に一番合う性格） */
const FALLBACK: Record<NightKind, (id: NpcId) => number> = {
  bluff: (id) => v(id, 'risk') + v(id, 'scheming'),
  petition: (id) => v(id, 'dominance') + v(id, 'pride'),
  radio: (id) => v(id, 'warmth') * 2,
};
export function hostFor(kind: NightKind, here: NpcId[]): NpcId | undefined {
  return NIGHT_DATA[kind].hosts.find((n) => here.includes(n))
    ?? [...here].sort((a, b) => FALLBACK[kind](b) - FALLBACK[kind](a) || a.localeCompare(b))[0];
}
export function hostLines(kind: NightKind, host: NpcId): Lines {
  const d = NIGHT_DATA[kind];
  return d.by[host] ?? d.style[styleOf(host)] ?? d.style.casual;
}

/** 今日いなくなった人（深夜ラジオの話題） */
export function leftToday(s: GameState): NpcId[] {
  return NPC_IDS.filter((id) => s.actors[id] && !s.actors[id].alive && s.actors[id].eliminatedDay === s.day);
}

export const nightRoom = (kind: NightKind, wing: 'living' | 'prison'): string =>
  wing === 'prison' ? 'prison_cells' : kind === 'bluff' ? 'game_room' : 'dining';

/** いま起こせる出来事（時刻と部屋は見ない）。無ければ null */
export function nightPlan(s: GameState, kind: NightKind, opts: { ignoreDone?: boolean } = {}): NightPlan | null {
  if (!s.actors.hero.alive || s.phase !== 'night') return null;
  if (!opts.ignoreDone && (s.flags[`night:${kind}`] || s.flags[`nightNo:${kind}:${s.day}`] || bigTaken(s))) return null;
  const wing = heroWing(s);
  if (kind === 'petition' && wing !== 'prison') return null;
  // 「今日は一人でいたい」と言った人は、遊びの卓や深夜ラジオの輪に入れない
  const lone = aloneToday(s);
  const here = wingNpcs(s).filter((n) => n !== lone);
  if (here.length < NIGHT[kind].minNpcs) return null;
  let x: NpcId | undefined;
  if (kind === 'radio') {
    x = leftToday(s)[0];
    if (!x) return null;
  }
  // 双子の片方がいなくなった夜は、もう片方に「今日の一言を」と言わせない
  const grieving = x ? twinOf(x) : null;
  const host = hostFor(kind, grieving && here.length > 1 ? here.filter((n) => n !== grieving) : here);
  if (!host) return null;
  const rng = Rng.derive(s.seed, `night:${kind}:${s.day}`);
  const others = rng.shuffle(here.filter((n) => n !== host));
  const people = kind === 'bluff' ? [host, ...others.slice(0, 3)] : [host, ...others];
  return { kind, wing, host, room: nightRoom(kind, wing), people, x, key: `${kind}:${s.day}` };
}

/** 今夜起こせる出来事のうち、時刻の窓に入っている物 */
export function nightDue(s: GameState): NightPlan | null {
  const m = clockMinutes(s);
  for (const k of NIGHT_ORDER) {
    if (m < NIGHT[k].from || m >= NIGHT[k].to) continue;
    const p = nightPlan(s, k);
    if (p) return p;
  }
  return null;
}

export function declineNight(s: GameState, p: NightPlan): void { s.flags[`nightNo:${p.kind}:${s.day}`] = true; }
function finish(s: GameState, p: NightPlan, text: string, tags: string[], about: CharId[]): void {
  s.flags[`night:${p.kind}`] = s.day;
  const info = addInfo(s, { kind: 'fact', text, truth: true, about, source: 'public', value: 1, tags: ['night', p.kind, ...tags] });
  for (const w of [...p.people, 'hero'] as CharId[]) learn(s, w, info.id, w === 'hero' ? 'self' : 'public', 1);
}

export function fillNight(s: GameState, text: string, p: NightPlan, x?: CharId): string {
  return text
    .replace(/\{h\}/g, shortName(s, p.host))
    .replace(/\{x\}/g, x ? shortName(s, x) : p.x ? shortName(s, p.x) : '')
    .replace(/\{you\}/g, YOU[p.host] ?? '{player}');
}

// ---------------- ナイト・ブラフ ----------------

export interface BluffClaim { by: NpcId; lie: boolean; text: string }
/** 3 回の申告（言い出し役から順に）。嘘をつくかは腹黒さと素直さで */
export function bluffClaims(s: GameState, p: NightPlan): BluffClaim[] {
  const rng = Rng.derive(s.seed, `bluff:${s.day}`);
  const B = NIGHT_DATA.bluff;
  return [0, 1, 2].map((i) => {
    const by = p.people[i % p.people.length];
    const lieP = Math.max(0.15, Math.min(0.75, 0.4 + (v(by, 'scheming') - v(by, 'honesty')) * 0.05));
    const tail = rng.pick(B.claimStyle[by] ?? B.claimStyle[styleOf(by)] ?? B.claimStyle.casual);
    return { by, lie: rng.chance(lieP), text: `${B.claim[p.wing]}${tail}` };
  });
}
/** 主人公の番：見抜こうとする人（疑い深い人）と、見抜かれるか */
export function bluffJudge(s: GameState, p: NightPlan, heroBluff: boolean): { doubter: NpcId; doubted: boolean } {
  const doubter = [...p.people].sort((a, b) => v(b, 'suspicion') - v(a, 'suspicion') || a.localeCompare(b))[0];
  const rng = Rng.derive(s.seed, `bluffHero:${s.day}:${heroBluff}`);
  const doubted = rng.chance(heroBluff ? 0.25 + v(doubter, 'suspicion') * 0.04 : v(doubter, 'suspicion') * 0.04);
  return { doubter, doubted };
}
/** 結果：主人公の点（当てた数 ± 自分の番）と、NPC の点（疑い深さから）。最下位が皿洗い */
export function resolveBluff(s: GameState, p: NightPlan, calls: boolean[], claims: BluffClaim[], heroBluff: boolean, judge: { doubter: NpcId; doubted: boolean }): { heroScore: number; scores: Map<CharId, number>; loser: CharId; winner: CharId; tells: NpcId[] } {
  const rng = Rng.derive(s.seed, `bluffEnd:${s.day}`);
  const scores = new Map<CharId, number>();
  let hero = 0;
  const tells: NpcId[] = [];
  claims.forEach((c, i) => {
    const doubt = calls[i];
    const right = doubt === c.lie;
    if (right) hero++;
    if (right && c.lie) tells.push(c.by);
  });
  hero += heroBluff ? (judge.doubted ? -1 : 1) : (judge.doubted ? 1 : 0);
  scores.set('hero', hero);
  for (const n of p.people) {
    let sc = 0;
    for (let i = 0; i < 3; i++) if (rng.chance(0.4 + v(n, 'suspicion') * 0.03)) sc++;
    if (n === judge.doubter && judge.doubted) sc += heroBluff ? 1 : -1;
    scores.set(n, sc);
  }
  const order = [...scores.entries()].sort((a, b) => b[1] - a[1] || (a[0] === 'hero' ? -1 : b[0] === 'hero' ? 1 : a[0].localeCompare(b[0])));
  const winner = order[0][0];
  const loser = order[order.length - 1][0];
  // 見抜いた人の嘘の癖（手帳の「情報」に残る。競技の判定には使わない）
  for (const n of [...new Set(tells)]) {
    const t = NIGHT_DATA.bluff.tell[n];
    if (!t) continue;
    const info = addInfo(s, { kind: 'profile', text: `${shortName(s, n)}は、${t}（ナイト・ブラフで見抜いた）`, truth: true, about: [n], source: 'hero', value: 2, tags: ['tell', 'bluff'] });
    learn(s, 'hero', info.id, 'self', 1);
  }
  if (winner === 'hero') for (const n of p.people) addRespect(s, n, 1, `bluff:${s.day}`);
  for (const n of p.people) adjustRel(s, n, 'hero', { like: 1 });
  if (p.wing === 'prison' && s.wing) s.wing.unity = Math.min(100, s.wing.unity + 3);
  finish(s, p, `DAY${s.day}：ナイト・ブラフ（${shortName(s, p.host)}が胴元）。明日の皿洗いは${shortName(s, loser)}`, [], [p.host, loser]);
  return { heroScore: hero, scores, loser, winner, tells };
}

// ---------------- 直談判 ----------------

/** 署名する人（言い出し役は必ず。ほかは人に乗りやすさ・言い出し役への好意・度胸から） */
export function petitionSigners(s: GameState, p: NightPlan): NpcId[] {
  const rng = Rng.derive(s.seed, `petition:${s.day}`);
  return p.people.filter((n) => n === p.host || rng.chance(Math.max(0.1, Math.min(0.9, 0.3 + v(n, 'followership') * 0.03 + rel(s, n, p.host).like / 200 + v(n, 'risk') * 0.02))));
}
export type PetitionEnd = 'won' | 'none' | 'few';
/** 結果。take＝交換条件を引き受けた人（null＝誰も出ない） */
export function resolvePetition(s: GameState, p: NightPlan, heroSigned: boolean, signers: NpcId[], take: 'hero' | 'host' | null): PetitionEnd {
  const total = signers.length + (heroSigned ? 1 : 0);
  const end: PetitionEnd = total * 2 < p.people.length + 1 ? 'few' : take ? 'won' : 'none';
  if (end === 'won') {
    if (s.wing) s.wing.unity = Math.min(100, s.wing.unity + 6);
    s.flags[`rationPlus:${s.day + 1}`] = true;
    if (take === 'hero') for (const n of p.people) { addFriend(s, 'hero', n, signers.includes(n) ? 3 : 1, `petition:${s.day}:${n}`); addRespect(s, n, 2, `petition:${s.day}`); }
    else for (const n of signers) if (n !== p.host) adjustRel(s, n, p.host, { like: 3, trust: 2 });
  }
  if (end === 'none' && s.wing) s.wing.unity = Math.max(0, s.wing.unity - 3);
  noteOutcome(s, p.host, heroSigned ? 'yes' : 'no', 'petition');
  if (heroSigned) addFriend(s, 'hero', p.host, 2, `petition:${s.day}:host`);
  else if (end === 'won') for (const n of signers) adjustRel(s, n, 'hero', { like: -1 });
  const res = end === 'won' ? `通った（交換条件は${take === 'hero' ? shortName(s, 'hero') : shortName(s, p.host)}が引き受けた）` : end === 'none' ? '取り下げ（誰も引き受けなかった）' : '署名が足りず通らなかった';
  finish(s, p, `DAY${s.day}：奈落棟の直談判（${shortName(s, p.host)}が言い出した）。${res}。署名：${[...signers.map((n) => shortName(s, n)), ...(heroSigned ? [shortName(s, 'hero')] : [])].join('・')}`, [], [p.host]);
  return end;
}

// ---------------- 深夜ラジオ ----------------

/** 一言を言う人（言い出し役以外から 2 人） */
export function radioSpeakers(_s: GameState, p: NightPlan): NpcId[] {
  return p.people.filter((n) => n !== p.host).slice(0, 2);
}
export function radioWord(s: GameState, p: NightPlan, n: NpcId, i: number): string {
  const list = NIGHT_DATA.radio.word[n] ?? NIGHT_DATA.radio.word[styleOf(n)] ?? NIGHT_DATA.radio.word.casual;
  // 姉妹を見送った夜に、よその人の話し方をしない（名前の出ない方の一言にする）
  const own = p.x && twinOf(n) === p.x ? list.filter((x) => !x.includes('{x}')) : list;
  const use = own.length ? own : list;
  return fillNight(s, use[i % use.length], p);
}
export function resolveRadio(s: GameState, p: NightPlan, word: RadioWord): void {
  const x = p.x!;
  if (word === 'praise') {
    for (const n of p.people) if (rel(s, n, x).like >= 20) adjustRel(s, n, 'hero', { like: 2 });
    addFriend(s, 'hero', p.host, 2, `radio:${s.day}`);
  } else if (word === 'honest') {
    for (const n of p.people) {
      if (v(n, 'honesty') >= 7) adjustRel(s, n, 'hero', { like: 2, trust: 1 });
      else if (v(n, 'scheming') >= 7) adjustRel(s, n, 'hero', { like: -1 });
      if (v(n, 'risk') >= 7) addRespect(s, n, 1, `radio:${s.day}`);
    }
  }
  const said = word === 'praise' ? `${shortName(s, x)}を褒めた` : word === 'honest' ? '大会のやり方への不満を口にした' : '何も言わなかった';
  finish(s, p, `DAY${s.day}：深夜のラジオ（${shortName(s, p.host)}）。${shortName(s, x)}がいなくなった夜、${shortName(s, 'hero')}は${said}`, word === 'honest' ? ['rumor'] : [], [p.host, x]);
}
