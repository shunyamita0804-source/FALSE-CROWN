/**
 * クラウン・アウトブレイク（DAY2 クラウン・マッチ候補の試作。仮の名前。docs/outbreak_proto.md）
 *
 * 本人が選んだ簡略版（2026-12-01）：11 人前後の個人戦・6 ラウンド。区画は町の 4 施設（遊園地・映画館・市場・駅）。
 * - 配役は無作為（通常・感染者 2・治療者 1）。開始役職と今の感染状態は別のデータ。感染者どうしも最初は互いを知らない。
 * - 各ラウンド：相談（会場の時間 90 秒）→ 端末で行動を秘密に登録（決定したら変えられない）→ 全員の登録か締切で一斉公開。
 * - 行動：施設で回収（一人 4・二人以上 3）／安全回収（2・誰とも接しない）／支援（相手の回収 +1、受け取りは 1 ラウンド +2 まで）／
 *   治療を受ける／治療する（治療者だけ。相手も「治療を受ける」なら成立）／休み（未登録のまま締切）。
 * - 感染：そのラウンドの始めに感染している「開始時の感染者」と同じ施設で回収すると感染する（うつった人からはうつらない）。
 *   防護具（管理人の窓口）を買ったラウンドは感染しない。相談・会話・支援・治療ではうつらない。
 * - 得点：正常の回収は確定点、感染中（その回に感染した分を含む）の回収は仮得点。治療で仮得点を全部確定。
 *   終了時に残った仮得点の半分（切り捨て）を確定し、開始時の感染者 2 人に一律 +2。
 * - 公開：各ラウンドの全員の行き先（支援は相手も）と、各人の得点の増え方（確定と仮を合わせた数）。感染・治療の成否・役職は本人だけ。
 * - 他人のまだ公開されていない登録・感染状態は、どの view にも入れない（NPC も主人公も同じ）。
 * 得点はこの競技の中だけ（所持メダルとは別）。管理人の窓口の代金だけメダルを使う（個人どうしのメダルのやり取りは無し）。
 */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/outbreak_proto.json';
import { t } from '../i18n/i18n';
import { matchSkill } from '../data/abilities';
import { deskPay } from '../core/desk';
import { promiseRescue } from '../core/rescue';
import { noteCoop } from '../core/aftermath';
import type { GameState } from '../core/types';
import { honorOf, principled } from './cg';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';
import { catchLie, mannerDelta, noteManner, noteTj, pickManner, settleTalkJudge, type Manner, type TjHolder } from '../core/talkjudge';

export type Area = 'park' | 'cinema' | 'market' | 'station';
export const AREAS = CONF.areas as Area[];
export type Role = 'normal' | 'carrier' | 'healer';
export type Status = 'clean' | 'infected';
export const OB_CONF = CONF;
export const OB_ROUNDS = CONF.rounds;
export const OB_CONSULT_MS = CONF.consultSec * 1000;
const PTS = CONF.pts;

export type ObAct =
  | { k: 'area'; area: Area }
  | { k: 'safe' }
  | { k: 'support'; to: CharId }
  | { k: 'treated' }
  | { k: 'treat'; to: CharId }
  | { k: 'rest' };

/** 公開される行き先（スクリーンの地図の上の場所） */
export type Dest = Area | 'safe' | 'support' | 'clinic' | 'rest';
export const destOf = (a: ObAct): Dest => (a.k === 'area' ? a.area : a.k === 'safe' ? 'safe' : a.k === 'support' ? 'support' : a.k === 'rest' ? 'rest' : 'clinic');
const collects = (a: ObAct | undefined) => !!a && (a.k === 'area' || a.k === 'safe');

/** 会話のコマンド（4 つの見出しの下）。状態：askStatus askRole showMe show tell　行き先：askDest together　協力：askSupport offerSupport askTreat askHealer　約束：rescueAsk rescueOffer */
/**
 * 会話の札。全競技共通の会話の札（設計メモ 2026-12-01 の 3.3）で、第三者（about）についての札を 3 つ足した：
 * askThink（［誰］をどう思う？：相手の疑いを聞く）・accuse（［誰］は感染していると思う：疑いを広げる）・
 * isolate（［誰］を支援しないで：2 対 1 で第三者を孤立させる）。
 */
export type ReqKind = 'askStatus' | 'askRole' | 'showMe' | 'show' | 'tell' | 'askDest' | 'together' | 'askSupport' | 'offerSupport' | 'askTreat' | 'askHealer' | 'rescueAsk' | 'rescueOffer'
  | 'askThink' | 'accuse' | 'isolate';
export const REQ_KINDS: ReqKind[] = ['askStatus', 'askRole', 'showMe', 'show', 'tell', 'askDest', 'together', 'askSupport', 'offerSupport', 'askTreat', 'askHealer', 'rescueAsk', 'rescueOffer', 'askThink', 'accuse', 'isolate'];
/** 第三者（about）についての札 */
export const OB_ABOUT_KINDS: ReqKind[] = ['askThink', 'accuse', 'isolate'];
/** 会話の札の調整値 */
export const OB_TALK = CONF.talk;

export interface ObReq {
  kind: ReqKind;
  to: CharId;
  /** together：一緒に回収する施設 */
  area?: Area;
  /** tell：口で言った自分の状態・役職（本当とは限らない） */
  claim?: { status?: Status; role?: Role };
  /** 第三者の札：誰についての話か */
  about?: CharId;
  /** 頼む・組む の札の口調（無ければ対等。core/talkjudge.ts） */
  manner?: Manner;
}

export type Answer = Status | Role | Area | 'safe' | 'secret' | 'vague' | 'notHealer' | 'unknown' | CharId;

export interface ObOffer extends ObReq {
  id: number;
  round: number;
  from: CharId;
  delivered: boolean;
  /** cond：「あなたも見せるなら」（端末を見せてほしい、への条件つきの返事） */
  reply: 'pending' | 'yes' | 'no' | 'cond' | 'expired';
  condReply?: 'pending' | 'yes' | 'no';
  /** 聞かれたことへの答え（発言。本当とは限らない） */
  answer?: Answer;
  /** 断った・答えた言い方（台詞の種類） */
  tone?: string;
  /** tell：口で伝えた中身が嘘（主人公の画面には出さない。NPC は catchLie を通してだけ見る） */
  lie?: boolean;
}

/** 記録（手帳）：出所と時点を分ける。said＝本人の発言、seen＝端末で確認、heard＝伝聞、alarm＝管理人の感染警報 */
export interface ObNote {
  owner: CharId;
  round: number;
  about: CharId | null;
  src: 'said' | 'seen' | 'heard' | 'alarm';
  field: 'status' | 'role' | 'healer' | 'dest' | 'area';
  value: string;
  /** 伝聞・発言の話し手 */
  from?: CharId;
  /** alarm：どの施設の、どのラウンドの話か */
  area?: Area;
  of?: number;
  /** 聞いた人が嘘と見抜いた発言（読みには使わない） */
  doubted?: boolean;
}

/** 管理人の窓口の記録（本人だけ）。alarm は前のラウンドのその施設に開始時の感染者がいたか。guard はそのラウンドの防護具 */
export interface ObDesk {
  round: number;
  who: CharId;
  item: 'alarm' | 'guard';
  area?: Area;
  answer?: boolean;
  paid?: boolean;
  void?: boolean;
}

export interface ObRoundLog {
  round: number;
  dest: Record<string, Dest>;
  /** 支援の相手（公開。支援は相手の所へ行く） */
  supportTo: Record<string, CharId>;
  counts: Record<Area, number>;
  /** 各人の増え方（確定と仮を合わせた数。公開） */
  gain: Record<string, number>;
  /** 未登録のまま締切になった人（休み） */
  auto: CharId[];
}

/** 本人だけに届く結果 */
export interface ObPrivate {
  round: number;
  who: CharId;
  infected?: boolean;
  guarded?: boolean;
  cured?: boolean;
  treatOk?: boolean;
  treatNone?: boolean;
  banked: number;
  pending: number;
  supportIn: number;
  supportFizzle?: boolean;
  supportLanded?: boolean;
}

export interface ObState extends TjHolder {
  players: CharId[];
  round: number;
  phase: 'brief' | 'talk' | 'reveal' | 'done';
  role: Record<string, Role>;
  infected: Record<string, boolean>;
  banked: Record<string, number>;
  pending: Record<string, number>;
  /** 秘密の登録（決定したら変えられない。他人には登録したかだけ見える） */
  reg: Record<string, ObAct | null>;
  /** NPC：相談の始めの考え（まだ登録ではない。締切で登録になる） */
  intent: Record<string, ObAct | null>;
  ready: Record<string, boolean>;
  acted: Record<string, boolean>;
  live?: boolean;
  waiting?: Record<string, boolean>;
  offers: ObOffer[];
  nextId: number;
  notes: ObNote[];
  desk: ObDesk[];
  log: ObRoundLog[];
  priv: ObPrivate[];
  priority: CharId[];
  /** 終了時の内訳（done の後） */
  final?: Record<string, { banked: number; halved: number; lost: number; bonus: number; total: number }>;
  /** 開発・検証用：人ごとの戦い方の癖（自動対戦の比較だけ。ふだんは空） */
  style?: Record<string, ObStyle>;
  /** 競技の外（関係・救済の約束）へ反映した印 */
  applied?: Record<string, boolean>;
}

/** 検証用の戦い方（tests/ob_sim.test.ts）。ふだんの NPC は持たない */
export type ObStyle = 'group' | 'adhoc' | 'solo' | 'safe' | 'treatFirst' | 'collectFirst' | 'plot' | 'counter';

export interface ObRow { id: CharId; rank: number; total: number; byPriority: boolean }

