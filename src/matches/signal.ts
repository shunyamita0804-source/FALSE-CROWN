/**
 * クラウン・シグナル（DAY3 メインマッチ②の試作。本人の企画 2026-12-02）。
 * 10 人の個人戦・全員が 1 回ずつ出題者になる（10 ラウンド）。管理人が出題者にだけ秘密のお題を見せ、出題者は候補 9 つからヒントを 3 つ選ぶ。
 * 回答者 9 人はヒントから、同じ分類の 6 つの中のどれがお題かを秘密に選ぶ。全員の回答がそろってから正解と得点を出す。
 * 出題者は正解者が少人数の時ほど高い（0 人 0／1 人 6／2 人 8／3 人 6…／9 人 0）。回答者は正解で 4 点。
 * 回答の前に「相談」の時間があり、回答者はほかの回答者 1 人に「これだと思う」を伝えられる（本当でも嘘でもよい）。出題者は話せない（仮）。
 * 数値は src/data/signal_proto.json（企画の試作値のまま）。会場の時間・受付室での回答・会話の札は未接続（docs/day3_proto.md）。
 */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/signal_proto.json';
import TOPICS from '../data/signal_topics.json';
import { getLang, t } from '../i18n/i18n';
import { matchSkill } from '../data/abilities';
import { sortGroups, type AiCtx, type MatchEngine } from './types';

export const CS_ID = 'crown_signal';
export const CS_CONF = CONF;
const PICK = CONF.hintsToPick;

type Lang = 'ja' | 'en';
export interface CsTopic { id: string; name: string; hints: string[] }
interface CsCat { cat: string; topics: CsTopic[] }
const cats = (lang: Lang): CsCat[] => (TOPICS as unknown as Record<Lang, CsCat[]>)[lang] ?? (TOPICS as unknown as Record<Lang, CsCat[]>).ja;
export const catOf = (lang: Lang, topicId: string): CsCat => cats(lang).find((c) => c.topics.some((x) => x.id === topicId)) ?? cats(lang)[0];
export const topicOf = (lang: Lang, topicId: string): CsTopic => catOf(lang, topicId).topics.find((x) => x.id === topicId)!;
export const setterGain = (n: number) => CONF.setterPoints[n] ?? 0;

export interface CsTip { round: number; from: CharId; to: CharId; topic: string }
export interface CsRoundLog { round: number; setter: CharId; topic: string; picked: number[]; answers: Record<string, string | null>; correct: CharId[]; setterPts: number }

export interface CsState {
  players: CharId[];
  seed: number;
  lang: Lang;
  /** 出題の順番（1 人 1 回） */
  setters: CharId[];
  /** ラウンドごとのお題 */
  topics: string[];
  round: number;
  phase: 'brief' | 'pick' | 'talk' | 'answer' | 'result' | 'done';
  picked: number[];
  talked: Record<string, boolean>;
  answers: Record<string, string | null>;
  tips: CsTip[];
  log: CsRoundLog[];
  pts: Record<string, number>;
  ready: Record<string, boolean>;
}

export type CsMove =
  | { t: 'ready' }
  | { t: 'pick'; hints: number[] }
  | { t: 'tell'; to: CharId | null; topic?: string }
  | { t: 'answer'; topic: string | null };

export interface CsView {
  self: CharId | 'spectator';
  players: CharId[];
  lang: Lang;
  round: number;
  rounds: number;
  phase: CsState['phase'];
  setter: CharId;
  amSetter: boolean;
  /** 出題者だけ（結果の時は全員） */
  topic: string | null;
  /** 出題者だけ：ヒント候補 9 つ */
  candidates: string[];
  /** 選ばれたヒント（選んだ後は全員） */
  shown: string[];
  /** 選択肢（同じ分類の 6 つ） */
  options: { id: string; name: string }[];
  myAnswer: string | null | undefined;
  myTip: CsTip | null;
  told: boolean;
  tipsIn: CsTip[];
  pts: Record<string, number>;
  last: CsRoundLog | null;
  log: CsRoundLog[];
}

