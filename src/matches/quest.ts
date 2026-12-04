/**
 * DAY2 メインマッチ「クラウン・クエスト」（本人と ChatGPT の仕様 FALSE_CROWN_Quest_CC_v1、2026-12-03。docs/quest.md）。
 *
 * 11 人の個人戦・30 分。中央広場から A ストーリー・リカバリー／B シークレット・ルート／C シークレット・ウェイトの 3 室へ歩いて行き、
 * 3 つの鍵を取った順に順位が決まる（先着枠なし、全員取れる）。部屋の順は自由。端末は情報の整理だけで、調べる・実験・回答は部屋の中。
 *
 * - 問題は大会の始めに 1 度だけ作り、状態に丸ごと残す（quest_gen.ts）。ロードで作り直さない。
 * - 競技の時間は会場の時間（ui/games/questhall.ts）がこの tick を進める。主人公が抜けた後と、主人公のいない大会は、
 *   同じ考え方で画面なしに最後まで進める（'sim' の手）。移動は quest_places.ts の見積もり。
 * - 知識：事実（採点用、puzzle）と、各人のログ（自分で見た／聞いた／自分のメモ）を分ける。聞いた話の正誤は記録するが画面には出さない。
 * - CPU は正解や他人の秘密を見ない。見たもの・聞いたものだけで推理する（嘘を信じれば遅れる）。
 */
import { Rng, type RngState } from '../core/rng';
import { NPC_BY_ID, NEUTRAL_PERSONALITY, type CharId, type NpcId, type Personality, type Stats } from '../data/characters';
import { t } from '../i18n/i18n';
import CONF from '../data/quest.json';
import { skill, type MatchEngine } from './types';
import {
  A_EVENTS, B_COLORS, B_FULL, C_IDS, andBits, bEntry, bExit, bMaskOf, bMoveOk, bNeighbors, clueBits, clueHolds, countBits, fullBits, genQuest, orderOfBits, ruleOk,
  type AClue, type BRule, type QuestPuzzle,
} from './quest_gen';
import { A_DEVICE, A_POINTS, B_CELL, B_START, C_DEVICE, C_STATIONS, PLAZA_DOOR, PLAZA_START, Q_KEYS, Q_PLAZA, Q_ROOM, bTileOf, walkTiles, type Loc, type QKey } from './quest_places';

export const QUEST_ID = 'quest';
export const QC = CONF;
const AP = CONF.approved;
const PV = CONF.provisional;
const NP = CONF.npc;
export const DURATION_MS = AP.durationSec * 1000;
const NPC_SPEED = 2.1;
const HERO_STANDIN: Stats = { logic: 7, strategy: 7, memory: 7, negotiation: 7, acting: 6, observation: 7, luck: 5 };

// ---------------- 状態 ----------------

/** ログ 1 件。src：seen＝自分で見た、heard＝人から聞いた、note＝自分のメモ・予想 */
export interface QLog {
  id: number;
  t: number;
  r: QKey | 'K';
  src: 'seen' | 'heard' | 'note';
  from?: CharId;
  /** 言った人の主張：sure＝確認済み、guess＝予想 */
  sure?: boolean;
  /** A：絵の前後などの関係（探索点で見つけた物、または人の主張） */
  clue?: AClue;
  pt?: number;
  dud?: number;
  /** A：並び全部の主張（聞いた話）・自分の回答 */
  order?: number[];
  ok?: boolean;
  /** B：見た 1 歩（直前の数字 p、移動先の数字 n と色 c、成否）。who は歩いた人 */
  mv?: { p: number; n: number; c: number; ok: boolean; who: CharId };
  /** B：色 c の法則は r だという主張 */
  rule?: { c: number; r: BRule };
  /** C：天秤（左右に載せた物と結果。res は左が重い 1・釣り合い 0・右が重い -1） */
  w?: { l: string[]; r: string[]; res: -1 | 0 | 1 };
  /** C：おもり i は g グラムだという主張 */
  wt?: { i: number; g: number };
  /** 鍵についての主張（n は鍵の数、null は秘密） */
  key?: { who: CharId; n: number | null };
}

export interface QRun { on: boolean; at: number; prev: number; mask: number }

export interface QPlayer {
  keys: Partial<Record<QKey, number>>;
  done?: number;
  gaveUp?: number;
  /** 回答の待ち（この時刻まで答えられない） */
  aWait: number;
  cWait: number;
  aFails: number;
  bFails: number;
  cFails: number;
  weighs: number;
  inspected: number[];
  bRun: QRun;
  /** 主人公の下書き（A の並びかけ、C の重さのメモ） */
  draft: number[];
  memo: Record<string, number>;
  /** 鍵を取って広場から出た（退出） */
  left?: boolean;
}

/** CPU の行動 */
export type QAct =
  | { k: 'inspect'; pt: number }
  | { k: 'aAnswer' }
  | { k: 'bEnter' }
  | { k: 'bStep'; to: number }
  | { k: 'weigh'; i: number; g: number; st: number }
  | { k: 'cAnswer' }
  | { k: 'exit' }
  | { k: 'deliver'; to: CharId; room: QKey; tries: number }
  | { k: 'wait'; ms: number };

export interface QBrain {
  at: Loc;
  goal: Loc | null;
  arriveAt: number;
  act: QAct | null;
  busy: number;
  room: QKey | null;
  /** 部屋に入ってからの失敗（多いと一度ほかの部屋へ） */
  stuck: number;
  // A
  aSeen: number[];
  aHeard: { clue: AClue; from: CharId }[];
  aTried: string[];
  aOrderClaims: { order: number[]; from: CharId }[];
  // B
  bCand: number[];
  bObs: string[];
  bPins: { c: number; r: BRule; from: CharId }[];
  /** 色ごとの「今の見立て」（候補の番号）。外れたら選び直す */
  bHyp: number[];
  /** 床の上の位置（-1 は入口、-9 は床の外） */
  bPos: number;
  // C
  lo: number[];
  hi: number[];
  cClaims: { i: number; g: number; from: CharId }[];
  cTried: number[];
  // 人との関係（競技の中だけ。始まりは大会の関係の写し）
  trust: Record<string, number>;
  nextTalk: number;
  /** 主人公と同行・手分けしている */
  pact?: { with: CharId; kind: 'go' | 'split'; room: QKey; until: number };
  /** 手分けの相手に、解いた部屋の答えを伝え終えた部屋 */
  delivered?: QKey[];
}

/** 話の記録（嘘かどうかは後の関係のため。画面には出さない） */
export interface QClaim { t: number; from: CharId; to: CharId; r: QKey | 'K'; lie: boolean; caught?: boolean }

export interface QFx { k: 'bfail' | 'bok' | 'key' | 'afail' | 'cfail' | 'left' | 'goal'; who: CharId; room?: QKey; cell?: number; t: number }

export interface QuestState {
  players: CharId[];
  seed: number;
  puzzle: QuestPuzzle;
  t: number;
  phase: 'play' | 'done';
  live?: boolean;
  p: Record<string, QPlayer>;
  brain: Record<string, QBrain>;
  log: Record<string, QLog[]>;
  logId: number;
  claims: QClaim[];
  rng: RngState;
  priority: CharId[];
  /** 主人公のいる部屋（会場が毎コマ入れる。B の見物の記録に使う） */
  heroRoom?: string;
  /** 画面の演出（会場が読んで消す。保存しなくてよいが、小さいので残る） */
  fx: QFx[];
  /** 主人公へ届けに来た話（会場で「話したそう」になり、話すと渡す） */
  offers: { from: CharId; room: QKey; items: Omit<QLog, 'id' | 't' | 'src'>[]; lie: boolean; t: number }[];
  /** 手分けの組（CPU どうし・主人公と） */
  pacts: { a: CharId; b: CharId; t: number; ra: QKey; rb: QKey }[];
  /** 検証用：情報交換と手分けをしない（単独攻略の比較） */
  solo?: boolean;
  /** 完走の順 */
  finish: CharId[];
  /** B の床で見えた最近の 1 歩（床の上の演出と、見物した人のログ） */
  bLast: { who: CharId; cell: number; ok: boolean; t: number }[];
}

