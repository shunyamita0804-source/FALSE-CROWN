/**
 * P05 21の攻防（v11、3 人）
 * 各自 1〜9 のカードを 1 枚ずつ持つ。場の合計は 0 から。手番に 1 枚を公開で出し、合計に足す。
 * 合計がちょうど 21 なら +4 点、21 を超えたら −3 点。どちらの場合も合計は 0 に戻る。
 * 3 セット、各セット 9 巡（全員が 9 枚を出し切る）。先手はセットごと、巡ごとに交代する。セットの最後に残った合計は捨てる。
 * 出したカードは全員に見えるので、残りの手札は全員分が分かる。パスはできない。
 * 順位は得点、21 を作った回数、超過の少なさの順。
 *
 * セットの間の休憩は、全競技共通の会話の札（docs/talk_cards.md、設計メモ 3.5）で話す：
 *  - 聞く「次のセット、最初に何を出す？」（ask）：相手は数を答える（嘘・言わないもある）。
 *  - 伝える「私は次のセット、最初に［数］を出す」（tell）：本当か嘘か。聞いた人は信じるか疑う（嘘は見抜かれることがある）。
 *    信じた話は、その人の最初の 1 枚として先読みに入れる。実際に出したカードは皆に見えるので、違えば分かる。
 *  - 頼む・組む「2 人で［誰］に 21 を作らせないようにしよう」（pact、3 人の時）：乗った 2 人は次のセットのあいだ、
 *    狙う人の得点を重く見て、相手の得点は軽く見る。終わりに答え合わせ（自分の直後に狙う人が 21 を作ったら破った）。
 *  - 口調（丁寧・対等・強く押す）と嘘の見抜きは全競技共通（core/talkjudge.ts）。
 */
import { diffOf } from './fin_util';
import type { CharId } from '../data/characters';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';
import { catchLie, mannerDelta, noteManner, noteTj, settleTalkJudge, type Manner, type TjHolder } from '../core/talkjudge';
import { wordWeight } from './talkcore';
import type { GameState } from '../core/types';

export const SETS = 3;
/** 2 人の時は、先手の回数が同じになるように偶数にする（2026-12-24 本人。3 セットだと先の席が約 7 割勝っていた） */
export const SETS_DUEL = 4;
export const setsFor = (players: number): number => (players === 2 ? SETS_DUEL : SETS);
export const TURNS = 9;
export const GOAL = 21;
export const HIT = 4;
export const BUST = -3;
export const MOVE_MS = 25_000;
export const BREAK_MS = 20_000;

/** 約束を守る人の重み：狙う人の得点の上乗せ、相手の得点の差し引き */
export const PACT_AIM = 1.2;
export const PACT_SPARE = 0.8;
/** 言った最初の 1 枚を出したい気持ち（道徳と忠誠で変わる。talkcore の wordWeight） */
export const WORD = 1.5;

export type P05Move =
  | { t: 'play'; card: number } | { t: 'ready' }
  /** 休憩：次のセット、最初に何を出す？ */ | { t: 'ask'; to: CharId }
  /** 休憩：聞かれた答え（card が null なら言わない）。sincere は本心か（本人にしか見えない） */ | { t: 'answer'; id: number; card: number | null; sincere?: boolean }
  /** 休憩：私は次のセット、最初に card を出す（sincere は本心か。NPC だけが付ける） */ | { t: 'tell'; to: CharId; card: number; sincere?: boolean }
  /** 休憩：2 人で target に 21 を作らせないようにしよう */ | { t: 'pact'; to: CharId; target: CharId; will?: boolean; manner?: Manner }
  /** 休憩：誘い・伝えた話への返事（tell は信じる／疑う。caught は嘘を見抜いた） */ | { t: 'reply'; id: number; yes: boolean; will?: boolean; caught?: boolean };

/** 休憩の話（聞く・伝える・組む） */
export interface P05Word {
  id: number;
  /** 話した休憩の後のセット */ set: number;
  kind: 'ask' | 'tell' | 'pact';
  from: CharId; to: CharId;
  /** ask の答え・tell の数（null は言わない） */ card?: number | null;
  /** pact：狙う人 */ target?: CharId;
  /** 返事（ask は答えた yes、tell は信じた yes・疑った no、pact は乗った yes） */ reply: 'yes' | 'no' | null;
  /** 本心か・守るつもりか（本人にしか見えない） */ will?: Record<string, boolean>;
  /** tell：言った数が本心と違う（聞いた人の AI は catchLie を通してだけ見る。主人公の画面には出さない） */ lie?: boolean;
  /** pact：口調 */ manner?: Manner;
  /** 答え合わせ：言った最初の 1 枚と、実際に出したカードが違った */ wrong?: boolean;
  /** 答え合わせ（pact）：守ったか */ kept?: Record<string, boolean>;
}

