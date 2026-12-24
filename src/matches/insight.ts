/**
 * クラウン・インサイト（DAY3 クラウン・マッチ①の試作。本人の企画 2026-12-02、旧名クラウン・リヴィール）。
 * 10 人の個人戦。伏せた文字（言葉・ことわざ・数や記号の並び）が段階ごとに少しずつ開き、ヒントも 1 つずつ増える。
 * 各段階で 1 回だけ秘密に回答でき、早く正解するほど高い点（10／8／6／4）。正解は本人にだけ知らせ、誰が正解したかは問題の終わりまで出さない。
 * - 管理人に 1 メダル払うと、本人だけが読める補助ヒント（文章）。伏せた文字は開かない。答えは買えない。
 * - 各段階で、ほかの参加者 1 人に「答えは〇〇だと思う」と伝えられる（本当でも嘘でもよい）。届くのは次の段階。
 * 数値は src/data/insight_proto.json（企画の暫定値のまま）。会場の時間・会議室・受付室・会話の札は未接続（docs/day3_proto.md）。
 */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/insight_proto.json';
import BANK from '../data/insight_questions.json';
import { getLang, t } from '../i18n/i18n';
import { matchSkill } from '../data/abilities';
import { deskPay } from '../core/desk';
import type { GameState } from '../core/types';
import { sortGroups, type AiCtx, type MatchEngine } from './types';

export const CI_ID = 'crown_insight';
export const CI_CONF = CONF;
const STAGES = CONF.stages;

export interface CiQuestion { id: string; kind: string; diff: number; display: string; answers: string[]; decoys: string[]; hints: string[]; extra: string }
type Lang = 'ja' | 'en';
const bank = (lang: Lang): CiQuestion[] => (BANK as unknown as Record<Lang, CiQuestion[]>)[lang] ?? (BANK as unknown as Record<Lang, CiQuestion[]>).ja;
export const ciQuestion = (lang: Lang, id: string): CiQuestion => bank(lang).find((q) => q.id === id) ?? bank(lang)[0];

/** 回答の照合用：全角半角・大文字小文字・空白と記号の違い・カタカナとひらがなを同じに扱う */
export function normAnswer(x: string): string {
  return x.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s　・、。,.!?！？'"「」ー\-]/g, '');
}
export const isCorrect = (q: CiQuestion, text: string | null | undefined): boolean => !!text && q.answers.some((a) => normAnswer(a) === normAnswer(text));

export interface CiTip { q: number; stage: number; from: CharId; to: CharId; text: string }
export interface CiBuy { who: CharId; q: number; stage: number; paid?: boolean; void?: boolean }
export interface CiTry { q: number; stage: number; who: CharId; text: string; ok: boolean }

export interface CiState {
  players: CharId[];
  seed: number;
  lang: Lang;
  qs: string[];
  qi: number;
  stage: number;
  phase: 'brief' | 'meet' | 'answer' | 'result' | 'done';
  /** 各問題で正解した段階（q 番号 → 人 → 段階） */
  solved: Record<number, Record<string, number>>;
  /** この段階で手を出した人 */
  acted: Record<string, boolean>;
  tries: CiTry[];
  tips: CiTip[];
  buys: CiBuy[];
  pts: Record<string, number>;
  /** 問題の始まりの合計（答えている間はこちらを見せる。誰が正解したかを点の動きで漏らさない） */
  base: Record<string, number>;
  ready: Record<string, boolean>;
  /** 伏せた文字が開く順（マスの番号） */
  order: number[];
  /** 「正解したら教え合う」約束（2 人ずつ。作戦会議で結ぶ） */
  pacts?: [CharId, CharId][];
  /** 会場の時間で遊ぶ（本番の画面の主人公がいる時。ui/games/day3hall.ts）。作戦会議が入り、段階は全員の準備完了で進む */
  live?: boolean;
  /** 手は出したが、まだ準備完了でない人（live の時） */
  waiting?: Record<string, boolean>;
}

export type CiMove =
  | { t: 'ready' }
  | { t: 'unready' }
  | { t: 'buy' }
  | { t: 'pact'; with: CharId[]; wait?: boolean }
  | { t: 'tell'; to: CharId; text: string }
  | { t: 'answer'; text: string | null; tellTo?: CharId | null; tellText?: string; wait?: boolean };

