/**
 * ワード・ファントム（DAY8・5人のクラウン・マッチ。docs/wp.md）。
 *
 * - 5人が出題順に2回ずつ出題（計10問）。出題者は受付で裏向き20枚から1枚を引き、お題だけを見て、18枚のヒント（A直接・B中間・C間接 各6）から2枚を選ぶ。
 * - 出題者が自分の演台へ戻ると、2枚が同時に公開される。回答者4人は120秒で自由に答える（確定したら直せない）。全員が確定すれば早く締める。
 * - 点（本人の仕様、12-21 決定）：正解者は2枚の回答者点の合計（A1・B3・C5）。4人のうち1人でも正解なら出題者は0点、全員不正解の時だけ出題者点の合計（A5・B3・C1）。
 * - メダル1枚で、その問の回答を2件にできる（同じ答えの2件は不可）。2件目の枠は受付で買う（12-21 仮の決め）。
 * - NPC は自分の view だけで考える：回答者はヒントとお題のつながり（人ごと・問ごとに決まる気づき）と、聞いた話から候補を出す。出題者はお題と18枚を知って、当たる見込みを読んで2枚を選ぶ。
 */
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { hashString, Rng, type RngState } from '../core/rng';
import { deskPay } from '../core/desk';
import { t } from '../i18n/i18n';
import { skill, type AiCtx, type MatchEngine, type StageInfo } from './types';
import DATA from '../data/wp.json';
import QDATA from '../data/wp_questions.json';

export const WP_ID = 'wp';
export const WP_CONF = DATA;
const A = DATA.approved, P = DATA.provisional, N = DATA.npc;

export type WpRank = 'A' | 'B' | 'C';
export const WP_RANKS: WpRank[] = ['A', 'B', 'C'];
export interface WpQuestion { id: string; answer: string; accept: string[]; hints: Record<WpRank, string[]> }
export const WP_QUESTIONS: WpQuestion[] = (QDATA as { questions: WpQuestion[] }).questions;
const Q_BY_ID = new Map(WP_QUESTIONS.map((q) => [q.id, q]));
export const wpQuestion = (id: string): WpQuestion | undefined => Q_BY_ID.get(id);

/** ヒントの札の名前（'A3' など。段と段の中の番号） */
export type WpHintId = string;
export interface WpHint { id: WpHintId; rank: WpRank; text: string }
export function wpHint(q: WpQuestion, id: WpHintId): WpHint | null {
  const rank = id[0] as WpRank, i = Number(id.slice(1));
  const text = q.hints[rank]?.[i];
  return WP_RANKS.includes(rank) && Number.isInteger(i) && text ? { id, rank, text } : null;
}
export const wpAllHints = (q: WpQuestion): WpHint[] => WP_RANKS.flatMap((r) => q.hints[r].map((text, i) => ({ id: `${r}${i}`, rank: r, text })));
export const wpIssuerPoints = (hs: { rank: WpRank }[]) => hs.reduce((n, h) => n + A.issuerPoints[h.rank], 0);
export const wpSolverPoints = (hs: { rank: WpRank }[]) => hs.reduce((n, h) => n + A.solverPoints[h.rank], 0);

