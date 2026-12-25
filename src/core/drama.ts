/**
 * 揉め事と良い出来事（2026-12-23 本人：ワット・レックス・モニカの嫌な所、個室への誘い、ほかの人のギクシャク、良い出来事）。
 * 画面から独立した決まりだけを置く（流れは app/drama.ts、台本は data/drama_1223.json、台本の元は tools/drama/）。
 *
 * - 専用の枠を 1 日 1 つ（今までの「話し込む 2 人」core/lifeScenes.ts とは別）。同じ日の夜の続きは枠を使わない。
 * - 1 大会で揉め事は DRAMA.maxTrouble 回まで。揉め事が 2 日続いたら次は良い出来事。個室への軽い誘い（soft）と小さな出来事（light）は数えない。
 * - 続き物：選択の結果で次の場面が予約される（next）。予約は枠を先に取る。期限を過ぎたら消える。
 * - まだ姿を見せていないワット・レックス・モニカの場面を、大会の始めに優先する。
 * - 行為そのものは描かない（話として伝えるか、触れる直前で止まる）。モニカの言いがかりは、手がかりを集めて晴らせる。
 * 主人公への補正は無い。好意・信用・敵意が動くだけで、競技の決まりは変えない。
 */
import raw from '../data/drama_1223.json';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { lineText, rankWord } from '../i18n/data';
import { getLang } from '../i18n/i18n';
import { ROOMS } from '../world/maps';
import { homeOf, isPrivateRoom, roomTitle } from '../world/rooms';
import { aloneToday } from './aftermath';
import { noteAfter, type AfterText, type AfterTone } from './afterline';
import { CLOCK, clockMinutes } from './clock';
import { addRespect, friendOf } from './friendship';
import { lifeFriend } from './life';
import { sameWingLastNight, sleptLiving } from './lastNight';
import { heroWing, pairTime, PREDICT_KINDS, scenesOf, troubledNpc, wingNpcs, type Wing } from './lifeScenes';
import { mainOf } from './lineup';
import { loverOf } from './lover';
import { Rng } from './rng';
import { adjustRel, rel, transfer } from './state';
import type { GameState } from './types';

export const WATT: NpcId = 'npc_24_watt';
export const REX: NpcId = 'npc_25_rex';
export const MONICA: NpcId = 'npc_26_monica';
export const COCO: NpcId = 'npc_03_kurose';
/** レックスに絡まれる人（2026-12-23 本人。双子は 2 周目の出来事を作る時に入れる） */
export const REX_TARGETS: readonly NpcId[] = ['npc_03_kurose', 'npc_11_kisaragi', 'npc_19_celine', 'npc_26_monica', 'npc_16_yulia', 'npc_05_shiraishi', 'npc_09_asahina'];

/** 調整値（仮の値） */
export const DRAMA = {
  /** 1 大会の揉め事の上限 */
  maxTrouble: 7,
  /** レックスに絡まれる人は 1 大会で何人まで */
  maxVictims: 2,
  /** ワットの相手がココになる割合（ココとモニカの両方がいる時。2026-12-23 本人「基本ココ」） */
  cocoRate: 0.7,
  /** 良い出来事を選ぶ重み（揉め事の重みは台本の w） */
  goodWeight: 1.1,
  /** まだ姿を見せていない 3 人の場面を優先する日（この日まで） */
  introDay: 8,
  /** ワット・レックス・モニカの場面の重み（2026-12-23 本人「あまり目立ってない」） */
  trioWeight: 1.8,
  /** 言いがかり：信用の下がり方（強さ 1 あたり、女性・男性）と警戒の上がり方 */
  accuseTrust: { f: 14, m: 8 },
  accuseWary: 10,
  /** 晴らさなくても、日ごとに少しずつ戻る（3 日で半分） */
  accuseFade: 1 / 6,
  accuseFadeDays: 3,
  /** 前の場面が終わってから次を始めるまで（simTime） */
  gap: 45_000,
  /** 部屋へ来る約束の待ち時間（simTime） */
  visitWait: 110_000,
} as const;

// ---------------- 台本の形 ----------------

export interface DramaLine { s: string; t?: string; e?: string; k?: string; n?: number; if?: string[] }
export type DramaFx = (string | number)[];
export interface DramaAfter { who: string; tone?: AfterTone; lines?: AfterText[]; k?: string; if?: string[] }
export interface DramaOption { label: string; lines: DramaLine[]; fx?: DramaFx[]; after?: DramaAfter[] }
interface RoleDef { by?: 'wv' | 'rv' | 'keep' | 'lover'; not?: NpcId[]; from?: NpcId[]; /** いなくてもよい役（その人の選択肢だけ消える） */ opt?: boolean }
export interface DramaScene {
  id: string;
  kind: 'trouble' | 'good' | 'link' | 'visit';
  title: string;
  roles?: Record<string, RoleDef>;
  rooms: { L?: string[]; P?: string[] };
  time?: 'night' | 'wear';
  when?: {
    from?: string[]; minDay?: number; /** 主人公を入れて、これだけ残っている間だけ（人数を言う台詞が合わなくなる） */ minAlive?: number; w?: number; prio?: number; noFlag?: string[]; needs?: string[]; hero?: 'm' | 'f'; maxv?: boolean;
    invite?: boolean; soft?: boolean; light?: boolean; notlover?: NpcId; lover?: boolean; predict?: boolean; times?: number; after?: boolean; free?: boolean;
    queue?: boolean; queueflag?: string; fallen?: boolean; wing?: Wing; talked?: string; heroFree?: boolean; rich?: number; fam?: string;
    /** この役の人たち（hero も書ける）が前の夜、生活棟にいた時だけ（core/lastNight.ts） */
    slept?: string[];
    /** この役の人たち（hero も書ける）が前の夜、同じ棟にいた時だけ。「昨日」見聞きした・頼まれた話に付ける */
    near?: string[];
  };
  with?: Record<string, 'home' | 'here'>;
  crowd?: [string, number];
  rumor?: string;
  pre: DramaLine[];
  q?: string;
  options: DramaOption[];
  fx?: DramaFx[];
  after?: DramaAfter[];
  exit?: boolean;
}
export interface DramaBark { id: string; who: NpcId; to: 'V' | 'woman' | 'any'; a: string; b: Partial<Record<NpcId | '*', string>>; minDay?: number; minAlive?: number; wing?: Wing }