export interface CiView {
  self: CharId | 'spectator';
  players: CharId[];
  qid: string;
  lang: Lang;
  qIndex: number;
  qTotal: number;
  stage: number;
  phase: CiState['phase'];
  tiles: (string | null)[];
  hints: string[];
  extra: string | null;
  boughtThisQ: boolean;
  buysLeft: number;
  buyVoid: boolean;
  /** この問題で自分が正解した段階（未正解は null） */
  mySolved: number | null;
  acted: boolean;
  myTries: CiTry[];
  /** 自分に届いた「答えはこれだと思う」（前の段階までに送られた物。結果の時は全部） */
  tipsIn: CiTip[];
  myTips: CiTip[];
  pts: Record<string, number>;
  live: boolean;
  ready: boolean;
  /** 「正解したら教え合う」約束の相手 */
  pacts: CharId[];
  /** この段階で、もう誰かに伝えたか */
  toldNow: boolean;
  /** 問題の終わり：正解と、誰がどの段階で正解したか */
  result: { answer: string; solved: Record<string, number>; gained: Record<string, number> } | null;
}

const tileChars = (q: CiQuestion): string[] => [...q.display];
const isGap = (c: string) => c === ' ' || c === '　';

function makeOrder(q: CiQuestion, seed: number, qi: number): number[] {
  const rg = Rng.derive(seed, `ci:order:${qi}`);
  return rg.shuffle(tileChars(q).map((c, i) => (isGap(c) ? -1 : i)).filter((i) => i >= 0));
}

function shownTiles(s: CiState, stage: number): (string | null)[] {
  const q = ciQuestion(s.lang, s.qs[s.qi]);
  const chars = tileChars(q);
  const ratio = s.phase === 'result' || s.phase === 'done' ? 1 : CONF.revealRatio[Math.min(stage, STAGES) - 1] ?? 1;
  const open = new Set(s.order.slice(0, Math.floor(s.order.length * ratio)));
  return chars.map((c, i) => (isGap(c) ? ' ' : open.has(i) ? c : null));
}

const meetBefore = (s: CiState) => !!s.live && s.qi % CONF.meetEvery === 0;
export const pactsOf = (s: Pick<CiState, 'pacts'>, p: CharId): CharId[] => (s.pacts ?? []).filter((x) => x.includes(p)).map((x) => (x[0] === p ? x[1] : x[0]));

function startMeet(s: CiState): void {
  s.phase = 'meet';
  s.acted = {};
  s.ready = {};
  if (s.waiting) s.waiting = {};
}

function startQuestion(s: CiState): void {
  if (s.waiting) s.waiting = {};
  s.stage = 1;
  s.phase = 'answer';
  s.acted = {};
  s.ready = {};
  s.base = { ...s.pts };
  s.solved[s.qi] = s.solved[s.qi] ?? {};
  s.order = makeOrder(ciQuestion(s.lang, s.qs[s.qi]), s.seed, s.qi);
}

function endStage(s: CiState): void {
  const all = s.players.every((p) => s.solved[s.qi][p] !== undefined);
  if (s.stage >= STAGES || all) {
    s.phase = 'result';
    s.ready = {};
    return;
  }
  s.stage++;
  s.acted = {};
  if (s.live) s.ready = {};
  if (s.waiting) s.waiting = {};
}
const hallPhase = (s: CiState) => !!s.live && (s.phase === 'meet' || s.phase === 'answer');
const toldNow = (s: CiState, p: CharId) => s.tips.some((x) => x.from === p && x.q === s.qi && x.stage === s.stage);

const buysUsed = (s: CiState, p: CharId) => s.buys.filter((b) => b.who === p && !b.void).length;
function buyBlock(s: CiState, p: CharId): string | null {
  if (s.phase !== 'answer' || (s.acted[p] && !s.live)) return 'phase';
  if (s.stage < CONF.purchase.firstStage) return 'first';
  if (s.solved[s.qi][p] !== undefined) return 'solved';
  if (s.buys.filter((b) => b.who === p && b.q === s.qi).length >= CONF.purchase.perQuestion) return 'question';
  if (buysUsed(s, p) >= CONF.purchase.matchLimit) return 'limit';
  return null;
}