const answerers = (s: CsState) => s.players.filter((p) => p !== s.setters[s.round - 1]);

function startRound(s: CsState): void {
  s.round++;
  s.phase = 'pick';
  s.picked = [];
  s.talked = {};
  s.answers = {};
  s.ready = {};
}

function resolve(s: CsState): void {
  const setter = s.setters[s.round - 1];
  const topic = s.topics[s.round - 1];
  const correct = answerers(s).filter((p) => s.answers[p] === topic);
  const sp = setterGain(correct.length);
  s.pts[setter] += sp;
  for (const p of correct) s.pts[p] += CONF.answerPoints;
  s.log.push({ round: s.round, setter, topic, picked: [...s.picked], answers: { ...s.answers }, correct, setterPts: sp });
  s.phase = 'result';
  s.ready = {};
}

function viewOf(s: CsState, p: CharId | 'spectator'): CsView {
  const r = Math.max(1, s.round);
  const setter = s.setters[r - 1];
  const topicId = s.topics[r - 1];
  const tp = topicOf(s.lang, topicId);
  const me = p === 'spectator' ? null : p;
  const amSetter = me === setter;
  const after = s.phase === 'result' || s.phase === 'done';
  const shownOK = s.phase === 'talk' || s.phase === 'answer' || after;
  return {
    self: p,
    players: [...s.players],
    lang: s.lang,
    round: s.round,
    rounds: s.setters.length,
    phase: s.phase,
    setter,
    amSetter,
    topic: amSetter || after ? topicId : null,
    candidates: amSetter ? [...tp.hints] : [],
    shown: shownOK ? s.picked.map((i) => tp.hints[i]) : [],
    options: catOf(s.lang, topicId).topics.map((x) => ({ id: x.id, name: x.name })),
    myAnswer: me ? s.answers[me] : undefined,
    myTip: me ? s.tips.find((x) => x.round === s.round && x.from === me) ?? null : null,
    told: !!(me && s.talked[me]),
    tipsIn: me && (s.phase === 'answer' || after) ? s.tips.filter((x) => x.round === s.round && x.to === me) : [],
    pts: { ...s.pts },
    last: s.log[s.log.length - 1] ?? null,
    log: [...s.log],
  };
}

// ---------------- CPU ----------------

/** 回答者の読み：見えたヒントが各選択肢に当てはまるかを、各自のぶれ込みで足し合わせる（知識は「一般の連想」。正解は持たない） */
function readScores(lang: Lang, options: string[], shown: string[], rng: Rng, noise: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of options) {
    const tp = topicOf(lang, id);
    let v = 0;
    for (const h of shown) {
      // 連想は人によって違う：候補表に無い結び付きを感じたり、ある結び付きに気づかなかったりする
      const fits = tp.hints.includes(h) !== rng.chance(CONF.npc.assoc * (0.5 + noise));
      if (fits) v += 1 + (rng.next() - 0.5) * 2 * noise;
    }
    out[id] = v + rng.next() * 0.05;
  }
  return out;
}
const best = (sc: Record<string, number>) => Object.entries(sc).sort((a, b) => b[1] - a[1])[0][0];