export interface P05Log { set: number; turn: number; who: CharId; card: number; total: number; kind: 'add' | 'hit' | 'bust' }

export interface P05State extends TjHolder {
  players: CharId[];
  /** 全部のセットの数（無い時は、前の版で始めた試合なので 3） */ sets?: number;
  /** 休憩の話 */ words?: P05Word[];
  /** この休憩で、自分から話を出し終えた NPC */ acted?: Record<string, boolean>;
  nextId?: number;
  set: number;
  /** このセットで出された枚数（0〜26） */
  n: number;
  phase: 'play' | 'break' | 'done';
  hands: Record<string, number[]>;
  total: number;
  scores: Record<string, number>;
  hits: Record<string, number>;
  busts: Record<string, number>;
  ready: Record<string, boolean>;
  log: P05Log[];
  stage: string;
}

export interface P05View {
  self: CharId | 'spectator';
  players: CharId[];
  set: number;
  sets: number;
  turn: number;
  turns: number;
  phase: P05State['phase'];
  toMove: CharId | null;
  /** この巡の手番順 */
  order: CharId[];
  /** 全員の残りの手札（出したカードが公開なので、全員に分かる） */
  hands: Record<string, number[]>;
  total: number;
  scores: Record<string, number>;
  hits: Record<string, number>;
  busts: Record<string, number>;
  ready: Record<string, boolean>;
  log: P05Log[];
  /** 自分が関わる休憩の話（他人の本心は消してある） */
  words: P05Word[];
  /** 返事を待っている、自分あての話 */
  inbox: P05Word[];
  /** この休憩で、自分から話を出し終えた */
  acted: boolean;
}