function viewOf(s: CiState, p: CharId | 'spectator'): CiView {
  const q = ciQuestion(s.lang, s.qs[Math.min(s.qi, s.qs.length - 1)]);
  const me = p === 'spectator' ? null : p;
  const solvedNow = s.solved[s.qi] ?? {};
  const over = s.phase === 'result';
  const myBuy = me ? s.buys.find((b) => b.who === me && b.q === s.qi) : undefined;
  return {
    self: p,
    players: [...s.players],
    qid: q.id,
    lang: s.lang,
    qIndex: s.qi,
    qTotal: s.qs.length,
    stage: s.stage,
    phase: s.phase,
    tiles: s.phase === 'brief' ? [] : shownTiles(s, s.stage),
    hints: s.phase === 'brief' ? [] : q.hints.slice(0, over ? STAGES : s.stage),
    extra: myBuy && !myBuy.void ? q.extra : null,
    boughtThisQ: !!myBuy,
    buysLeft: me ? CONF.purchase.matchLimit - buysUsed(s, me) : 0,
    buyVoid: !!myBuy?.void,
    mySolved: me && solvedNow[me] !== undefined ? solvedNow[me] : null,
    acted: !!(me && s.acted[me]),
    myTries: me ? s.tries.filter((x) => x.who === me && x.q === s.qi) : [],
    tipsIn: me ? s.tips.filter((x) => x.to === me && x.q === s.qi && (over || x.stage < s.stage)) : [],
    myTips: me ? s.tips.filter((x) => x.from === me && x.q === s.qi) : [],
    pts: s.phase === 'answer' ? { ...s.base } : { ...s.pts },
    live: !!s.live,
    ready: !!(me && s.ready[me]),
    pacts: me ? pactsOf(s, me) : [],
    toldNow: !!(me && toldNow(s, me)),
    result: s.phase === 'result' ? {
      answer: q.answers[0],
      solved: { ...solvedNow },
      gained: Object.fromEntries(Object.entries(solvedNow).map(([k, st]) => [k, CONF.stagePoints[st - 1] ?? 0])),
    } : null,
  };
}

// ---------------- CPU ----------------

/**
 * CPU の推理。問題の作りを「一般の知識」として持つ（人が見て思いつくのと同じ扱い）。
 * 正解に気づく確率は段階・難しさ・能力（観察・論理）で決まり、気づけなければ外れの答えを出す（不正解でも減点はない）。
 * 届いた「答えはこれだと思う」は、送り主への信頼で採るかどうかを決める。採った答えが正しいかどうかは CPU にも分からない。
 */
export function ciAi(v: CiView, ctx: AiCtx): CiMove {
  if (v.phase === 'brief' || v.phase === 'result') return { t: 'ready' };
  const me = ctx.self;
  const wait = v.live ? { wait: true } : {};
  if (v.phase === 'meet') {
    // 作戦会議：仲間（同盟・信頼 60 以上）と「正解したら教え合う」約束を結ぶ（相手の受け方は相手の信頼しだい。ここでは結べた扱い）
    const want = v.players.filter((x) => x !== me && x !== 'hero' && !v.pacts.includes(x) && (ctx.allies.includes(x) || ctx.relation(x).trust >= 60));
    return { t: 'pact', with: want.slice(0, 2), ...wait };
  }
  if (v.live && v.acted) return { t: 'ready' };
  const q = ciQuestion(v.lang, v.qid);
  const N = CONF.npc;
  const sk = matchSkill(CI_ID, ctx.stats);
  const lv = 0.6 + sk * 0.8 + (ctx.stats.logic - 5) * 0.02 + (ctx.stats.observation - 5) * 0.01;
  // 補助ヒントを買う（解けていない、メダルがある、上限内）
  if (v.mySolved === null && !v.boughtThisQ && v.buysLeft > 0 && ctx.pieces >= CONF.purchase.cost && v.stage >= 2 && ctx.rng.chance(N.buyChance * (1 - ctx.personality.greed / 200))) return { t: 'buy' };
  // 伝える相手と中身
  const others = v.players.filter((x) => x !== me);
  const friends = [...v.pacts.filter((x) => !v.myTips.some((y) => y.to === x)), ...others.filter((x) => !v.pacts.includes(x) && (ctx.allies.includes(x) || ctx.relation(x).trust >= 60))];
  let tellTo: CharId | null = null;
  let tellText: string | undefined;
  let answer: string | null = null;
  if (v.mySolved !== null) {
    // 正解済み：仲間に正解を教える（気前の良さ・忠誠しだい）。そうでない相手に嘘を教えることもある
    const known = v.myTries.find((x) => x.ok)?.text ?? q.answers[0];
    const target = friends.find((f) => !v.myTips.some((x) => x.to === f));
    // 約束の相手には守りやすい（真同盟は必ず）。守るかどうかは本人しだい
    const keep = target && v.pacts.includes(target) ? (ctx.trueAllies?.includes(target) ? 1 : 0.55 + ctx.personality.loyalty / 250) : N.tipShare * (0.5 + ctx.personality.loyalty / 200);
    if (target && !v.toldNow && ctx.rng.chance(keep)) { tellTo = target; tellText = known; }
    else if (!ctx.trueAllies?.includes('hero') && ctx.personality.morality < 45 && ctx.rng.chance(N.lie)) {
      const foe = ctx.rng.pick(others);
      if (!ctx.allies.includes(foe) && !ctx.honestTo?.includes(foe)) { tellTo = foe; tellText = ctx.rng.pick(q.decoys); }
    }
    return { t: 'answer', text: null, tellTo, tellText, ...wait };
  }
  const tried = new Set(v.myTries.map((x) => normAnswer(x.text)));
  const diff = N.diffScale[Math.max(0, Math.min(2, q.diff - 1))] ?? 1;
  const p = Math.min(0.97, (N.solve[v.stage - 1] ?? 0.8) * diff * lv + (v.extra ? N.hintBonus : 0));
  if (ctx.rng.chance(p)) answer = q.answers[0];
  else {
    // 届いた答えを採るか（送り主への信頼しだい）
    const tip = [...v.tipsIn].reverse().find((x) => !tried.has(normAnswer(x.text)));
    if (tip && ctx.rng.chance(N.tipAdopt * (ctx.relation(tip.from).trust / 70) * (v.pacts.includes(tip.from) ? 1.4 : 1))) answer = tip.text;
    else {
      const left = q.decoys.filter((d) => !tried.has(normAnswer(d)));
      answer = left.length ? ctx.rng.pick(left) : null;
    }
  }
  // 自分の予想を仲間に伝える（当たっているかは分からないまま）
  const target = friends.find((f) => !v.myTips.some((x) => x.to === f));
  if (answer && target && !v.toldNow && ctx.rng.chance(0.3 * (0.5 + ctx.personality.loyalty / 200))) { tellTo = target; tellText = answer; }
  return { t: 'answer', text: answer, tellTo, tellText, ...wait };
}