export interface ObView {
  self: CharId | 'spectator';
  players: CharId[];
  round: number;
  rounds: number;
  phase: ObState['phase'];
  /** 本人だけ：開始役職・今の状態・確定点・仮得点・このラウンドの支援の受け取り */
  myRole: Role | null;
  myStatus: Status | null;
  banked: number;
  pending: number;
  myReg: ObAct | null;
  /** 登録したか（全員。中身は出さない） */
  registered: Record<string, boolean>;
  /** 公開：暫定得点（確定と仮の合計） */
  totals: Record<string, number>;
  rows: ObRow[];
  log: ObRoundLog[];
  /** 本人だけに届いた結果 */
  priv: ObPrivate[];
  inbox: ObOffer[];
  /** 自分が加わっている話（全ラウンド） */
  offers: ObOffer[];
  notes: ObNote[];
  desk: ObDesk[];
  /** 防護具をもう使ったか（競技中 1 回） */
  guardUsed: boolean;
  live: boolean;
  acted: boolean;
  ready: boolean;
  priority: CharId[];
  /** 終了後だけ：全員の開始役職と内訳 */
  roles?: Record<string, Role>;
  final?: ObState['final'];
  style?: ObStyle;
}

// ---------------- 基本 ----------------

const prio = (s: { priority: CharId[] }, p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
const totalOf = (s: Pick<ObState, 'banked' | 'pending'>, p: CharId) => (s.banked[p] ?? 0) + (s.pending[p] ?? 0);

function rowsOf(s: ObState): ObRow[] {
  const score = (p: CharId) => (s.final ? s.final[p].total : totalOf(s, p));
  const order = [...s.players].sort((a, b) => score(b) - score(a) || prio(s, a) - prio(s, b));
  return order.map((id, i) => ({ id, rank: i + 1, total: score(id), byPriority: i > 0 && score(order[i - 1]) === score(id) }));
}

export function validAct(s: Pick<ObState, 'players' | 'role'>, p: CharId, a: ObAct | null | undefined): boolean {
  if (!a || typeof a !== 'object') return false;
  switch (a.k) {
    case 'area': return AREAS.includes(a.area);
    case 'safe': case 'treated': case 'rest': return true;
    case 'support': return s.players.includes(a.to) && a.to !== p;
    // 治療者は自分を治療できない
    case 'treat': return s.role[p] === 'healer' && s.players.includes(a.to) && a.to !== p;
    default: return false;
  }
}

/** 同じラウンドに、同じ相手へ同じ話は 1 回 */
export function canOffer(s: ObState, from: CharId, r: ObReq): boolean {
  if (s.phase !== 'talk' || !r || !REQ_KINDS.includes(r.kind) || !s.players.includes(r.to) || r.to === from) return false;
  if (r.kind === 'together' && !AREAS.includes(r.area as Area)) return false;
  if (r.kind === 'tell' && (!r.claim || (!r.claim.status && !r.claim.role))) return false;
  if (r.kind === 'tell' && r.claim?.status && !['clean', 'infected'].includes(r.claim.status)) return false;
  if (r.kind === 'tell' && r.claim?.role && !['normal', 'carrier', 'healer'].includes(r.claim.role)) return false;
  if (OB_ABOUT_KINDS.includes(r.kind)) { if (!r.about || !s.players.includes(r.about) || r.about === from || r.about === r.to) return false; } else if (r.about) return false;
  return !s.offers.some((o) => o.round === s.round && o.from === from && o.to === r.to && o.kind === r.kind && o.about === r.about);
}

function place(s: ObState, from: CharId, r: ObReq, delivered: boolean): ObOffer {
  const o: ObOffer = { id: s.nextId++, round: s.round, from, kind: r.kind, to: r.to, area: r.area, claim: r.claim ? { ...r.claim } : undefined, delivered, reply: 'pending' };
  if (r.about) o.about = r.about;
  if (r.manner && r.manner !== 'equal') o.manner = r.manner;
  // 口で伝えた状態・役職が本当か（聞いた人の AI は catchLie を通してだけ見る。主人公の画面には出さない）
  if (r.kind === 'tell' && ((r.claim?.status && r.claim.status !== (s.infected[from] ? 'infected' : 'clean')) || (r.claim?.role && r.claim.role !== s.role[from]))) o.lie = true;
  s.offers.push(o);
  if (delivered) onDelivered(s, o);
  return o;
}

/** 口調を付けられる札（頼む・組む） */
const MANNER_KINDS = new Set<ReqKind>(['together', 'askSupport', 'askTreat', 'isolate', 'rescueAsk']);

/** 届いた時点で決まる記録（見せた・言った） */
function onDelivered(s: ObState, o: ObOffer): void {
  if (o.kind === 'show') {
    s.notes.push({ owner: o.to, round: s.round, about: o.from, src: 'seen', field: 'status', value: s.infected[o.from] ? 'infected' : 'clean' });
    o.reply = 'yes';
  }
  if (o.kind === 'tell') {
    if (o.claim?.status) s.notes.push({ owner: o.to, round: s.round, about: o.from, src: 'said', field: 'status', value: o.claim.status, from: o.from });
    if (o.claim?.role) s.notes.push({ owner: o.to, round: s.round, about: o.from, src: 'said', field: 'role', value: o.claim.role, from: o.from });
    // 主人公は自分で判断する（返事は要らない）。NPC は嘘を見抜くか確かめてから答える（replyTo の tell）
    if (o.to === 'hero') o.reply = 'yes';
  }
  // ［誰］は感染していると思う：聞いた人の記録に「伝聞」として残る（信じるかは、話し手への信頼で決まる）
  if (o.kind === 'accuse' && o.about) {
    s.notes.push({ owner: o.to, round: s.round, about: o.about, src: 'heard', field: 'status', value: 'infected', from: o.from });
    o.reply = 'yes';
    o.tone = 'acc_heard';
  }
}

/** 返事で決まる記録 */
function onReply(s: ObState, o: ObOffer): void {
  const asker = o.from;
  const who = o.to;
  const a = o.answer;
  if (o.kind === 'askStatus' && (a === 'clean' || a === 'infected')) s.notes.push({ owner: asker, round: s.round, about: who, src: 'said', field: 'status', value: a, from: who });
  if (o.kind === 'askRole' && (a === 'normal' || a === 'carrier' || a === 'healer')) s.notes.push({ owner: asker, round: s.round, about: who, src: 'said', field: 'role', value: a, from: who });
  if (o.kind === 'askDest' && a && (AREAS.includes(a as Area) || a === 'safe')) s.notes.push({ owner: asker, round: s.round, about: who, src: 'said', field: 'dest', value: a, from: who });
  if (o.kind === 'askHealer' && a && s.players.includes(a as CharId)) s.notes.push({ owner: asker, round: s.round, about: a as CharId, src: 'heard', field: 'healer', value: 'healer', from: who });
  if (o.kind === 'askThink' && o.about && (a === 'clean' || a === 'infected')) s.notes.push({ owner: asker, round: s.round, about: o.about, src: 'heard', field: 'status', value: a, from: who });
  // 嘘を見抜いた：その発言は読みに使わず、関係に残す（core/talkjudge.ts）
  if (o.kind === 'tell' && o.reply === 'no') {
    for (const n of s.notes) if (n.owner === who && n.round === s.round && n.about === asker && n.src === 'said' && n.from === asker && ((n.field === 'status' && n.value === o.claim?.status) || (n.field === 'role' && n.value === o.claim?.role))) n.doubted = true;
    noteTj(s, { kind: 'caught', a: asker, b: who });
  }
  if (MANNER_KINDS.has(o.kind) && o.reply !== 'pending') noteManner(s, o.manner, asker, who, o.reply === 'yes' || (o.reply === 'cond' && o.condReply === 'yes'));
  if (o.kind === 'askTreat' && o.reply === 'yes') s.notes.push({ owner: asker, round: s.round, about: who, src: 'said', field: 'role', value: 'healer', from: who });
  if (o.kind === 'showMe' && (o.reply === 'yes' || (o.reply === 'cond' && o.condReply === 'yes'))) {
    s.notes.push({ owner: asker, round: s.round, about: who, src: 'seen', field: 'status', value: s.infected[who] ? 'infected' : 'clean' });
    if (o.reply === 'cond') s.notes.push({ owner: who, round: s.round, about: asker, src: 'seen', field: 'status', value: s.infected[asker] ? 'infected' : 'clean' });
  }
}

function startRound(s: ObState): void {
  s.phase = 'brief';
  s.reg = Object.fromEntries(s.players.map((p) => [p, null]));
  s.intent = Object.fromEntries(s.players.map((p) => [p, null]));
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
  s.acted = {};
  if (s.waiting) s.waiting = {};
}

/** 窓口の記録が効いているか（払いは直後の settle。払えなかった物は void） */
const deskOn = (d: ObDesk) => !d.void;
const guardOn = (s: ObState, p: CharId, round: number) => s.desk.some((d) => d.who === p && d.item === 'guard' && d.round === round && deskOn(d));

/** ラウンドの解決：感染 → 回収と支援 → 治療 */
function resolveRound(s: ObState): void {
  const r = s.round;
  const acts: Record<string, ObAct> = {};
  const auto: CharId[] = [];
  for (const p of s.players) {
    const a = s.reg[p];
    if (a && validAct(s, p, a)) acts[p] = a;
    else { acts[p] = { k: 'rest' }; auto.push(p); }
  }
  const inf0 = { ...s.infected };
  const priv: Record<string, ObPrivate> = Object.fromEntries(s.players.map((p) => [p, { round: r, who: p, banked: 0, pending: 0, supportIn: 0 }]));
  // 感染：同じ施設に、ラウンドの始めに感染している開始時の感染者（自分以外）がいれば感染。防護具のラウンドは防ぐ
  const counts = Object.fromEntries(AREAS.map((x) => [x, 0])) as Record<Area, number>;
  // 町全体で 1 ラウンドにうつる人数の上限（perRound、0 は無制限）。どの施設から数えるかはラウンドごとにずらす
  let roundLeft = CONF.infect?.perRound || Infinity;
  for (const area of AREAS.map((_, i) => AREAS[(i + r) % AREAS.length])) {
    const mem = s.players.filter((p) => acts[p].k === 'area' && (acts[p] as { area: Area }).area === area);
    counts[area] = mem.length;
    const src = mem.filter((p) => s.role[p] === 'carrier' && inf0[p]);
    if (!src.length) continue;
    // うつる相手：上限（感染者 1 人あたり perCarrier 人、0 は無制限）があれば、大会の優先順位をラウンドごとにずらした順で選ぶ
    const exposed = mem.filter((p) => !inf0[p]).sort((a, b) => prio(s, a) - prio(s, b));
    const cap = CONF.infect?.perCarrier ? CONF.infect.perCarrier * src.length : exposed.length;
    const order = exposed.map((_, i) => exposed[(i + r) % exposed.length]);
    let n = 0;
    for (const p of order) {
      if (n >= cap || roundLeft <= 0) break;
      roundLeft--;
      if (guardOn(s, p, r)) { priv[p].guarded = true; n++; continue; }
      s.infected[p] = true;
      priv[p].infected = true;
      n++;
    }
  }
  // 支援：相手が回収している時だけ。受け取りは 1 ラウンド +2 まで（優先順位の順に数え、あふれた分は不発）
  const supIn: Record<string, number> = {};
  const supportTo: Record<string, CharId> = {};
  const supporters = s.players.filter((p) => acts[p].k === 'support').sort((a, b) => prio(s, a) - prio(s, b));
  for (const p of supporters) {
    const to = (acts[p] as { to: CharId }).to;
    supportTo[p] = to;
    if (!collects(acts[to]) || (supIn[to] ?? 0) >= PTS.supportRoundCap) { priv[p].supportFizzle = true; continue; }
    supIn[to] = (supIn[to] ?? 0) + PTS.support;
    priv[p].supportLanded = true;
  }
  const gain: Record<string, number> = Object.fromEntries(s.players.map((p) => [p, 0]));
  for (const p of s.players) {
    const a = acts[p];
    if (!collects(a)) continue;
    const base = a.k === 'safe' ? PTS.safe : counts[(a as { area: Area }).area] <= 1 ? PTS.solo : PTS.shared;
    const g = base + (supIn[p] ?? 0);
    priv[p].supportIn = supIn[p] ?? 0;
    gain[p] += g;
    // 感染中（この回に感染した分を含む）は仮得点
    if (s.infected[p]) { s.pending[p] += g; priv[p].pending += g; } else { s.banked[p] += g; priv[p].banked += g; }
  }
  // 治療：治療者が「治療する→相手」、相手が「治療を受ける」で成立。感染していれば正常に戻り、仮得点を全部確定。治療者に確定 2 点
  for (const h of s.players) {
    const a = acts[h];
    if (a.k !== 'treat') continue;
    const pt = a.to;
    if (acts[pt]?.k !== 'treated') { priv[h].treatNone = true; continue; }
    if (s.infected[pt]) {
      s.infected[pt] = false;
      s.banked[pt] += s.pending[pt];
      priv[pt].banked += s.pending[pt];
      s.pending[pt] = 0;
      priv[pt].cured = true;
      s.banked[h] += PTS.treat;
      priv[h].banked += PTS.treat;
      gain[h] += PTS.treat;
      priv[h].treatOk = true;
    } else priv[h].treatOk = false;
  }
  for (const p of s.players) if (acts[p].k === 'treated' && !s.players.some((h) => acts[h].k === 'treat' && (acts[h] as { to: CharId }).to === p)) priv[p].treatNone = true;
  s.log.push({ round: r, dest: Object.fromEntries(s.players.map((p) => [p, destOf(acts[p])])), supportTo, counts, gain, auto });
  s.priv.push(...s.players.map((p) => priv[p]));
  s.phase = 'reveal';
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
  if (s.waiting) s.waiting = {};
}

function finish(s: ObState): void {
  s.final = {};
  for (const p of s.players) {
    const halved = Math.floor(s.pending[p] / 2);
    const bonus = s.role[p] === 'carrier' ? PTS.carrierBonus : 0;
    s.final[p] = { banked: s.banked[p], halved, lost: s.pending[p] - halved, bonus, total: s.banked[p] + halved + bonus };
  }
  s.phase = 'done';
}

// ---------------- view ----------------

export function viewOf(s: ObState, p: CharId | 'spectator'): ObView {
  const me = p === 'spectator' ? null : p;
  const done = s.phase === 'done';
  // 伝えた話が嘘かは、主人公には見せない（自分の話は自分で分かる）。NPC は catchLie を通してだけ使う
  const clip = (o: ObOffer): ObOffer => { const c = structuredClone(o); if (me === 'hero' && o.from !== 'hero') delete c.lie; return c; };
  return {
    self: p,
    players: [...s.players],
    round: s.round,
    rounds: OB_ROUNDS,
    phase: s.phase,
    myRole: me ? s.role[me] : null,
    myStatus: me ? (s.infected[me] ? 'infected' : 'clean') : null,
    banked: me ? s.banked[me] : 0,
    pending: me ? s.pending[me] : 0,
    myReg: me ? s.reg[me] ?? null : null,
    registered: Object.fromEntries(s.players.map((q) => [q, !!s.reg[q]])),
    totals: Object.fromEntries(s.players.map((q) => [q, totalOf(s, q)])),
    rows: rowsOf(s),
    log: s.log.map((L) => structuredClone(L)),
    priv: me ? s.priv.filter((x) => x.who === me).map((x) => ({ ...x })) : [],
    inbox: me ? s.offers.filter((o) => o.round === s.round && o.to === me && o.delivered && o.reply === 'pending').map(clip) : [],
    offers: me ? s.offers.filter((o) => o.from === me || (o.to === me && o.delivered)).map(clip) : [],
    notes: me ? s.notes.filter((n) => n.owner === me).map((n) => ({ ...n })) : [],
    desk: me ? s.desk.filter((d) => d.who === me).map((d) => ({ ...d })) : [],
    guardUsed: me ? s.desk.some((d) => d.who === me && d.item === 'guard' && deskOn(d)) : false,
    live: !!s.live,
    acted: me ? !!s.acted[me] : true,
    ready: me ? !!s.ready[me] : true,
    priority: [...s.priority],
    roles: done ? { ...s.role } : undefined,
    final: done && s.final ? structuredClone(s.final) : undefined,
    style: me ? s.style?.[me] : undefined,
  };
}

// ---------------- NPC の判断（ゲーム内の判断。生成 AI には繋がない） ----------------

const pct = (v: number) => v / 100;

/** 相手の言葉をどれだけ当てにするか（0..1）。信頼・友好度・同盟。疑い深い人ほど割り引く */
function credence(v: ObView, ctx: AiCtx, q: CharId): number {
  if (ctx.trueAllies?.includes(q)) return 0.95;
  const r = ctx.relation(q);
  let w = Math.max(0, Math.min(1, (r.trust - 15) / 85)) * (1.15 - pct(ctx.personality.suspicion) * 0.5);
  if (ctx.allies.includes(q)) w += 0.12;
  if ((ctx.friendship?.(q) ?? 40) >= 70) w += 0.1;
  // 前に言った行き先と、実際の行き先が違った（公開の記録から）
  for (const n of v.notes) if (n.src === 'said' && n.field === 'dest' && n.about === q && v.log[n.round] && v.log[n.round].dest[q] !== n.value) w -= 0.15;
  // 嘘と見抜いた発言
  for (const n of v.notes) if (n.doubted && n.from === q) w -= 0.2;
  return Math.max(0.05, Math.min(0.9, w));
}

export interface ObBelief {
  /** 開始時の感染者だと思う度合い */
  carrier: Record<string, number>;
  /** 今感染していると思う度合い（感染源になるのは開始時の感染者だけ） */
  infected: Record<string, number>;
  /** 治療者だと思う度合い */
  healer: Record<string, number>;
  /** 感染源として今も働く度合い（開始時の感染者で、まだ治っていない） */
  source: Record<string, number>;
}

/** 公開の記録・自分の記録・自分に届いた結果だけから、他の人の感染と役職を見積もる（他人の未公開の情報は見ない） */
export function believe(v: ObView, ctx: AiCtx): ObBelief {
  const me = v.self as CharId;
  const others = v.players.filter((q) => q !== me);
  const nCar = v.myRole === 'carrier' ? CONF.roles.carrier - 1 : CONF.roles.carrier;
  const nHeal = v.myRole === 'healer' ? 0 : CONF.roles.healer;
  const memory = 1 - Math.min(0.6, ctx.memoryLoss);
  const carrier: Record<string, number> = Object.fromEntries(others.map((q) => [q, nCar / others.length]));
  const healer: Record<string, number> = Object.fromEntries(others.map((q) => [q, nHeal / others.length]));
  const cured: Record<string, number> = Object.fromEntries(others.map((q) => [q, 0]));
  const lift = (q: CharId, f: number) => { if (q in carrier) carrier[q] = Math.min(0.97, carrier[q] * f); };
  // 発言（役職）・伝聞（治療者）
  for (const n of v.notes) {
    if (!n.about || n.about === me || !(n.about in carrier)) continue;
    // 嘘と見抜いた「正常だ」「通常だ」：隠したいことがある（開始時の感染者かもしれない）
    if (n.doubted) { if ((n.field === 'status' && n.value === 'clean') || (n.field === 'role' && n.value !== 'carrier')) lift(n.about, 1 + OB_TALK.caughtLift); continue; }
    const c = (n.from ? credence(v, ctx, n.from) : 0.6) * memory;
    if (n.field === 'role') {
      if (n.value === 'carrier') lift(n.about, 1 + c * 6);
      else { lift(n.about, 1 - c * 0.7); if (n.value === 'healer') healer[n.about] = Math.max(healer[n.about], 0.3 + c * 0.6); }
    }
    if (n.field === 'healer') healer[n.about] = Math.max(healer[n.about], 0.2 + c * 0.5);
    // 伝聞の「感染していると思う」：開始時の感染者かもしれない（本人の発言より弱く見る）
    if (n.field === 'status' && n.src === 'heard') lift(n.about, n.value === 'infected' ? 1 + c * OB_TALK.heardLift : 1 - c * 0.4);
  }
  // 管理人の感染警報：前のラウンドのその施設に開始時の感染者がいたか（確か）
  for (const d of v.desk) {
    if (d.item !== 'alarm' || d.void || d.answer === undefined || !d.area) continue;
    const L = v.log[d.round - 1];
    if (!L) continue;
    const mem = others.filter((q) => L.dest[q] === d.area);
    if (!d.answer) for (const q of mem) carrier[q] *= 0.05;
    else {
      const none = mem.reduce((a, q) => a * (1 - carrier[q]), 1);
      for (const q of mem) carrier[q] = Math.min(0.97, carrier[q] / Math.max(0.05, 1 - none));
    }
  }
  // 自分が施設で感染した：その回、同じ施設に開始時の感染者がいた
  for (const x of v.priv) {
    if (!x.infected) continue;
    const L = v.log[x.round];
    const mem = others.filter((q) => L.dest[q] === L.dest[me]);
    const none = mem.reduce((a, q) => a * (1 - carrier[q]), 1);
    for (const q of mem) carrier[q] = Math.min(0.97, carrier[q] / Math.max(0.05, 1 - none));
  }
  // 自分が施設で回収して感染しなかった（防護具なし）：同じ施設の人は、感染源として働いていなかった
  for (const x of v.priv) {
    const L = v.log[x.round];
    if (!L || x.infected || x.guarded || !AREAS.includes(L.dest[me] as Area)) continue;
    const before = v.priv.some((y) => y.round < x.round && y.infected) && !v.priv.some((y) => y.round < x.round && y.cured);
    if (before) continue;
    for (const q of others) if (L.dest[q] === L.dest[me]) carrier[q] *= 0.35;
  }
  // 治療の跡：診療所へ行った人のうち、得点が治療の点だけ増えた人は治療者。同じ回に診療所へ行った人は治った
  for (const L of v.log) {
    const clinic = v.players.filter((q) => L.dest[q] === 'clinic');
    const doc = clinic.find((q) => L.gain[q] === PTS.treat);
    if (doc && doc in healer) healer[doc] = 0.95;
    if (doc) for (const q of clinic) if (q !== doc && q in cured) cured[q] = L.round + 1;
  }
  // 割合を、残りの人数に合わせて整える
  const sumC = others.reduce((a, q) => a + carrier[q], 0);
  if (sumC > 0) for (const q of others) carrier[q] = Math.min(0.97, (carrier[q] * nCar) / sumC);
  // 今の感染：開始時の感染者は治るまで感染。ほかは、公開の行き先から感染の見込みを積み上げる（端末で見た・言われた状態で置き直す）
  const infected: Record<string, number> = {};
  const source: Record<string, number> = {};
  for (const q of others) { infected[q] = carrier[q]; source[q] = carrier[q]; }
  for (const L of v.log) {
    for (const q of others) {
      if (cured[q] === L.round + 1) { infected[q] = 0; source[q] = 0; continue; }
      if (!AREAS.includes(L.dest[q] as Area)) continue;
      const risk = 1 - others.filter((c) => c !== q && L.dest[c] === L.dest[q]).reduce((a, c) => a * (1 - source[c]), 1);
      infected[q] = infected[q] + (1 - infected[q]) * risk;
    }
    for (const n of v.notes) {
      if (n.round !== L.round || !n.about || !(n.about in infected) || n.field !== 'status' || n.doubted) continue;
      if (n.src === 'seen') infected[n.about] = n.value === 'infected' ? 1 : 0;
      else if (n.src === 'said') { const c = credence(v, ctx, n.from ?? n.about) * memory; infected[n.about] = n.value === 'infected' ? infected[n.about] + (1 - infected[n.about]) * c : infected[n.about] * (1 - c * 0.6); }
      else if (n.src === 'heard') { const c = credence(v, ctx, n.from ?? n.about) * memory * OB_TALK.heardWeight; infected[n.about] = n.value === 'infected' ? infected[n.about] + (1 - infected[n.about]) * c : infected[n.about] * (1 - c * 0.5); }
      if (n.src === 'seen' && n.value === 'clean') source[n.about] = 0;
    }
  }
  // 今のラウンドの、端末で見た・言われた状態
  for (const n of v.notes) {
    if (n.round !== v.round || !n.about || !(n.about in infected) || n.field !== 'status' || n.doubted) continue;
    if (n.src === 'seen') { infected[n.about] = n.value === 'infected' ? 1 : 0; if (n.value === 'clean') source[n.about] = 0; }
    // このラウンドに聞いた疑い（伝聞）：感染源の見込みも少し上げる
    if (n.src === 'heard' && n.from) {
      const c = credence(v, ctx, n.from) * memory * OB_TALK.heardWeight;
      if (n.value === 'infected') { infected[n.about] += (1 - infected[n.about]) * c; source[n.about] = Math.min(0.97, source[n.about] + (1 - source[n.about]) * c * 0.5); }
      else { infected[n.about] *= 1 - c * 0.5; source[n.about] *= 1 - c * 0.3; }
    }
  }
  return { carrier, infected, healer, source };
}

/** その人がこのラウンドにどこへ行きそうか（公開の過去・聞いた行き先・一緒に回収の約束から。未公開の登録は見ない） */
function whereOf(v: ObView, ctx: AiCtx, q: CharId): Record<Dest, number> {
  const out: Record<string, number> = { park: 0.2, cinema: 0.2, market: 0.2, station: 0.2, safe: 0.12, support: 0.03, clinic: 0.04, rest: 0.01 };
  // 前の回と同じ施設には少し行きやすい
  const last = v.log[v.log.length - 1]?.dest[q];
  if (last && AREAS.includes(last as Area)) out[last] += 0.06;
  for (const n of v.notes) if (n.round === v.round && n.about === q && n.field === 'dest' && n.src === 'said') {
    const c = credence(v, ctx, q) * 0.8;
    for (const k of Object.keys(out)) out[k] *= 1 - c;
    out[n.value] = (out[n.value] ?? 0) + c;
  }
  for (const o of v.offers) if (o.round === v.round && o.kind === 'together' && o.reply === 'yes' && (o.from === q || o.to === q)) {
    const c = 0.5 + credence(v, ctx, q) * 0.4;
    for (const k of Object.keys(out)) out[k] *= 1 - c;
    out[o.area!] += c;
  }
  const sum = Object.values(out).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(out)) out[k] /= sum;
  return out as Record<Dest, number>;
}