// ---------- 答えの照らし合わせ ----------
/** 全角半角・大小・ひらがなカタカナ・空白・括弧の書き添えをそろえる（部分一致・意味の近さでは正解にしない） */
export function wpNormalize(text: string): string {
  let s = text.normalize('NFKC').toLowerCase().trim();
  s = s.replace(/[（(][^）)]*[）)]/g, '');
  s = s.replace(/[\s　・、。,.!?！？「」『』"'`~〜]/g, '');
  // カタカナ → ひらがな（長音はそのまま）
  s = s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return s;
}
const ACCEPT = new Map<string, string>();
for (const q of WP_QUESTIONS) for (const a of [q.answer, ...q.accept]) { const k = wpNormalize(a); if (k && !ACCEPT.has(k)) ACCEPT.set(k, q.id); }
/** その言葉が、どのお題の正解の書き方か（お題の一覧に無い言葉は null） */
export const wpAnswerOf = (text: string): string | null => ACCEPT.get(wpNormalize(text)) ?? null;
export function wpCorrect(q: WpQuestion, text: string): boolean {
  const k = wpNormalize(text);
  return !!k && [q.answer, ...q.accept].some((a) => wpNormalize(a) === k);
}
/** 2件が同じ答え（同じ書き方・同じお題の別の書き方）か */
export function wpSameAnswer(a: string, b: string): boolean {
  const ka = wpNormalize(a), kb = wpNormalize(b);
  if (ka === kb) return true;
  const qa = ACCEPT.get(ka), qb = ACCEPT.get(kb);
  return !!qa && qa === qb;
}

// ---------- 状態 ----------
export type WpPhase = 'order' | 'issue' | 'answer' | 'reveal' | 'done';
export interface WpAnswer { texts: string[]; medal: boolean; at: number }
export interface WpRound {
  no: number;
  issuer: CharId;
  /** 裏向き20枚の中身（お題の id）。出題者にも、めくるまで見せない */
  cards: string[];
  card?: number;
  qid?: string;
  hints?: WpHintId[];
  /** 出題者が演台へ戻って、ヒントを公開した */
  shown?: boolean;
  answers: Partial<Record<CharId, WpAnswer>>;
  /** 2件目の回答枠を買った人（受付） */
  tickets: CharId[];
  correct?: CharId[];
  delta?: Partial<Record<CharId, number>>;
}
/** 相談で伝えた言葉（受け取った人だけが見る。答えの公開の後、言ったことと本人の答えが食い違えば嘘として残る） */
export interface WpTell { no: number; from: CharId; to: CharId; word: string; kind: 'mine' | 'other' | 'issuer' }
export interface WpState {
  players: CharId[];
  priority: CharId[];
  phase: WpPhase;
  stage: string;
  serial: number;
  rng: RngState;
  seed: number;
  /** 出題の順（時計回り。演台の並びも同じ） */
  order: CharId[];
  q: number;
  rounds: WpRound[];
  used: string[];
  score: Partial<Record<CharId, number>>;
  bank: Partial<Record<CharId, number>>;
  charges: { who: CharId; no: number; paid: boolean }[];
  tells: WpTell[];
  /** 出題者に深く聞いた（1問に1回、主人公） */
  askedIssuer: { no: number; who: CharId }[];
  ready: Partial<Record<CharId, boolean>>;
  live: boolean;
  release: boolean;
  timeUp: boolean;
  /** 相談で受け取った話への信じ方（嘘がばれた回数） */
  liesCaught: Partial<Record<CharId, number>>;
}

export type WpMove =
  | { t: 'ready' }
  | { t: 'card'; index: number }
  | { t: 'hints'; ids: WpHintId[] }
  | { t: 'present' }
  | { t: 'ticket' }
  | { t: 'answer'; texts: string[]; medal: boolean };

export interface WpRoundView {
  no: number; issuer: CharId; shown: boolean;
  /** 公開されたヒント（段は showRanks の時だけ） */
  hints: { text: string; rank: WpRank | null }[];
  /** 答えの公開の後だけ：正解・各人の答え・点 */
  answer?: string; accept?: string[];
  answers?: Partial<Record<CharId, WpAnswer>>;
  correct?: CharId[]; delta?: Partial<Record<CharId, number>>;
  /** 確定したか（中身は見せない） */
  locked: CharId[];
}
export interface WpView {
  players: CharId[]; me: CharId | null; phase: WpPhase; stage: string; q: number; total: number;
  order: CharId[]; issuer: CharId | null; score: Partial<Record<CharId, number>>;
  rounds: WpRoundView[];
  cur: WpRoundView | null;
  /** 出題者だけ：裏向きの枚数・めくったお題・18枚 */
  secret?: { cards: number; card?: number; question?: WpQuestion; hints?: WpHintId[] };
  mine?: WpAnswer; ticket: boolean; bank: number;
  /** 自分が聞いた話（この問） */
  heard: WpTell[];
  live: boolean; timeUp: boolean;
  priority: CharId[];
  liesCaught: Partial<Record<CharId, number>>;
  /** その試合の考えのもと（NPC の気づきを問ごとに固定する。中身の答えは含まない） */
  seed: number;
}

const totalQs = () => A.players * A.laps;
function touch(s: WpState, phase: WpPhase): void { s.phase = phase; s.stage = String(++s.serial); s.ready = {}; s.release = false; s.timeUp = false; }
const cur = (s: WpState): WpRound | undefined => s.rounds[s.q];
export const wpSolvers = (s: Pick<WpState, 'players'>, r: Pick<WpRound, 'issuer'>) => s.players.filter((p) => p !== r.issuer);

function dealRound(s: WpState): void {
  const rng = new Rng(s.rng);
  const issuer = s.order[s.q % s.order.length];
  const free = WP_QUESTIONS.map((q) => q.id).filter((id) => !s.used.includes(id));
  const cards = rng.shuffle([...free]).slice(0, A.faceDown);
  s.rounds[s.q] = { no: s.q, issuer, cards, answers: {}, tickets: [] };
  touch(s, 'issue');
}

function score(s: WpState, r: WpRound): void {
  const q = wpQuestion(r.qid!)!;
  const hs = (r.hints ?? []).map((id) => wpHint(q, id)!).filter(Boolean);
  const correct = wpSolvers(s, r).filter((p) => (r.answers[p]?.texts ?? []).some((x) => wpCorrect(q, x)));
  const delta: Partial<Record<CharId, number>> = Object.fromEntries(s.players.map((p) => [p, 0]));
  if (correct.length) for (const p of correct) delta[p] = wpSolverPoints(hs);
  else delta[r.issuer] = wpIssuerPoints(hs);
  for (const p of s.players) s.score[p] = (s.score[p] ?? 0) + (delta[p] ?? 0);
  r.correct = correct;
  r.delta = delta;
  // 相談で伝えた言葉が本人の答えと食い違っていたら（公開で分かる）、嘘として残る。出題者の言葉は嘘でも数えない（ルールで許されている）
  for (const tl of s.tells.filter((x) => x.no === r.no && x.kind !== 'issuer')) {
    const own = r.answers[tl.from]?.texts ?? [];
    if (tl.from !== r.issuer && own.length && !own.some((x) => wpSameAnswer(x, tl.word))) s.liesCaught[tl.from] = (s.liesCaught[tl.from] ?? 0) + 1;
  }
}

function answerPhaseOver(s: WpState): boolean {
  const r = cur(s)!;
  return wpSolvers(s, r).every((p) => !!r.answers[p]);
}

function closeAnswers(s: WpState): void {
  const r = cur(s)!;
  score(s, r);
  touch(s, 'reveal');
}

// ---------- NPC の考え ----------
/** 0〜1 の、人・問・言葉ごとに決まった値（同じ問の中で考えがぶれない） */
function u(s: { seed: number }, ...parts: (string | number)[]): number {
  return hashString(`${s.seed}|${parts.join('|')}`) / 4294967296;
}
/** 推理の力（能力と難易度。ctx.noise は両方を含む：ふつうの真ん中の人で 0.5） */
export const wpSkill = (ctx: Pick<AiCtx, 'noise'>) => Math.max(0.05, Math.min(0.95, 1 - ctx.noise / 2));

/** その人が、そのヒントとその言葉（お題の一覧の答え）を結びつける強さ（0 は結びつかない） */
export function wpLink(seed: number, who: CharId, no: number, hint: string, q: WpQuestion, skill: number): number {
  const key = { seed };
  for (const r of WP_RANKS) if (q.hints[r].includes(hint)) {
    const [b, k] = N.see[r];
    if (u(key, who, no, hint, q.id, 'see') < b + k * skill) return N.strength[r] * (0.85 + 0.3 * u(key, who, no, hint, q.id, 'w'));
    return 0;
  }
  const [fb, fk] = N.falseLink;
  if (u(key, who, no, hint, q.id, 'false') < fb + fk * skill) return N.falseStrength[0] + (N.falseStrength[1] - N.falseStrength[0]) * u(key, who, no, hint, q.id, 'fw');
  return 0;
}

export interface WpCand { qid: string; word: string; score: number; conf: number }
/** 回答者が今思い浮かべている候補（強い順）。見たヒントと聞いた話だけから */
export function wpCandidates(v: WpView, ctx: Pick<AiCtx, 'self' | 'noise' | 'relation'> & Partial<Pick<AiCtx, 'stats'>>): WpCand[] {
  const seed = v.seed;
  const c = v.cur;
  if (!c || !c.shown) return [];
  const sk = wpSkill(ctx);
  const tipped = new Map<string, number>();
  for (const tl of v.heard) {
    const id = wpAnswerOf(tl.word) ?? tl.word;
    const trust = (ctx.relation(tl.from).trust ?? 50) / 100;
    const caught = v.liesCaught[tl.from] ?? 0;
    // 出題者の話は割り引いて聞く（出題者は外させたい）。観察力（副の能力）の高い人ほど、出題者の誘導を見抜いて重みを下げる
    const eye = ctx.stats ? skill(ctx.stats.observation) : 0.5;
    const w = N.tipWeight * (tl.kind === 'issuer' ? 0.5 - 0.3 * eye : 1) * Math.max(0.1, trust * 1.4 - caught * 0.25);
    tipped.set(id, (tipped.get(id) ?? 0) + w);
  }
  const out: WpCand[] = [];
  for (const q of WP_QUESTIONS) {
    if (v.rounds.some((r) => r.answer === q.answer && r.no !== c.no)) continue;
    let sc = 0;
    for (const h of c.hints) sc += wpLink(seed, ctx.self, c.no, h.text, q, sk);
    sc += tipped.get(q.id) ?? 0;
    if (sc <= 0) continue;
    sc += (u({ seed }, ctx.self, c.no, q.id, 'n') - 0.5) * 0.35 * (1.2 - sk);
    out.push({ qid: q.id, word: q.answer, score: sc, conf: 0 });
  }
  // お題の一覧に無い言葉も思い浮かぶ（人はヒントの近くの言葉を答えにしがち）：気づいたヒントと同じ札の並びにある言葉を、
  // 外れの候補として並べる。一覧の答えだけから選ぶと、1枚に気づいただけで当たってしまう
  const shown = new Set(c.hints.map((h) => h.text));
  const phantom = new Map<string, number>();
  for (const h of c.hints) for (const q of WP_QUESTIONS) for (const rk of WP_RANKS) {
    if (!q.hints[rk].includes(h.text)) continue;
    const l = wpLink(seed, ctx.self, c.no, h.text, q, sk);
    if (l <= 0) continue;
    for (const w of q.hints[rk]) {
      if (w === h.text || shown.has(w)) continue;
      const k = u({ seed }, ctx.self, c.no, 'ph', h.text, w);
      if (k > N.phantomRate) continue;
      phantom.set(w, Math.max(phantom.get(w) ?? 0, l * (N.phantomStrength[0] + N.phantomStrength[1] * u({ seed }, ctx.self, c.no, 'pw', w) - N.phantomStrength[2] * sk)));
    }
  }
  for (const [w, sc] of phantom) if (!wpAnswerOf(w)) out.push({ qid: '', word: w, score: sc + (tipped.get(w) ?? 0), conf: 0 });
  out.sort((a, b) => b.score - a.score);
  // 確信：1番目と2番目の差
  const top = out[0]?.score ?? 0, second = out[1]?.score ?? 0;
  for (const x of out) x.conf = Math.max(0.05, Math.min(0.95, top <= 0 ? 0 : (x.score / Math.max(top, 0.01)) * (0.35 + Math.min(0.6, (top - second) * 0.9)) ));
  return out;
}

/** 出題者の読み：その2枚で、ある回答者が当てる見込み */
function solveChance(q: WpQuestion, hs: WpHint[], skill: number): number {
  const see = hs.map((h) => N.see[h.rank][0] + N.see[h.rank][1] * skill);
  // 同じ言葉がほかのお題にもつながるほど迷う
  const amb = hs.reduce((n, h) => n + WP_QUESTIONS.filter((o) => o.id !== q.id && WP_RANKS.some((r) => o.hints[r].includes(h.text))).length, 0);
  const both = see[0] * see[1], one = see[0] * (1 - see[1]) + see[1] * (1 - see[0]);
  return Math.max(0.02, Math.min(0.97, both * 0.92 + one * (0.38 / (1 + amb * 0.25)) + 0.01));
}

/** 出題者の2枚選び（自分の点と、ほかの人へ配る点の兼ね合い。性格で勝負の仕方が変わる） */
function chooseHints(v: WpView, ctx: AiCtx): WpHintId[] {
  const q = v.secret!.question!;
  const all = wpAllHints(q);
  const me = ctx.self;
  const solvers = v.players.filter((p) => p !== me);
  const myScore = v.score[me] ?? 0;
  const risk = (ctx.personality.risk ?? 50) / 100;
  const sk = wpSkill(ctx);
  // 相手の力の見立て（自分の読みが粗いほどぶれる）
  const est = new Map(solvers.map((p) => [p, Math.max(0.1, Math.min(0.9, 0.5 + ctx.rng.gauss(0, 0.18 * (1.3 - sk))))]));
  let best: WpHintId[] = [all[0].id, all[1].id];
  let bv = -Infinity;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const hs = [all[i], all[j]];
    const ps = solvers.map((p) => solveChance(q, hs, est.get(p)!));
    const fail = ps.reduce((n, x) => n * (1 - x), 1);
    const mine = wpIssuerPoints(hs) * fail;
    const give = wpSolverPoints(hs);
    let cost = 0;
    solvers.forEach((p, k) => {
      const gap = (v.score[p] ?? 0) - myScore;
      // 自分より上・近い相手に点を配るのは痛い。仲の良い相手・真同盟には甘い
      const w = gap >= 0 ? 0.32 : gap > -8 ? 0.22 : 0.1;
      const friend = ctx.trueAllies?.includes(p) ? 0.5 : (ctx.relation(p).like ?? 0) > 40 ? 0.75 : 1;
      cost += ps[k] * give * w * friend;
    });
    // 賭けに出る人は外させる大きな点を、慎重な人は配る点の小ささを重く見る
    const val = mine * (0.8 + risk * 0.6) - cost * (1.2 - risk * 0.5) + ctx.rng.gauss(0, ctx.noise * 0.35);
    if (val > bv) { bv = val; best = hs.map((h) => h.id); }
  }
  return best;
}

