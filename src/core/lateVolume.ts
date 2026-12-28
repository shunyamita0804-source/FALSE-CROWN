/**
 * 終盤（DAY4〜11）を濃くする場面の決まり（2026-12-28 本人の決定。D-3281〜D-3288、docs/late_volume.md）。画面には触れない（流れは app/lateVolume.ts、台詞は data/reunion.json）。
 * - 振り返り（DAY8 の夜）：残った人と、ここまでの競技を1つずつ思い出す。味方だったか・敵だったか・順位は本当の記録
 * - 二人の勝負（DAY9 の夜）：3枚のうち1枚が王冠。置いた人が場所を言う（嘘でもよい）。負けた方は、翌朝の番組で相手をほめる
 * - 決勝前夜：灯りの消えた館を歩いて、明日の会場に2人で立つ。1つずつ、本当の事を聞く
 * - 決勝の朝の再会（DAY11）：脱落した全員が帰ってきて、主人公に一言。応援する方は、仲の良さで決まる
 * - 看守の取引（DAY4〜7 の夜、奈落棟に2人だけの時、大会で1回）：相手の弱みを書くか、白紙で出すか
 * 主人公への補正は無い。動くのは友好度・尊敬・好感・噂だけで、競技の勝ち負けには効かない。
 */
import data from '../data/reunion.json';
import { HIDDEN, fillNames, type CharId, type NpcId } from '../data/characters';
import { FINAL_DAY } from '../data/config';
import { lineText } from '../i18n/data';
import { heroAlt } from '../npc/heroAlt';
import { callS, fillPerson, fixCalls } from '../npc/lineCtx';
import { addRespect, friendOf, respectOf } from './friendship';
import { LIFE, lifeFriend, lifeOf, type ItemId } from './life';
import { MATCH_CALL } from './matchCall';
import { momentsWith, tell, told, winsOf, type Moment } from './moments';
import { Rng } from './rng';
import { addInfo, adjustRel, aliveNpcs, learn, rel, shortName } from './state';
import type { GameState } from './types';

export const LATE_VOL = {
  /** この友好度から、親しい人への言い方 */
  close: 50,
  /** 振り返りで話す競技の数の上限 */
  recall: 4,
  recallFriend: 2,
  recallRespect: 2,
  /** 冗談：やわらかい人・親しい人には大きく、かたい人には少しだけ */
  joke: { up: 3, stiff: 1 },
  /** 二人の勝負：回数（2人で交互に置く） */
  duoRounds: 6,
  duoFriend: 3,
  duoRespect: 3,
  crownFriend: 4,
  crownRespect: 3,
  /** 看守の取引（友好度・好感・信用） */
  deal: { both: 6, betray: -10, lied: -4, guilt: { debt: 20, like: 4 }, all: -4 },
} as const;

type Lines = Record<string, string[]>;
const PEOPLE = (data as unknown as { people: Partial<Record<string, Lines>> }).people;
export const volLines = (npc: CharId): Lines | undefined => PEOPLE[npc];
const hid = (id: CharId, k: string): number => (HIDDEN[id] as unknown as Record<string, number> | undefined)?.[k] ?? 5;

/** その人の台詞（箱ごと）。{x}＝話に出る相手、{a}{b}＝競技、{p}＝場所 */
export function volSay(s: GameState, npc: CharId, key: string, v: { x?: CharId; a?: string; b?: string; p?: string } = {}): string[] {
  const me = shortName(s, 'hero'), x = v.x ? shortName(s, v.x) : '';
  const vars: Record<string, string> = { you: me, youS: callS(npc, me), x, xS: x && callS(npc, x), a: v.a ? MATCH_CALL[v.a] ?? '' : '', b: v.b ? MATCH_CALL[v.b] ?? '' : '', p: v.p ?? '' };
  return (PEOPLE[npc]?.[key] ?? []).map((text) => fillNames(fixCalls(npc, Object.entries(vars).reduce((t, [k, val]) => fillPerson(npc, t, k, val), heroAlt(lineText(text))))));
}
export const isClosePal = (s: GameState, npc: CharId): boolean => friendOf(s, npc) >= LATE_VOL.close;

// ---------------- 振り返り ----------------