/** このラウンドに、自分が約束した支援の相手・自分に約束された支援の数・成立した治療 */
function deals(v: ObView) {
  const me = v.self as CharId;
  const mine = v.offers.filter((o) => o.round === v.round && o.reply === 'yes');
  const supportFor = mine.filter((o) => (o.kind === 'askSupport' && o.to === me) || (o.kind === 'offerSupport' && o.from === me)).map((o) => (o.kind === 'askSupport' ? o.from : o.to));
  const supportBy = mine.filter((o) => (o.kind === 'askSupport' && o.from === me) || (o.kind === 'offerSupport' && o.to === me)).map((o) => (o.kind === 'askSupport' ? o.to : o.from));
  const treatMe = mine.find((o) => o.kind === 'askTreat' && o.from === me)?.to ?? null;
  const treatFor = mine.filter((o) => o.kind === 'askTreat' && o.to === me).map((o) => o.from);
  const together = mine.filter((o) => o.kind === 'together' && (o.from === me || o.to === me));
  /** 「［誰］を支援しないで」を引き受けた相手（誰を支援しないか → 頼んだ人） */
  const shun = mine.filter((o) => o.kind === 'isolate' && o.to === me && o.about).map((o) => ({ about: o.about as CharId, by: o.from }));
  return { supportFor, supportBy, treatMe, treatFor, together, shun };
}