const D = raw as unknown as {
  ui: Record<string, string>; wait: AfterText[]; barks: DramaBark[]; scenes: DramaScene[];
  tables: Record<string, Record<string, DramaLine[]>>;
  after: Record<string, Record<string, { lines: AfterText[]; tone?: AfterTone }>>;
  fx: Record<string, Record<string, DramaFx[]>>;
};
export const DRAMA_SCENES: readonly DramaScene[] = D.scenes;
export const DRAMA_UI = D.ui;
export const DRAMA_DATA = D;
const BY_ID = new Map(D.scenes.map((x) => [x.id, x]));
export const dramaById = (id: string): DramaScene | undefined => BY_ID.get(id);

// ---------------- 状態 ----------------

export type Vars = Record<string, NpcId>;
export interface DramaStage {
  day: number; id: string; wing: Wing; room: string; vars: Vars;
  /** 前の場面の日（台詞の「さっき／昨日／この前」） */
  since?: number;
  /** 専用の枠を使ったか */
  slot?: boolean;
  /** その場に立つ人（ほかの出来事と重ねないために見る） */
  cast?: NpcId[];
  told?: boolean; done?: boolean;
  /** 棟が替わって起こせなくなった時に、予約へ戻す分 */
  q?: DramaQueue;
}
export interface DramaQueue { id: string; vars: Vars; made: number; when: string; at: number }
export interface DramaState {
  today?: DramaStage;
  /** 枠を使わない続き（同じ日の夜・答え合わせ） */
  extra?: DramaStage;
  /** 枠を使った日 */
  slotDay?: number;
  /** その日の枠を開ける時間帯 */
  openDay?: number; openLate?: boolean;
  queue: DramaQueue[];
  /** 起きた回数 */
  count: Record<string, number>;
  log: { day: number; id: string; kind: 'trouble' | 'good' | 'light' }[];
  /** レックスに絡まれた人（順） */
  victims: NpcId[];
  /** 言いがかり：人ごとに動いた信用と警戒 */
  accuse?: { day: number; by: Partial<Record<NpcId, [trust: number, wary: number]>>; faded: number; fadeDay: number; cleared?: boolean };
  clues: string[];
  proof: number;
  guess?: { kind: string; day: number; n: number };
  /** 部屋で待っている人 */
  visit?: { id: string; npc: NpcId; vars: Vars; until: number; day: number };
  /** ワットが付きまとわない日（この日まで）・もう付きまとわない */
  rest?: number;
  stopped?: boolean;
  /** 自分の部屋から出られない人（競技と食事のほか） */
  confine?: { npc: NpcId; day: number };
  /** 今日済ませた場面に出た人（同じ2人の出来事を、同じ日にもう一度並べない） */
  beenDay?: number;
  been?: NpcId[][];
  /** 最後の場面が終わった時刻 */
  endAt?: number;
  /** 普段の一言：その日に言った数と、もう言った物 */
  bark?: { day: number; n: Partial<Record<NpcId, number>>; used: string[] };
  /** ワットの待ち：その日の回数と、大会で待った日の数 */
  wait?: { day: number; n: number; days: number };
}

export function dramaOf(s: GameState): DramaState {
  const d = (s.drama ??= { queue: [], count: {}, log: [], victims: [], clues: [], proof: 0 });
  d.queue ??= []; d.count ??= {}; d.log ??= []; d.victims ??= []; d.clues ??= []; d.proof ??= 0;
  return d;
}

// ---------------- 台詞の条件と置き換え ----------------

export interface DramaCtx {
  vars: Vars; wing: Wing; room: string;
  /** その場にいる人（駆けつけた人も） */
  here: NpcId[];
  since?: number;
  coin?: boolean;
  id: string;
}

export const ctxOf = (st: DramaStage, here: NpcId[]): DramaCtx => ({ vars: st.vars, wing: st.wing, room: st.room, here, since: st.since, id: st.id });

/** 役の文字か id を、実際の人に */
export const whoIs = (x: string, vars: Vars): NpcId | undefined => (/^[A-Z][A-Z]?$/.test(x) ? vars[x] : (x as NpcId));

const mainDone = (s: GameState): boolean => !!s.today.mainRanking?.length;
/** 主人公が約束を破ったことがあるか */
const heroBroke = (s: GameState): boolean => s.deals.some((d) => d.status === 'broken' && (d.performer ? d.performer === 'hero' : d.from === 'hero' || d.to === 'hero'));
/** 主人公の今日の順位（1〜）と人数 */
function heroRank(s: GameState): { rank: number; n: number } | null {
  const r = s.today.mainRanking ?? [];
  const i = r.indexOf('hero');
  return i < 0 ? null : { rank: i + 1, n: r.length };
}
const helpedCount = (s: GameState): number => scenesOf(s).troubleSolved?.length ?? 0;
/** 予想の答え合わせ（アレンはいつもチーム戦、ユリアはいつも騙し合い） */
function hit(s: GameState, who: 'A' | 'Y' | 'H'): boolean {
  const g = dramaOf(s).guess;
  if (!g) return false;
  const ans = PREDICT_KINDS[mainOf(s, g.day)];
  return ans === (who === 'A' ? 'team' : who === 'Y' ? 'lie' : g.kind);
}

export function dramaCond(s: GameState, c: string, x: DramaCtx): boolean {
  if (c.startsWith('!')) return !dramaCond(s, c.slice(1), x);
  const [op, a, b] = c.split(':');
  switch (op) {
    case 'm': case 'f': return s.hero.gender === op;
    case 'living': case 'prison': return x.wing === op;
    case 'crowd': return x.here.some((n) => !Object.values(x.vars).includes(n) && n !== MONICA);
    case 'bad': return heroBroke(s);
    case 'good': return !heroBroke(s);
    case 'top': case 'mid': case 'low': {
      const r = heroRank(s);
      if (!r) return op === 'mid';
      const third = r.rank <= Math.ceil(r.n / 3) ? 'top' : r.rank > r.n - Math.ceil(r.n / 3) ? 'low' : 'mid';
      return op === third;
    }
    case 'win': return !!x.coin;
    case 'lose': return !x.coin;
    case 't1': case 't2': case 't3': return Math.min(3, (dramaOf(s).count[x.id] ?? 0) + 1) === Number(op[1]);
    case 'third': return (dramaOf(s).guess?.n ?? 1) >= 3;
    case 'hitA': case 'hitY': case 'hitH': return hit(s, op[3] as 'A' | 'Y' | 'H');
    case 'helped': return helpedCount(s) > 0;
    case 'trusted': case 'distrusted': {
      const n = x.vars.X;
      const ok = !!n && rel(s, n, 'hero').trust >= 38 && !(dramaOf(s).accuse && !dramaOf(s).accuse!.cleared);
      return op === 'trusted' ? ok : !ok;
    }
    case 'lover': { const n = whoIs(a, x.vars); return !!n && loverOf(s) === n; }
    case 'has': return wingNpcs(s).includes(a as NpcId);
    case 'is': return b ? whoIs(a, x.vars) === x.vars[b] : x.here.includes(a as NpcId);
    case 'role': { const n = whoIs(a, x.vars); return !!n && b.split('|').includes(n); }
    default: throw new Error(`drama cond ${c}`);
  }
}