export type QuestMove =
  | { t: 'inspect'; pt: number }
  | { t: 'aAnswer'; order: number[] }
  | { t: 'bStep'; to: number }
  | { t: 'weigh'; l: string[]; r: string[] }
  | { t: 'cAnswer'; set: number }
  | { t: 'draft'; order: number[] }
  | { t: 'memo'; id: string; g: number | null }
  | { t: 'note'; log: Omit<QLog, 'id' | 't' | 'src'> }
  | { t: 'giveup' }
  | { t: 'timeup' }
  | { t: 'sim' };

// ---------------- 小さな道具 ----------------

const statsOf = (id: CharId): Stats => (id === 'hero' ? HERO_STANDIN : NPC_BY_ID[id as NpcId]?.stats ?? HERO_STANDIN);
const persOf = (id: CharId): Personality => (id === 'hero' ? NEUTRAL_PERSONALITY : NPC_BY_ID[id as NpcId]?.personality ?? NEUTRAL_PERSONALITY);
const lerp = (ab: number[], x: number) => ab[0] + (ab[1] - ab[0]) * Math.max(0, Math.min(1, x));
const keyCount = (p: QPlayer) => Q_KEYS.filter((k) => p.keys[k] !== undefined).length;
export const isOut = (s: QuestState, id: CharId) => !!s.p[id]?.done || s.p[id]?.gaveUp !== undefined;
const rngOf = (s: QuestState) => new Rng(s.rng);
const pct = (v: number) => v / 100;

const bitsCache = new Map<string, Uint32Array>();
function bitsOf(c: AClue): Uint32Array {
  const k = JSON.stringify(c);
  let b = bitsCache.get(k);
  if (!b) { b = clueBits(c); if (bitsCache.size > 600) bitsCache.clear(); bitsCache.set(k, b); }
  return b;
}

/** ログの同じ中身を見分ける印（B の見物は同じ 1 歩が何度も見える。歩いた人は区別しない） */
function sigOf(e: Partial<QLog>): string {
  const { id: _i, t: _t, ...rest } = e;
  return JSON.stringify({ ...rest, mv: rest.mv ? { ...rest.mv, who: undefined } : undefined });
}
const sigCache = new WeakMap<QLog[], Set<string>>();

export function addLog(s: QuestState, who: CharId, e: Omit<QLog, 'id' | 't'>): QLog | null {
  const log = (s.log[who] ??= []);
  let set = sigCache.get(log);
  if (!set) { set = new Set(log.map(sigOf)); sigCache.set(log, set); }
  const sig = sigOf(e);
  if (set.has(sig)) return null;
  set.add(sig);
  const x = { ...e, id: ++s.logId, t: s.t } as QLog;
  log.push(x);
  if (log.length > 400) log.splice(0, log.length - 400);
  return x;
}

function newBrain(s: QuestState, i: number, trust: Record<string, number>): QBrain {
  const pos = PLAZA_START[i % PLAZA_START.length];
  const cands = s.puzzle.b.cands.length;
  const r = rngOf(s);
  return {
    at: { room: Q_PLAZA, x: pos.x, y: pos.y }, goal: null, arriveAt: 0, act: null, busy: 600 + r.int(0, 2400), room: null, stuck: 0,
    aSeen: [], aHeard: [], aTried: [], aOrderClaims: [],
    bCand: B_COLORS.map(() => (1 << cands) - 1), bObs: [], bPins: [], bHyp: B_COLORS.map(() => r.int(0, cands - 1)), bPos: -9,
    lo: C_IDS.map(() => PV.c.weightMin), hi: C_IDS.map(() => PV.c.weightMax), cClaims: [], cTried: [],
    trust: { ...trust }, nextTalk: 40_000 + r.int(0, 50_000),
  };
}

// ---------------- 部屋ごとの判定 ----------------

function getKey(s: QuestState, id: CharId, room: QKey): void {
  const p = s.p[id];
  if (p.keys[room] !== undefined) return;
  p.keys[room] = s.t;
  s.fx.push({ k: 'key', who: id, room, t: s.t });
  if (keyCount(p) === 3) {
    p.done = s.t;
    s.finish.push(id);
  }
  checkEnd(s);
}

function checkEnd(s: QuestState): void {
  if (s.phase === 'done') return;
  if (s.t >= DURATION_MS || s.players.every((x) => isOut(s, x))) s.phase = 'done';
}

/** A の回答（並び全部が正解と同じなら鍵） */
export function answerA(s: QuestState, id: CharId, order: number[]): boolean {
  const p = s.p[id];
  if (p.keys.A !== undefined || s.t < p.aWait) return false;
  const ok = order.length === 8 && order.every((e, i) => e === s.puzzle.a.order[i]);
  addLog(s, id, { r: 'A', src: 'note', order: [...order], ok });
  if (ok) getKey(s, id, 'A');
  else { p.aFails++; p.aWait = s.t + AP.a.retrySec * 1000; s.fx.push({ k: 'afail', who: id, t: s.t }); }
  return ok;
}

/** C の回答（選んだ未知のおもりの合計が自分の指定重量なら鍵。答えの組は全部受け付ける） */
export function answerC(s: QuestState, id: CharId, set: number): boolean {
  const p = s.p[id];
  if (p.keys.C !== undefined || s.t < p.cWait) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) if (set & (1 << i)) sum += s.puzzle.c.weights[i];
  const ok = set > 0 && sum === s.puzzle.c.target[id];
  if (ok) getKey(s, id, 'C');
  else { p.cFails++; p.cWait = s.t + AP.c.retrySec * 1000; s.fx.push({ k: 'cfail', who: id, t: s.t }); }
  return ok;
}

const REF_G: Record<string, number> = { r1: 1, r1b: 1, r5: 5, r10: 10 };
export const REF_IDS = ['r1', 'r1b', 'r5', 'r10'];
/** 天秤で量る。数値は返さず、重い側だけ（res：左が重い 1、釣り合い 0、右が重い -1） */
export function weigh(s: QuestState, id: CharId, l: string[], r: string[]): -1 | 0 | 1 {
  const g = (x: string) => (x in REF_G ? REF_G[x] : s.puzzle.c.weights[C_IDS.indexOf(x as (typeof C_IDS)[number])] ?? 0);
  const lw = l.reduce((a, x) => a + g(x), 0);
  const rw = r.reduce((a, x) => a + g(x), 0);
  const res = lw > rw ? 1 : lw < rw ? -1 : 0;
  s.p[id].weighs++;
  addLog(s, id, { r: 'C', src: 'seen', w: { l: [...l], r: [...r], res } });
  return res;
}

