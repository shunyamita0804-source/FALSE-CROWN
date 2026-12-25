/**
 * クラウン・カンパニー（DAY5・8人のクラウン・マッチ。docs/comp.md）。
 *
 * - 8人で1つの会社。受付で役職を決め（メダルの抽選か、ランダム）、4月から3月まで12か月働く。毎月 仕事 → 自由時間 → 定例会、四半期ごとに役員会議で1人がクビ。
 * - 会社の決まりと NPC の考えは matches/comp_rule.ts。ここは、大会へのつなぎ（始まり・保存・メダルの払い・順位）だけを持つ。
 * - 主人公のいる試合は、画面が1か月をいくつかの場面に分けて進め、場面が終わるたびに会社の状態を手として出す（step）。
 *   乱数は場面ごとに種から作り直す。同じ場面を開き直すと、相場や相手の答えは前と替わる（見てからやり直せないように）。
 * - 主人公のいない試合と、主人公を CPU が動かす時は、auto で1か月ずつ画面なしで進む。
 */
import { NEUTRAL_PERSONALITY, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import type { Difficulty } from '../data/config';
import DATA from '../data/comp.json';
import { deskPay } from '../core/desk';
import { Rng } from '../core/rng';
import type { GameState } from '../core/types';
import { monthWord, t } from '../i18n/i18n';
import * as RL from './comp_rule';
import type { MatchEngine, StageInfo } from './types';

export const COMP_ID = 'comp';
export const COMP_CONF = DATA;
const DESK = DATA.desk;
const PAY = 'comp:role';

export type CompPhase = 'desk' | 'play' | 'done';
/** 1か月の中の場面：始まり・仕事・自由時間・出来事・定例会・役員会議 */
export const COMP_SEGS = ['open', 'work', 'free', 'event', 'meet', 'board'] as const;
export type CompSeg = (typeof COMP_SEGS)[number];
/** 画面だけが使う覚え書き（説明を見せたか、手帳、出す出来事の順など）。計算には使わない */
export type CompUi = Record<string, unknown>;
/** 受付で1つの席を望んだ人と、出したメダル（＝くじの本数） */
export interface CompLot { role: RL.CompRole; bids: { who: CharId; n: number }[]; win: CharId }
/** いまの月の仕事の控え。盤（問題）と済んだ手を残し、閉じて開き直しても続きから始める（やり直しに使えない）。a は、終えた時の達成率 */
export interface CompJob { d: RL.CompDep; m: Record<string, unknown>; l: number[][]; a?: number }
export interface CompState {
  players: CharId[]; priority: CharId[]; phase: CompPhase; seed: number; level: Difficulty;
  /** 済んだ場面の数（月×6＋場面） */ at: number;
  /** 画面がいま開いている場面と、それを開き直した回数 */ open?: { at: number; n: number };
  /** 仕事の途中（仕事の場面の間だけ） */ job?: CompJob;
  bank: Partial<Record<CharId, number>>; like: Partial<Record<CharId, Partial<Record<CharId, number>>>>;
  lots: CompLot[]; charges: { who: CharId; n: number; paid: boolean }[];
  g: RL.CompG | null; ui: CompUi;
  /** 手持ちの多い順（終わった後だけ） */ rk: CharId[];
}
export type CompMove =
  | { t: 'role'; role: RL.CompRole | null; bid: number }
  | { t: 'open'; at: number }
  | { t: 'job'; at: number; job: CompJob }
  | { t: 'step'; at: number; g: RL.CompG; ui: CompUi }
  | { t: 'auto' };
export interface CompRow { who: CharId; gold: number; own: number; bonus: number; hid: number; from: RL.CompRole; to: RL.CompRole | null }
export interface CompView {
  players: CharId[]; me: CharId | null; phase: CompPhase; at: number; bank: number; lots: CompLot[];
  /** 会社の状態。主人公の画面・観戦・試合の後だけ（NPC の考えは comp_rule が、その人の分だけで決める） */
  g: RL.CompG | null; ui: CompUi; rows?: CompRow[];
}

const segRng = (s: Pick<CompState, 'seed'>, key: string) => Rng.derive(s.seed, `comp:${key}`);
/** この場面で使う乱数を用意する（画面は、場面の始めに open を出してから呼ぶ） */
export function compSeg(s: CompState, at = s.at): Rng { const n = s.open?.at === at ? s.open.n : 0, r = segRng(s, `at${at}${n ? `:${n}` : ''}`); RL.useRng(() => r.next()); return r; }
export const compMonth = (at: number) => Math.floor(at / COMP_SEGS.length);
export const compSegOf = (at: number): CompSeg => COMP_SEGS[at % COMP_SEGS.length];
/** クラウン・カンパニーの目盛り（1〜10）に直した、裏の性格 */
function traits(id: CharId): Record<string, number> {
  const p = NPC_BY_ID[id as NpcId]?.personality ?? NEUTRAL_PERSONALITY, v = (n: number) => n / 10;
  return { honesty: v(p.honesty), promise: v(p.loyalty), scheming: v(p.scheming), rational: v(p.rational), ambition: v(p.ambition), risk: v(p.risk), greed: v(p.greed), suspicion: v(p.suspicion), warmth: v(p.warmth) };
}
const heroIn = (s: Pick<CompState, 'players'>) => s.players.includes('hero');
/** 会社の人の並び。画面は people[0] を主人公として扱う */
const staff = (s: Pick<CompState, 'players'>): CharId[] => [...s.players].sort((a, b) => Number(b === 'hero') - Number(a === 'hero'));

/** 受付：望む席にメダルを出す。1枚につき、くじが1本。重なったら抽選、外れた人のメダルは戻る。残りの席はランダム */
function openCompany(s: CompState, mine: { role: RL.CompRole | null; bid: number }): void {
  const R = segRng(s, 'desk'), W = DESK.want as Record<string, number>, bids: { who: CharId; role: RL.CompRole; n: number }[] = [];
  if (mine.role) bids.push({ who: 'hero', role: mine.role, n: mine.bid });
  for (const p of R.shuffle([...s.players])) {
    if (p === 'hero' || (s.bank[p] ?? 0) < 1) continue;
    const m = NPC_BY_ID[p as NpcId]?.personality ?? NEUTRAL_PERSONALITY, amb = m.ambition / 100;
    const role = R.shuffle([...RL.ROLES]).find((r) => R.chance((W[r === 'pres' || r === 'sen' ? r : r.endsWith('_h') ? 'head' : 'staff'] ?? 0) * (0.5 + amb) * 0.6));
    if (role) bids.push({ who: p, role, n: Math.min(s.bank[p] ?? 0, DESK.max, 1 + (R.chance(amb * 0.6) ? 1 : 0)) });
  }
  const seat: Partial<Record<RL.CompRole, CharId>> = {};
  for (const role of RL.ROLES) {
    const L = bids.filter((b) => b.role === role); if (!L.length) continue;
    let z = R.next() * L.reduce((n, b) => n + b.n, 0); const win = L.find((b) => (z -= b.n) < 0) ?? L[0];
    seat[role] = win.who; s.lots.push({ role, bids: L.map(({ who, n }) => ({ who, n })), win: win.who }); s.charges.push({ who: win.who, n: win.n, paid: false }); s.bank[win.who] = (s.bank[win.who] ?? 0) - win.n;
  }
  const rest = R.shuffle(s.players.filter((p) => !Object.values(seat).includes(p)));
  for (const role of RL.ROLES) seat[role] ??= rest.pop()!;
  RL.useRng(() => R.next());
  const P = staff(s), g = RL.make(P.map((who) => ({ who, ...(who === 'hero' ? {} : { traits: traits(who) }) })), P.map((p) => RL.ROLES.find((r) => seat[r] === p)!), s.level);
  // 館での仲を持ち込む：仲の良い人からは、好意も、社長の信頼も、少し高く始まる
  for (const a of g.people) for (const b of g.people) if (a !== b) a.rel[b.i] = RL.cl(a.rel[b.i] + (s.like[a.who]?.[b.who] ?? 0) * 0.22, 0.05, 0.95);
  RL.crown(g, null);
  s.g = g; s.phase = 'play'; s.at = 0;
}
/** 手持ちの多い順。同じなら、渡された優先順位（アセンブルパズルの順位） */
function order(s: Pick<CompState, 'g' | 'priority'>): CharId[] {
  const at = (p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 99 : i; };
  return [...s.g!.people].sort((a, b) => b.gold - a.gold || at(a.who) - at(b.who)).map((x) => x.who);
}
function close(s: CompState): void { RL.final(s.g!); s.rk = order(s); s.phase = 'done'; }
/** 画面なしで1か月。月の途中で開き直した時は、その月の残りだけ */
function autoMonth(s: CompState): void {
  const g = s.g!; compSeg(s); delete s.job;
  if (s.at % COMP_SEGS.length < 2) RL.auto(g, { a: 0.7, f: 4, take: 0.15, inv: 0.1, scat: 18, hunt: 5, speak: 0.5 }); else { RL.autoEnd(g); g.k++; }
  s.at = g.k * COMP_SEGS.length; if (g.k >= 12) close(s);
}
const isG = (s: CompState, g: RL.CompG | undefined) => !!g && Array.isArray(g.people) && g.people.length === s.players.length && g.people.every((x, i) => x.who === staff(s)[i] && Number.isFinite(x.gold) && x.gold >= 0) && Number.isFinite(g.co?.cash) && g.co.cash >= 0;
/** 仕事の控え：同じ盤の手が増えるだけ。盤の取り替え・手の取り消し・終えた後の続きは受け付けない */
const isJob = (s: CompState, j: CompJob | undefined): boolean => !!j && RL.DEP.includes(j.d) && !!j.m && Array.isArray(j.l) && j.l.every((x) => Array.isArray(x) && x.every(Number.isInteger)) && (j.a === undefined || (j.a >= 0 && j.a <= 1))
  && (!s.job || (s.job.a === undefined && s.job.d === j.d && JSON.stringify(s.job.m) === JSON.stringify(j.m) && j.l.length >= s.job.l.length && s.job.l.every((x, i) => x.join() === j.l[i].join())));
function validate(s: CompState, p: CharId, m: CompMove): boolean {
  if (!m || typeof m !== 'object' || s.phase === 'done' || p !== (heroIn(s) ? 'hero' : s.players[0])) return false;
  if (m.t === 'role') return s.phase === 'desk' && p === 'hero' && (m.role === null ? m.bid === 0 : RL.ROLES.includes(m.role) && Number.isInteger(m.bid) && m.bid >= 1 && m.bid <= DESK.max && m.bid <= (s.bank.hero ?? 0));
  if (m.t === 'auto') return s.phase === 'play';
  if (m.t === 'open') return s.phase === 'play' && p === 'hero' && m.at === s.at;
  if (m.t === 'job') return s.phase === 'play' && p === 'hero' && m.at === s.at && compSegOf(s.at) === 'work' && isJob(s, m.job);
  return m.t === 'step' && s.phase === 'play' && p === 'hero' && Number.isInteger(m.at) && m.at > s.at && m.at <= 12 * COMP_SEGS.length && isG(s, m.g) && m.g.k === compMonth(m.at);
}
const rows = (s: CompState): CompRow[] => s.rk.map((who) => { const x = s.g!.people.find((q) => q.who === who)!; return { who, gold: x.gold, own: x.own ?? x.gold, bonus: x.bn ?? 0, hid: x.hidn ?? 0, from: x.role0, to: x.role }; });

export const COMP: MatchEngine<CompState, CompMove, CompView> = {
  id: COMP_ID,
  get name() { return t('eng.comp.name'); },
  kind: 'main',
  minPlayers: 8,
  maxPlayers: 8,
  get summary() { return t('eng.comp.summary'); },
  get rules() { return Array.from({ length: 9 }, (_, i) => t(`comp.rules.${i}`)); },
  init(players, rng, opts = {}) {
    if (players.length !== 8 || new Set(players).size !== 8) throw Error('comp: players');
    const s: CompState = {
      players: [...players], priority: [...((opts.priority as CharId[] | undefined)?.length ? (opts.priority as CharId[]) : rng.shuffle([...players]))], phase: 'desk', seed: rng.int(0, 0x7fffffff), level: (opts.level as Difficulty | undefined) ?? 'normal',
      at: 0, bank: { ...((opts.bank as CompState['bank'] | undefined) ?? {}) }, like: (opts.like as CompState['like'] | undefined) ?? {}, lots: [], charges: [], g: null, ui: {}, rk: [],
    };
    if (!heroIn(s)) openCompany(s, { role: null, bid: 0 });
    return s;
  },
  settle(game: GameState, s) {
    const previous = game.match;
    if (previous?.id !== COMP_ID || previous.state !== s) game.match = { id: COMP_ID, day: game.day, kind: 'main', players: [...s.players], state: s, stageLeft: 0 };
    try {
      for (const c of s.charges) if (!c.paid) { if (!deskPay(game, c.who, c.n, PAY)) throw Error('comp: desk payment could not settle'); c.paid = true; }
    } finally { game.match = previous; }
  },
  pending: (s) => (s.phase === 'done' ? [] : [heroIn(s) ? 'hero' : s.players[0]]),
  stage(s): StageInfo { return { label: s.phase === 'desk' ? t('comp.stage.desk') : s.phase === 'done' ? t('comp.stage.done') : t('comp.stage.month', { n: monthWord(RL.MON[Math.min(11, s.g!.k)]!) }) }; },
  validate,
  defaultMove: (s) => (s.phase === 'desk' ? { t: 'role', role: null, bid: 0 } : { t: 'auto' }),
  submit(s, p, m) {
    if (!validate(s, p, m)) throw Error(`comp: illegal move ${p} ${m?.t} in ${s.phase} ${s.at}`);
    if (m.t === 'role') openCompany(s, m);
    else if (m.t === 'auto') autoMonth(s);
    else if (m.t === 'open') s.open = { at: m.at, n: s.open?.at === m.at ? s.open.n + 1 : 0 };
    // 画面と会社の状態を分けるため、写しを持つ
    else if (m.t === 'job') s.job = structuredClone(m.job);
    else { delete s.job; s.g = structuredClone(m.g); s.ui = structuredClone(m.ui); s.at = m.at; if (s.at >= 12 * COMP_SEGS.length) close(s); }
  },
  view(s, p) {
    const all = p === 'spectator' || p === 'hero' || s.phase === 'done' || !heroIn(s);
    return { players: s.players, me: p === 'spectator' ? null : p, phase: s.phase, at: s.at, bank: p === 'spectator' ? 0 : s.bank[p] ?? 0, lots: s.lots, g: all ? s.g : null, ui: p === 'hero' ? s.ui : {}, ...(s.phase === 'done' ? { rows: rows(s) } : {}) };
  },
  /** 主人公の代わりの CPU（自動対戦と観戦）。席は、メダルを使わずランダム */
  ai: (v) => (v.phase === 'desk' ? { t: 'role', role: null, bid: 0 } : { t: 'auto' }),
  done: (s) => s.phase === 'done',
  scores: (s) => Object.fromEntries((s.g?.people ?? []).map((x) => [x.who, x.gold])),
  ranking: (s) => (s.phase === 'done' ? order(s).map((p) => [p]) : [[...s.players]]),
};