export const condsOk = (s: GameState, cs: string[] | undefined, x: DramaCtx): boolean => (cs ?? []).every((c) => dramaCond(s, c, x));

/** 台詞の自前の印を解く（{V} などの役・［男|女］・{room} など）。残りの {short:…}・{player} は出す時に fillLine が埋める */
export function dramaText(s: GameState, t: string, x: DramaCtx): string {
  const ago = s.day - (x.since ?? s.day);
  const m = Math.floor(clockMinutes(s));
  const en = getLang() !== 'ja', rank = heroRank(s)?.rank;
  const map: Record<string, string> = {
    room: roomTitle(s, x.room), place: roomTitle(s, x.room),
    ago: en ? (ago <= 0 ? 'earlier' : ago === 1 ? 'yesterday' : 'the other day') : ago <= 0 ? 'さっき' : ago === 1 ? '昨日' : 'この前',
    ago0: en ? (s.day <= 1 ? 'earlier' : 'yesterday') : s.day <= 1 ? 'さっき' : '昨日',
    clock: en ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${Math.floor(m / 60)}時${String(m % 60).padStart(2, '0')}分`, rank: rank ? rankWord(rank) : '', helped: String(helpedCount(s)),
  };
  return lineText(t)
    .replace(/\[([^\[\]|]*)\|([^\[\]|]*)\]/g, (_, a: string, b: string) => (s.hero.gender === 'f' ? b : a))
    .replace(/\{([A-Z][A-Z]?)\}/g, (all, r: string) => (x.vars[r] ? `{short:${x.vars[r]}}` : all))
    // 英語で文の頭に来た時は、大文字で始める
    .replace(/(^["(]?|[.!?] )?\{(room|place|ago0|ago|clock|rank|helped)\}/g, (_, head: string | undefined, k: string) => (head === undefined ? map[k] : head + map[k].charAt(0).toUpperCase() + map[k].slice(1)));
}

/** 絵の無い表情の代わり（通常の顔に戻ると、泣く・笑う場面で気持ちが消えるため） */
const FACE_ALT: Partial<Record<string, string[]>> = {
  npc_03_kurose: ['resolve', 'sp_flustered'], npc_05_shiraishi: ['sp_flustered'], npc_06_kiryu: ['cry', 'laugh', 'resolve'],
  npc_07_tachibana: ['cry', 'laugh', 'resolve'], npc_09_asahina: ['laugh', 'resolve'],
};
const ALT: Record<string, string> = { cry: 'sad', laugh: 'smile', resolve: 'normal', sp_flustered: 'surprise' };
const faceOf = (who: string, e?: string): string | undefined => (e && FACE_ALT[who]?.includes(e) ? ALT[e] : e);

export interface PlayLine { s: string; t: string; e?: string }

/** 表の一言（人ごと。無ければ共通）。表の中の行は、ほかの人の返しを含むことがある */
export function tableLines(s: GameState, key: string, who: NpcId, x: DramaCtx): PlayLine[] {
  const T = D.tables[key] ?? {};
  return (T[who] ?? T['*'] ?? []).filter((l) => condsOk(s, l.if, x)).map((l) => ({ s: l.s ? whoIs(l.s, x.vars) ?? l.s : who, t: dramaText(s, l.t ?? '', x), e: l.e })).map((l) => ({ ...l, e: faceOf(l.s, l.e) }));
}
export const inTable = (key: string, who: NpcId): boolean => !!D.tables[key]?.[who];

/** 1 行を、いまの状況で台詞に（条件に合わなければ空） */
export function dramaSay(s: GameState, l: DramaLine, x: DramaCtx): PlayLine[] {
  if (!condsOk(s, l.if, x)) return [];
  const who = whoIs(l.s, x.vars) ?? l.s;
  if (l.k) return tableLines(s, l.k, who as NpcId, x);
  return [{ s: who, t: dramaText(s, l.t ?? '', x), e: faceOf(who, l.e) }];
}

/** その場の人（話の中心の人を除く）の一言を n 人まで */
export function voices(s: GameState, key: string, n: number, x: DramaCtx, main: readonly NpcId[]): PlayLine[] {
  const who = x.here.filter((id) => !main.includes(id) && inTable(key, id) && tableLines(s, key, id, x).length);
  return Rng.derive(s.seed, `dv:${x.id}:${key}`).shuffle([...who]).slice(0, n).flatMap((id) => tableLines(s, key, id, x));
}

// ---------------- 役を決める ----------------

const inWing = (s: GameState): Set<NpcId> => new Set(wingNpcs(s));

/** 今ほかの出来事に使われている人（その日の「話し込む 2 人」・困っている人） */
function taken(s: GameState, fallen = false): Set<NpcId> {
  const out = new Set<NpcId>();
  // 親しい人が脱落した翌日に一人で過ごす人は、その脱落の話の場面にだけ出る
  const m = fallen ? null : aloneToday(s);
  if (m) out.add(m);
  const t = troubledNpc(s);
  if (t) out.add(t);
  const st = scenesOf(s).staged;
  if (st?.day === s.day && !st.done) for (const n of st.members ?? [st.a, st.b]) out.add(n);
  return out;
}

/** ワットの付きまとう相手（ココが基本、いなければモニカ） */
export function wattTarget(s: GameState, rng?: Rng): NpcId | null {
  const here = inWing(s);
  const c = here.has(COCO), m = here.has(MONICA);
  if (c && m) return (rng ?? Rng.derive(s.seed, `wattv:${s.day}`)).next() < DRAMA.cocoRate ? COCO : MONICA;
  return c ? COCO : m ? MONICA : null;
}

/** 次にレックスに絡まれうる人（1 大会 maxVictims 人まで・同じ人が続かない） */
function rexPool(s: GameState, not: readonly NpcId[] = []): NpcId[] {
  const d = dramaOf(s);
  const here = inWing(s);
  const last = d.victims[d.victims.length - 1];
  const known = new Set(d.victims);
  const lv = loverOf(s);
  return REX_TARGETS.filter((n) => here.has(n) && !not.includes(n) && n !== last && n !== lv && (known.size < DRAMA.maxVictims || known.has(n)));
}

/**
 * その場面に出る人を決める。keep＝前の場面の人を引き継ぐ。決められなければ null。
 * busy の人（ほかの出来事に出ている）は、話す役に使わない
 */
export function castScene(s: GameState, sc: DramaScene, given: Vars, rng: Rng): Vars | null {
  const here = inWing(s);
  const wing = heroWing(s);
  const w = sc.when ?? {};
  const busy = taken(s, !!w.fallen);
  const vars: Vars = { ...given };
  const lv = loverOf(s);
  const used = new Set<NpcId>();
  for (const r of w.from ?? []) if (r.length > 2) used.add(r as NpcId);
  for (const [k, def] of Object.entries(sc.roles ?? {})) {
    let pick: NpcId | null | undefined;
    if (def.by === 'keep') pick = given[k] ?? given.V;
    else if (def.by === 'wv') pick = wattTarget(s, rng);
    else if (def.by === 'lover') pick = lv;
    else if (def.by === 'rv') { const pool = rexPool(s, def.not); pick = pool.length ? rng.pick(pool) : null; }
    else {
      const pool = (def.from ?? []).filter((n) => here.has(n) && (!used.has(n) || def.from!.length === 1) && !Object.entries(vars).some(([r, v]) => r !== k && v === n && sc.roles?.[r]) && !busy.has(n));
      pick = pool.length ? rng.pick(pool) : null;
    }
    if (!pick || !here.has(pick)) { if (def.opt) { delete vars[k]; continue; } return null; }
    vars[k] = pick;
    used.add(pick);
  }
  // いなくなった人の話（いちばん最近の人）
  if (w.fallen) { const D = lastFallen(s); if (!D) return null; vars.D = D; }
  const room = (sc.rooms[wing === 'prison' ? 'P' : 'L'] ?? []).length > 0;
  if (sc.kind !== 'visit' && !room) return null;
  const on = stageOf(sc, vars);
  if (on.some((n) => !here.has(n) || busy.has(n))) return null;
  // 今日の「話し込む2人」が済んだ後でも、同じ2人をもう一度並べない（前の場面の続きは別）
  const st = scenesOf(s).staged;
  if (!w.queue && st?.day === s.day && on.filter((n) => (st.members ?? [st.a, st.b]).includes(n)).length > 1) return null;
  if (new Set(on).size !== on.length) return null;
  for (const n of w.needs ?? []) { const id = whoIs(n, vars); if (!id || !here.has(id)) return null; }
  for (const [r, how] of Object.entries(sc.with ?? {})) if (how === 'home') { const id = whoIs(r, vars); if (!id || !isPrivateRoom(homeOf(s, id))) return null; }
  for (const r of w.slept ?? []) { const id = r === 'hero' ? r : whoIs(r, vars); if (!id || !sleptLiving(s, id)) return null; }
  if (w.near) {
    const ids = w.near.map((r) => (r === 'hero' ? r : whoIs(r, vars)));
    if (ids.some((id) => !id) || !sameWingLastNight(s, ids as (NpcId | 'hero')[])) return null;
  }
  if (w.invite && !isPrivateRoom(homeOf(s, whoIs(w.from![0], vars)!))) return null;
  if (w.maxv && !(vars.V && (rexPool(s).includes(vars.V)))) return null;
  return vars;
}

/** その場に立っている人（話す人と、with が here の人） */
export function stageOf(sc: DramaScene, vars: Vars): NpcId[] {
  const out: NpcId[] = [];
  for (const r of [...(sc.when?.from ?? []), ...Object.entries(sc.with ?? {}).filter(([, h]) => h === 'here').map(([k]) => k)]) {
    const id = whoIs(r, vars);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

const mainAhead = (s: GameState): number => (mainDone(s) ? s.day + 1 : s.day);

/** 残っている人数（主人公を入れて） */
const aliveCount = (s: GameState): number => Object.values(s.actors).filter((a) => a?.alive).length;

/** 日・性別・印などの条件（役は見ない） */
export function whenOk(s: GameState, sc: DramaScene): boolean {
  const w = sc.when ?? {};
  const d = dramaOf(s);
  const wing = heroWing(s);
  if ((w.minDay ?? 1) > s.day || (w.minAlive ?? 0) > aliveCount(s)) return false;
  if (w.hero && w.hero !== s.hero.gender) return false;
  if (w.wing && w.wing !== wing) return false;
  if (w.noFlag?.some((f) => s.flags[f] !== undefined)) return false;
  if (w.notlover && loverOf(s) === w.notlover) return false;
  if (w.soft && loverOf(s)) return false;
  if (w.heroFree && loverOf(s)) return false;
  if (w.lover && !loverOf(s)) return false;
  if (w.fam && s.flags[`dr_fam_${w.fam}`] !== undefined) return false;
  if (w.fallen && !lastFallen(s)) return false;
  if (w.after && !(mainDone(s) && heroRank(s))) return false;
  if (w.predict && !PREDICT_KINDS[mainOf(s, mainAhead(s))]) return false;
  if (w.queueflag && !(typeof s.flags[w.queueflag] === 'number' && (s.flags[w.queueflag] as number) < s.day)) return false;
  if (w.talked) { const id = whoIs(w.talked, { M: MONICA }); if (!id || !heroTalked(s, id)) return false; }
  if (w.rich) { const id = whoIs(w.from![0], {}); if (!id || s.actors[id].pieces < w.rich) return false; }
  if (sc.id === 'R6' && (d.proof < 2 || s.flags.dr_r6 !== undefined)) return false;
  if ((d.count[sc.id] ?? 0) >= (w.times ?? 1)) return false;
  return true;
}
/** いちばん最近に脱落した NPC */
export function lastFallen(s: GameState): NpcId | null {
  const out = Object.values(s.actors).filter((a) => a && !a.alive && a.id !== 'hero' && a.eliminatedDay).sort((a, b) => b.eliminatedDay! - a.eliminatedDay!)[0];
  return (out?.id as NpcId) ?? null;
}
/** 主人公がその人と 1 対 1 で話したことがあるか（あいさつの記録。ui/talk.ts） */
const heroTalked = (s: GameState, id: NpcId): boolean => Object.keys(s.flags).some((k) => k.startsWith('greet:') && k.endsWith(`:${id}`)) || friendOf(s, id) > 0;

/** その場面を始められる時間か */
export function hourOk(s: GameState, sc: DramaScene): boolean {
  if (sc.time === 'night') return s.phase === 'night';
  if (sc.time === 'wear') return s.phase === 'night' && clockMinutes(s) >= CLOCK.nightwear + 20;
  return true;
}

// ---------------- その日の場面を選ぶ ----------------

const kindOf = (sc: DramaScene): 'trouble' | 'good' | 'light' => (sc.when?.soft || sc.when?.light ? 'light' : sc.kind === 'good' || ['H1b', 'H4', 'H8'].includes(sc.id) ? 'good' : 'trouble');

/** 続きの予約が、もう起こしてよい時か */
function queueDue(s: GameState, q: DramaQueue): boolean {
  if (q.when === 'night') return s.day === q.made && s.phase === 'night' && s.simTime - q.at > DRAMA.gap;
  if (q.when === 'morning') return s.day > q.made;
  if (q.when === 'main') return !!dramaOf(s).guess && dramaOf(s).guess!.day === s.day && mainDone(s);
  return s.day >= q.made + Number(q.when);
}
/** 予約の期限（過ぎたら消える） */
function queueDead(s: GameState, q: DramaQueue): boolean {
  if (q.when === 'night') return s.day > q.made;
  if (q.when === 'morning') return s.day > q.made + 2;
  if (q.when === 'main') return s.day > (dramaOf(s).guess?.day ?? 0);
  return s.day > q.made + Number(q.when) + (CLEARING.includes(q.id) ? 6 : 2);
}
/** 疑いを晴らすまでの続き物 */
const CLEARING = ['M3', 'M3f', 'M4a', 'M4'];
/**
 * 晴らす道が途中で切れないように：疑われたままで、続きの予約が残っていなければ（夜に別の棟へ移って場面を逃した等）、
 * 手がかりを探す所からもう一度予約する
 */
function keepClearing(s: GameState): void {
  const d = dramaOf(s);
  if (!d.accuse || d.accuse.cleared || d.accuse.day >= s.day) return;
  if (d.queue.some((q) => CLEARING.includes(q.id)) || [d.today, d.extra].some((x) => x && !x.done && CLEARING.includes(x.id))) return;
  queueDrama(s, d.count.M4a ? 'M4' : 'M4a', '0', {});
}
/** 専用の枠を使わない続き（同じ日の夜・予想の答え合わせ） */
const isFree = (q: DramaQueue): boolean => q.when === 'night' || !!dramaById(q.id.split('|')[0])?.when?.free;

/** 予約から場面を作る（候補が複数なら、始められる物の中から） */
function fromQueue(s: GameState, q: DramaQueue, rng: Rng): { sc: DramaScene; vars: Vars } | null {
  for (const id of rng.shuffle(q.id.split('|')).sort((a, b) => Number(b === 'R6') - Number(a === 'R6'))) {
    const sc = dramaById(id);
    if (!sc || !whenOk(s, sc)) continue;
    const vars = castScene(s, sc, q.vars, rng);
    if (vars) return { sc, vars };
  }
  return null;
}

function stage(s: GameState, sc: DramaScene, vars: Vars, rng: Rng, more: Partial<DramaStage>): DramaStage {
  const wing = heroWing(s);
  const rooms = sc.rooms[wing === 'prison' ? 'P' : 'L'] ?? [];
  return { day: s.day, id: sc.id, wing, room: rng.pick(rooms), vars, cast: stageOf(sc, vars), ...more };
}

/** 揉め事がまだ起こせるか・次は良い出来事の番か */
export function dramaTurn(s: GameState): { trouble: boolean; mustGood: boolean } {
  const log = dramaOf(s).log;
  const heavy = log.filter((x) => x.kind !== 'light');
  const last2 = heavy.slice(-2);
  return { trouble: log.filter((x) => x.kind === 'trouble').length < DRAMA.maxTrouble, mustGood: last2.length === 2 && last2.every((x) => x.kind === 'trouble') };
}

/** その場面に、まだ姿を見せていないワット・レックス・モニカが出るか */
const shows = (sc: DramaScene, vars: Vars, n: NpcId): boolean => stageOf(sc, vars).includes(n) || (sc.id[0] === 'W' && n === WATT) || (sc.id[0] === 'R' && n === REX);

/** 今日の枠の場面（まだ決まっていなければ決める）。起こせる物が無ければ undefined */
function pickToday(s: GameState): DramaStage | undefined {
  const d = dramaOf(s);
  const rng = Rng.derive(s.seed, `drama:${s.day}:${heroWing(s)}:${s.phase}`);
  const { trouble, mustGood } = dramaTurn(s);
  const due = d.queue.filter((q) => !isFree(q) && queueDue(s, q))
    .map((q) => ({ q, hit: fromQueue(s, q, rng) }))
    .filter((x): x is { q: DramaQueue; hit: { sc: DramaScene; vars: Vars } } => !!x.hit)
    .filter(({ hit }) => (hit.sc.when?.prio ?? 0) >= 3 || kindOf(hit.sc) !== 'trouble' || (!mustGood && trouble))
    .sort((a, b) => (b.hit.sc.when?.prio ?? 0) - (a.hit.sc.when?.prio ?? 0) || a.q.made - b.q.made);
  if (due.length) {
    const { q, hit } = due[0];
    d.queue = d.queue.filter((x) => x !== q);
    return stage(s, hit.sc, hit.vars, rng, { slot: true, since: q.made, q });
  }
  const pool: { sc: DramaScene; vars: Vars; w: number }[] = [];
  for (const sc of D.scenes) {
    if (sc.kind === 'link' || sc.kind === 'visit' || sc.when?.queue || !whenOk(s, sc)) continue;
    // 夜の場面は、その日の夜までに起こせる時だけ
    const k = kindOf(sc);
    if (k === 'trouble' && (!trouble || mustGood)) continue;
    const vars = castScene(s, sc, {}, rng);
    if (vars) pool.push({ sc, vars, w: (sc.when?.w ?? 1) * (k === 'good' ? DRAMA.goodWeight : 'WRM'.includes(sc.id[0]) ? DRAMA.trioWeight : 1) });
  }
  if (!pool.length) return undefined;
  let list = pool;
  if (mustGood) { const g = pool.filter((p) => kindOf(p.sc) === 'good'); if (g.length) list = g; }
  else if (s.day <= DRAMA.introDay) {
    const here = inWing(s);
    const fresh = [WATT, REX, MONICA].filter((n) => here.has(n) && !d.log.some((x) => x.kind !== 'good' && dramaSeen(x.id, n)));
    const g = pool.filter((p) => kindOf(p.sc) === 'trouble' && fresh.some((n) => shows(p.sc, p.vars, n)));
    if (g.length) list = g;
  }
  let r = rng.next() * list.reduce((a, p) => a + p.w, 0);
  const hitP = list.find((p) => (r -= p.w) <= 0) ?? list[list.length - 1];
  return stage(s, hitP.sc, hitP.vars, rng, { slot: true });
}
/** 記録の場面に、その人が出ていたか（場面の記号で） */
const dramaSeen = (id: string, n: NpcId): boolean => id[0] === (n === WATT ? 'W' : n === REX ? 'R' : 'M') || (dramaById(id)?.when?.from ?? []).includes(n);

/**
 * いま起こす場面。枠を使わない続きが先。主人公の棟が替わったら、起こせる物に選び直す。
 * 朝に開くか、試合の後に開くかは日ごとに決める（毎日同じ時刻に起きない）
 */
export function todaysDrama(s: GameState): DramaStage | undefined {
  if (!pairTime(s)) return undefined;
  const d = dramaOf(s);
  const wing = heroWing(s);
  if (d.queue.some((q) => queueDead(s, q))) d.queue = d.queue.filter((q) => !queueDead(s, q));
  keepClearing(s);
  if (d.extra && (d.extra.day !== s.day || d.extra.done || !stillOk(s, d.extra))) d.extra = undefined;
  if (d.today && !d.today.done && (d.today.day !== s.day || !stillOk(s, d.today))) {
    // 起こせなくなった：続き物なら予約に戻し、その日の枠を開け直す
    if (d.today.q) d.queue.push(d.today.q);
    if (d.today.day === s.day) d.slotDay = undefined;
    d.today = undefined;
  }
  if (d.extra) return d.extra;
  const free = d.queue.find((q) => isFree(q) && queueDue(s, q));
  if (free) {
    const rng = Rng.derive(s.seed, `dramaQ:${s.day}:${free.id}`);
    const x = fromQueue(s, free, rng);
    if (x) {
      d.queue = d.queue.filter((q) => q !== free);
      d.extra = stage(s, x.sc, x.vars, rng, { since: free.made });
      return d.extra;
    }
  }
  if (d.today && !d.today.done) return d.today;
  if (d.slotDay === s.day) return undefined;
  if (d.openDay !== s.day) { d.openDay = s.day; d.openLate = Rng.derive(s.seed, `dramaOpen:${s.day}`).next() < 0.55; }
  if (d.openLate && s.phase === 'morning' && wing === 'living') return undefined;
  const st = pickToday(s);
  // 起こせる物が無い時は、次の時間帯にもう一度選ぶ
  if (!st) return undefined;
  d.today = st;
  d.slotDay = s.day;
  return st;
}

/** 選んだ場面が、まだ起こせるか（棟が同じ・出る人がいる） */
function stillOk(s: GameState, st: DramaStage): boolean {
  if (st.wing !== heroWing(s)) return false;
  const here = inWing(s);
  const sc = dramaById(st.id);
  return !!sc && !!ROOMS[st.room] && [...stageOf(sc, st.vars), ...Object.keys(sc.roles ?? {}).filter((r) => !sc.roles![r].opt || st.vars[r]).map((r) => st.vars[r])].every((n) => !!n && here.has(n));
}

/** 出来事としての誘い（モニカ・セリーヌ・ランスなど）が今日ある人か。ふつうの「2 人で話そう」と重ねないために見る */
export function dramaInviteToday(s: GameState, npc: NpcId): boolean {
  const d = s.drama;
  if (!d) return false;
  if (d.visit?.npc === npc) return true;
  return [d.today, d.extra].some((st) => {
    if (!st || st.day !== s.day || st.done) return false;
    const sc = dramaById(st.id);
    return !!sc?.when?.invite && whoIs(sc.when.from![0], st.vars) === npc;
  });
}

// ---------------- 選んだ結果 ----------------

/** 台詞の前に決まる物：運・呼んだ人・いちばん親しい人 */
export function prepareOption(s: GameState, opt: Pick<DramaOption, 'fx'>, x: DramaCtx): void {
  if (opt.fx?.some((f) => f[0] === 'coin')) x.coin = Rng.derive(s.seed, `dcoin:${x.id}:${s.day}`).next() < 0.5;
  if (opt.fx?.some((f) => f[0] === 'best')) {
    const b = wingNpcs(s).filter((n) => n !== REX).sort((a, c) => friendOf(s, c) + rel(s, c, 'hero').like - friendOf(s, a) - rel(s, a, 'hero').like || a.localeCompare(c))[0];
    if (b) x.vars.B = b;
  }
}

/** その選択肢が選べるか（呼ぶ人がいる・払う分がある） */
export function optionOpen(s: GameState, opt: DramaOption, vars: Vars): { ok: boolean; need?: number } {
  const role = /\{([A-Z])\}/.exec(opt.label)?.[1];
  if (role && !vars[role]) return { ok: false };
  for (const f of opt.fx ?? []) {
    if (f[0] === 'need' && !wingNpcs(s).includes(f[1] as NpcId)) return { ok: false };
    if (f[0] === 'needpay' && s.actors.hero.pieces < (f[1] as number)) return { ok: false, need: f[1] as number };
  }
  return { ok: true };
}

const women = (id: NpcId): boolean => NPC_BY_ID[id]?.gender === 'f';

export interface DramaResult { min: number; visit?: string; exit?: boolean }

/** 効き目を反映する。返すのは、画面側で進める物（時間・部屋へ行く約束・廊下へ出る） */
export function applyDrama(s: GameState, fx: readonly DramaFx[], x: DramaCtx, main: readonly NpcId[]): DramaResult {
  const d = dramaOf(s);
  const out: DramaResult = { min: 0 };
  const rng = Rng.derive(s.seed, `dfx:${x.id}:${s.day}`);
  const wing = wingNpcs(s);
  const speaker = main[0];
  const targets = (r: string): NpcId[] => {
    if (r === 'all') return wing.filter((n) => n !== speaker);
    if (r === 'women') return wing.filter((n) => women(n) && n !== speaker);
    if (r === 'men') return wing.filter((n) => !women(n) && n !== speaker);
    const id = whoIs(r, x.vars);
    return id && s.actors[id]?.alive ? [id] : [];
  };
  let rolled: boolean | null = null;
  for (const f of fx) {
    const [op, a, b] = f as [string, string, number];
    switch (op) {
      case 'f': case 't': case 'h': case 'wary': case 'debt': {
        if (typeof f[3] === 'string' && !dramaCond(s, f[3], x)) break;
        for (const id of targets(a)) {
          if (op === 'f') lifeFriend(s, id, b, `drama:${x.id}:${s.day}:${id}`);
          else adjustRel(s, id, 'hero', { [op === 't' ? 'trust' : op === 'h' ? 'hostility' : op]: b });
        }
        break;
      }
      case 'h2': { const [p, q] = [whoIs(a, x.vars), whoIs(String(f[2]), x.vars)]; if (p && q) adjustRel(s, p, q, { hostility: f[3] as number }); break; }
      case 'bond': { const [p, q] = [whoIs(a, x.vars), whoIs(String(f[2]), x.vars)]; const n = f[3] as number; if (p && q) { adjustRel(s, p, q, { like: n }); adjustRel(s, q, p, { like: n }); } break; }
      case 'next': {
        const ok = f[3] === undefined || rng.next() < (f[3] as number);
        rolled = ok;
        if (ok) queueDrama(s, a, String(f[2]), x.vars);
        break;
      }
      case 'else': if (rolled === false) queueDrama(s, a, String(f[2]), x.vars); break;
      case 'gain': { const id = whoIs(String(f[2]), x.vars); const n = f[1] as unknown as number; if (id) transfer(s, id, 'hero', Math.min(n, s.actors[id].pieces), `drama:${x.id}`); break; }
      case 'pay': { const id = whoIs(String(f[2]), x.vars); const n = f[1] as unknown as number; if (id) transfer(s, 'hero', id, Math.min(n, s.actors.hero.pieces), `drama:${x.id}`); break; }
      case 'pay2': { const [p, q] = [whoIs(a, x.vars), whoIs(String(f[2]), x.vars)]; if (p && q) transfer(s, p, q, Math.min(f[3] as number, s.actors[p].pieces), `drama:${x.id}`); break; }
      case 'resp': for (const id of [...new Set([...main, ...x.here])]) addRespect(s, id, f[1] as unknown as number, `drama:${x.id}:${s.day}:${id}`); break;
      case 'min': out.min += f[1] as unknown as number; break;
      case 'accuse': accuse(s, f[1] as unknown as number); break;
      case 'clear': clearAccuse(s, (f[1] as unknown as number) ?? 1, x); break;
      case 'proof': {
        d.proof += (f[1] as unknown as number) ?? 1;
        // 証言が 2 つそろったら、被害を受けた人が皆の前で話す場面へ
        if (d.proof >= 2 && x.vars.V && s.flags.dr_r6 === undefined && !d.queue.some((q) => q.id.includes('R6'))) queueDrama(s, 'R6', '1', x.vars);
        break;
      }
      case 'flag': s.flags[a] = s.day; break;
      case 'clue': if (!d.clues.includes(a)) d.clues.push(a); break;
      case 'visit': out.visit = a; break;
      case 'guess': d.guess = { kind: a, day: mainAhead(s), n: (d.count[x.id] ?? 0) + 1 }; break;
      case 'loselover': loseLover(s, whoIs(a, x.vars)); break;
      case 'rest': d.rest = s.day + 1; break;
      case 'endw': d.stopped = true; d.queue = d.queue.filter((q) => q.id[0] !== 'W'); break;
      case 'confine': d.confine = { npc: REX, day: s.day + 1 }; break;
      case 'caught': caught(s, x); break;
      case 'out': out.exit = true; break;
      default: break; // coin・best・call・need・needpay は場面の途中で済んでいる
    }
  }
  return out;
}

export function queueDrama(s: GameState, id: string, when: string, vars: Vars): void {
  const d = dramaOf(s);
  if (d.queue.some((q) => q.id === id)) return;
  if (d.stopped && id[0] === 'W') return;
  d.queue.push({ id, when, vars: { ...vars }, made: s.day, at: s.simTime });
}

/** 恋人との別れ（ワットの品を一緒に盛り上がった事が、恋人のココ・モニカに知れた時） */
function loseLover(s: GameState, id: NpcId | undefined): void {
  if (!id || loverOf(s) !== id || !s.lover) return;
  s.lover.id = undefined;
  if (s.trueAllies) s.trueAllies = s.trueAllies.filter((n) => n !== id);
  lifeFriend(s, id, -40, `dramaLose:${s.day}:${id}`);
}

/** 部屋から出てくる所を見られる：恋人がいれば必ず、いなければ親しい人が半分の確率で。次に話した時の一言になる */
function caught(s: GameState, x: DramaCtx): void {
  const host = whoIs(dramaById(x.id)?.when?.from?.[0] ?? '', x.vars) ?? x.vars.HO;
  if (!host) return;
  const T = D.after.caught;
  const here = wingNpcs(s).filter((n) => n !== host && T[n]);
  const lv = loverOf(s);
  const rng = Rng.derive(s.seed, `dcaught:${x.id}:${s.day}`);
  const who = lv && here.includes(lv) ? lv : rng.next() < 0.5 && here.length ? rng.shuffle([...here]).sort((a, b) => friendOf(s, b) - friendOf(s, a))[0] : null;
  if (!who) return;
  const row = T[who];
  noteAfter(s, who, { id: `drama:caught`, tone: row.tone ?? 'awkward', lines: row.lines.map(([t, e]) => [dramaText(s, t, { ...x, vars: { ...x.vars, HO: host } }), e] as AfterText) });
}

// ---------------- モニカの言いがかり ----------------

/** 言いがかりが広まる：同じ棟の全員の信用が下がり、警戒が上がる。動かした分を人ごとに記録する（晴らせば戻る） */
function accuse(s: GameState, k: number): void {
  const d = dramaOf(s);
  s.flags.dr_accused ??= s.day;
  const A = (d.accuse ??= { day: s.day, by: {}, faded: 0, fadeDay: s.day });
  for (const n of wingNpcs(s)) {
    if (n === MONICA) continue;
    const r = rel(s, n, 'hero');
    const [t0, w0] = [r.trust, r.wary];
    const sway = loverOf(s) === n ? 0.4 : 1;
    adjustRel(s, n, 'hero', { trust: -Math.round((women(n) ? DRAMA.accuseTrust.f : DRAMA.accuseTrust.m) * k * sway), wary: Math.round(DRAMA.accuseWary * k * sway) });
    const cur = A.by[n] ?? [0, 0];
    A.by[n] = [cur[0] + r.trust - t0, cur[1] + r.wary - w0];
    if (k > 0.5) { const row = D.after.doubt[n]; if (row) noteAfter(s, n, { id: 'drama:doubt', tone: row.tone ?? 'light', lines: row.lines }); }
  }
}
/** 記録した分の part だけ戻す */
function giveBack(s: GameState, part: number): void {
  const A = dramaOf(s).accuse;
  if (!A) return;
  for (const [n, v] of Object.entries(A.by) as [NpcId, [number, number]][]) {
    if (!s.actors[n]?.alive) continue;
    adjustRel(s, n, 'hero', { trust: -Math.round(v[0] * part), wary: -Math.round(v[1] * part) });
  }
}
/** 疑いが晴れた：下がった分が戻り、疑っていた人が一言わびる */
function clearAccuse(s: GameState, k: number, x: DramaCtx): void {
  const A = dramaOf(s).accuse;
  if (!A || A.cleared) return;
  giveBack(s, Math.max(0, k - A.faded));
  A.cleared = true;
  s.flags.dr_cleared = s.day;
  for (const n of Object.keys(A.by) as NpcId[]) {
    if (!s.actors[n]?.alive) continue;
    const row = D.after.sorry[n];
    if (row) noteAfter(s, n, { id: 'drama:sorry', tone: row.tone ?? 'light', lines: row.lines.map(([t, e]) => [dramaText(s, t, x), e] as AfterText) });
  }
}
/** 晴らさないままでも、3 日かけて半分まで戻る（1 日に 1 回、棟の時間の始めに） */
export function fadeAccuse(s: GameState): void {
  const A = s.drama?.accuse;
  // モニカがもういない時は、晴らす相手がいないので最後まで戻す
  const end = s.actors[MONICA]?.alive ? DRAMA.accuseFade * DRAMA.accuseFadeDays : 1;
  if (!A || A.cleared || A.fadeDay >= s.day || A.faded >= end - 1e-6) return;
  A.fadeDay = s.day;
  A.faded += DRAMA.accuseFade;
  giveBack(s, DRAMA.accuseFade);
}

// ---------------- 場面の終わり ----------------

/** 選択の後の「最初の一言」を残す */
export function noteDramaAfter(s: GameState, after: readonly DramaAfter[] | undefined, x: DramaCtx): void {
  for (const a of after ?? []) {
    if (!condsOk(s, a.if, x)) continue;
    const who = whoIs(a.who, x.vars);
    if (!who || !s.actors[who]?.alive) continue;
    let row = a.k ? D.after[a.k]?.[who] ?? D.after[a.k]?.['*'] : undefined;
    // 呼んでも誰も来なかった時：来た人の名前が入る一言は使えないので、助けた時の一言にする
    if ((a.k === 'r_call' || a.k === 'r9call') && !x.vars.H) row = D.after.r_help[who] ?? row;
    const lines = a.lines ?? row?.lines;
    if (!lines) continue;
    noteAfter(s, who, { id: `drama:${x.id}`, tone: a.tone ?? row?.tone ?? 'light', lines: lines.map(([t, e]) => [dramaText(s, t, x), faceOf(who, e)] as AfterText) });
  }
}

/** 呼んだ人（役 role）の、呼ばれ方の表の効き目と一言 */
export function applyCall(s: GameState, key: string, who: NpcId, x: DramaCtx): void {
  const fx = D.fx[`${key}fx`]?.[who];
  if (fx) applyDrama(s, fx, x, []);
  const row = D.after[`${key}a`]?.[who];
  if (row) noteAfter(s, who, { id: `drama:${x.id}`, tone: row.tone ?? 'light', lines: row.lines.map(([t, e]) => [dramaText(s, t, x), e] as AfterText) });
}
/** 呼べる人：表に台詞があり、同じ棟にいて、その場面に出ていない人 */
export const callables = (s: GameState, key: string, x: DramaCtx, main: readonly NpcId[]): NpcId[] =>
  wingNpcs(s).filter((n) => inTable(key, n) && !main.includes(n) && !Object.values(x.vars).includes(n));

/** 場面を済ませる（数・記録・絡まれた人） */
export function finishDrama(s: GameState, st: DramaStage): void {
  const d = dramaOf(s);
  const sc = dramaById(st.id)!;
  st.done = true;
  d.count[st.id] = (d.count[st.id] ?? 0) + 1;
  d.endAt = s.simTime;
  if (d.beenDay !== s.day) { d.beenDay = s.day; d.been = []; }
  (d.been ??= []).push(st.cast ?? stageOf(sc, st.vars));
  if (sc.when?.fam) s.flags[`dr_fam_${sc.when.fam}`] = s.day;
  if (sc.when?.maxv && st.vars.V) d.victims.push(st.vars.V);
  if (st.slot) d.log.push({ day: s.day, id: st.id, kind: kindOf(sc) });
}

// ---------------- 普段の一言（場面にはしない。頭の上の吹き出しだけ） ----------------

export const BARK = { perDay: 3, gap: 40_000, near: 7 } as const;

/** 今日まだ言っていない、その人の一言。to は返す人 */
export function nextBark(s: GameState, who: NpcId, to: NpcId): { a: string; b?: string; id: string } | null {
  const d = dramaOf(s);
  if (d.bark?.day !== s.day) d.bark = { day: s.day, n: {}, used: d.bark?.used ?? [] };
  const B = d.bark;
  if ((B.n[who] ?? 0) >= BARK.perDay) return null;
  const wing = heroWing(s);
  const fit = D.barks.filter((x) => x.who === who && (x.minDay ?? 1) <= s.day && (x.minAlive ?? 0) <= aliveCount(s) && (!x.wing || x.wing === wing)
    && (x.to === 'any' ? to !== WATT || !!x.b[WATT] : !!x.b[to]));
  if (!fit.length) return null;
  const rng = Rng.derive(s.seed, `bark:${who}:${s.day}:${B.n[who] ?? 0}`);
  const fresh = fit.filter((x) => !B.used.includes(`${x.id}:${to}`) && !B.used.some((u) => u.startsWith(`${x.id}:`)));
  const pool = fresh.length ? fresh : fit.filter((x) => !B.used.includes(`${x.id}:${to}`));
  if (!pool.length) return null;
  const x = rng.pick(pool);
  B.n[who] = (B.n[who] ?? 0) + 1;
  B.used.push(`${x.id}:${to}`);
  const cx: DramaCtx = { vars: { V: to }, wing, room: s.actors[who].pos.room, here: [], id: x.id };
  const b = x.b[to] ?? x.b['*'];
  return { id: x.id, a: dramaText(s, x.a, cx), b: b && dramaText(s, b, cx) };
}

/** ワットが今日付きまとうか（休みの日・やめた後は付きまとわない） */
export function wattStalks(s: GameState): NpcId | null {
  const d = dramaOf(s);
  if (d.stopped || s.flags.dr_w7 !== undefined || (d.rest ?? 0) >= s.day) return null;
  if (typeof s.flags.watt_stopfollow === 'number' && s.day - (s.flags.watt_stopfollow as number) <= 1) return null;
  if (!inWing(s).has(WATT) || loverOf(s) === WATT) return null;
  return wattTarget(s);
}
/** 個室の前で待っている時に話しかけられた時の一言（日ごとに変わる） */
export function waitLine(s: GameState): AfterText {
  const d = dramaOf(s);
  if (d.wait?.day !== s.day) d.wait = { day: s.day, n: 0, days: (d.wait?.days ?? 0) + 1 };
  return D.wait[Math.min(d.wait.days, D.wait.length) - 1];
}