/** まだ話していない思い出を、競技ごとに1つ（日の順）。同じ言い方（味方・敵・一位）が続かないように選ぶ */
export function recallList(s: GameState, npc: CharId, max: number = LATE_VOL.recall): Moment[] {
  const all = momentsWith(s, npc).filter((x) => !told(s, npc, x.m) && PEOPLE[npc]?.[x.m + x.kind]);
  const days = [...new Set(all.map((x) => x.day))];
  const count: Record<string, number> = { '1': 0, '+': 0, '-': 0 };
  const picked = days.map((d) => {
    const c = all.filter((x) => x.day === d).sort((a, b) => count[a.kind] - count[b.kind] || '1+-'.indexOf(a.kind) - '1+-'.indexOf(b.kind))[0];
    count[c.kind]++;
    return c;
  });
  if (picked.length <= max) return picked;
  // 多い時は、味方だった・一位だった競技を先に残す（敵は毎日いるので）
  const rng = Rng.derive(s.seed, `recall:${s.day}:${npc}`);
  const keep = picked.map((x) => ({ x, w: (x.kind === '-' ? 0 : 2) + rng.next() })).sort((a, b) => b.w - a.w).slice(0, max).map((o) => o.x);
  return picked.filter((x) => keep.includes(x));
}
/** 今夜、振り返る相手：同じ棟にいる人のうち、主人公といちばん仲の良い人（話す思い出が2つ以上ある人） */
export const recallMate = (s: GameState, mates: NpcId[]): NpcId | null =>
  mates.filter((n) => volLines(n) && recallList(s, n).length >= 2).sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b))[0] ?? null;

export type RecallReply = 'th' | 're' | 'jo';
/** 返し方で動く分（感謝＝友好度、相手の強さを認める＝尊敬、冗談＝人柄しだいの友好度） */
export function answerRecall(s: GameState, npc: NpcId, m: Moment, a: RecallReply): void {
  tell(s, npc, m.m);
  const key = `recall:${npc}:${m.m}`;
  if (a === 're') addRespect(s, npc, LATE_VOL.recallRespect, key);
  else lifeFriend(s, npc, a === 'th' ? LATE_VOL.recallFriend : jokeLand(s, npc) ? LATE_VOL.joke.up : LATE_VOL.joke.stiff, key);
}
export const jokeLand = (s: GameState, npc: CharId): boolean => hid(npc, 'warmth') >= 5 || isClosePal(s, npc);

// ---------------- 二人の勝負（3枚のうち1枚が王冠） ----------------

export interface DuoTurn { hider: CharId; crown: number; claim: number; guess: number }
/** NPC が置いて、場所を言う。嘘の割合は人柄から。前に見抜かれていたら変える */
export function duoHide(s: GameState, npc: CharId, turns: DuoTurn[]): { crown: number; claim: number } {
  const rng = Rng.derive(s.seed, `duo:hide:${s.day}:${turns.length}`);
  const crown = rng.int(0, 2);
  let lie = 0.5 + (hid(npc, 'scheming') - hid(npc, 'honesty')) * 0.04;
  const last = [...turns].reverse().find((x) => x.hider === npc);
  // 直前の手が当てられていたら、その手をやめる
  if (last && last.guess === last.crown) lie += last.claim === last.crown ? 0.2 : -0.2;
  const claim = rng.chance(Math.max(0.2, Math.min(0.8, lie))) ? (crown + rng.pick([1, 2])) % 3 : crown;
  return { crown, claim };
}
/** 主人公の言葉を信じるか。疑い深さと、この勝負で前についた嘘から */
export function duoGuess(s: GameState, npc: CharId, claim: number, turns: DuoTurn[]): number {
  const rng = Rng.derive(s.seed, `duo:guess:${s.day}:${turns.length}`);
  const mine = turns.filter((x) => x.hider === 'hero');
  const lies = mine.filter((x) => x.claim !== x.crown).length;
  const trust = 0.55 - (hid(npc, 'suspicion') - 5) * 0.03 + (mine.length ? (0.5 - lies / mine.length) * 0.35 : 0);
  return rng.chance(Math.max(0.2, Math.min(0.8, trust))) ? claim : (claim + rng.pick([1, 2])) % 3;
}
export const duoScore = (turns: DuoTurn[], who: CharId): number => turns.filter((x) => (x.hider === who) !== (x.guess === x.crown)).length;
/** 勝負の結果（同点は引き分け＝2人とも相手をほめる）。翌朝の番組の約束を残す */
export function finishDuo(s: GameState, npc: NpcId, turns: DuoTurn[]): 'hero' | 'npc' | 'draw' {
  const a = duoScore(turns, 'hero'), b = duoScore(turns, npc);
  const r = a > b ? 'hero' : a < b ? 'npc' : 'draw';
  if (r !== 'npc') addRespect(s, npc, LATE_VOL.duoRespect, `duo:${s.day}`);
  lifeFriend(s, npc, LATE_VOL.duoFriend, `duo:${npc}`);
  s.flags['duo:praise'] = `${s.day + 1}:${npc}:${r}`;
  return r;
}
/** 昨夜の約束（翌朝、番組のあとに1回） */
export function duoPraise(s: GameState): { npc: NpcId; r: 'hero' | 'npc' | 'draw' } | null {
  const [day, npc, r] = String(s.flags['duo:praise'] ?? '').split(':');
  if (!npc || Number(day) !== s.day || !s.actors[npc as NpcId]?.alive) return null;
  return { npc: npc as NpcId, r: r as 'hero' | 'npc' | 'draw' };
}
export const donePraise = (s: GameState): void => { delete s.flags['duo:praise']; };