/** B の床の上の 1 歩（to：床 0〜23、入口 -1、出口 -2、床の外 -9）。進めたかを返す（床の外・入口へは常に true。今いるマスへは何もしない） */
export function bStep(s: QuestState, id: CharId, to: number): boolean {
  const p = s.p[id];
  const b = s.puzzle.b;
  const run = p.bRun;
  if (to === -1) { p.bRun = { on: true, at: -1, prev: b.startNum, mask: 0 }; return true; }
  if (to === -9) { p.bRun = { on: false, at: -9, prev: b.startNum, mask: 0 }; return true; }
  if (to === -2) {
    // 出口：床の出口のマスから下りた時だけ。必須マスを通っていれば鍵
    const fromExit = run.on && run.at === bExit(b);
    if (fromExit && run.mask === B_FULL) { getKey(s, id, 'B'); s.fx.push({ k: 'goal', who: id, t: s.t }); }
    p.bRun = { on: false, at: -2, prev: b.startNum, mask: 0 };
    return true;
  }
  // 同じマスの中を歩いただけ（大きいマスの中の 1 歩）
  if (run.on && to === run.at) return true;
  // 床の外（出口のマス・横）から入るのは失敗（入口からやり直し）
  const adj = run.on && (run.at === -1 ? to === bEntry(b) : bNeighbors(b, run.at).includes(to));
  const cell = b.cells[to];
  const ok = adj && bMoveOk(b, run.at, to);
  const prevNum = run.on ? (run.at === -1 ? b.startNum : b.cells[run.at].n) : b.startNum;
  // 見た 1 歩：歩いた本人と、同じ部屋にいる人（主人公は会場の部屋。CPU は見物の注意力しだい）
  if (adj) observeB(s, id, { p: prevNum, n: cell.n, c: cell.c, ok, who: id });
  s.bLast.push({ who: id, cell: to, ok, t: s.t });
  if (s.bLast.length > 24) s.bLast.splice(0, s.bLast.length - 24);
  if (ok) {
    const req = b.req[id] ?? [];
    run.at = to;
    run.prev = cell.n;
    run.mask |= bMaskOf(req, to);
    s.fx.push({ k: 'bok', who: id, cell: to, t: s.t });
    return true;
  }
  p.bFails++;
  p.bRun = { on: true, at: -1, prev: b.startNum, mask: PV.b.resetRequiredOnFail ? 0 : run.mask };
  s.fx.push({ k: 'bfail', who: id, cell: to, t: s.t });
  return false;
}

function observeB(s: QuestState, who: CharId, mv: NonNullable<QLog['mv']>): void {
  const r = rngOf(s);
  for (const id of s.players) {
    if (isOut(s, id)) continue;
    const here = id === 'hero' && s.live ? s.heroRoom === Q_ROOM.B : s.brain[id]?.at.room === Q_ROOM.B;
    if (!here) continue;
    if (id !== who && id !== 'hero' && !r.chance(lerp(NP.watchB, skill(statsOf(id).observation)))) continue;
    addLog(s, id, { r: 'B', src: 'seen', mv: { ...mv } });
    if (id !== 'hero' || !s.live) learnB(s, id, mv.p, mv.n, mv.c, mv.ok);
  }
}

// ---------------- CPU の知識 ----------------

function aBits(s: QuestState, id: CharId): Uint32Array {
  const br = s.brain[id];
  let set = fullBits();
  for (const pt of br.aSeen) { const c = s.puzzle.a.points[pt]?.clue; if (c !== null && c !== undefined) set = andBits(set, bitsOf(s.puzzle.a.clues[c])); }
  for (const h of br.aHeard) set = andBits(set, bitsOf(h.clue));
  return set;
}

function bSig(p: number, n: number, c: number) { return `${p}>${c}:${n}`; }

export function learnB(s: QuestState, id: CharId, p: number, n: number, c: number, ok: boolean): void {
  const br = s.brain[id];
  if (!br) return;
  const sig = `${bSig(p, n, c)}=${ok ? 1 : 0}`;
  if (br.bObs.includes(sig)) return;
  br.bObs.push(sig);
  if (br.bObs.length > 300) br.bObs.splice(0, 50);
  const before = br.bCand[c];
  narrowB(s, br, c, p, n, ok);
  if (!br.bCand[c]) {
    // 信じた話と、自分の見た 1 歩が食い違った：その話を捨てて、見た物だけで考え直す
    const pin = br.bPins.find((x) => x.c === c);
    if (pin) caught(s, id, pin.from, 'B');
    br.bPins = br.bPins.filter((x) => x.c !== c);
    rebuildB(s, id);
  } else if (before !== br.bCand[c]) propagateB(br);
}

function narrowB(s: QuestState, br: QBrain, c: number, p: number, n: number, ok: boolean): void {
  const cands = s.puzzle.b.cands;
  let m = br.bCand[c];
  for (let k = 0; k < cands.length; k++) if (m & (1 << k) && ruleOk(cands[k], p, n) !== ok) m &= ~(1 << k);
  br.bCand[c] = m;
}

/** 色ごとの法則はどれも違う：ほかの色で決まった法則は外す */
function propagateB(br: QBrain): void {
  const nc = br.bCand.length;
  for (let guard = 0; guard < nc; guard++) {
    let changed = false;
    for (let c = 0; c < nc; c++) {
      const m = br.bCand[c];
      if (m && !(m & (m - 1))) for (let d = 0; d < nc; d++) if (d !== c && br.bCand[d] & m && br.bCand[d] !== m) { br.bCand[d] &= ~m; changed = true; }
    }
    if (!changed) break;
  }
}

function rebuildB(s: QuestState, id: CharId): void {
  const br = s.brain[id];
  const all = (1 << s.puzzle.b.cands.length) - 1;
  br.bCand = B_COLORS.map(() => all);
  for (const pin of br.bPins) br.bCand[pin.c] = 1 << s.puzzle.b.cands.indexOf(pin.r);
  for (const sig of br.bObs) {
    const m = /^(\d)>(\d):(\d)=(\d)$/.exec(sig);
    if (m) narrowB(s, br, +m[2], +m[1], +m[3], m[4] === '1');
  }
  for (let c = 0; c < br.bCand.length; c++) if (!br.bCand[c]) br.bCand[c] = all;
  propagateB(br);
}

/** 嘘（間違った話）だと気づいた：その人への信頼を下げ、記録に残す */
function caught(s: QuestState, victim: CharId, liar: CharId, r: QKey | 'K'): void {
  const br = s.brain[victim];
  if (br) br.trust[liar] = Math.max(0, (br.trust[liar] ?? 50) - 22);
  const cl = [...s.claims].reverse().find((x) => x.from === liar && x.to === victim && x.r === r && !x.caught);
  if (cl) cl.caught = true;
}

// ---------------- CPU の判断 ----------------

function locOfAct(s: QuestState, a: QAct, id: CharId): Loc | null {
  const pz = s.puzzle;
  switch (a.k) {
    case 'inspect': return { room: Q_ROOM.A, ...xy(A_POINTS[a.pt]) };
    case 'aAnswer': return { room: Q_ROOM.A, ...xy(A_DEVICE) };
    case 'bEnter': return { room: Q_ROOM.B, ...B_START };
    case 'bStep': return { room: Q_ROOM.B, ...(a.to === -2 ? { x: B_START.x + (pz.b.goalCol - pz.b.startCol) * B_CELL, y: B_START.y } : bTileOf(a.to, hashId(id, 7))) };
    case 'weigh': return { room: Q_ROOM.C, ...xy(C_STATIONS[a.st]) };
    case 'cAnswer': return { room: Q_ROOM.C, ...xy(C_DEVICE) };
    case 'exit': return { room: Q_PLAZA, ...PLAZA_DOOR.R };
    case 'deliver': { const at = s.brain[a.to]?.at; return at ? { ...at } : null; }
    case 'wait': return null;
  }
}
const xy = (p: { x: number; y: number }) => ({ x: p.x, y: p.y });

function hashId(id: string, salt = 0) { let x = 7 + salt; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; }

function chooseRoom(s: QuestState, id: CharId): QKey | null {
  const p = s.p[id];
  const br = s.brain[id];
  const left = Q_KEYS.filter((k) => p.keys[k] === undefined);
  if (!left.length) return null;
  const r = rngOf(s);
  const ps = persOf(id);
  // 手分け・同行の約束：決めた部屋を先に
  if (br.pact && br.pact.until > s.t && left.includes(br.pact.room)) return br.pact.room;
  const score = (k: QKey) => {
    let v = 1 + r.next() * (0.6 + pct(ps.explore));
    // 知っていることが多い部屋（途中まで進めた部屋）を先に片付ける
    if (k === 'A') v += Math.min(1, br.aSeen.length / 10) + (countBits(aBits(s, id)) <= 3 ? 1 : 0);
    if (k === 'B') v += br.bCand.filter((m) => m && !(m & (m - 1))).length * 0.25;
    if (k === 'C') v += br.lo.filter((x, i) => x === br.hi[i]).length * 0.1;
    // 詰まって出てきた部屋は後回し
    if (br.room === k && br.stuck > 0) v -= 1.2;
    return v;
  };
  const sc = new Map(left.map((k) => [k, score(k)] as const));
  return left.sort((a, b) => sc.get(b)! - sc.get(a)!)[0];
}