/** その問で NPC が出す答え（候補の上から。迷っていてメダルの枠があれば2件） */
export function wpNpcAnswer(v: WpView, ctx: AiCtx): { texts: string[]; medal: boolean } {
  const cands = wpCandidates(v, ctx);
  if (!cands.length) return { texts: [], medal: false };
  const texts = [cands[0].word];
  if (v.ticket && cands[1]) texts.push(cands[1].word);
  return { texts, medal: texts.length === 2 };
}
/** 2件目の枠を買うか（迷っていて、当たれば大きい時。手持ちと欲しだい） */
export function wpWantsTicket(v: WpView, ctx: AiCtx): boolean {
  const seed = v.seed;
  if (v.ticket || v.bank < A.medalCost || ctx.pieces < A.medalCost || v.mine) return false;
  const c = v.cur;
  if (!c || !c.shown) return false;
  const cands = wpCandidates(v, ctx);
  if (cands.length < 2) return false;
  const stake = c.hints.reduce((n, h) => n + (h.rank ? A.solverPoints[h.rank] : 3), 0);
  // 論理力（主な能力）の高い人ほど、自分の確信の度合いを正しく見積もる（迷っていない時に枠を買わない）
  const unsure = cands[0].conf < 0.62 + (0.5 - skill(ctx.stats.logic)) * 0.1 && cands[1].score > cands[0].score * 0.55;
  if (!unsure || stake < 8) return false;
  const p = ctx.personality;
  const keep = (p.greed ?? 50) >= 70 ? 2 : (p.greed ?? 50) >= 45 ? 1 : 0;
  if (v.bank - A.medalCost < keep) return false;
  return u({ seed }, ctx.self, c.no, 'ticket') < N.medalBase + ((p.risk ?? 50) - 50) / 200 + (stake - 8) * 0.05;
}
/** 確定するまでの時間（会場で遊ぶ時。自信がある人ほど早い） */
export function wpLockMs(v: WpView, ctx: AiCtx): number {
  const seed = v.seed;
  const cands = wpCandidates(v, ctx);
  const sure = (cands[0]?.conf ?? 0) >= 0.6;
  const [a, b] = sure ? N.lockEarlyMs : N.lockLateMs;
  return Math.round(a + (b - a) * u({ seed }, ctx.self, v.cur?.no ?? 0, 'lock'));
}