/** 行動ごとの値（自分の見込み。honor は約束を守る気持ち） */
function utilities(v: ObView, ctx: AiCtx, b = believe(v, ctx)): { act: ObAct; u: number }[] {
  const me = v.self as CharId;
  const P = ctx.personality;
  const others = v.players.filter((q) => q !== me);
  const left = v.rounds - v.round - 1;
  const where = Object.fromEntries(others.map((q) => [q, whereOf(v, ctx, q)]));
  const d = deals(v);
  const st = v.style;
  const infected = v.myStatus === 'infected';
  const guard = v.desk.some((x) => x.item === 'guard' && x.round === v.round && !x.void);
  const healerKnown = Math.max(0, ...others.map((q) => b.healer[q]));
  // 感染したまま終わると仮得点は半分。治療の見込みが低いほど、仮得点の値打ちは下がる
  // 感染中の人：治療を受けるまでは半分と見る（治療の当てがあれば少し上）
  const keep = infected ? 0.5 + healerKnown * 0.15 * (left > 0 ? 1 : 0) : Math.min(0.95, 0.5 + healerKnown * 0.35 * (left > 0 ? 1 : 0));
  const supportIn = Math.min(PTS.supportRoundCap, d.supportBy.length) * (0.6 + skill(ctx.stats.strategy) * 0.3);
  const rank = v.rows.find((r) => r.id === me)?.rank ?? v.players.length / 2;
  const n = v.players.length;
  const pressure = (rank - n * 0.55) / n;
  const lam = (P.risk - 50) / 120 + pressure * 0.6;
  const skillRead = 0.4 + matchSkill('ob', ctx.stats) * 0.6;
  const out: { act: ObAct; u: number }[] = [];
  for (const area of AREAS) {
    let alone = 1;
    let clean = 1;
    for (const q of others) {
      const pq = where[q][area];
      alone *= 1 - pq;
      clean *= 1 - pq * b.source[q] * skillRead;
    }
    const pts = PTS.shared + alone * (PTS.solo - PTS.shared) + supportIn;
    // うつる人数に上限がある時は、居合わせる人が多いほど自分に当たりにくい
    const crowd = others.reduce((a, q) => a + where[q][area], 0);
    const lim = CONF.infect?.perRound || CONF.infect?.perCarrier || 0;
    const share = lim ? Math.min(1, lim / Math.max(1, crowd)) : 1;
    const risk = guard || infected ? 0 : (1 - clean) * share;
    // 感染したら：この回の分は仮、残りのラウンドの回収も仮になる
    const value = infected ? pts * keep : pts * (1 - risk) + risk * pts * keep - risk * left * CONF.npc.futureCost * (1 - healerKnown * 0.5);
    let u = value + lam * (alone - 0.5);
    if (st === 'solo') u += alone * 1.2;
    if (st === 'safe') u -= 0.6;
    if (d.together.some((o) => o.area === area)) u += honorOf(ctx, d.together.filter((o) => o.area === area).map((o) => (o.from === me ? o.to : o.from)), pressure) * 0.8;
    out.push({ act: { k: 'area', area }, u });
  }
  out.push({ act: { k: 'safe' }, u: (PTS.safe + supportIn) * (infected ? keep : 1) + (st === 'safe' ? 1.2 : 0) - lam * 0.3 });
  // 治療を受ける：成立した治療の約束がある時。仮得点が確定し、残りの回収も確定になる
  if (infected) {
    const doc = d.treatMe;
    const trust = doc ? 0.55 + credence(v, ctx, doc) * 0.4 : 0;
    // 治さなければ仮得点は半分。治ればこれまでの仮得点が確定し、残りの回収も確定になる
    const gainT = v.pending * 0.5 + left * PTS.shared * 0.5 * 0.8;
    out.push({ act: { k: 'treated' }, u: doc ? gainT * trust + honorOf(ctx, [doc], pressure) * 0.5 - 0.3 : -5 });
  }
  // 治療する（治療者）：受けると言った人。感染していそうな人ほど値打ちがある（正常なら点にならない）
  if (v.myRole === 'healer') {
    for (const q of d.treatFor) {
      const p = Math.max(b.infected[q] ?? 0.5, 0.55);
      out.push({ act: { k: 'treat', to: q }, u: PTS.treat * p + honorOf(ctx, [q], pressure) * 1.2 + 0.8 + (st === 'treatFirst' ? 1.5 : 0) - (st === 'collectFirst' ? 1.5 : 0) });
    }
  }
  // 支援：約束した相手（守る気持ちの強さ）。グループで一人を押し上げる戦い方
  for (const q of d.supportFor) {
    const sworn = ctx.trueAllies?.includes(q) ? 50 : 0;
    // 「支援しないで」を引き受けた相手は、支援しにくい（頼んだ人との約束の重さ）
    const shunned = d.shun.filter((x) => x.about === q).map((x) => x.by);
    const no = shunned.length ? honorOf(ctx, shunned, pressure) * OB_TALK.isolateHonor : 0;
    out.push({ act: { k: 'support', to: q }, u: sworn + honorOf(ctx, [q], pressure) * 1.2 + (st === 'group' ? 2.2 : 0) + Math.max(0, pressure) * 1.5 - 0.6 - no });
  }
  return out;
}