// ---------------- 決勝前夜：明日の会場に2人で立つ ----------------

export type CrownAsk = 'fear' | 'lie' | 'me';
export type CrownTrust = 'you' | 'none' | 'gone';
export function askCrown(s: GameState, npc: NpcId, a: CrownAsk): string {
  if (a === 'me') lifeFriend(s, npc, LATE_VOL.crownFriend, `crown:ask:${npc}`);
  else adjustRel(s, npc, 'hero', { trust: 6, like: 3 });
  return a === 'me' ? (isClosePal(s, npc) ? 'meH' : 'meL') : a;
}
/** 主人公がいちばん信じていた、もう館にいない人（友好度の高い人。いなければ選べない） */
export function trustedGone(s: GameState): NpcId | null {
  const c = Object.values(s.actors).filter((a) => a.id !== 'hero' && !a.alive && friendOf(s, a.id) >= 20).map((a) => a.id as NpcId);
  return c.sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b))[0] ?? null;
}
export function answerCrown(s: GameState, npc: NpcId, a: CrownTrust): string {
  s.flags['crown:trust'] = a;
  if (a === 'you') lifeFriend(s, npc, LATE_VOL.crownFriend, `crown:ans:${npc}`);
  else addRespect(s, npc, LATE_VOL.crownRespect, `crown:ans:${npc}`);
  return a === 'you' ? 'trYou' : a === 'none' ? 'trNone' : 'trGone';
}

// ---------------- 決勝の朝の再会 ----------------

/** 決勝の相手 */
export function finalRival(s: GameState): NpcId | null {
  const n = aliveNpcs(s);
  return s.actors.hero.alive && n.length === 1 ? n[0] : null;
}
/** 帰ってくる人（脱落した NPC 全員。台詞のある人だけ） */
export const returners = (s: GameState): NpcId[] => Object.values(s.actors).filter((a) => a.id !== 'hero' && !a.alive && volLines(a.id)).map((a) => a.id as NpcId);
/** 主人公への気持ちと、ライバルへの気持ち（同じ物差し。友好度と NPC どうしの仲は決まり方が違うので、数をそろえてある） */
export const heroPull = (s: GameState, npc: CharId): number => friendOf(s, npc) + respectOf(s, npc) * 0.15;
export function rivalPull(s: GameState, npc: CharId, rival: CharId): number {
  const r = rel(s, npc, rival);
  return 8 + r.like * 1.3 + (r.trust - 40) * 0.4 - r.hostility * 0.5;
}
export const cheersFor = (s: GameState, npc: CharId, rival: CharId): CharId => (heroPull(s, npc) >= rivalPull(s, npc, rival) ? 'hero' : rival);