function decide(s: QuestState, id: CharId): QAct {
  const p = s.p[id];
  const br = s.brain[id];
  if (keyCount(p) === 3) return { k: 'exit' };
  // 手分けの相手に、解いた部屋の答えを届ける（守るかは本人しだい。届けない・嘘を言うこともある）
  const pt = br.pact;
  if (pt && !isOut(s, pt.with)) {
    const give = Q_KEYS.find((k) => p.keys[k] !== undefined && s.p[pt.with].keys[k] === undefined && !(br.delivered ?? []).includes(k));
    if (give) {
      (br.delivered ??= []).push(give);
      const keep = rngOf(s).chance(Math.min(0.97, 0.55 + pct(persOf(id).loyalty) * 0.45));
      if (keep) return { k: 'deliver', to: pt.with, room: give, tries: 0 };
    }
  }
  if (!br.room || p.keys[br.room] !== undefined) { br.room = chooseRoom(s, id); br.stuck = 0; }
  const room = br.room!;
  const st = statsOf(id);
  const r = rngOf(s);
  if (room === 'A') {
    if (s.t < p.aWait) return br.aSeen.length < s.puzzle.a.points.length ? nextInspect(s, id) : { k: 'wait', ms: p.aWait - s.t };
    const bits = aBits(s, id);
    const n = countBits(bits);
    if (n === 0) {
      // 聞いた話が食い違っている：聞いた話を全部捨てる（言った人を疑う）
      for (const h of br.aHeard) caught(s, id, h.from, 'A');
      br.aHeard = [];
      return nextInspect(s, id);
    }
    const unseen = s.puzzle.a.points.length - br.aSeen.length;
    // 並び全部を信じられる人から聞いていて、自分の知識と矛盾しなければ答えに行く
    const claim = br.aOrderClaims.find((c) => !br.aTried.includes(c.order.join('')) && (br.trust[c.from] ?? 50) >= 50);
    if (n === 1 || (claim && n <= 400) || (unseen === 0 && n <= NP.guessAt) || (unseen === 0 && n > NP.guessAt && r.chance(0.3))) return { k: 'aAnswer' };
    if (unseen === 0) { br.stuck++; br.room = null; return { k: 'wait', ms: 1500 }; }
    return nextInspect(s, id);
  }
  if (room === 'B') {
    if (br.bPos === -9 || !p.bRun.on) return { k: 'bEnter' };
    // 詰まったら一度ほかの部屋へ（知識は残る）
    if (br.stuck >= 9 + Math.round(skill(st.strategy) * 6) && Q_KEYS.filter((k) => p.keys[k] === undefined).length > 1) {
      br.stuck = 0;
      br.room = Q_KEYS.find((k) => k !== 'B' && p.keys[k] === undefined) ?? 'B';
      br.bPos = -9;
      p.bRun = { on: false, at: -9, prev: s.puzzle.b.startNum, mask: 0 };
      return { k: 'wait', ms: 500 };
    }
    const nx = planB(s, id);
    return nx === null ? { k: 'bEnter' } : { k: 'bStep', to: nx };
  }
  // C
  if (s.t < p.cWait) return { k: 'wait', ms: p.cWait - s.t };
  const sol = solveC(s, id);
  if (sol) return { k: 'cAnswer' };
  const i = pickWeigh(s, id);
  if (i < 0) {
    // 全部分かったつもりなのに組が無い：聞いた話を捨てて量り直す
    for (const c of br.cClaims) { caught(s, id, c.from, 'C'); br.lo[c.i] = PV.c.weightMin; br.hi[c.i] = PV.c.weightMax; }
    br.cClaims = [];
    for (let k = 0; k < 8; k++) if (br.lo[k] === br.hi[k] && !br.cTried.length) { /* 量った物はそのまま */ }
    return { k: 'wait', ms: 800 };
  }
  const g = Math.floor((br.lo[i] + br.hi[i]) / 2);
  const stn = hashId(id) % C_STATIONS.length;
  return { k: 'weigh', i, g, st: stn };
}

function nextInspect(s: QuestState, id: CharId): QAct {
  const br = s.brain[id];
  const pts = s.puzzle.a.points.map((x) => x.id).filter((x) => !br.aSeen.includes(x));
  if (!pts.length) return { k: 'wait', ms: 1000 };
  // 今いる所から近い順（人によって少しずれる）
  const here = br.at.room === Q_ROOM.A ? br.at : { room: Q_ROOM.A, x: 9, y: 11 };
  const h = hashId(id, s.puzzle.seed);
  pts.sort((a, b) => walkTiles(here, { room: Q_ROOM.A, ...A_POINTS[a] }) + ((h >> a) & 3) - walkTiles(here, { room: Q_ROOM.A, ...A_POINTS[b] }) - ((h >> b) & 3));
  return { k: 'inspect', pt: pts[0] };
}

/**
 * 色 c のマスへ p から n で進める確からしさ。見た 1 歩は確か。それ以外は、論理の高い人ほど「残っている候補の割合」で考え、
 * 低い人ほど「今の見立て」（候補の 1 つ）を信じて歩く（外れて覚える）
 */
function pSafe(s: QuestState, id: CharId, br: QBrain, p: number, n: number, c: number): number {
  if (br.bObs.includes(`${bSig(p, n, c)}=1`)) return 1;
  if (br.bObs.includes(`${bSig(p, n, c)}=0`)) return 0;
  const cands = s.puzzle.b.cands;
  const m = br.bCand[c];
  let all = 0;
  let ok = 0;
  for (let k = 0; k < cands.length; k++) if (m & (1 << k)) { all++; if (ruleOk(cands[k], p, n)) ok++; }
  const frac = all ? ok / all : 0.5;
  if (!(m & (1 << br.bHyp[c]))) {
    const live = cands.map((_, k) => k).filter((k) => m & (1 << k));
    br.bHyp[c] = live.length ? live[hashId(id, s.t + c) % live.length] : 0;
  }
  const hyp = ruleOk(cands[br.bHyp[c]], p, n) ? 0.8 : 0.08;
  const w = skill(statsOf(id).logic) * NP.bLogicWeight;
  return w * frac + (1 - w) * hyp;
}

/** 次の 1 歩（行けそうな道を、確からしさと歩数で選ぶ。必須マス → 出口の順） */
function planB(s: QuestState, id: CharId): number | null {
  const b = s.puzzle.b;
  const br = s.brain[id];
  const run = s.p[id].bRun;
  const req = b.req[id];
  const need = req.filter((_, k) => !(run.mask & (1 << k)));
  const targets = need.length ? need : [bExit(b)];
  if (!need.length && run.at === bExit(b)) return -2;
  const risk = lerp(NP.riskB, pct(persOf(id).risk));
  const total = b.cells.length;
  const dist = new Float64Array(total).fill(Infinity);
  const prev = new Int16Array(total).fill(-2);
  const numAt = (u: number) => (u === -1 ? b.startNum : b.cells[u].n);
  const start = run.at;
  const open: number[] = [];
  const relax = (u: number, v: number, d: number) => {
    const ps = pSafe(s, id, br, numAt(u), b.cells[v].n, b.cells[v].c);
    if (ps <= 0.001) return;
    const cost = d + 1 + (-Math.log(ps)) * (2.2 - risk * 1.4) * 3;
    if (cost < dist[v]) { dist[v] = cost; prev[v] = u; open.push(v); }
  };
  if (start === -1) relax(-1, bEntry(b), 0);
  else { dist[start] = 0; open.push(start); }
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const u = open.splice(bi, 1)[0];
    for (const v of bNeighbors(b, u)) relax(u, v, dist[u]);
  }
  const goal = targets.filter((x) => dist[x] < Infinity).sort((x, y) => dist[x] - dist[y])[0];
  if (goal === undefined || goal === start) {
    // 行けそうな道が無い：とりあえず隣のどこか（知らない 1 歩）を試す
    const nb = start === -1 ? [bEntry(b)] : bNeighbors(b, start);
    const r = rngOf(s);
    const cand = nb.filter((v) => pSafe(s, id, br, numAt(start), b.cells[v].n, b.cells[v].c) > 0);
    return cand.length ? r.pick(cand) : null;
  }
  let v = goal;
  while (prev[v] !== start && prev[v] !== -1 && prev[v] >= 0) v = prev[v];
  if (start === -1 && prev[v] === -1) return v;
  return v;
}