function chooseAct(v: ObView, ctx: AiCtx, noisy = true): ObAct {
  const list = utilities(v, ctx);
  const P = ctx.personality;
  let best = list[0];
  let bv = -Infinity;
  for (const x of list) {
    const u = x.u + (noisy ? ctx.rng.gauss(0, (Math.max(ctx.noise, 0.6) * 0.8 + 0.15) * (1.2 - pct(P.rational) * 0.5)) : 0);
    if (u > bv) { bv = u; best = x; }
  }
  return best.act;
}

/** 返事を作る（本心とは別のこともある。真同盟の相手には嘘をつかない） */
function replyTo(v: ObView, ctx: AiCtx, o: ObOffer, b = believe(v, ctx)): { reply: 'yes' | 'no' | 'cond'; answer?: Answer; tone: string } {
  const me = v.self as CharId;
  const P = ctx.personality;
  const q = o.from;
  const r = ctx.relation(q);
  const sworn = !!ctx.trueAllies?.includes(q);
  const fr = ((ctx.friendship?.(q) ?? 40) - 40) / 60;
  const close = sworn || ctx.allies.includes(q) || r.trust >= 60 || fr >= 0.5;
  const honest = principled(ctx) || P.honesty >= 90;
  const infected = v.myStatus === 'infected';
  const liar = !sworn && !honest && (P.scheming >= 50 || ctx.stats.acting >= 6);
  const lieP = liar ? CONF.npc.lieBase + pct(P.scheming) * 0.4 - pct(P.honesty) * 0.3 - (close ? 0.25 : 0) : 0;
  // 口調（設計メモ 2.3）：下位ほど「強く押す」が効く
  const myRank = v.rows.find((x) => x.id === me)?.rank ?? 6;
  const md = mannerDelta(ctx, o.manner, q, Math.max(0, (myRank - 1) / Math.max(1, v.players.length - 1) - 0.4) / 0.6);
  switch (o.kind) {
    case 'tell': {
      // 口で伝えた状態・役職：端末で見た事実と食い違えば必ず見抜く。そうでなければ疑い深さ・前に見抜かれた回数・関係から（上限 50%）
      const seen = v.notes.filter((n) => n.about === q && n.src === 'seen' && n.round === v.round && n.field === 'status').pop();
      const contra = !!(seen && o.claim?.status && seen.value !== o.claim.status);
      return catchLie(ctx, q, o.lie, contra) ? { reply: 'no', tone: 'tell_doubt' } : { reply: 'yes', tone: 'heard' };
    }
    case 'askStatus': {
      const truth: Status = infected ? 'infected' : 'clean';
      if (sworn || honest) return { reply: 'yes', answer: truth, tone: 'st_say' };
      // 感染している人は隠したい。親しい人・治療者には打ち明けやすい
      const openUp = infected ? 0.25 + (close ? 0.35 : 0) + (b.healer[q] ?? 0) * 0.5 + pct(P.honesty) * 0.3 - pct(P.scheming) * 0.2 : 0.85;
      if (ctx.rng.chance(openUp)) return { reply: 'yes', answer: truth, tone: 'st_say' };
      if (ctx.rng.chance(Math.max(0, lieP))) return { reply: 'yes', answer: 'clean', tone: 'st_say' };
      return { reply: 'no', answer: 'secret', tone: 'st_secret' };
    }
    case 'askRole': {
      const truth = v.myRole!;
      if (sworn || honest) return { reply: 'yes', answer: truth, tone: 'role_say' };
      // 治療者は知られた方が得（治療で点）。開始時の感染者は隠しがち
      if (truth === 'healer') return ctx.rng.chance(0.75 + (close ? 0.2 : 0)) ? { reply: 'yes', answer: 'healer', tone: 'role_say' } : { reply: 'no', answer: 'secret', tone: 'role_secret' };
      if (truth === 'carrier') {
        if (ctx.rng.chance(0.2 + (close ? 0.35 : 0) + pct(P.honesty) * 0.25)) return { reply: 'yes', answer: 'carrier', tone: 'role_say' };
        if (ctx.rng.chance(Math.max(0.1, lieP + 0.2))) return { reply: 'yes', answer: 'normal', tone: 'role_say' };
        return { reply: 'no', answer: 'secret', tone: 'role_secret' };
      }
      return { reply: 'yes', answer: 'normal', tone: 'role_say' };
    }
    case 'askDest': {
      const plan = chooseAct(v, ctx, false);
      const dest = plan.k === 'area' ? plan.area : plan.k === 'safe' ? 'safe' : null;
      if (sworn) return dest ? { reply: 'yes', answer: dest, tone: 'dest_say' } : { reply: 'yes', answer: 'vague', tone: 'dest_vague' };
      if (!dest) return { reply: 'no', answer: 'vague', tone: 'dest_vague' };
      if (ctx.rng.chance(0.35 + pct(P.honesty) * 0.5 + (close ? 0.15 : 0) - pct(P.independence) * 0.2)) return { reply: 'yes', answer: dest, tone: 'dest_say' };
      if (ctx.rng.chance(Math.max(0, lieP))) { const alt = AREAS.filter((x) => x !== dest); return { reply: 'yes', answer: alt[ctx.rng.int(0, alt.length - 1)], tone: 'dest_say' }; }
      return { reply: 'no', answer: 'secret', tone: 'dest_secret' };
    }
    case 'showMe': {
      // 端末の実物は偽れない。見せるか、口だけで答えるか、「あなたも見せるなら」
      const needCare = infected && (b.healer[q] ?? 0) > 0.5;
      let p = CONF.npc.showBase + (r.trust - 45) / 120 + fr * 0.3 * (0.5 + pct(P.warmth)) + (infected ? -0.4 : 0.25) + (needCare ? 0.5 : 0) - pct(P.suspicion) * 0.15;
      if (sworn) p = 1;
      if (ctx.rng.chance(Math.max(0.02, Math.min(0.98, p)))) return { reply: 'yes', tone: 'show_yes' };
      if (!infected && P.suspicion >= 50) return { reply: 'cond', tone: 'show_cond' };
      return { reply: 'no', answer: infected && ctx.rng.chance(Math.max(0, lieP)) ? 'clean' : undefined, tone: 'show_no' };
    }
    case 'together': {
      const pq = b.infected[q] ?? 0.2;
      const src = b.source[q] ?? 0.1;
      const u = utilities(v, ctx, b);
      const best = Math.max(...u.map((x) => x.u));
      const mine = u.find((x) => x.act.k === 'area' && x.act.area === o.area)!.u;
      // 相手が感染源かもしれないなら断る（正常な自分にとっては危ない）
      const danger = infected ? 0 : src * 4 + pq * 0.5;
      const tol = 0.6 + Math.max(0, fr) * pct(P.warmth) * 1.5 + (r.trust - 40) / 100 + (sworn ? 3 : 0) + md * 2;
      if (best - mine + danger <= tol) return { reply: 'yes', tone: 'tg_yes' };
      return { reply: 'no', tone: danger > 1 ? 'tg_wary' : 'tg_no' };
    }
    case 'askSupport': {
      // 「支援しないで」と頼まれて引き受けた相手からの頼みは、断りやすい（必ずではない）
      const shun = v.offers.filter((x) => x.round === v.round && x.kind === 'isolate' && x.to === me && x.about === q && x.reply === 'yes').map((x) => x.from);
      if (!sworn && shun.length && ctx.rng.chance(Math.min(0.9, 0.3 + honorOf(ctx, shun, 0) * 0.3))) return { reply: 'no', tone: 'iso_refuse' };
      // 自分の回収を捨てて相手を押し上げる。真同盟・親しい人、自分の見込みが薄い時、救済の約束がある時
      const rank = v.rows.find((x) => x.id === me)?.rank ?? 6;
      const theirs = v.rows.find((x) => x.id === q)?.rank ?? 6;
      const hope = (rank - v.players.length * 0.5) / v.players.length;
      const pledged = v.offers.some((x) => x.kind === 'rescueOffer' && x.from === q && x.to === me && x.reply === 'yes') || v.offers.some((x) => x.kind === 'rescueAsk' && x.from === me && x.to === q && x.reply === 'yes');
      const p = (sworn ? 0.9 : 0) + Math.max(0, fr) * pct(P.warmth) * 0.6 + pct(P.loyalty) * 0.15 + Math.max(0, hope) * 0.7 + (pledged ? 0.35 : 0) + (theirs < rank ? 0.1 : -0.1) - pct(P.ambition) * 0.3 + (v.style === 'group' ? 0.5 : 0) - 0.15 + md;
      return ctx.rng.chance(Math.max(0.03, Math.min(0.95, p))) ? { reply: 'yes', tone: 'sup_yes' } : { reply: 'no', tone: 'sup_no' };
    }
    case 'offerSupport': return { reply: 'yes', tone: 'sup_thanks' };
    case 'askTreat': {
      if (v.myRole !== 'healer') return { reply: 'no', answer: 'notHealer', tone: 'tr_not' };
      if (v.offers.some((x) => x.round === v.round && x.kind === 'askTreat' && x.to === me && x.reply === 'yes')) return { reply: 'no', tone: 'tr_busy' };
      if (!sworn && (r.hostility >= 50 || ctx.rng.chance(Math.max(0.02, Math.min(0.6, 0.08 - md))))) return { reply: 'no', tone: 'tr_no' };
      return { reply: 'yes', answer: 'healer', tone: 'tr_yes' };
    }
    case 'askHealer': {
      if (v.myRole === 'healer' && (close || ctx.rng.chance(0.6))) return { reply: 'yes', answer: me, tone: 'heal_me' };
      const known = Object.entries(b.healer).filter(([x, p]) => x !== q && p >= 0.5).sort((a, c) => c[1] - a[1])[0];
      if (known && (close || ctx.rng.chance(0.5 + pct(P.warmth) * 0.3))) return { reply: 'yes', answer: known[0] as CharId, tone: 'heal_name' };
      return { reply: 'no', answer: 'unknown', tone: 'heal_unknown' };
    }
    case 'rescueAsk': {
      const p = (sworn ? 0.95 : 0) + Math.max(0, fr) * 0.5 + (r.trust - 40) / 120 + pct(P.loyalty) * 0.2 + pct(P.warmth) * 0.15 - pct(P.rational) * 0.15 + (v.offers.some((x) => x.round === v.round && x.kind === 'offerSupport' && x.from === q && x.to === me && x.reply === 'yes') ? 0.3 : 0) + md;
      return ctx.rng.chance(Math.max(0.05, Math.min(0.95, p))) ? { reply: 'yes', tone: 'res_yes' } : { reply: 'no', tone: 'res_no' };
    }
    case 'rescueOffer': return { reply: 'yes', tone: 'res_thanks' };
    case 'askThink': {
      // ［誰］をどう思う？：自分の見立て（感染していそうか）を言う。真同盟には本心、親しくない人には言わないことも。
      // 開始時の感染者は、疑いを他人へ向けたい（嘘で「感染していると思う」と言うことがある）
      const x = o.about as CharId;
      const p = x === me ? 0 : b.infected[x] ?? 0.2;
      const view: Answer = p >= 0.5 ? 'infected' : p <= 0.15 ? 'clean' : 'unknown';
      if (sworn || honest) return { reply: 'yes', answer: view, tone: `think_${view}` };
      if (!close && ctx.rng.chance(0.35 + pct(P.suspicion) * 0.2)) return { reply: 'no', answer: 'secret', tone: 'think_secret' };
      if (v.myRole === 'carrier' && ctx.rng.chance(Math.max(0, lieP))) return { reply: 'yes', answer: 'infected', tone: 'think_infected' };
      return { reply: 'yes', answer: view, tone: `think_${view}` };
    }
    case 'isolate': {
      // ［誰］を支援しないで：頼んだ人と、その人のどちらを取るか。真同盟の相手を外す話には乗らない。感染していそうな人・上位の人は外したい
      const x = o.about as CharId;
      if (ctx.trueAllies?.includes(x) || (ctx.friendship?.(x) ?? 40) >= 75) return { reply: 'no', tone: 'iso_no' };
      const rx = ctx.relation(x);
      const lead = (v.rows.find((y) => y.id === x)?.rank ?? 6) <= 3 ? 0.15 : 0;
      const w = (r.trust - rx.trust) / 120 + (r.like - rx.like) / 200 + (b.infected[x] ?? 0.2) * 0.5 + lead + (sworn ? 0.6 : 0) - pct(P.warmth) * 0.2 + md + ctx.rng.gauss(0, 0.2);
      return w > 0.05 ? { reply: 'yes', tone: 'iso_yes' } : { reply: 'no', tone: 'iso_no' };
    }
    default: return { reply: 'yes', tone: 'heard' };
  }
}