export interface ReunionTalk { npc: NpcId; side: CharId; moment: Moment | null; lines: string[] }
export interface ReunionPlan { rival: NpcId; talks: ReunionTalk[]; toRival: { npc: NpcId; lines: string[] }[] }
/**
 * 決勝の朝の台本。主人公へは全員が一言（友好度の低い人から高い人へ）。ライバルへの言葉は、関係の深い3人まで（12-28 本人）。
 * 思い出は本当の記録から。同じ競技の話が続かないように、人ごとに散らす。
 */
export function reunionPlan(s: GameState): ReunionPlan | null {
  const rival = finalRival(s);
  if (!rival) return null;
  const all = returners(s);
  const rng = Rng.derive(s.seed, 'reunion');
  const uses: Record<string, number> = {};
  const wins = winsOf(s, 'hero'), rwins = winsOf(s, rival);
  const pickMoment = (npc: NpcId, side: CharId): Moment | null => {
    const c = momentsWith(s, npc).filter((x) => PEOPLE[npc]?.[x.m + x.kind]);
    const fresh = c.filter((x) => !told(s, npc, x.m));
    const w = (x: Moment) => (side === 'hero' ? { '1': 3, '+': 3, '-': 0 } : { '1': 1, '+': 1, '-': 2 })[x.kind] - (uses[x.m] ?? 0) * 3 - (uses[x.m + x.kind] ?? 0) * 3 + rng.next();
    const best = (fresh.length ? fresh : c).map((x) => ({ x, v: w(x) })).sort((a, b) => b.v - a.v)[0]?.x ?? null;
    if (best) { uses[best.m] = (uses[best.m] ?? 0) + 1; uses[best.m + best.kind] = (uses[best.m + best.kind] ?? 0) + 1; }
    return best;
  };
  // 思い出の少ない人（早く落ちた人）から決める
  const order = [...all].sort((a, b) => momentsWith(s, a).length - momentsWith(s, b).length || a.localeCompare(b));
  const side = Object.fromEntries(all.map((n) => [n, cheersFor(s, n, rival)])) as Record<string, CharId>;
  const moment = Object.fromEntries(order.map((n) => [n, pickMoment(n, side[n])])) as Record<string, Moment | null>;
  let wide = 0; // 「二つとも一位」「一位が無い」の応援は、2人まで
  const talks = [...all].sort((a, b) => friendOf(s, a) - friendOf(s, b) || a.localeCompare(b)).map((npc): ReunionTalk => {
    const m = moment[npc], near = isClosePal(s, npc);
    const head = m ? volSay(s, npc, m.m + m.kind) : [];
    let tail: string[];
    const other = wins.filter((x) => x !== m?.m);
    if (side[npc] !== 'hero') tail = volSay(s, npc, 'riv', { x: rival });
    else if (near) tail = volSay(s, npc, 'chC');
    else if (wide < 2 && other.length >= 2) { wide++; tail = [...volSay(s, npc, 'ch').slice(0, 1), ...volSay(s, npc, 'two', { a: other[0], b: other[other.length - 1] })]; }
    else if (wide < 2 && !wins.length) { wide++; tail = [...volSay(s, npc, 'ch').slice(0, 1), ...volSay(s, npc, 'stay')]; }
    else tail = volSay(s, npc, 'ch');
    return { npc, side: side[npc], moment: m, lines: [...head, ...tail] };
  });
  const deep = [...all].sort((a, b) => Number(side[b] === rival) - Number(side[a] === rival) || rivalPull(s, b, rival) - rivalPull(s, a, rival) || a.localeCompare(b));
  const toRival = deep.slice(0, 3).map((npc, i) => ({ npc, lines: rwins.length && i === 0 ? volSay(s, npc, 'toRw', { x: rival, a: rwins[rwins.length - 1] }) : volSay(s, npc, 'toR', { x: rival }) }));
  return { rival, talks, toRival };
}
export function finishReunion(s: GameState, p: ReunionPlan): void {
  for (const x of p.talks) if (x.moment) tell(s, x.npc, x.moment.m);
  s.flags.reunion = true;
}