function pickWeigh(s: QuestState, id: CharId): number {
  const br = s.brain[id];
  let best = -1;
  let w = 0;
  for (let i = 0; i < 8; i++) {
    const span = br.hi[i] - br.lo[i];
    if (span > w || (span === w && span > 0 && (hashId(id, i) & 1))) { w = span; best = i; }
  }
  return w > 0 ? best : -1;
}

/** 分かっている重さだけで指定重量になる組（頭の良い人は全部量る前に気づく） */
function solveC(s: QuestState, id: CharId): number | null {
  const br = s.brain[id];
  const known = br.lo.map((x, i) => (x === br.hi[i] ? i : -1)).filter((i) => i >= 0);
  const all = known.length === 8;
  if (!all && statsOf(id).logic < 6) return null;
  const target = s.puzzle.c.target[id];
  for (let m = 1; m < 256; m++) {
    if (br.cTried.includes(m)) continue;
    let ok = true;
    let sum = 0;
    for (let i = 0; i < 8; i++) if (m & (1 << i)) { if (!known.includes(i)) { ok = false; break; } sum += br.lo[i]; }
    if (ok && sum === target) return m;
  }
  return null;
}

function learnWeigh(br: QBrain, i: number, g: number, res: -1 | 0 | 1): void {
  // 左に未知 i、右に基準 g グラム
  if (res === 0) { br.lo[i] = g; br.hi[i] = g; }
  else if (res > 0) br.lo[i] = Math.max(br.lo[i], g + 1);
  else br.hi[i] = Math.min(br.hi[i], g - 1);
  if (br.lo[i] > br.hi[i]) { br.lo[i] = PV.c.weightMin; br.hi[i] = PV.c.weightMax; }
}

/** 基準おもり（1・1・5・10、両方の皿）で g グラムを作る：左に足す物と右に置く物 */
export function refsFor(g: number): { l: string[]; r: string[] } | null {
  const ids = REF_IDS;
  const vals = ids.map((x) => REF_G[x]);
  for (let m = 0; m < 81; m++) {
    let k = m;
    const l: string[] = [];
    const r: string[] = [];
    let d = 0;
    for (let i = 0; i < 4; i++) { const sgn = k % 3; k = Math.floor(k / 3); if (sgn === 1) { r.push(ids[i]); d += vals[i]; } else if (sgn === 2) { l.push(ids[i]); d -= vals[i]; } }
    if (d === g) return { l, r };
  }
  return null;
}

/** 行動を実行する（着いた後）。かかる時間を返す */
function perform(s: QuestState, id: CharId, a: QAct): number {
  const p = s.p[id];
  const br = s.brain[id];
  const st = statsOf(id);
  const r = rngOf(s);
  switch (a.k) {
    case 'wait': return a.ms;
    case 'inspect': {
      if (!br.aSeen.includes(a.pt)) br.aSeen.push(a.pt);
      inspectA(s, id, a.pt);
      return NP.inspectMs * (1.25 - 0.45 * skill(st.observation));
    }
    case 'aAnswer': {
      const bits = aBits(s, id);
      const n = countBits(bits);
      let cands = orderOfBits(bits, 12).filter((o) => !br.aTried.includes(o.join('')));
      const claim = br.aOrderClaims.find((c) => !br.aTried.includes(c.order.join('')) && (br.trust[c.from] ?? 50) >= 50 && (n === 0 || cands.some((o) => o.join('') === c.order.join('')) || n > 12));
      let order = claim?.order ?? (cands.length ? r.pick(cands) : r.shuffle([0, 1, 2, 3, 4, 5, 6, 7]));
      // 並べ間違い（論理が低いほど）
      if (!claim && n === 1 && r.chance(lerp(NP.slipA, skill(st.logic)))) { const i = r.int(0, 6); order = [...order]; [order[i], order[i + 1]] = [order[i + 1], order[i]]; }
      const ok = answerA(s, id, order);
      if (!ok) {
        br.aTried.push(order.join(''));
        if (claim) { caught(s, id, claim.from, 'A'); br.aOrderClaims = br.aOrderClaims.filter((x) => x !== claim); }
        else if (n === 1 && br.aHeard.length && !r.chance(lerp(NP.slipA, skill(st.logic)) * 2)) {
          // 1 つに決まったのに外れた：聞いた話のどれかが嘘。一番信じていない人の話を捨てる
          const worst = [...br.aHeard].sort((x, y) => (br.trust[x.from] ?? 50) - (br.trust[y.from] ?? 50))[0];
          caught(s, id, worst.from, 'A');
          br.aHeard = br.aHeard.filter((x) => x.from !== worst.from);
        }
        br.stuck++;
      }
      cands = [];
      return lerp(NP.thinkMs, skill(st.logic)) * (claim ? 0.15 : br.aTried.length > 1 ? 0.25 : n === 1 ? 1 : 0.5) + NP.answerMs;
    }
    case 'bEnter': {
      bStep(s, id, -1);
      br.bPos = -1;
      return 400;
    }
    case 'bStep': {
      if (a.to === -2) { bStep(s, id, -2); br.bPos = -9; return 600; }
      const ok = bStep(s, id, a.to);
      if (ok) br.bPos = a.to;
      else { br.bPos = -1; br.stuck++; return PV.b.failMs + 600; }
      return lerp(NP.stepThinkMs, skill(st.logic));
    }
    case 'weigh': {
      const ref = refsFor(a.g);
      if (!ref) return 500;
      const l = [C_IDS[a.i], ...ref.l];
      const res = weigh(s, id, l, ref.r);
      learnWeigh(br, a.i, a.g, res);
      // 聞いた重さと食い違った
      const cl = br.cClaims.find((x) => x.i === a.i);
      if (cl && (cl.g < br.lo[a.i] || cl.g > br.hi[a.i] || (res === 0 && cl.g !== a.g))) { caught(s, id, cl.from, 'C'); br.cClaims = br.cClaims.filter((x) => x !== cl); }
      return NP.weighMs * (1.2 - 0.4 * skill(st.observation));
    }
    case 'cAnswer': {
      const m = solveC(s, id);
      if (m === null) return 500;
      let set = m;
      if (r.chance(lerp(NP.slipC, skill(st.logic)))) set = m ^ (1 << r.int(0, 7));
      const ok = answerC(s, id, set);
      if (!ok) {
        br.cTried.push(set);
        br.stuck++;
        // 聞いた重さを使った組が外れた：その話を捨てて量り直す
        for (const c of br.cClaims) if (m & (1 << c.i)) { caught(s, id, c.from, 'C'); br.lo[c.i] = PV.c.weightMin; br.hi[c.i] = PV.c.weightMax; }
        br.cClaims = br.cClaims.filter((c) => !(m & (1 << c.i)));
      }
      return lerp(NP.cThinkMs, skill(st.logic)) * (br.cTried.length ? 0.4 : 1) + NP.answerMs;
    }
    case 'deliver': {
      const tb = s.brain[a.to];
      // 相手が別の部屋へ動いていたら追いかける（3 回まで）
      if (tb && tb.at.room !== br.at.room && a.tries < 3) { br.act = { ...a, tries: a.tries + 1 }; br.goal = { ...tb.at }; br.arriveAt = s.t + (walkTiles(br.at, tb.at) / NPC_SPEED) * 1000; return 0; }
      const lie = wantsToLie(s, id, a.to) && rngOf(s).chance(0.5);
      const items = fullInfo(s, id, a.room, lie);
      if (a.to === 'hero' && s.live) s.offers.push({ from: id, room: a.room, items, lie, t: s.t });
      else {
        // まとめて渡す話は、信じるか信じないかを 1 度で決める（手分けの相手なので信じやすい）
        const tr = s.brain[a.to]?.trust[id] ?? 50;
        const ok = rngOf(s).chance(Math.min(0.95, NP.believe * (tr / 55)));
        for (const it of items) receiveInfo(s, id, a.to, it, lie, ok);
      }
      return 3500;
    }
    case 'exit': {
      p.left = true;
      s.fx.push({ k: 'left', who: id, t: s.t });
      return 999_999_999;
    }
  }
}