/** 相談の始めに持ちかける話（3 件まで） */
function planOf(v: ObView, ctx: AiCtx, act: ObAct, b = believe(v, ctx)): ObReq[] {
  const me = v.self as CharId;
  const P = ctx.personality;
  const others = v.players.filter((q) => q !== me);
  const score = (q: CharId) => { const r = ctx.relation(q); return r.like * 0.5 + (r.trust - 40) * 0.6 - r.hostility * 0.8 + (ctx.allies.includes(q) ? 25 : 0) + (ctx.trueAllies?.includes(q) ? 40 : 0) + ctx.rng.gauss(0, 8); };
  const ranked = [...others].sort((a, c) => score(c) - score(a));
  const out: ObReq[] = [];
  const talky = 0.3 + skill(ctx.stats.negotiation) * 0.6 + (P.initiative - 50) / 100;
  const healer = Object.entries(b.healer).sort((a, c) => c[1] - a[1])[0];
  // 感染している：治療を頼む（治療者らしい人へ）／治療者を知っている人を探す
  if (v.myStatus === 'infected' && v.round < v.rounds - 1) {
    if (healer && healer[1] >= 0.45) out.push({ kind: 'askTreat', to: healer[0] as CharId });
    else if (ctx.rng.chance(0.6 + talky * 0.3)) out.push({ kind: ctx.rng.chance(0.5) ? 'askHealer' : 'askRole', to: ranked[0] });
  }
  // 治療者：役職を伝えて回る（治療で点になる。正常な人には得が無いので、隠す理由が薄い）
  if (v.myRole === 'healer' && v.round < v.rounds - 1 && ctx.rng.chance(0.6 + pct(P.initiative) * 0.3)) {
    // 感染していそうな人（言った・見えた・警報）から先に。まだ伝えていない人へ
    const told = new Set(v.offers.filter((o) => o.from === me && o.kind === 'tell' && o.claim?.role === 'healer').map((o) => o.to));
    const cand = others.filter((q) => !told.has(q)).sort((a, c) => (b.infected[c] ?? 0) - (b.infected[a] ?? 0));
    for (const q of cand.slice(0, 2)) out.push({ kind: 'tell', to: q, claim: { role: 'healer' } });
  }
  // 正常：一緒に行く相手の状態を確かめる、端末を見せ合う、行き先を合わせる
  if (v.myStatus === 'clean' && act.k === 'area') {
    const mate = ranked.find((q) => (b.source[q] ?? 0) < 0.15);
    if (mate && ctx.rng.chance(talky * 0.7)) out.push({ kind: ctx.rng.chance(0.5) ? 'showMe' : 'askStatus', to: mate });
    if (mate && v.style !== 'solo' && ctx.rng.chance(0.25 + pct(P.initiative) * 0.3 + (v.style === 'adhoc' ? 0.4 : 0))) out.push({ kind: 'together', to: mate, area: act.area });
  }
  if (ctx.rng.chance(talky * 0.5)) out.push({ kind: 'askDest', to: ranked[ctx.rng.int(0, Math.min(4, ranked.length - 1))] });
  // 下位で見込みの薄い人：親しい上位の人を支援し、1 位になったら救ってもらう約束を取り付ける（一人を 1 位にする作戦）
  const rank = v.rows.find((x) => x.id === me)?.rank ?? 6;
  const lead = v.rows.find((x) => x.id !== me && x.rank <= 3 && (ctx.trueAllies?.includes(x.id) || ctx.relation(x.id).trust >= 55 || (ctx.friendship?.(x.id) ?? 40) >= 65));
  if (lead && v.round >= 1 && (rank > v.players.length * 0.6 || v.style === 'group') && ctx.rng.chance(0.25 + pct(P.loyalty) * 0.3 + (v.style === 'group' ? 0.5 : 0))) {
    out.push({ kind: 'offerSupport', to: lead.id });
    if (!v.offers.some((o) => o.kind === 'rescueAsk' && o.from === me && o.to === lead.id && o.reply === 'yes')) out.push({ kind: 'rescueAsk', to: lead.id });
  }
  // 上位の人：支援を頼む（見返りに救済の約束をする人もいる）
  if (rank <= 3 && v.round >= 1 && ctx.rng.chance(0.15 + pct(P.dominance) * 0.25 + (v.style === 'group' ? 0.4 : 0))) {
    const helper = ranked.find((q) => (v.rows.find((x) => x.id === q)?.rank ?? 0) > v.players.length * 0.5);
    if (helper) {
      out.push({ kind: 'askSupport', to: helper });
      if (ctx.rng.chance(0.3 + pct(P.warmth) * 0.4)) out.push({ kind: 'rescueOffer', to: helper });
    }
  }
  // 感染者どうしの共謀（検証用の戦い方）：開始時の感染者は、一緒に回収しても失う物が無い。治療を取り合う代わりに、組んで一人を押し上げる
  if (v.style === 'plot' && v.myRole === 'carrier') { const mate = ranked[0]; out.push({ kind: 'tell', to: mate, claim: { role: 'carrier' } }); }
  // 感染している人：疑われないよう「正常だ」と口で言っておく（嘘。見抜かれることがある）
  else if (v.myStatus === 'infected' && !principled(ctx) && P.honesty < 85 && ctx.rng.chance(OB_TALK.npcClaimClean * (0.4 + pct(P.scheming)))) out.push({ kind: 'tell', to: ranked[0], claim: { status: 'clean' } });
  out.push(...talkPlans(v, ctx, b, ranked));
  if (v.style === 'counter') for (const q of ranked.slice(0, 2)) out.push({ kind: 'showMe', to: q });
  const seen = new Set<string>();
  return out.filter((r) => { const k = `${r.kind}:${r.to}:${r.about ?? ''}`; if (seen.has(k) || r.to === me) return false; seen.add(k); return true; }).slice(0, 3)
    .map((r) => (MANNER_KINDS.has(r.kind) ? { ...r, manner: pickManner(ctx) } : r));
}