/** 出題者の読み：ヒント 3 つの組み合わせごとに、9 人のうち何人が当てるかを見積もり、2 人に近い物を選ぶ */
function setterChoose(v: CsView, ctx: AiCtx): number[] {
  const sk = matchSkill(CS_ID, ctx.stats);
  const opts = v.options.map((o) => o.id);
  const n = v.candidates.length;
  const combos: number[][] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) combos.push([a, b, c]);
  const rg = Rng.from(ctx.rng.int(1, 2 ** 30));
  const nAns = v.players.length - 1;
  let bestC = combos[0];
  let bestV = Infinity;
  for (const cb of combos) {
    const shown = cb.map((i) => v.candidates[i]);
    let hit = 0;
    for (let k = 0; k < CONF.npc.sims; k++) if (best(readScores(v.lang, opts, shown, rg, CONF.npc.noise)) === v.topic) hit++;
    const exp = (hit / CONF.npc.sims) * nAns;
    // 見積もりの粗さは、ヒントの読み（観察）と戦略の能力しだい
    const err = (1 - sk) * (1.4 - ctx.stats.strategy * 0.04) * (ctx.rng.next() - 0.5) * 2;
    const val = Math.abs(exp + err - 1.8) - setterGain(Math.round(exp)) * 0.05;
    if (val < bestV) { bestV = val; bestC = cb; }
  }
  return bestC.slice(0, PICK);
}

export function csAi(v: CsView, ctx: AiCtx): CsMove {
  if (v.phase === 'brief' || v.phase === 'result') return { t: 'ready' };
  if (v.phase === 'pick') return { t: 'pick', hints: setterChoose(v, ctx) };
  const me = ctx.self;
  const sk = matchSkill(CS_ID, ctx.stats);
  const noise = CONF.npc.noise * (1.4 - sk * 0.9 - (ctx.stats.observation - 5) * 0.02);
  const opts = v.options.map((o) => o.id);
  const sc = readScores(v.lang, opts, v.shown, ctx.rng, noise);
  const guess = best(sc);
  if (v.phase === 'talk') {
    const others = v.players.filter((x) => x !== me && x !== v.setter);
    const friends = others.filter((x) => ctx.allies.includes(x) || ctx.relation(x).trust >= 60);
    if (friends.length && ctx.rng.chance(CONF.npc.tipShare * (0.5 + ctx.personality.loyalty / 200))) return { t: 'tell', to: ctx.rng.pick(friends), topic: guess };
    // 出題者を嫌っていれば、予想を広めて出題者の点を下げようとする
    if (ctx.relation(v.setter).hostility > 50 && others.length && ctx.rng.chance(CONF.npc.spoil * 3)) return { t: 'tell', to: ctx.rng.pick(others), topic: guess };
    if (!ctx.trueAllies?.length && ctx.personality.morality < 45 && others.length && ctx.rng.chance(CONF.npc.lie)) {
      const foe = ctx.rng.pick(others.filter((x) => !ctx.allies.includes(x)).concat(others).slice(0, 3));
      const wrong = ctx.rng.pick(opts.filter((x) => x !== guess));
      return { t: 'tell', to: foe, topic: wrong };
    }
    return { t: 'tell', to: null };
  }
  // 回答：届いた予想を、送り主への信頼の分だけ足す
  for (const tip of v.tipsIn) sc[tip.topic] = (sc[tip.topic] ?? 0) + CONF.npc.tipAdopt * 1.5 * (ctx.relation(tip.from).trust / 70);
  return { t: 'answer', topic: best(sc) };
}

// ---------------- エンジン ----------------