/** A の探索点を調べる（全員が調べられ、なくならない）。見つけた物は自動でログへ */
export function inspectA(s: QuestState, id: CharId, pt: number): void {
  const p = s.p[id];
  if (!p.inspected.includes(pt)) p.inspected.push(pt);
  const point = s.puzzle.a.points[pt];
  if (!point) return;
  if (point.clue !== null) addLog(s, id, { r: 'A', src: 'seen', pt, clue: s.puzzle.a.clues[point.clue] });
  else addLog(s, id, { r: 'A', src: 'seen', pt, dud: point.dud });
}

// ---------------- 情報のやり取り ----------------

/** from が to に、部屋 r について話す内容を作る（本当か嘘か）。何も言えない時は null */
export function makeInfo(s: QuestState, from: CharId, r: QKey, lie: boolean, to?: CharId): Omit<QLog, 'id' | 't' | 'src'> | null {
  const pz = s.puzzle;
  const rng = rngOf(s);
  const br = s.brain[from];
  const log = s.log[from] ?? [];
  // 聞き手は、自分がまだ知らない物を尋ねる（CPU の聞き手。主人公が聞く時は to なし）
  const tb = to && to !== 'hero' ? s.brain[to] : null;
  const toLog = to ? s.log[to] ?? [] : [];
  if (r === 'A') {
    if (lie) {
      // 正解では成り立たない関係を作る
      for (let k = 0; k < 30; k++) {
        const a = rng.int(0, 7);
        const b = rng.int(0, 7);
        if (a === b) continue;
        const c: AClue = rng.chance(0.5) ? { k: 'before', a, b } : { k: 'next', a, b };
        if (!clueHolds(c, pz.a.order)) return { r: 'A', clue: c, sure: true };
      }
      return null;
    }
    const seen = log.filter((x) => x.r === 'A' && x.src === 'seen' && x.clue);
    const fromKey = s.p[from].keys.A !== undefined;
    // 鍵を取った人は、並び全部を言える
    if (fromKey && rng.chance(0.5)) return { r: 'A', order: [...pz.a.order], sure: true };
    const fresh = seen.filter((x) => !toLog.some((y) => y.clue && JSON.stringify(y.clue) === JSON.stringify(x.clue)));
    const pool = fresh.length ? fresh : tb ? [] : seen;
    if (!pool.length) return null;
    return { r: 'A', clue: rng.pick(pool).clue, sure: true };
  }
  if (r === 'B') {
    const cands = pz.b.cands;
    const decided = br ? br.bCand.map((m, c) => ({ c, m })).filter((x) => x.m && !(x.m & (x.m - 1))) : [];
    if (lie) {
      const c = rng.int(0, 3);
      const wrong = cands.filter((x) => x !== pz.b.rules[c]);
      return { r: 'B', rule: { c, r: rng.pick(wrong) }, sure: true };
    }
    if (from === 'hero') return null;
    const want = tb ? decided.filter((x) => tb.bCand[x.c] & (tb.bCand[x.c] - 1)) : decided;
    if (want.length) {
      const d = rng.pick(want);
      return { r: 'B', rule: { c: d.c, r: cands[Math.log2(d.m)] }, sure: true };
    }
    const mv = log.filter((x) => x.r === 'B' && x.mv);
    return mv.length ? { r: 'B', mv: { ...rng.pick(mv).mv! }, sure: true } : null;
  }
  // C
  if (lie) {
    const i = rng.int(0, 7);
    const real = pz.c.weights[i];
    const g = Math.max(PV.c.weightMin, Math.min(PV.c.weightMax, real + (rng.chance(0.5) ? 1 : -1) * rng.int(1, 3)));
    return g === real ? null : { r: 'C', wt: { i, g }, sure: true };
  }
  if (!br) return null;
  const known = br.lo.map((x, i) => (x === br.hi[i] ? i : -1)).filter((i) => i >= 0 && !br.cClaims.some((c) => c.i === i) && (!tb || tb.lo[i] !== tb.hi[i]));
  if (!known.length) return null;
  const i = rng.pick(known);
  return { r: 'C', wt: { i, g: br.lo[i] }, sure: true };
}

/** 解いた部屋の答えをまとめて（A：並び全部、B：4 色の法則、C：8 個の重さ）。嘘の時は一部をずらす */
export function fullInfo(s: QuestState, _from: CharId, r: QKey, lie: boolean): Omit<QLog, 'id' | 't' | 'src'>[] {
  const pz = s.puzzle;
  const rng = rngOf(s);
  if (r === 'A') {
    const order = [...pz.a.order];
    if (lie) { const i = rng.int(0, 6); [order[i], order[i + 1]] = [order[i + 1], order[i]]; }
    return [{ r: 'A', order, sure: true }];
  }
  if (r === 'B') {
    const rules = [...pz.b.rules];
    if (lie) { const i = rng.int(0, 3); const j = (i + 1 + rng.int(0, 2)) % 4; [rules[i], rules[j]] = [rules[j], rules[i]]; }
    return rules.map((x, c) => ({ r: 'B' as const, rule: { c, r: x }, sure: true }));
  }
  const ws = pz.c.weights.map((g, i) => ({ i, g }));
  if (lie) for (const k of rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, 2)) ws[k].g = Math.max(PV.c.weightMin, Math.min(PV.c.weightMax, ws[k].g + (rng.chance(0.5) ? 1 : -1) * rng.int(1, 2)));
  return ws.map((w) => ({ r: 'C' as const, wt: w, sure: true }));
}

/** 手分けの組を作る（始まりに広場で。信頼し合う 2 人が、別々の部屋から始めて、解いたら答えを伝え合う約束） */
export function makePact(s: QuestState, a: CharId, b: CharId): void {
  const rng = rngOf(s);
  const rooms = rng.shuffle([...Q_KEYS]).filter((k) => s.p[a].keys[k] === undefined && s.p[b].keys[k] === undefined);
  if (rooms.length < 2) return;
  s.pacts.push({ a, b, t: s.t, ra: rooms[0], rb: rooms[1] });
  // 約束した相手は、話を信じやすくなる（約束は行動を縛らない）
  s.brain[a].trust[b] = Math.min(100, (s.brain[a].trust[b] ?? 50) + 15);
  s.brain[b].trust[a] = Math.min(100, (s.brain[b].trust[a] ?? 50) + 15);
  s.brain[a].pact = { with: b, kind: 'split', room: rooms[0], until: DURATION_MS };
  s.brain[b].pact = { with: a, kind: 'split', room: rooms[1], until: DURATION_MS };
}