/** 決勝の合間の応援：映る人と一言（勝った側を応援していた人が先に喜び、負けた側の人が励ます） */
export function cheerCut(s: GameState, no: number, winner: CharId | null): { npc: NpcId; side: CharId; mood: 'go' | 'win' | 'lose'; text: string }[] {
  const rival = finalRival(s);
  if (!rival) return [];
  const rng = Rng.derive(s.seed, 'cheerCut');
  const all = rng.shuffle(returners(s)).map((npc) => ({ npc, side: cheersFor(s, npc, rival) }));
  const turn = (list: typeof all, n: number) => (list.length ? Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(no * n + i) % list.length]) : []);
  const mine = all.filter((x) => x.side === 'hero'), theirs = all.filter((x) => x.side !== 'hero');
  const cast = [...turn(mine, 2), ...turn(theirs, 2)];
  const rows = cast.map((x) => {
    const mood = !winner ? 'go' as const : x.side === winner ? 'win' as const : 'lose' as const;
    return { ...x, mood, text: volSay(s, x.npc, mood, { x: x.side }).join('') };
  });
  return rows.sort((a, b) => Number(a.mood === 'lose') - Number(b.mood === 'lose'));
}

// ---------------- 看守の取引 ----------------

export const DEAL_DAYS = { from: 4, to: 7 } as const;
export type DealOpen = 'promise' | 'ask' | 'quiet';
export interface DealMind { writes: boolean; says: 'say' | 'eva' | null }
/** その人が、相手の弱みを書く見込み */
export function dealTemper(s: GameState, npc: CharId, other: CharId): number {
  const r = rel(s, npc, other);
  const bond = other === 'hero' ? friendOf(s, npc) / 100 : Math.max(0, r.like) / 100;
  return 0.5 + (hid(npc, 'scheming') - 5) * 0.045 - (hid(npc, 'honesty') - 5) * 0.03 - (hid(npc, 'promise') - 5) * 0.035 - (hid(npc, 'warmth') - 5) * 0.02 - bond * 0.45 + r.hostility / 200;
}
export function dealMind(s: GameState, npc: NpcId, open: DealOpen): DealMind {
  const rng = Rng.derive(s.seed, `deal:${s.day}:${npc}`);
  const p = Math.max(0.05, Math.min(0.85, dealTemper(s, npc, 'hero') - (open === 'promise' ? 0.1 : 0)));
  const writes = rng.next() < p;
  // 書くつもりの人は、腹黒いほど「白紙で出す」と嘘を言う
  const smooth = rng.next();
  const says = open === 'quiet' ? null : writes ? (smooth < Math.max(0, (hid(npc, 'scheming') - hid(npc, 'honesty')) * 0.08 + 0.2) ? 'say' : 'eva') : smooth < 0.85 ? 'say' : 'eva';
  return { writes, says };
}
export type DealEnd = 'both' | 'mine' | 'his' | 'all';
export const dealEnd = (hero: boolean, npc: boolean): DealEnd => (hero ? (npc ? 'all' : 'mine') : npc ? 'his' : 'both');
/** 封筒を出した。結果は翌朝 */
export function sealDeal(s: GameState, npc: NpcId, open: DealOpen, heroWrites: boolean, mind: DealMind): void {
  s.flags.deal = s.day;
  s.flags['deal:open'] = `${s.day + 1}:${npc}:${dealEnd(heroWrites, mind.writes)}:${heroWrites && open === 'promise' ? 1 : 0}`;
}
export function dealMorning(s: GameState): { npc: NpcId; end: DealEnd; lied: boolean } | null {
  const [day, npc, end, lied] = String(s.flags['deal:open'] ?? '').split(':');
  return npc && Number(day) === s.day && s.actors[npc as NpcId]?.alive ? { npc: npc as NpcId, end: end as DealEnd, lied: lied === '1' } : null;
}
/** 翌朝の結果。書いた人だけが特別な朝食、書かれた人は弱みの噂。返す品は、朝食に付いてきた物（袋に空きがあれば） */
export function settleDeal(s: GameState, d: { npc: NpcId; end: DealEnd; lied: boolean }): ItemId | null {
  const D = LATE_VOL.deal;
  delete s.flags['deal:open'];
  const rumor = (about: CharId) => {
    const info = addInfo(s, { kind: 'rumor', text: `${shortName(s, about)}は、奈落棟の夜にこぼした弱音を、看守に知られている`, truth: true, about: [about], source: 'public', value: 1, tags: ['deal', 'weak'] });
    learn(s, 'hero', info.id, 'self', 1);
    for (const n of aliveNpcs(s)) if (n !== about) learn(s, n, info.id, 'public', 0.7);
  };
  if (d.end === 'both') {
    lifeFriend(s, d.npc, D.both, `deal:${d.npc}`);
    adjustRel(s, d.npc, 'hero', { trust: 12, like: 6 });
    return null;
  }
  if (d.end === 'all') { adjustRel(s, d.npc, 'hero', { like: -4, trust: -6 }); lifeFriend(s, d.npc, D.all, `deal:${d.npc}`); rumor('hero'); rumor(d.npc); return null; }
  if (d.end === 'his') { adjustRel(s, d.npc, 'hero', D.guilt); rumor('hero'); return null; }
  lifeFriend(s, d.npc, D.betray + (d.lied ? D.lied : 0), `deal:${d.npc}`);
  adjustRel(s, d.npc, 'hero', { trust: d.lied ? -25 : -15, hostility: 10 });
  if (d.lied) addRespect(s, d.npc, -6, `deal:lie:${d.npc}`);
  rumor(d.npc);
  const l = lifeOf(s), item: ItemId = 'cake';
  if (l.bag.length >= LIFE.bagMax) return null;
  l.bag.push({ id: item, day: s.day });
  return item;
}
/** 主人公のいない奈落棟に2人だけの夜も、同じ取引が裏で起きる（大会で1回。NPC どうしの仲が動く） */
export function dealOffscreen(s: GameState): void {
  if (s.flags.deal || s.day < DEAL_DAYS.from || s.day > DEAL_DAYS.to || s.actors.hero.house === 'prison') return;
  const two = aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');
  if (two.length !== 2) return;
  const rng = Rng.derive(s.seed, `dealOff:${s.day}`);
  const [a, b] = two, wa = rng.chance(Math.max(0.05, Math.min(0.85, dealTemper(s, a, b)))), wb = rng.chance(Math.max(0.05, Math.min(0.85, dealTemper(s, b, a))));
  s.flags.deal = s.day;
  const move = (x: NpcId, y: NpcId, mine: boolean, his: boolean) => adjustRel(s, x, y, !mine && !his ? { like: 6, trust: 8 } : his && !mine ? { like: -12, trust: -15, hostility: 12 } : mine && !his ? { debt: 10 } : { like: -4, trust: -5 });
  move(a, b, wa, wb);
  move(b, a, wb, wa);
}