/**
 * 第三者についての札（設計メモ 3.3）。多くて 1 件。
 * - 感染していそうだと見た人を、親しい人に知らせる（accuse）。開始時の感染者は、疑いを他人へ向けることがある（嘘）。
 * - 誰かを疑い始めた時、親しい人にその人をどう思うか聞く（askThink）。
 * - 上位で親しくない人、感染していそうな人を、親しい人に支援させないよう頼む（isolate。2 対 1）。
 */
function talkPlans(v: ObView, ctx: AiCtx, b: ObBelief, ranked: CharId[]): ObReq[] {
  const me = v.self as CharId;
  const P = ctx.personality;
  const T = OB_TALK;
  const friend = ranked[0];
  if (!friend) return [];
  const others = v.players.filter((q) => q !== me && q !== friend);
  const talky = 0.4 + skill(ctx.stats.negotiation) * 0.4 + (P.initiative - 50) / 150;
  const close = (q: CharId) => ctx.trueAllies?.includes(q) || (ctx.friendship?.(q) ?? 40) >= 65;
  const sus = others.filter((q) => !close(q)).sort((a, c) => (b.infected[c] ?? 0) - (b.infected[a] ?? 0));
  const top = sus[0];
  // 疑いを他人へ向ける（開始時の感染者・企む人）
  if (v.myRole === 'carrier' && !principled(ctx) && ctx.rng.chance(T.npcFrame * (0.5 + pct(P.scheming)))) {
    const scape = others.filter((q) => !close(q))[ctx.rng.int(0, Math.max(0, others.length - 1))];
    if (scape) return [{ kind: 'accuse', to: friend, about: scape }];
  }
  if (top && (b.infected[top] ?? 0) >= 0.55 && ctx.rng.chance(T.npcAccuse * talky)) return [{ kind: 'accuse', to: friend, about: top }];
  if (top && (b.infected[top] ?? 0) >= 0.25 && ctx.rng.chance(T.npcThink * talky)) return [{ kind: 'askThink', to: friend, about: top }];
  // 上位の、親しくない人を孤立させる（後半ほど）
  if (v.round >= 1 && ctx.rng.chance(T.npcIsolate * (0.5 + pct(P.dominance)))) {
    const lead = v.rows.filter((x) => x.id !== me && x.id !== friend && x.rank <= 3 && !close(x.id) && ctx.relation(x.id).like < 30)[0];
    const x = lead?.id ?? ((b.infected[top] ?? 0) >= 0.5 ? top : null);
    if (x) return [{ kind: 'isolate', to: friend, about: x }];
  }
  return [];
}

/** 管理人の窓口：防護具（正常で、混んだ施設へ行く時）・感染警報（迷っている時）。メダルは少し手元に残す */
function wantDesk(v: ObView, ctx: AiCtx, act: ObAct, b = believe(v, ctx)): { item: 'alarm' | 'guard'; area?: Area } | null {
  if (v.phase !== 'talk' || v.myReg) return null;
  const keep = CONF.desk.npcKeep + (ctx.personality.greed >= 60 ? 1 : 0);
  const others = v.players.filter((q) => q !== v.self);
  if (v.myStatus === 'clean' && !v.guardUsed && !v.desk.some((d) => d.round === v.round && d.item === 'guard') && act.k === 'area' && ctx.pieces >= CONF.desk.guard + keep) {
    const risk = 1 - others.reduce((a, q) => a * (1 - whereOf(v, ctx, q)[act.area] * b.source[q]), 1);
    if (risk > 0.22 + pct(ctx.personality.risk) * 0.2 && ctx.rng.chance(0.5 + skill(ctx.stats.observation) * 0.3)) return { item: 'guard' };
  }
  if (v.round >= 1 && ctx.pieces >= CONF.desk.alarm + keep && !v.desk.some((d) => d.round === v.round && d.item === 'alarm')) {
    const L = v.log[v.round - 1];
    const cand = AREAS.filter((a) => L.counts[a] >= 2);
    if (cand.length && ctx.rng.chance(0.12 + skill(ctx.stats.observation) * 0.2 + pct(ctx.personality.suspicion) * 0.15)) return { item: 'alarm', area: cand[ctx.rng.int(0, cand.length - 1)] };
  }
  return null;
}

function obAi(v: ObView, ctx: AiCtx): ObMove {
  const me = v.self as CharId;
  if (v.phase !== 'talk') return { t: 'ready' };
  const b = believe(v, ctx);
  const inb = v.inbox[0];
  if (inb) { const r = replyTo(v, ctx, inb, b); return { t: 'reply', offer: inb.id, reply: r.reply, answer: r.answer, tone: r.tone }; }
  const c = v.offers.find((o) => o.round === v.round && o.from === me && o.reply === 'cond' && o.condReply === 'pending');
  if (c) return { t: 'cond', offer: c.id, yes: v.myStatus === 'clean' || ctx.rng.chance(0.3) };
  const act = chooseAct(v, ctx);
  if (!v.acted) return { t: 'plan', a: act, req: planOf(v, ctx, act, b), ...(v.live && me !== 'hero' ? { wait: true } : {}) };
  const dk = wantDesk(v, ctx, act, b);
  if (dk) return { t: 'desk', ...dk };
  return { t: 'final', a: act };
}

// ---------------- エンジン ----------------

export type ObMove =
  | { t: 'ready' }
  /** 端末で行動を登録（確認の後。決定したら変えられない） */
  | { t: 'reg'; a: ObAct }
  /** NPC：相談の始めの考えと持ちかける話。wait は会場の時間で歩き終えるまで待つ印 */
  | { t: 'plan'; a: ObAct; req: ObReq[]; wait?: boolean }
  /** NPC：考え直した行動で登録 */
  | { t: 'final'; a: ObAct }
  | ({ t: 'offer' } & ObReq)
  | { t: 'deliver'; offer: number }
  | { t: 'reply'; offer: number; reply: 'yes' | 'no' | 'cond'; answer?: Answer; tone?: string }
  | { t: 'cond'; offer: number; yes: boolean }
  /** 管理人の窓口（代金は settle で払う） */
  | { t: 'desk'; item: 'alarm' | 'guard'; area?: Area; skip?: boolean };

/** 感染警報の答え（前のラウンドのその施設に、開始時の感染者が回収に来ていたか。2 人以上いた施設だけ） */
export function alarmAnswer(s: ObState, round: number, area: Area): boolean | null {
  const L = s.log[round - 1];
  if (!L || L.counts[area] < 2) return null;
  return s.players.some((p) => L.dest[p] === area && s.role[p] === 'carrier');
}

export function deskBlock(s: ObState, p: CharId, item: 'alarm' | 'guard', area?: Area): string | null {
  if (s.phase !== 'talk') return 'closed';
  if (s.reg[p]) return 'registered';
  if (item === 'guard') {
    if (s.infected[p]) return 'infected';
    if (s.desk.some((d) => d.who === p && d.item === 'guard' && deskOn(d))) return 'used';
    return null;
  }
  if (s.round < 1) return 'first';
  if (!area || !AREAS.includes(area)) return 'area';
  if (alarmAnswer(s, s.round, area) === null) return 'few';
  return null;
}

/** 同じラウンド・同じ施設の感染警報は、もう払っていれば無料で見直せる */
export const alarmBought = (s: Pick<ObState, 'desk'>, p: CharId, round: number, area: Area) => s.desk.find((d) => d.who === p && d.item === 'alarm' && d.round === round && d.area === area && !d.void);