/**
 * 相談された時に言うこと（その人の view から）。真同盟・主人公へ嘘をつかない人は本当の本命。仲・順位・性格で、本命／候補をぼかす／はぐらかす／別の言葉（嘘）を選ぶ
 */
export type WpAdviceKind = 'full' | 'hedge' | 'dodge' | 'lie' | 'none' | 'locked';
export interface WpAdvice { kind: WpAdviceKind; word?: string; second?: string }
export function wpAdvice(v: WpView, ctx: AiCtx, asker: CharId): WpAdvice {
  const seed = v.seed;
  const c = v.cur;
  if (!c || !c.shown) return { kind: 'none' };
  const cands = wpCandidates(v, ctx);
  const mine = v.mine?.texts[0];
  const top = mine ?? cands[0]?.word;
  if (!top) return { kind: 'none' };
  const honest = !!ctx.trueAllies?.includes(asker) || !!ctx.honestTo?.includes(asker);
  if (honest) return { kind: 'full', word: top, second: cands.find((x) => x.word !== top)?.word };
  const p = ctx.personality, rel = ctx.relation(asker);
  const like = (rel.like ?? 0) + ((ctx.friendship?.(asker) ?? 40) - 40) * 0.8;
  const ahead = (v.score[ctx.self] ?? 0) - (v.score[asker] ?? 0);
  // 教えると相手も同じ点を取る：自分が上にいて近い相手には渋る
  const open = 0.35 + like / 160 + ((p.warmth ?? 50) - 50) / 200 + ((p.honesty ?? 50) - 50) / 250 - (ahead > 0 && ahead < 10 ? 0.15 : 0) - ((p.rational ?? 50) - 50) / 300 - (rel.hostility ?? 0) / 120;
  // 原則の人は嘘をつかない（2026-12-23）
  const lie = (p.honesty ?? 50) >= 90 && (p.loyalty ?? 50) >= 80 ? 0 : ((p.scheming ?? 50) - 40) / 150 + (rel.hostility ?? 0) / 100 - like / 250;
  const r = u({ seed }, ctx.self, asker, c.no, 'advice');
  if (r < lie * 0.6) {
    const other = cands.find((x) => x.word !== top && x.score > 0.2)?.word ?? cands[1]?.word;
    if (other) return { kind: 'lie', word: other };
  }
  if (r < lie * 0.6 + Math.max(0.05, open)) return { kind: 'full', word: top, second: cands.find((x) => x.word !== top)?.word };
  if (r < lie * 0.6 + Math.max(0.05, open) + 0.3) return cands[1] ? { kind: 'hedge', word: top, second: cands[1].word } : { kind: 'full', word: top };
  return { kind: 'dodge' };
}