const full = () => [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** 手番：巡ごとに先手が 1 人ずつずれ、セットごとにもずれる */
export function moverAt(players: CharId[], set: number, n: number): CharId {
  const k = players.length;
  const turn = Math.floor(n / k);
  return players[(set + turn + (n % k)) % k];
}

/** カードを出した結果 */
export function outcome(total: number, card: number): { total: number; delta: number; kind: P05Log['kind'] } {
  const sum = total + card;
  if (sum === GOAL) return { total: 0, delta: HIT, kind: 'hit' };
  if (sum > GOAL) return { total: 0, delta: BUST, kind: 'bust' };
  return { total: sum, delta: 0, kind: 'add' };
}

interface Node { hands: number[][]; total: number; n: number; /** 席ごとの、信じた最初の 1 枚（その人の手札が 9 枚の時だけ使う） */ fixed?: (number | undefined)[] }

/** 先読み：全員が自分の得点から他の 2 人の平均を引いた値を最大にすると仮定する。返すのは各席の得点の増減 */
function search(node: Node, set: number, k: number, depth: number): number[] {
  if (depth === 0 || node.n >= TURNS * k) return new Array<number>(k).fill(0);
  const seat = (set + Math.floor(node.n / k) + (node.n % k)) % k;
  let best: number[] | null = null;
  let bestVal = -Infinity;
  const hand = node.hands[seat];
  const fx = node.fixed?.[seat];
  for (let i = 0; i < hand.length; i++) {
    const card = hand[i];
    if (fx !== undefined && hand.length === 9 && hand.includes(fx) && card !== fx) continue;
    const o = outcome(node.total, card);
    const hands = node.hands.map((h, s) => (s === seat ? h.filter((_, j) => j !== i) : h));
    const res = search({ hands, total: o.total, n: node.n + 1, fixed: node.fixed }, set, k, depth - 1);
    const gain = [...res];
    gain[seat] += o.delta;
    const others = gain.reduce((a, b) => a + b, 0) - gain[seat];
    const val = gain[seat] - others / (k - 1);
    if (val > bestVal) { bestVal = val; best = gain; }
  }
  return best ?? new Array<number>(k).fill(0);
}

// ---- 休憩の会話（全競技共通の札） ----

const partnerOf = (x: { from: CharId; to: CharId }, me: CharId) => (x.from === me ? x.to : x.from);
/** 次のセットに効く、自分の約束（乗った物） */
function myPact(v: Pick<P05View, 'words' | 'set' | 'self'>): P05Word | undefined {
  return [...v.words].reverse().find((x) => x.kind === 'pact' && x.reply === 'yes' && x.set === v.set && (x.from === v.self || x.to === v.self));
}
/** その人が、このセットの最初に出すと信じている 1 枚（伝えられて信じた・聞いて答えてもらった） */
function believedFirst(v: P05View, q: CharId): number | undefined {
  const me = v.self;
  const x = [...v.words].reverse().find((w) => w.set === v.set && ((w.kind === 'tell' && w.from === q && w.to === me && w.reply === 'yes') || (w.kind === 'ask' && w.from === me && w.to === q && w.reply === 'yes')) && typeof w.card === 'number');
  return x?.card ?? undefined;
}
/** 自分が本心で言った最初の 1 枚 */
function mySaid(v: P05View): number | undefined {
  const me = v.self as CharId;
  const x = [...v.words].reverse().find((w) => w.set === v.set && ((w.kind === 'tell' && w.from === me) || (w.kind === 'ask' && w.to === me)) && typeof w.card === 'number' && w.will?.[me] !== false);
  return x?.card ?? undefined;
}
/** 破ったことのある人（自分との約束で） */
const brokeWithMe = (v: P05View, q: CharId) => v.words.some((x) => x.kind === 'pact' && x.kept?.[q] === false && (x.from === q || x.to === q));

/** 守るつもりか：道徳と忠誠の高い人ほど守る。相手が首位の時は、破りたくなる */
function willKeep(v: P05View, ctx: AiCtx, partner: CharId): boolean {
  if (ctx.trueAllies?.includes(partner)) return true;
  const P = ctx.personality as AiCtx['personality'] & { scheming?: number };
  const lead = Math.max(...v.players.map((p) => v.scores[p])) === v.scores[partner];
  const keep = 0.35 + wordWeight(0.45, P) - (P.scheming ?? 40) / 400 - (lead ? 0.2 : 0);
  return ctx.rng.next() < Math.max(0.1, Math.min(0.97, keep));
}

/** 次のセットの最初の 1 枚の候補（大きい札から出す人が多いので、7〜9 の中から） */
const firstPick = (ctx: AiCtx) => 7 + ctx.rng.int(0, 2);

/** 休憩の NPC：あての話に答える → 自分から 1 回だけ話を出す → 準備完了 */
function breakAi(v: P05View, ctx: AiCtx): P05Move {
  const me = v.self as CharId;
  const P = ctx.personality as AiCtx['personality'] & { scheming?: number; honesty?: number; initiative?: number; warmth?: number };
  const others = v.players.filter((p) => p !== me);
  const inb = v.inbox[0];
  if (inb?.kind === 'pact') {
    if (brokeWithMe(v, inb.from) || myPact(v)) return { t: 'reply', id: inb.id, yes: false };
    const gap = v.scores[inb.target!] - v.scores[inb.from];
    const rel = ctx.relation(inb.from);
    const sc = 0.2 + gap * 0.12 + (rel.trust - 50) / 60 - rel.hostility / 80 + mannerDelta(ctx, inb.manner, inb.from, v.scores[me] < Math.max(...v.players.map((p) => v.scores[p])) ? 0.6 : 0) + ctx.rng.gauss(0, 0.45);
    if (sc <= 0) return { t: 'reply', id: inb.id, yes: false };
    return { t: 'reply', id: inb.id, yes: true, will: willKeep(v, ctx, inb.from) };
  }
  if (inb?.kind === 'ask') {
    const real = firstPick(ctx);
    const close = ctx.trueAllies?.includes(inb.from) || ctx.relation(inb.from).trust >= 55;
    if (ctx.rng.next() < 0.35 + (P.honesty ?? 50) / 250 + (close ? 0.2 : 0)) return { t: 'answer', id: inb.id, card: real, sincere: true };
    if ((P.scheming ?? 40) >= 55 && !ctx.trueAllies?.includes(inb.from)) return { t: 'answer', id: inb.id, card: real === 9 ? 7 : real + 1, sincere: false };
    return { t: 'answer', id: inb.id, card: null };
  }
  if (inb?.kind === 'tell') {
    // 伝えられた最初の 1 枚：嘘なら見抜くことがある（上限 50%）。そうでなければ、話し手への信頼で信じる
    if (catchLie(ctx, inb.from, inb.lie)) return { t: 'reply', id: inb.id, yes: false, caught: true };
    const r = ctx.relation(inb.from);
    return { t: 'reply', id: inb.id, yes: ctx.trueAllies?.includes(inb.from) || ctx.rng.next() < 0.35 + (r.trust - 40) / 100 + (1 - (P.suspicion ?? 50) / 100) * 0.3 };
  }
  if (!v.acted) {
    const top = [...v.players].sort((a, b) => v.scores[b] - v.scores[a])[0];
    // 組む（3 人の時）：首位でなければ、もう 1 人に「首位に 21 を作らせないようにしよう」
    if (v.players.length >= 3 && top !== me && !myPact(v)) {
      const to = others.find((p) => p !== top);
      if (to && !brokeWithMe(v, to) && ctx.rng.next() < 0.3 + (P.initiative ?? 50) / 200 + (v.scores[top] - v.scores[me]) * 0.05) return { t: 'pact', to, target: top, will: willKeep(v, ctx, to) };
    }
    // 伝える：情の深い人は親しい人に本当の最初の 1 枚を、腹黒い人は違う数を言う
    const friend = [...others].sort((a, b) => ctx.relation(b).trust - ctx.relation(a).trust)[0];
    if (friend && ctx.rng.next() < 0.15 + (P.warmth ?? 50) / 400) { const c = firstPick(ctx); return { t: 'tell', to: friend, card: c, sincere: true }; }
    if (friend && (P.scheming ?? 40) >= 60 && ctx.rng.next() < 0.25) { const c = firstPick(ctx); return { t: 'tell', to: others[ctx.rng.int(0, others.length - 1)], card: c === 9 ? 8 : c + 1, sincere: false }; }
    // 聞く：先手が近い人に
    if (ctx.rng.next() < 0.2 + (P.initiative ?? 50) / 400) return { t: 'ask', to: others[ctx.rng.int(0, others.length - 1)] };
  }
  return { t: 'ready' };
}

/** 返事を待っている、p あての話 */
function inboxOf(s: P05State, p: CharId): P05Word[] {
  if (s.phase !== 'break') return [];
  return (s.words ?? []).filter((x) => x.to === p && x.set === s.set && x.reply === null);
}

/** 答え合わせ：終わったセットの、言った最初の 1 枚と約束を比べる */
function settleTalk(s: P05State, set: number): void {
  const log = s.log.filter((l) => l.set === set);
  for (const x of s.words ?? []) {
    if (x.set !== set) continue;
    if ((x.kind === 'tell' || x.kind === 'ask') && typeof x.card === 'number' && x.wrong === undefined) {
      const speaker = x.kind === 'tell' ? x.from : x.to;
      const listener = x.kind === 'tell' ? x.to : x.from;
      const first = log.find((l) => l.who === speaker);
      x.wrong = !!first && first.card !== x.card;
      // 公開で違いが分かった：聞いた人からの信頼が下がる（見抜かれなかった嘘も、皆に見えるカードで分かる）
      if (x.wrong && (x.kind === 'ask' || x.reply === 'yes')) noteTj(s, { kind: 'caught', a: speaker, b: listener });
    }
    if (x.kind === 'pact' && x.reply === 'yes' && !x.kept) {
      x.kept = {};
      for (const m of [x.from, x.to]) {
        // 自分が出した直後に、狙う人がちょうど 21 を作ったら破った（選べる札が無かった時もあるので、1 回までは許す）
        let gave = 0;
        log.forEach((l, i) => { if (l.who === m && log[i + 1]?.who === x.target && log[i + 1].kind === 'hit') gave++; });
        x.kept[m] = gave <= 1;
        noteTj(s, { kind: x.kept[m] ? 'kept' : 'broke', a: m, b: partnerOf(x, m) });
      }
    }
  }
}

/** 全員が準備完了で、返事待ちの話も無ければ、次のセットを始める */
function maybeStart(s: P05State): void {
  if (s.phase === 'break' && s.players.every((x) => s.ready[x]) && s.players.every((x) => !inboxOf(s, x).length)) { s.phase = 'play'; s.stage = `${s.set}-0`; }
}

/**
 * CPU：出されたカード（全員に公開）から全員の残りの手札を数え、数手先まで読む。読む深さは能力で変わる。
 * 読みの外では、次の人にちょうど 21 を作らせない合計を好む。
 */
/** 難易度ごとの、読む手数の増減と、選び方のぶれの倍率（ふつうは変えない） */
const LEVEL = { depth: { easy: -1, normal: 0, hard: 1 }, blur: { easy: 1.1, normal: 1, hard: 0.5 } };

function p05Ai(v: P05View, ctx: AiCtx): P05Move {
  if (v.phase === 'break') return breakAi(v, ctx);
  if (v.phase !== 'play') return { t: 'ready' };
  const me = ctx.self;
  const k = v.players.length;
  const seatOf = (p: CharId) => v.players.indexOf(p);
  const hand = v.hands[me];
  if (hand.length === 1) return { t: 'play', card: hand[0] };
  const st = skill(ctx.stats.strategy);
  const lg = skill(ctx.stats.memory); // 副：使われた札の記憶
  const lv = diffOf(ctx, 'p05');
  const depth = Math.max(1, Math.min(5, Math.round(1 + st * 2.6 + lg * 1.2 + LEVEL.depth[lv] + ctx.rng.gauss(0, 0.5))));
  const n = v.turn * k + v.order.indexOf(me);
  const hands = v.players.map((p) => [...v.hands[p]]);
  const seat = seatOf(me);
  // 休憩で聞いた・伝えられた最初の 1 枚（信じた物だけ）を、その人の手として読む
  const fixed = v.players.map((p) => (p === me ? undefined : believedFirst(v, p)));
  // 2 人で狙う約束：狙う人の得点は重く、相手の得点は軽く見る（守るつもりの時だけ）
  const pact = myPact(v);
  let w = v.players.map((p) => (p === me ? 0 : 1 / (k - 1)));
  // 脱落するのは一番低い 1 人だけ：後のセットほど、最下位を争っている（点の低い方の）人との差を大事にする
  if (k > 2 && v.set > 0) {
    const low = Math.min(...v.players.filter((p) => p !== me).map((p) => v.scores[p])), much = (v.set >= SETS - 1 ? 1 : 0.5) * (0.3 + 0.7 * st);
    const near = v.players.map((p) => (p === me ? 0 : Math.exp(-(v.scores[p] - low) * 0.15 * much))), sum = near.reduce((a, b) => a + b, 0);
    w = near.map((x) => x / sum);
  }
  if (pact && pact.will?.[me] !== false) {
    w[seatOf(pact.target!)] *= 1 + PACT_AIM;
    w[seatOf(partnerOf(pact, me))] *= 1 - PACT_SPARE;
  }
  // 言った最初の 1 枚（本心で言った時）：言った通りに出したい
  const said = hand.length === 9 ? mySaid(v) : undefined;
  let best = hand[0];
  let bestVal = -Infinity;
  for (const card of hand) {
    const o = outcome(v.total, card);
    const next = hands.map((h, s) => (s === seat ? h.filter((c) => c !== card) : h));
    const res = search({ hands: next, total: o.total, n: n + 1, fixed }, v.set, k, depth - 1);
    res[seat] += o.delta;
    const others = res.reduce((a, b, i) => a + b * w[i], 0);
    // 小さいカードは終盤の超過を避けるのに使えるので、同じ評価なら大きいカードから出す
    const val = res[seat] - others + card * 0.02 + (said === card ? wordWeight(WORD, ctx.personality) : 0) + ctx.rng.gauss(0, (0.35 + ctx.noise * 0.9 + (1 - st) * 0.8) * LEVEL.blur[lv]);
    if (val > bestVal) { bestVal = val; best = card; }
  }
  return { t: 'play', card: best };
}

export const P05: MatchEngine<P05State, P05Move, P05View> = {
  id: 'p05',
  name: '21の攻防',
  kind: 'prison',
  minPlayers: 2,
  maxPlayers: 4,
  summary: '1〜9 のカードを 1 枚ずつ出して合計を足す。ちょうど 21 で得点、超えると失点。全員の残りの手札を読む。',
  rules: [
    '各自、1〜9 のカードを 1 枚ずつ持ちます。場の合計は 0 から始まります。',
    '手番に 1 枚を出し、合計に足します。出したカードは全員に見えます。パスはできません。',
    `合計がちょうど ${GOAL} になると +${HIT} 点。${GOAL} を超えると ${BUST} 点。どちらの場合も、合計は 0 に戻ります。`,
    `全 ${SETS} セット（2 人の時は ${SETS_DUEL} セット）。1 セットは 9 巡で、全員が 9 枚を出し切ります。セットの最後に残った合計は捨てます。次のセットは、また 1〜9 の 9 枚から始めます。`,
    '先手は、巡ごと、セットごとに交代します。2 人の時は、始めの先手をくじで決めます。',
    '全員の残りの手札は、いつでも見られます。次の人にちょうど 21 を作られない合計を残すのが要点です。',
    'セットの間に 20 秒の休憩があり、会話の札で話せます。「次のセット、最初に何を出す？」と聞く、「私は最初に［数］を出す」と伝える（本当でも嘘でも）、3 人の時は「2人で［誰］に21を作らせないようにしよう」と組むことができます。メダルで買える補助はありません。',
    '合計点の最下位が脱落します。同点は、21 を作った回数、超過の少なさの順で決めます。それでも同じなら共通決定戦です。',
    '時間切れの場合：手札の一番小さいカードが自動で出ます。',
  ],
  init(ids, rng) {
    // 2 人の時は、始めの先手をくじで決める
    const players = ids.length === 2 && rng.chance(0.5) ? [ids[1], ids[0]] : ids;
    const zero = () => Object.fromEntries(players.map((p) => [p, 0]));
    return {
      players: [...players], sets: setsFor(players.length), set: 0, n: 0, phase: 'play', words: [], acted: {}, nextId: 1,
      hands: Object.fromEntries(players.map((p) => [p, full()])),
      total: 0, scores: zero(), hits: zero(), busts: zero(),
      ready: Object.fromEntries(players.map((p) => [p, false])),
      log: [], stage: '0-0',
    };
  },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase === 'break') {
      // あての話に答えていない人が先（準備完了の後でも答える）
      const inb = s.players.filter((p) => inboxOf(s, p).length > 0);
      return [...inb, ...s.players.filter((p) => !s.ready[p] && !inb.includes(p))];
    }
    return [moverAt(s.players, s.set, s.n)];
  },
  stage(s) {
    if (s.phase === 'done') return { label: '終了' };
    if (s.phase === 'break') return { label: `休憩（次はセット ${s.set + 1}）`, time: BREAK_MS, negotiation: true };
    return { label: `セット ${s.set + 1} / ${s.sets ?? SETS}　${Math.floor(s.n / s.players.length) + 1} 巡目`, time: MOVE_MS };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (s.phase === 'break') {
      const words = s.words ?? [];
      const mine = (id: number) => words.find((x) => x.id === id && x.to === p && x.reply === null && x.set === s.set);
      if (m.t === 'ready') return !s.ready[p];
      if (m.t === 'reply') { const x = mine(m.id); return !!x && (x.kind === 'pact' || x.kind === 'tell'); }
      if (m.t === 'answer') { const x = mine(m.id); return !!x && x.kind === 'ask' && (m.card === null || (Number.isInteger(m.card) && m.card >= 1 && m.card <= 9)); }
      if (s.ready[p]) return false;
      if (m.t !== 'ask' && m.t !== 'tell' && m.t !== 'pact') return false;
      // 再開を押した主人公には、もう話しかけない（返事を待って止まらないように）
      if (!s.players.includes(m.to) || m.to === p || (m.to === 'hero' && s.ready.hero)) return false;
      if (words.some((x) => x.set === s.set && x.from === p && x.to === m.to && x.kind === m.t)) return false;
      if (m.t === 'tell') return Number.isInteger(m.card) && m.card >= 1 && m.card <= 9;
      if (m.t === 'pact') return s.players.length >= 3 && s.players.includes(m.target) && m.target !== p && m.target !== m.to;
      return true;
    }
    return m.t === 'play' && moverAt(s.players, s.set, s.n) === p && s.hands[p].includes(m.card);
  },
  defaultMove(s, p) {
    return s.phase === 'break' ? { t: 'ready' } : { t: 'play', card: Math.min(...s.hands[p]) };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`p05: illegal move ${JSON.stringify(m)}`);
    const words = (s.words ??= []);
    if (m.t === 'ask' || m.t === 'tell' || m.t === 'pact') {
      const x: P05Word = { id: (s.nextId = (s.nextId ?? 1) + 1) - 1, set: s.set, kind: m.t, from: p, to: m.to, reply: null };
      if (m.t === 'tell') { x.card = m.card; x.will = { [p]: m.sincere ?? true }; if (m.sincere === false) x.lie = true; if (m.to === 'hero') x.reply = 'yes'; }
      if (m.t === 'pact') { x.target = m.target; x.will = { [p]: m.will ?? true }; if (m.manner && m.manner !== 'equal') x.manner = m.manner; }
      words.push(x);
      (s.acted ??= {})[p] = true;
      return;
    }
    if (m.t === 'reply') {
      const x = words.find((y) => y.id === m.id)!;
      x.reply = m.yes ? 'yes' : 'no';
      if (x.kind === 'pact') { if (m.yes) (x.will ??= {})[p] = m.will ?? true; noteManner(s, x.manner, x.from, p, m.yes); }
      if (x.kind === 'tell' && m.caught && x.lie && !m.yes) noteTj(s, { kind: 'caught', a: x.from, b: p });
      maybeStart(s);
      return;
    }
    if (m.t === 'answer') {
      const x = words.find((y) => y.id === m.id)!;
      x.reply = 'yes'; x.card = m.card; (x.will ??= {})[p] = m.sincere ?? true;
      maybeStart(s);
      return;
    }
    if (m.t === 'ready') {
      s.ready[p] = true;
      (s.acted ??= {})[p] = true;
      // 準備完了の人あての、返事の無い話は流れる（主人公が答えずに再開した時）
      if (p === 'hero') for (const x of words) if (x.to === p && x.reply === null && x.set === s.set) x.reply = x.kind === 'ask' ? 'yes' : 'no';
      maybeStart(s);
      return;
    }
    const o = outcome(s.total, m.card);
    s.hands[p] = s.hands[p].filter((c) => c !== m.card);
    s.log.push({ set: s.set, turn: Math.floor(s.n / s.players.length), who: p, card: m.card, total: s.total + m.card, kind: o.kind });
    s.total = o.total;
    s.scores[p] += o.delta;
    if (o.kind === 'hit') s.hits[p] += 1;
    if (o.kind === 'bust') s.busts[p] += 1;
    s.n += 1;
    // 手番が替わるたびに段階を進める（持ち時間を数え直す）
    s.stage = `${s.set}-${s.n}`;
    if (s.n < TURNS * s.players.length) return;
    settleTalk(s, s.set);
    if (s.set >= (s.sets ?? SETS) - 1) {
      s.phase = 'done';
      return;
    }
    s.set += 1;
    s.n = 0;
    s.total = 0;
    s.hands = Object.fromEntries(s.players.map((x) => [x, full()]));
    s.ready = Object.fromEntries(s.players.map((x) => [x, false]));
    s.acted = {};
    s.phase = 'break';
    s.stage = `${s.set}-break`;
  },
  view(s, p) {
    const k = s.players.length;
    const turn = Math.floor(s.n / k);
    return {
      self: p, players: s.players, set: s.set, sets: s.sets ?? SETS, turn, turns: TURNS, phase: s.phase,
      toMove: s.phase === 'play' ? moverAt(s.players, s.set, s.n) : null,
      order: Array.from({ length: k }, (_, i) => s.players[(s.set + turn + i) % k]),
      hands: Object.fromEntries(s.players.map((x) => [x, [...s.hands[x]]])),
      total: s.total, scores: { ...s.scores }, hits: { ...s.hits }, busts: { ...s.busts }, ready: { ...s.ready }, log: s.log,
      // 休憩の話：自分が関わる物だけ。他人の本心（will）と嘘の印は、本人と NPC の判断の分だけ残す
      words: (s.words ?? []).filter((x) => x.from === p || x.to === p).map((x) => {
        const c: P05Word = { ...x, will: x.will && p !== 'spectator' && x.will[p] !== undefined ? { [p]: x.will[p] } : undefined };
        if (p === 'hero' && x.from !== 'hero') delete c.lie;
        return c;
      }),
      inbox: p === 'spectator' ? [] : inboxOf(s, p).map((x) => { const c = { ...x, will: undefined }; if (p === 'hero') delete c.lie; return c; }),
      acted: p !== 'spectator' && !!s.acted?.[p],
    };
  },
  ai: p05Ai,
  settle(game: GameState, s: P05State) { settleTalkJudge(game, s); },
  done(s) {
    return s.phase === 'done';
  },
  scores(s) {
    return { ...s.scores };
  },
  ranking(s) {
    return sortGroups(s.players, (p) => s.scores[p] * 100 + s.hits[p], (p) => -s.busts[p]);
  },
};