// ---------------- 1日の流れ（DAY8 から日ごとに変える） ----------------

/**
 * 時計の進み方の倍率（2026-12-28 本人「1日の流れは変えていい」。仮の決め D-3287）。1より大きいと、その時間帯は短く感じる。
 * DAY8＝思い出の夜、DAY9＝夕方を短く夜を長く（二人の勝負）、DAY10＝決勝前夜、DAY11＝朝の再会が山場。
 * 棟に自分しかいない時間は、待つだけにならないように速める。
 */
const FLOW: Record<number, Partial<Record<string, number>>> = {
  8: { morning: 1.4 },
  9: { morning: 1.4, house: 1.5, night: 0.9 },
  10: { morning: 1.6, house: 1.2 },
  11: { morning: 1.5 },
};
export const ALONE_RATE = 1.6;
export function flowRate(s: Pick<GameState, 'day' | 'phase' | 'actors'>, minutes: number): number {
  if (s.day < 7 || !s.actors.hero.alive) return 1;
  // 決勝の朝の再会（10:00〜）は、急がせない
  const r = s.day === FINAL_DAY && minutes >= 10 * 60 ? 1 : FLOW[s.day]?.[s.phase] ?? 1;
  const wing = (id: CharId) => (s.actors[id]?.house === 'prison');
  const alone = (s.phase === 'house' || s.phase === 'night') && !Object.values(s.actors).some((a) => a.id !== 'hero' && a.alive && wing(a.id) === wing('hero'));
  return alone ? Math.max(r, ALONE_RATE) : r;
}