/** 出題者が聞かれた時に言うこと。正解・その一部・別の書き方は言わない。外させたいので、別のお題へ向けることがある（ルールで許されている） */
export function wpIssuerReply(v: WpView, ctx: AiCtx, asker: CharId): WpAdvice {
  const seed = v.seed;
  const sec = v.secret;
  if (!sec?.question || !v.cur?.shown) return { kind: 'none' };
  const q = sec.question;
  const honest = !!ctx.trueAllies?.includes(asker) || !!ctx.honestTo?.includes(asker);
  if (honest) return { kind: 'dodge' };
  const p = ctx.personality;
  const r = u({ seed }, ctx.self, asker, v.cur.no, 'issuer');
  if (r < 0.25 + (p.scheming ?? 50) / 200) {
    // 見せた2枚のどちらかとつながる、別のお題の言葉
    const words = v.cur.hints.map((h) => h.text);
    const other = WP_QUESTIONS.filter((o) => o.id !== q.id && WP_RANKS.some((rk) => o.hints[rk].some((x) => words.includes(x))));
    const pick = other[Math.floor(u({ seed }, ctx.self, asker, v.cur.no, 'iw') * other.length)];
    if (pick) return { kind: 'lie', word: pick.answer };
  }
  return { kind: 'dodge' };
}