// ---------------- エンジン ----------------

export const INSIGHT: MatchEngine<CiState, CiMove, CiView> = {
  id: CI_ID,
  get name() { return t('eng.ci.name'); },
  kind: 'main',
  minPlayers: 2,
  maxPlayers: 12,
  get summary() { return t('eng.ci.summary'); },
  get rules() {
    return t('eng.ci.rules', { q: CONF.questionsPerMatch, st: STAGES, pts: CONF.stagePoints.join('／'), cost: CONF.purchase.cost, per: CONF.purchase.perQuestion, max: CONF.purchase.matchLimit }).split('\n');
  },
  init(players, rg: Rng) {
    const lang: Lang = getLang() === 'en' ? 'en' : 'ja';
    const ids = rg.shuffle(bank(lang).map((q) => q.id)).slice(0, CONF.questionsPerMatch);
    const s: CiState = {
      players: [...players], seed: rg.int(1, 2 ** 31 - 1), lang, qs: ids, qi: 0, stage: 1, phase: 'brief',
      solved: {}, acted: {}, tries: [], tips: [], buys: [], pts: Object.fromEntries(players.map((p) => [p, 0])), base: {}, ready: {}, order: [],
    };
    return s;
  },
  live(s) { s.live = true; s.waiting ??= {}; },
  waiting(s) { return hallPhase(s) ? s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]) : []; },
  open(s, p) { return hallPhase(s) && s.players.includes(p); },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'brief' || s.phase === 'result') return s.players.filter((p) => !s.ready[p]);
    if (hallPhase(s)) return s.players.filter((p) => !s.ready[p] && !s.waiting?.[p]);
    return s.players.filter((p) => !s.acted[p]);
  },
  stage(s) {
    const n = t('ci.qN', { n: s.qi + 1, max: s.qs.length });
    if (s.phase === 'done') return { label: t('match.done') };
    if (s.phase === 'brief') return { label: t('ci.stBrief') };
    if (s.phase === 'result') return { label: t('ci.stResult', { n }) };
    if (s.phase === 'meet') return { label: t('ci.stMeet', { n }), time: CONF.timers.meetSeconds * 1000, hall: true };
    return { label: t('ci.stAnswer', { n, st: s.stage, max: STAGES }), time: CONF.timers.answerSeconds * 1000, hall: !!s.live };
  },
  validate(s, p, m) {
    if (!m || !s.players.includes(p) || s.phase === 'done') return false;
    if (s.phase === 'brief' || s.phase === 'result') return m.t === 'ready' && !s.ready[p];
    if (hallPhase(s)) {
      if (m.t === 'ready') return !s.ready[p];
      if (m.t === 'unready') return !!s.ready[p];
    }
    if (s.phase === 'meet') return m.t === 'pact' && Array.isArray(m.with) && m.with.every((x) => s.players.includes(x) && x !== p);
    if (m.t === 'buy') return buyBlock(s, p) === null;
    if (m.t === 'tell') return !toldNow(s, p) && s.players.includes(m.to) && m.to !== p && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 40;
    if (m.t !== 'answer' || s.acted[p]) return false;
    if (m.tellTo != null && toldNow(s, p)) return false;
    if (m.text != null && (typeof m.text !== 'string' || m.text.length > 40)) return false;
    if (m.tellTo != null && (!s.players.includes(m.tellTo) || m.tellTo === p || typeof m.tellText !== 'string' || !m.tellText.trim() || m.tellText.length > 40)) return false;
    return true;
  },
  defaultMove(s) {
    if (s.phase === 'brief' || s.phase === 'result' || hallPhase(s)) return { t: 'ready' };
    return { t: 'answer', text: null };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`${CI_ID}: illegal move ${p} ${JSON.stringify(m).slice(0, 160)}`);
    if (m.t === 'unready') { s.ready[p] = false; return; }
    if (m.t === 'ready') {
      s.ready[p] = true;
      if (s.waiting) delete s.waiting[p];
      if (s.phase === 'answer') s.acted[p] = true;
      if (!s.players.every((x) => s.ready[x])) return;
      if (s.phase === 'answer') { endStage(s); return; }
      if (s.phase === 'result') {
        s.qi++;
        if (s.qi >= s.qs.length) { s.phase = 'done'; return; }
      }
      if (s.phase !== 'meet' && meetBefore(s)) { startMeet(s); return; }
      startQuestion(s);
      return;
    }
    if (m.t === 'pact') {
      s.pacts ??= [];
      for (const x of m.with) if (!pactsOf(s, p).includes(x)) s.pacts.push([p, x]);
      if (m.wait && s.live) (s.waiting ??= {})[p] = true;
      return;
    }
    if (m.t === 'tell') { s.tips.push({ q: s.qi, stage: s.stage, from: p, to: m.to, text: m.text.trim() }); return; }
    if (m.t === 'buy') { s.buys.push({ who: p, q: s.qi, stage: s.stage }); return; }
    const q = ciQuestion(s.lang, s.qs[s.qi]);
    const text = m.text?.trim();
    if (text && s.solved[s.qi][p] === undefined) {
      const ok = isCorrect(q, text);
      s.tries.push({ q: s.qi, stage: s.stage, who: p, text, ok });
      if (ok) { s.solved[s.qi][p] = s.stage; s.pts[p] += CONF.stagePoints[s.stage - 1] ?? 0; }
    }
    if (m.tellTo && m.tellText) s.tips.push({ q: s.qi, stage: s.stage, from: p, to: m.tellTo, text: m.tellText.trim() });
    s.acted[p] = true;
    if (s.live) { if (m.wait) (s.waiting ??= {})[p] = true; return; }
    if (s.players.every((x) => s.acted[x])) endStage(s);
  },
  view(s, p) { return viewOf(s, p); },
  ai(v, ctx) { return ciAi(v, ctx); },
  settle: settleCi,
  done(s) { return s.phase === 'done'; },
  scores(s) { return { ...s.pts }; },
  // 同点は早く正解した回数（第 1 段階の正解数、次に第 2 段階…）で比べ、それでも並べば共通の決定戦
  ranking(s) {
    const early = (p: CharId) => Object.values(s.solved).reduce((a, r) => a + (r[p] !== undefined ? 10 ** (STAGES - r[p]) : 0), 0);
    return sortGroups(s.players, (p) => s.pts[p], early);
  },
};

/** 競技の外への反映：補助ヒントの代金（払えなければ無効。何度呼んでも同じ） */
export function settleCi(game: GameState, s: CiState): void {
  for (const b of s.buys) {
    if (b.paid || b.void) continue;
    if (game.actors[b.who] && deskPay(game, b.who, CONF.purchase.cost, `ci:buy:${b.q}`)) b.paid = true;
    else b.void = true;
  }
}