export const OB: MatchEngine<ObState, ObMove, ObView> = {
  id: 'ob',
  get name() { return t('eng.ob.name'); },
  kind: 'main',
  minPlayers: 6,
  maxPlayers: 12,
  get summary() { return t('eng.ob.summary'); },
  get rules() { return t('eng.ob.rules', { rounds: OB_ROUNDS, sec: CONF.consultSec, solo: PTS.solo, shared: PTS.shared, safe: PTS.safe, cap: PTS.supportRoundCap, treat: PTS.treat, bonus: PTS.carrierBonus, alarm: CONF.desk.alarm, guard: CONF.desk.guard }).split('\n'); },
  init(players, rng: Rng, opts) {
    // 配役は無作為（主人公への補正なし）。検証用に主人公の役職だけ指定できる（開発者メニュー）
    const heroRole = ['normal', 'carrier', 'healer'].includes(opts?.heroRole as string) && players.includes('hero') ? (opts!.heroRole as Role) : null;
    const pool = rng.shuffle(players.filter((p) => !(heroRole && p === 'hero')));
    const role: Record<string, Role> = Object.fromEntries(players.map((p) => [p, 'normal' as Role]));
    let nC = CONF.roles.carrier;
    let nH = CONF.roles.healer;
    if (heroRole === 'carrier') { role.hero = 'carrier'; nC--; }
    if (heroRole === 'healer') { role.hero = 'healer'; nH--; }
    for (const p of pool) { if (nC > 0) { role[p] = 'carrier'; nC--; } else if (nH > 0) { role[p] = 'healer'; nH--; } }
    const pri = Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((x) => players.includes(x)) : [];
    const rest = rng.shuffle(players.filter((x) => !pri.includes(x)));
    const styleIn = (opts?.style ?? null) as Record<string, ObStyle> | null;
    const s: ObState = {
      players: [...players],
      round: 0,
      phase: 'brief',
      role,
      infected: Object.fromEntries(players.map((p) => [p, role[p] === 'carrier'])),
      banked: Object.fromEntries(players.map((p) => [p, 0])),
      pending: Object.fromEntries(players.map((p) => [p, 0])),
      reg: {},
      intent: {},
      ready: {},
      acted: {},
      offers: [],
      nextId: 1,
      notes: [],
      desk: [],
      log: [],
      priv: [],
      priority: [...pri, ...rest],
      ...(styleIn ? { style: { ...styleIn } } : {}),
    };
    startRound(s);
    return s;
  },
  live(s) { s.live = true; s.waiting ??= {}; },
  waiting(s) { return s.phase !== 'talk' ? [] : s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]); },
  open(s, p) { return !!s.live && s.phase === 'talk' && s.players.includes(p); },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase !== 'talk') return s.players.filter((p) => !s.ready[p]);
    const inbox = s.players.filter((p) => s.offers.some((o) => o.round === s.round && o.to === p && o.delivered && o.reply === 'pending'));
    const cond = s.players.filter((p) => s.offers.some((o) => o.round === s.round && o.from === p && o.reply === 'cond' && o.condReply === 'pending'));
    const fresh = s.players.filter((p) => !s.acted[p] && !s.ready[p] && !s.waiting?.[p]);
    const rest = s.players.filter((p) => !s.ready[p] && !s.waiting?.[p]);
    const out: CharId[] = [];
    for (const p of [...inbox, ...cond, ...fresh, ...rest]) if (!out.includes(p)) out.push(p);
    return out;
  },
  stage(s) {
    const n = t('ob.roundN', { n: s.round + 1, max: OB_ROUNDS });
    if (s.phase === 'done') return { label: t('match.done') };
    if (s.phase === 'brief') return { label: t('ob.stBrief', { n }) };
    if (s.phase === 'reveal') return { label: t('ob.stReveal', { n }) };
    return { label: t('ob.stTalk', { n }), time: OB_CONSULT_MS, hall: true };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (s.phase !== 'talk') return m.t === 'ready' && !s.ready[p];
    switch (m.t) {
      case 'ready': return !s.ready[p];
      case 'reg': return !s.reg[p] && validAct(s, p, m.a);
      case 'plan': return !s.acted[p] && !s.reg[p] && validAct(s, p, m.a) && Array.isArray(m.req);
      case 'final': return !s.reg[p] && validAct(s, p, m.a);
      case 'offer': return canOffer(s, p, m as ObReq);
      case 'deliver': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.from === p && o.round === s.round && !o.delivered; }
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer);
        if (!o || o.round !== s.round || o.to !== p || !o.delivered || o.reply !== 'pending') return false;
        if (m.reply === 'cond' && o.kind !== 'showMe') return false;
        return ['yes', 'no', 'cond'].includes(m.reply);
      }
      case 'cond': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.round === s.round && o.from === p && o.reply === 'cond' && o.condReply === 'pending'; }
      case 'desk': return !!m.skip || deskBlock(s, p, m.item, m.area) === null;
      default: return false;
    }
  },
  defaultMove(s, p) {
    if (s.phase !== 'talk') return { t: 'ready' };
    const inb = s.offers.find((o) => o.round === s.round && o.to === p && o.delivered && o.reply === 'pending');
    if (inb) return { t: 'reply', offer: inb.id, reply: 'no', tone: 'busy' };
    const c = s.offers.find((o) => o.round === s.round && o.from === p && o.reply === 'cond' && o.condReply === 'pending');
    if (c) return { t: 'cond', offer: c.id, yes: false };
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`ob: illegal move ${p} ${JSON.stringify(m).slice(0, 120)}`);
    if (s.phase !== 'talk') {
      s.ready[p] = true;
      if (!s.players.every((x) => s.ready[x])) return;
      if (s.phase === 'brief') { s.phase = 'talk'; s.ready = Object.fromEntries(s.players.map((x) => [x, false])); return; }
      if (s.round >= OB_ROUNDS - 1) { finish(s); return; }
      s.round++;
      startRound(s);
      return;
    }
    switch (m.t) {
      case 'reg':
        s.reg[p] = m.a;
        s.acted[p] = true;
        s.ready[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'plan':
        s.acted[p] = true;
        s.intent[p] = m.a;
        for (const r of m.req) if (r && canOffer(s, p, r)) place(s, p, r, !s.live || p === 'hero');
        if (m.wait && s.live) (s.waiting ??= {})[p] = true;
        return;
      case 'final':
        s.reg[p] = m.a;
        s.acted[p] = true;
        s.ready[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'ready':
        // 締切・準備完了：NPC は考えていた行動で登録する。主人公の未登録は休み（事前に明示）
        if (!s.reg[p] && p !== 'hero' && s.intent[p] && validAct(s, p, s.intent[p])) s.reg[p] = s.intent[p];
        s.ready[p] = true;
        s.acted[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'offer': { const { t: _t, ...r } = m; place(s, p, r as ObReq, !s.live || p === 'hero'); return; }
      case 'deliver': { const o = s.offers.find((x) => x.id === m.offer)!; o.delivered = true; onDelivered(s, o); return; }
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.reply = m.reply;
        o.answer = m.answer;
        o.tone = m.tone;
        if (m.reply === 'cond') o.condReply = 'pending';
        onReply(s, o);
        return;
      }
      case 'cond': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.condReply = m.yes ? 'yes' : 'no';
        onReply(s, o);
        return;
      }
      case 'desk': {
        if (m.skip) { s.desk.push({ round: s.round, who: p, item: m.item, void: true }); return; }
        const free = m.item === 'alarm' && alarmBought(s, p, s.round, m.area!);
        if (free) return;
        const rec: ObDesk = { round: s.round, who: p, item: m.item, ...(m.area ? { area: m.area } : {}) };
        if (m.item === 'alarm') rec.answer = alarmAnswer(s, s.round, m.area!) ?? undefined;
        s.desk.push(rec);
        return;
      }
    }
    if (s.players.every((x) => s.ready[x])) resolveRound(s);
  },
  view: viewOf,
  ai: obAi,
  settle: settleOb,
  intent(v, ctx) { const a = chooseAct(v, ctx, false); return { code: JSON.stringify(a), label: a.k }; },
  done(s) { return s.phase === 'done'; },
  scores(s) { return Object.fromEntries(s.players.map((p) => [p, s.final ? s.final[p].total : totalOf(s, p)])); },
  ranking(s) {
    const sc = (p: CharId) => (s.final ? s.final[p].total : totalOf(s, p));
    // 同点は大会の優先順位（アセンブルパズルの最終順位。無い人は後ろに乱数の順）で分ける
    return sortGroups(s.players, sc, (p) => -prio(s, p));
  },
};

/**
 * 競技の外への反映（何度呼んでも同じ）：管理人の窓口の代金、救済の約束（rescue.ts の約束として残す）。
 */
export function settleOb(game: GameState, s: ObState): void {
  settleTalkJudge(game, s);
  for (const d of s.desk) {
    if (d.paid || d.void) continue;
    const cost = d.item === 'guard' ? CONF.desk.guard : CONF.desk.alarm;
    if (game.actors[d.who] && deskPay(game, d.who, cost, `ob:desk:${d.round}:${d.item}:${d.area ?? ''}`)) d.paid = true;
    else { d.void = true; delete d.answer; }
  }
  s.applied ??= {};
  for (const o of s.offers) {
    if (o.reply !== 'yes' || s.applied[`res:${o.id}`]) continue;
    if (o.kind === 'rescueAsk') promiseRescue(game, o.to, o.from);
    else if (o.kind === 'rescueOffer') promiseRescue(game, o.from, o.to);
    else continue;
    s.applied[`res:${o.id}`] = true;
  }
  // 行き先と支援の約束が守られたかを、競技の後の生活へ残す（core/aftermath.ts。公開されたラウンドだけ・同じ約束は 1 回）。
  // 一緒に回収（together）：二人とも約束の施設へ行ったか。支援（askSupport・offerSupport）：支援する側が約束の相手を支援したか。
  // 治療の約束は、治療者が誰を選んだかが公開されないので記録しない
  for (const o of s.offers) {
    if (o.reply !== 'yes' || s.applied[`coop:${o.id}`]) continue;
    const L = s.log.find((x) => x.round === o.round);
    if (!L) continue;
    const day = game.day;
    const rec = (kind: 'kept' | 'broke', breaker?: CharId) => noteCoop(game, { key: `ob:${day}:${o.id}`, match: '', a: o.from, b: o.to, kind, breaker, paid: 0 });
    if (o.kind === 'together' && o.area) {
      const ka = L.dest[o.from] === o.area, kb = L.dest[o.to] === o.area;
      if (ka && kb) rec('kept');
      else if (ka !== kb) rec('broke', ka ? o.to : o.from);
    } else if (o.kind === 'askSupport' || o.kind === 'offerSupport') {
      const giver = o.kind === 'askSupport' ? o.to : o.from;
      const taker = giver === o.from ? o.to : o.from;
      rec(L.supportTo[giver] === taker ? 'kept' : 'broke', L.supportTo[giver] === taker ? undefined : giver);
    } else if (o.kind === 'isolate' && o.about) {
      // 支援しないと引き受けた人が、その人を支援したら約束破り（支援しなかったのは記録しない：いつもの事なので）
      if (L.supportTo[o.to] === o.about) rec('broke', o.to);
    } else continue;
    s.applied[`coop:${o.id}`] = true;
  }
}

/** 内部の確認用 */
export const _ob = { resolveRound, believe, utilities, chooseAct, replyTo, planOf, finish };