function ai(v: WpView, ctx: AiCtx): WpMove {
  if (v.phase === 'order' || v.phase === 'reveal') return { t: 'ready' };
  if (v.phase === 'issue' && v.issuer === ctx.self && v.secret) {
    if (v.secret.card === undefined) return { t: 'card', index: ctx.rng.int(0, v.secret.cards - 1) };
    if (!v.secret.hints) return { t: 'hints', ids: chooseHints(v, ctx) };
    return { t: 'present' };
  }
  if (v.phase === 'answer' && v.me && v.issuer !== v.me && !v.mine) {
    if (!v.timeUp && wpWantsTicket(v, ctx)) return { t: 'ticket' };
    const a = wpNpcAnswer(v, ctx);
    return { t: 'answer', ...a };
  }
  return { t: 'ready' };
}

function view(s: WpState, p: CharId | 'spectator'): WpView {
  const me = p === 'spectator' ? null : p;
  const rv = (r: WpRound): WpRoundView => {
    const q = r.qid ? wpQuestion(r.qid) : undefined;
    const open = r.correct !== undefined;
    const hints = r.shown && q ? (r.hints ?? []).map((id) => { const h = wpHint(q, id)!; return { text: h.text, rank: P.showRanks || open ? h.rank : null }; }) : [];
    return {
      no: r.no, issuer: r.issuer, shown: !!r.shown, hints,
      locked: s.players.filter((x) => !!r.answers[x]),
      ...(open && q ? { answer: q.answer, accept: [...q.accept], answers: structuredClone(r.answers), correct: [...r.correct!], delta: { ...r.delta } } : {}),
    };
  };
  const r = cur(s);
  const isIssuer = !!r && me === r.issuer;
  const out: WpView = {
    players: [...s.players], me, phase: s.phase, stage: s.stage, q: s.q, total: totalQs(), order: [...s.order],
    issuer: r?.issuer ?? null, score: { ...s.score },
    rounds: s.rounds.filter((x) => x.correct !== undefined).map(rv),
    cur: r ? rv(r) : null,
    ...(isIssuer && r ? { secret: { cards: r.cards.length, card: r.card, question: r.qid ? structuredClone(wpQuestion(r.qid)) : undefined, hints: r.hints ? [...r.hints] : undefined } } : {}),
    mine: me && r?.answers[me] ? structuredClone(r.answers[me]) : undefined,
    ticket: !!me && !!r?.tickets.includes(me),
    bank: me ? s.bank[me] ?? 0 : 0,
    heard: me && r ? s.tells.filter((x) => x.no === r.no && x.to === me).map((x) => ({ ...x })) : [],
    live: s.live, timeUp: s.timeUp, priority: [...s.priority], liesCaught: { ...s.liesCaught },
    seed: s.seed,
  };
  return out;
}