export const SIGNAL: MatchEngine<CsState, CsMove, CsView> = {
  id: CS_ID,
  get name() { return t('eng.cs.name'); },
  kind: 'main',
  minPlayers: 3,
  maxPlayers: 12,
  get summary() { return t('eng.cs.summary'); },
  get rules() {
    return t('eng.cs.rules', { pick: PICK, a: CONF.answerPoints, table: CONF.setterPoints.slice(0, 10).map((x, i) => `${i}:${x}`).join(' ') }).split('\n');
  },
  init(players, rg: Rng) {
    const lang: Lang = getLang() === 'en' ? 'en' : 'ja';
    const all = cats(lang).flatMap((c) => c.topics.map((x) => x.id));
    const setters = rg.shuffle([...players]);
    const pool = rg.shuffle(all);
    return {
      players: [...players], seed: rg.int(1, 2 ** 31 - 1), lang, setters, topics: setters.map((_, i) => pool[i % pool.length]),
      round: 0, phase: 'brief', picked: [], talked: {}, answers: {}, tips: [], log: [], pts: Object.fromEntries(players.map((p) => [p, 0])), ready: {},
    } satisfies CsState;
  },
  pending(s) {
    switch (s.phase) {
      case 'done': return [];
      case 'brief': case 'result': return s.players.filter((p) => !s.ready[p]);
      case 'pick': return [s.setters[s.round - 1]];
      case 'talk': return answerers(s).filter((p) => !s.talked[p]);
      case 'answer': return answerers(s).filter((p) => s.answers[p] === undefined);
    }
  },
  stage(s) {
    const n = t('cs.roundN', { n: s.round, max: s.setters.length });
    switch (s.phase) {
      case 'done': return { label: t('match.done') };
      case 'brief': return { label: t('cs.stBrief') };
      case 'result': return { label: t('cs.stResult', { n }) };
      case 'pick': return { label: t('cs.stPick', { n }), time: CONF.timers.pickSeconds * 1000 };
      case 'talk': return { label: t('cs.stTalk', { n }), time: CONF.timers.talkSeconds * 1000 };
      case 'answer': return { label: t('cs.stAnswer', { n }), time: CONF.timers.answerSeconds * 1000 };
    }
  },
  validate(s, p, m) {
    if (!m || !s.players.includes(p) || s.phase === 'done') return false;
    const setter = s.setters[s.round - 1];
    switch (s.phase) {
      case 'brief': case 'result': return m.t === 'ready' && !s.ready[p];
      case 'pick': return m.t === 'pick' && p === setter && Array.isArray(m.hints) && m.hints.length === PICK && new Set(m.hints).size === PICK && m.hints.every((i) => Number.isInteger(i) && i >= 0 && i < 9);
      case 'talk': return m.t === 'tell' && p !== setter && !s.talked[p] && (m.to === null || (m.to !== p && m.to !== setter && s.players.includes(m.to) && !!m.topic && catOf(s.lang, s.topics[s.round - 1]).topics.some((x) => x.id === m.topic)));
      case 'answer': return m.t === 'answer' && p !== setter && s.answers[p] === undefined && (m.topic === null || catOf(s.lang, s.topics[s.round - 1]).topics.some((x) => x.id === m.topic));
    }
  },
  defaultMove(s, p) {
    switch (s.phase) {
      case 'pick': return { t: 'pick', hints: [0, 1, 2] };
      case 'talk': return { t: 'tell', to: null };
      case 'answer': return { t: 'answer', topic: null };
      default: void p; return { t: 'ready' };
    }
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`${CS_ID}: illegal move ${p} ${JSON.stringify(m).slice(0, 160)}`);
    switch (m.t) {
      case 'ready':
        s.ready[p] = true;
        if (!s.players.every((x) => s.ready[x])) return;
        if (s.phase === 'result' && s.round >= s.setters.length) { s.phase = 'done'; return; }
        startRound(s);
        return;
      case 'pick':
        s.picked = [...m.hints].sort((a, b) => a - b);
        s.phase = 'talk';
        return;
      case 'tell':
        s.talked[p] = true;
        if (m.to && m.topic) s.tips.push({ round: s.round, from: p, to: m.to, topic: m.topic });
        if (answerers(s).every((x) => s.talked[x])) s.phase = 'answer';
        return;
      case 'answer':
        s.answers[p] = m.topic;
        if (answerers(s).every((x) => s.answers[x] !== undefined)) resolve(s);
        return;
    }
  },
  view(s, p) { return viewOf(s, p); },
  ai(v, ctx) { return csAi(v, ctx); },
  done(s) { return s.phase === 'done'; },
  scores(s) { return { ...s.pts }; },
  // 同点は、回答者として当てた回数で比べ、それでも並べば共通の決定戦
  ranking(s) {
    const hits = (p: CharId) => s.log.filter((l) => l.correct.includes(p)).length;
    return sortGroups(s.players, (p) => s.pts[p], hits);
  },
};