function formPacts(s: QuestState): void {
  const rng = rngOf(s);
  const free = rng.shuffle(s.players.filter((x) => x !== 'hero' && !s.brain[x].pact));
  for (const a of free) {
    if (s.brain[a].pact) continue;
    const ps = persOf(a);
    if (!rng.chance(NP.pactChance * (0.5 + pct(ps.initiative ?? 50)) * (1.2 - pct(ps.independence ?? 50) * 0.6))) continue;
    const b = free.filter((x) => x !== a && !s.brain[x].pact).sort((x, y) => (s.brain[a].trust[y] + s.brain[y].trust[a]) - (s.brain[a].trust[x] + s.brain[x].trust[a]))[0];
    if (!b || (s.brain[a].trust[b] + s.brain[b].trust[a]) / 2 < NP.pactTrust) continue;
    makePact(s, a, b);
  }
}

/** 話を受け取る（受け手のログに「聞いた」として残し、CPU は信じるかを決める） */
export function receiveInfo(s: QuestState, from: CharId, to: CharId, info: Omit<QLog, 'id' | 't' | 'src'>, lie: boolean, believed?: boolean): void {
  addLog(s, to, { ...info, src: 'heard', from });
  s.claims.push({ t: s.t, from, to, r: info.r, lie });
  const br = s.brain[to];
  if (!br || (to === 'hero' && s.live)) return;
  const rng = rngOf(s);
  const tr = br.trust[from] ?? 50;
  const suspicion = pct(persOf(to).suspicion ?? 50);
  const believe = NP.believe * (tr / 60) * (1.15 - suspicion * 0.5) * (info.sure === false ? 0.6 : 1);
  if (believed === false || (believed === undefined && !rng.chance(Math.min(0.95, believe)))) return;
  if (info.clue) {
    // 自分の見た物と矛盾する話は信じない
    const mine = aBits(s, to);
    if (countBits(andBits(mine, bitsOf(info.clue))) === 0) { caught(s, to, from, 'A'); return; }
    br.aHeard.push({ clue: info.clue, from });
  }
  if (info.order) br.aOrderClaims.push({ order: [...info.order], from });
  if (info.rule) {
    const k = s.puzzle.b.cands.indexOf(info.rule.r);
    if (k >= 0 && br.bCand[info.rule.c] & (1 << k)) { br.bPins = br.bPins.filter((x) => x.c !== info.rule!.c); br.bPins.push({ ...info.rule, from }); br.bCand[info.rule.c] = 1 << k; propagateB(br); }
    else caught(s, to, from, 'B');
  }
  if (info.mv) learnB(s, to, info.mv.p, info.mv.n, info.mv.c, info.mv.ok);
  if (info.wt) {
    const { i, g } = info.wt;
    if (g >= br.lo[i] && g <= br.hi[i]) { if (br.lo[i] !== br.hi[i]) { br.cClaims.push({ i, g, from }); br.lo[i] = g; br.hi[i] = g; } }
    else caught(s, to, from, 'C');
  }
}

/** a が b に嘘をつくか（性格と信頼。真同盟は嘘をつかない） */
export function wantsToLie(s: QuestState, a: CharId, b: CharId, trueAlly = false): boolean {
  if (a === 'hero' || trueAlly) return false;
  const ps = persOf(a);
  const tr = s.brain[a]?.trust[b] ?? 50;
  // 順位を争う相手ほど嘘をつく。もう鍵を 3 つ持つ人は退出していて話さない
  const p = NP.lieBase + (1 - pct(ps.morality)) * 0.22 + pct(ps.ambition) * 0.1 - (tr - 50) / 250;
  return rngOf(s).chance(Math.max(0.02, Math.min(0.6, p)));
}

/** NPC どうしの情報交換（同じ部屋で、時々） */
function npcTalk(s: QuestState, a: CharId): void {
  const br = s.brain[a];
  const rng = rngOf(s);
  br.nextTalk = s.t + NP.talkEveryMs * (0.7 + rng.next() * 0.9);
  const mates = s.players.filter((b) => b !== a && b !== 'hero' && !isOut(s, b) && s.brain[b].at.room === br.at.room && s.brain[b].busy <= s.t + 1500);
  if (!mates.length) return;
  const b = mates.sort((x, y) => (br.trust[y] ?? 50) - (br.trust[x] ?? 50))[0];
  const tr = br.trust[b] ?? 50;
  const coop = NP.shareChance * (0.6 + tr / 100) * (0.7 + pct(persOf(a).followership ?? 50) * 0.6) * (1.2 - pct(persOf(a).independence ?? 50) * 0.5);
  if (!rng.chance(Math.min(0.9, coop))) return;
  // 交換：それぞれ、相手が取り組んでいる部屋の話を 1 つ
  for (const [x, y] of [[a, b], [b, a]] as [CharId, CharId][]) {
    const room = s.brain[y].room ?? rng.pick(Q_KEYS);
    if (s.p[y].keys[room] !== undefined) continue;
    // 信頼している相手には、まとめて何件か（嘘をつく時は 1 件だけ混ぜる）
    const lie = wantsToLie(s, x, y);
    const n = lie ? 1 : 1 + Math.round(((s.brain[x].trust[y] ?? 50) / 100) * NP.shareMax);
    const sent = new Set<string>();
    for (let k = 0; k < n; k++) {
      const info = makeInfo(s, x, room, lie, y);
      if (!info || sent.has(JSON.stringify(info))) continue;
      sent.add(JSON.stringify(info));
      receiveInfo(s, x, y, info, lie);
    }
  }
  br.busy = Math.max(br.busy, s.t + 2500);
  s.brain[b].busy = Math.max(s.brain[b].busy, s.t + 2500);
}

// ---------------- 進行 ----------------

/** 会場（画面）が CPU の到着を知らせる。無い時（画面なし）は移動の見積もりの時刻で着く */
export interface QEnv { arrived(id: CharId, goal: Loc): boolean }

/** dt ミリ秒進める。CPU（と、画面なしの時は主人公の代わり）が考えて動く */
export function questTick(s: QuestState, dt: number, env?: QEnv): void {
  if (s.phase === 'done') return;
  if (s.t === 0 && !s.solo) formPacts(s);
  s.t = Math.min(DURATION_MS, s.t + dt);
  for (const id of s.players) {
    if (isOut(s, id) || s.p[id].left) continue;
    if (id === 'hero' && s.live) continue;
    const br = s.brain[id];
    if (br.busy > s.t) continue;
    if (br.act && br.goal) {
      const arrived = env ? env.arrived(id, br.goal) : s.t >= br.arriveAt;
      if (!arrived) continue;
      br.at = { ...br.goal };
      br.goal = null;
    }
    if (br.act) {
      const a = br.act;
      br.act = null;
      br.busy = s.t + perform(s, id, a);
      continue;
    }
    if (!s.solo && br.nextTalk <= s.t && id !== 'hero') { npcTalk(s, id); if (br.busy > s.t) continue; }
    const a = decide(s, id);
    br.act = a;
    const loc = locOfAct(s, a, id);
    if (loc && (loc.room !== br.at.room || loc.x !== br.at.x || loc.y !== br.at.y)) {
      br.goal = loc;
      br.arriveAt = s.t + (walkTiles(br.at, loc) / NPC_SPEED) * 1000;
    } else br.goal = null;
  }
  checkEnd(s);
}

/** 画面なしで最後まで（主人公が抜けた後・主人公のいない大会） */
export function questRunHeadless(s: QuestState): void {
  for (let guard = 0; guard < 20000 && s.phase !== 'done'; guard++) questTick(s, 250);
  s.phase = 'done';
}

// ---------------- 順位 ----------------

const lastKeyAt = (p: QPlayer) => Math.max(-1, ...Q_KEYS.map((k) => p.keys[k] ?? -1));

/** 順位：完走（3 つ目の鍵の時刻）→ 時間切れ（鍵の数 → 最後の鍵の時刻）→ ギブアップ（同じ順）。同じならアセンブルパズルの順位 */
export function questOrder(s: QuestState): CharId[] {
  const prio = (id: CharId) => { const i = s.priority.indexOf(id); return i < 0 ? 999 : i; };
  const group = (id: CharId) => (s.p[id].done !== undefined ? 0 : s.p[id].gaveUp !== undefined ? 2 : 1);
  return [...s.players].sort((a, b) => {
    const pa = s.p[a];
    const pb = s.p[b];
    return group(a) - group(b)
      || (group(a) === 0 ? pa.done! - pb.done! : 0)
      || keyCount(pb) - keyCount(pa)
      || (keyCount(pa) ? lastKeyAt(pa) - lastKeyAt(pb) : 0)
      || prio(a) - prio(b);
  });
}