function validate(s: WpState, p: CharId, m: WpMove): boolean {
  if (!s.players.includes(p) || !m || typeof m !== 'object' || s.phase === 'done') return false;
  const r = cur(s);
  switch (m.t) {
    case 'ready': return (s.phase === 'order' || s.phase === 'reveal') && !s.ready[p];
    case 'card': return s.phase === 'issue' && !!r && p === r.issuer && r.card === undefined && Number.isInteger(m.index) && m.index >= 0 && m.index < r.cards.length;
    case 'hints': {
      if (s.phase !== 'issue' || !r || p !== r.issuer || r.card === undefined || r.hints || !Array.isArray(m.ids) || m.ids.length !== A.hintsToPick || new Set(m.ids).size !== m.ids.length) return false;
      const q = wpQuestion(r.qid!)!;
      return m.ids.every((id) => typeof id === 'string' && !!wpHint(q, id));
    }
    case 'present': return s.phase === 'issue' && !!r && p === r.issuer && !!r.hints && !r.shown;
    case 'ticket': return s.phase === 'answer' && !!r && p !== r.issuer && !r.answers[p] && !r.tickets.includes(p) && !s.timeUp && (s.bank[p] ?? 0) >= A.medalCost;
    case 'answer': {
      if (s.phase !== 'answer' || !r || p === r.issuer || r.answers[p] || !Array.isArray(m.texts) || typeof m.medal !== 'boolean') return false;
      const texts = m.texts.map((x) => String(x ?? '').trim()).filter(Boolean);
      if (texts.length !== m.texts.length || texts.some((x) => x.length > P.maxAnswerLen)) return false;
      if (m.medal) return texts.length === A.medalAnswers && !wpSameAnswer(texts[0], texts[1]) && (!P.ticketAtDesk || r.tickets.includes(p));
      return texts.length <= 1;
    }
  }
  return false;
}

export const WP: MatchEngine<WpState, WpMove, WpView> = {
  id: WP_ID,
  get name() { return t('eng.wp.name'); },
  kind: 'main',
  minPlayers: 3,
  maxPlayers: 6,
  get summary() { return t('eng.wp.summary'); },
  get rules() { return Array.from({ length: 7 }, (_, i) => t(`wp.rules.${i}`)); },
  init(players, rng, opts = {}) {
    if (players.length < 3 || players.length > 6 || new Set(players).size !== players.length) throw Error('wp: players');
    const seed = rng.int(0, 0xffffffff);
    const order = new Rng({ s: seed ^ 0x5bd1e995 }).shuffle([...players]);
    const s: WpState = {
      players: [...players], priority: [...((opts.priority as CharId[] | undefined) ?? players)], phase: 'order', stage: '0', serial: 0,
      rng: { s: (seed ^ 0x9e3779b9) >>> 0 }, seed, order, q: 0, rounds: [], used: [],
      score: Object.fromEntries(players.map((p) => [p, 0])), bank: { ...((opts.bank as Partial<Record<CharId, number>> | undefined) ?? {}) },
      charges: [], tells: [], askedIssuer: [], ready: {}, live: false, release: false, timeUp: false, liesCaught: {},
    };
    return s;
  },
  settle(game: GameState, s) {
    const previous = game.match;
    if (previous?.id !== WP_ID || previous.state !== s) game.match = { id: WP_ID, day: game.day, kind: 'main', players: [...s.players], state: s, stageLeft: 0 };
    try {
      for (const c of s.charges) if (!c.paid) { if (!deskPay(game, c.who, A.medalCost, 'wp:ticket')) throw Error('wp: ticket payment could not settle'); c.paid = true; }
    } finally { game.match = previous; }
  },
  live(s) { s.live = true; },
  // 会場で遊ぶ時：出題者 NPC は受付へ歩いて戻ってから、回答者 NPC は考えてから、画面の側が手を出す
  held(s, p) {
    if (!s.live || s.release || p === 'hero') return false;
    const r = cur(s);
    if (!r) return false;
    if (s.phase === 'issue') return p === r.issuer;
    if (s.phase === 'answer') return p !== r.issuer && !r.answers[p];
    return false;
  },
  unhold(s) { s.release = true; },
  timeUp(s) { if (s.phase === 'answer' || s.phase === 'issue') s.timeUp = true; },
  // 会場で遊ぶ時は、自分の番が済んでも（確定した後・出題者の時も）歩いて相談できる
  open(s, p) { return s.live && p === 'hero' && (s.phase === 'answer' || s.phase === 'issue'); },
  pending(s) {
    const r = cur(s);
    if (s.phase === 'done') return [];
    if (s.phase === 'order' || s.phase === 'reveal') return s.players.filter((p) => !s.ready[p]);
    if (!r) return [];
    if (s.phase === 'issue') return [r.issuer];
    if (s.phase === 'answer') return wpSolvers(s, r).filter((p) => !r.answers[p]);
    return [];
  },
  stage(s): StageInfo {
    const r = cur(s);
    const no = (r?.no ?? s.q) + 1;
    if (s.phase === 'order') return { label: t('wp.stage.order'), time: P.orderSec * 1000 };
    if (s.phase === 'issue') return { label: t('wp.stage.issue', { n: no }), time: P.issueSec * 1000, hall: true };
    if (s.phase === 'answer') return { label: t('wp.stage.answer', { n: no }), time: A.answerSec * 1000, hall: true };
    if (s.phase === 'reveal') return { label: t('wp.stage.reveal', { n: no }), time: P.revealSec * 1000 };
    return { label: t('wp.stage.done') };
  },
  validate,
  defaultMove(s, p) {
    const r = cur(s);
    if (s.phase === 'issue' && r && p === r.issuer) {
      const rng = new Rng({ s: (s.seed + s.q * 97 + 13) >>> 0 });
      if (r.card === undefined) return { t: 'card', index: rng.int(0, r.cards.length - 1) };
      if (!r.hints) { const ids = rng.shuffle(wpAllHints(wpQuestion(r.qid!)!).map((h) => h.id)).slice(0, A.hintsToPick); return { t: 'hints', ids }; }
      return { t: 'present' };
    }
    if (s.phase === 'answer') return { t: 'answer', texts: [], medal: false };
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!validate(s, p, m)) throw Error(`wp: illegal move ${JSON.stringify(m)}`);
    const r = cur(s);
    switch (m.t) {
      case 'ready': {
        s.ready[p] = true;
        if (!s.players.every((x) => s.ready[x])) return;
        if (s.phase === 'order') { dealRound(s); return; }
        if (s.phase === 'reveal') { s.q++; if (s.q >= totalQs()) touch(s, 'done'); else dealRound(s); }
        return;
      }
      case 'card': { r!.card = m.index; r!.qid = r!.cards[m.index]; s.used.push(r!.qid); return; }
      case 'hints': { r!.hints = [...m.ids]; return; }
      case 'present': { r!.shown = true; touch(s, 'answer'); return; }
      case 'ticket': { r!.tickets.push(p); s.bank[p] = (s.bank[p] ?? 0) - A.medalCost; s.charges.push({ who: p, no: r!.no, paid: false }); return; }
      case 'answer': {
        r!.answers[p] = { texts: m.texts.map((x) => x.trim()), medal: m.medal, at: s.serial };
        if (answerPhaseOver(s)) closeAnswers(s);
        return;
      }
    }
  },
  view,
  ai,
  done: (s) => s.phase === 'done',
  scores: (s) => ({ ...s.score }),
  ranking(s) {
    const pr = (p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 999 : i; };
    return [...s.players].sort((a, b) => (s.score[b] ?? 0) - (s.score[a] ?? 0) || pr(a) - pr(b) || s.players.indexOf(a) - s.players.indexOf(b)).map((p) => [p]);
  },
};

/** 相談で言葉を伝えた（会場の画面から。受け取った人だけが見る） */
export function wpTell(s: WpState, from: CharId, to: CharId, word: string, kind: WpTell['kind']): void {
  const r = cur(s);
  if (!r || s.phase !== 'answer' || !word.trim()) return;
  s.tells.push({ no: r.no, from, to, word: word.trim(), kind });
}
/** 出題者に深く聞いてよいか（1問に1回まで、仮の決め） */
export const wpCanAskIssuer = (s: WpState, who: CharId) => !P.askIssuerOnce || !s.askedIssuer.some((x) => x.no === s.q && x.who === who);
export function wpMarkAskedIssuer(s: WpState, who: CharId): void { s.askedIssuer.push({ no: s.q, who }); }
/** 主人公が出題者の時、聞かれて答えに使う言葉が正解（やその書き方）になっていないか */
export function wpLeaks(s: WpState, word: string): boolean {
  const r = cur(s);
  const q = r?.qid ? wpQuestion(r.qid) : undefined;
  if (!q) return false;
  const k = wpNormalize(word);
  return wpCorrect(q, word) || [q.answer, ...q.accept].some((a) => { const ka = wpNormalize(a); return k.includes(ka) || (k.length >= 2 && ka.includes(k)); });
}
export const wpCur = cur;