// ---------------- 表示 ----------------

export interface QuestView {
  self: CharId | 'spectator';
  t: number;
  left: number;
  phase: 'play' | 'done';
  players: CharId[];
  mine: QPlayer | null;
  /** 完走した人（順に）とギブアップした人。ほかの人の鍵の数は出さない */
  finish: { id: CharId; t: number }[];
  gaveUp: CharId[];
  log: QLog[];
  /** 公開の情報：A の絵、B の床（色・数字・候補・開始数字）、C の基準。自分の必須マス・指定重量 */
  events: readonly string[];
  b: { cols: number; rows: number; cells: { c: number; n: number }[]; cands: BRule[]; startNum: number; startCol: number; goalCol: number; req: number[] };
  cTarget: number | null;
  refs: number[];
  ranking: CharId[] | null;
}

export function questView(s: QuestState, who: CharId | 'spectator'): QuestView {
  const pz = s.puzzle;
  const me = who === 'spectator' ? null : s.p[who];
  return {
    self: who,
    t: s.t,
    left: Math.max(0, DURATION_MS - s.t),
    phase: s.phase,
    players: [...s.players],
    mine: me ? JSON.parse(JSON.stringify(me)) : null,
    finish: s.finish.map((id) => ({ id, t: s.p[id].done! })),
    gaveUp: s.players.filter((x) => s.p[x].gaveUp !== undefined),
    log: who === 'spectator' ? [] : (s.log[who] ?? []).map((x) => ({ ...x })),
    events: A_EVENTS,
    b: { cols: pz.b.cols, rows: pz.b.rows, cells: pz.b.cells.map((c) => ({ ...c })), cands: [...pz.b.cands], startNum: pz.b.startNum, startCol: pz.b.startCol, goalCol: pz.b.goalCol, req: who === 'spectator' ? [] : [...(pz.b.req[who] ?? [])] },
    cTarget: who === 'spectator' ? null : pz.c.target[who] ?? null,
    refs: [...PV.c.refs],
    ranking: s.phase === 'done' ? questOrder(s) : null,
  };
}

// ---------------- 競技の登録 ----------------

const newPlayer = (startNum: number): QPlayer => ({ keys: {}, aWait: 0, cWait: 0, aFails: 0, bFails: 0, cFails: 0, weighs: 0, inspected: [], bRun: { on: false, at: -9, prev: startNum, mask: 0 }, draft: [], memo: {} });

export const QUEST: MatchEngine<QuestState, QuestMove, QuestView> = {
  id: QUEST_ID,
  get name() { return t('eng.quest.name'); },
  kind: 'main',
  minPlayers: 4,
  maxPlayers: 12,
  get summary() { return t('eng.quest.summary'); },
  get rules() { return t('eng.quest.rules', { min: AP.durationSec / 60, retry: AP.a.retrySec }).split('\n'); },
  init(players, rg, opts) {
    const seed = rg.int(1, 2 ** 31 - 1);
    const past = Array.isArray(opts?.past) ? (opts!.past as string[]) : [];
    const puzzle = genQuest(seed, players, past);
    const trust = (opts?.trust ?? {}) as Record<string, Record<string, number>>;
    const s: QuestState = {
      players: [...players], seed, puzzle, t: 0, phase: 'play', p: {}, brain: {}, log: {}, logId: 0, claims: [],
      rng: { s: (seed ^ 0x5bd1e995) >>> 0 }, priority: Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((p) => players.includes(p)) : [], fx: [], finish: [], bLast: [], offers: [], pacts: [],
    };
    players.forEach((id, i) => {
      s.p[id] = newPlayer(puzzle.b.startNum);
      s.log[id] = [];
      s.brain[id] = newBrain(s, i, Object.fromEntries(players.filter((x) => x !== id).map((x) => [x, trust[id]?.[x] ?? 50])));
    });
    return s;
  },
  live(s) { s.live = true; },
  waiting: () => [],
  open(s, p) { return !!s.live && p === 'hero' && s.phase === 'play' && !isOut(s, 'hero'); },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.live && s.players.includes('hero') && !isOut(s, 'hero')) return ['hero'];
    const npc = s.players.find((x) => x !== 'hero' && !isOut(s, x)) ?? s.players.find((x) => x !== 'hero');
    return npc ? [npc] : [];
  },
  stage(s) {
    if (s.phase === 'done') return { label: t('match.done') };
    return { label: t('quest.stage'), time: Math.max(1000, DURATION_MS - s.t), hall: !!s.live && !isOut(s, 'hero') };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (m.t === 'sim') return p !== 'hero' || !s.live;
    if (m.t === 'timeup') return true;
    if (isOut(s, p)) return false;
    const me = s.p[p];
    switch (m.t) {
      case 'inspect': return Number.isInteger(m.pt) && m.pt >= 0 && m.pt < s.puzzle.a.points.length;
      case 'aAnswer': return me.keys.A === undefined && s.t >= me.aWait && Array.isArray(m.order) && m.order.length === 8 && new Set(m.order).size === 8 && m.order.every((x) => x >= 0 && x < 8);
      case 'bStep': return Number.isInteger(m.to) && m.to >= -9 && m.to < s.puzzle.b.cells.length;
      case 'weigh': return Array.isArray(m.l) && Array.isArray(m.r) && [...m.l, ...m.r].every((x) => (C_IDS as readonly string[]).includes(x) || REF_IDS.includes(x)) && new Set([...m.l, ...m.r]).size === m.l.length + m.r.length && (m.l.length + m.r.length) > 0;
      case 'cAnswer': return me.keys.C === undefined && s.t >= me.cWait && Number.isInteger(m.set) && m.set > 0 && m.set < 256;
      case 'draft': return Array.isArray(m.order) && m.order.length <= 8;
      case 'memo': return typeof m.id === 'string' && (m.g === null || (Number.isInteger(m.g) && m.g >= 0 && m.g <= 99));
      case 'note': return !!m.log;
      case 'giveup': return true;
    }
    return false;
  },
  defaultMove: () => ({ t: 'timeup' }),
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`${QUEST_ID}: illegal move ${p} ${JSON.stringify(m).slice(0, 120)}`);
    const me = s.p[p];
    switch (m.t) {
      case 'sim': questRunHeadless(s); return;
      case 'timeup': s.t = DURATION_MS; s.phase = 'done'; return;
      case 'inspect': inspectA(s, p, m.pt); return;
      case 'aAnswer': answerA(s, p, m.order); return;
      case 'bStep': bStep(s, p, m.to); return;
      case 'weigh': weigh(s, p, m.l, m.r); return;
      case 'cAnswer': answerC(s, p, m.set); return;
      case 'draft': me.draft = [...m.order]; return;
      case 'memo': if (m.g === null) delete me.memo[m.id]; else me.memo[m.id] = m.g; return;
      case 'note': addLog(s, p, { ...m.log, src: 'note' }); return;
      case 'giveup': me.gaveUp = s.t; checkEnd(s); return;
    }
  },
  view: questView,
  ai: () => ({ t: 'sim' }),
  done: (s) => s.phase === 'done',
  scores(s) {
    const order = questOrder(s);
    return Object.fromEntries(order.map((id, i) => [id, AP.rankPoints[i] ?? Math.max(1, s.players.length - i)]));
  },
  ranking: (s) => questOrder(s).map((x) => [x]),
};

/** 鍵の数（本人以外には見せない。結果の画面と自動対戦の集計用） */
export const questKeys = (s: QuestState, id: CharId) => keyCount(s.p[id]);
export { keyCount as questKeyCount };
