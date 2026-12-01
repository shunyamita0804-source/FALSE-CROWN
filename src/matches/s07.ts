/**
 * S07 嘘つきダイス（監獄棟の食卓の遊び、2〜4 人。2026-12-01 本人の依頼「監獄棟でゲームができるように。暇すぎる」）
 * 各自がサイコロ 3 個を伏せて振る。順番に「卓の全員のサイコロのうち、○の目が N 個以上ある」と宣言していく。
 * 次の人は、宣言を上げる（個数を増やすか、同じ個数で大きい目にする）か、「ダウト」で前の宣言を疑う。
 * ダウトで全員のサイコロを開け、宣言どおりなら疑った人が、宣言より少なければ宣言した人が、サイコロを 1 個失う。
 * サイコロが無くなった人は抜ける。最後まで残った 1 人の勝ち。
 *
 * 主人公補正なし：NPC は自分のサイコロと、公開された宣言の流れだけから判断する（ほかの人の伏せた目は見ない）。
 * 出目は始めに全部決める（submit は乱数を使わない）。
 */
import type { CharId } from '../data/characters';
import type { Rng } from '../core/rng';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';

export const S07_DICE = 3;
export const S07_BID_MS = 30_000;
export const S07_SHOW_MS = 15_000;

export interface S07Bid { by: number; n: number; f: number }
export type S07Move = { t: 'bid'; n: number; f: number } | { t: 'call' } | { t: 'ok' };
export interface S07Reveal { dice: number[][]; bid: S07Bid; caller: number; total: number; loser: number }

export interface S07State {
  players: CharId[];
  /** rolls[ラウンド][人]：そのラウンドの出目（S07_DICE 個。使うのは残っている個数の分だけ） */
  rolls: number[][][];
  count: number[];
  round: number;
  turn: number;
  bids: S07Bid[];
  phase: 'bid' | 'show' | 'done';
  acks: boolean[];
  reveal: S07Reveal | null;
  /** 抜けた順（先に抜けた人から） */
  out: number[];
  stage: string;
}

export interface S07View {
  self: CharId | 'spectator';
  me: number;
  players: CharId[];
  /** 自分のサイコロ（見ている人には空） */
  mine: number[];
  count: number[];
  total: number;
  round: number;
  turn: number;
  bids: S07Bid[];
  phase: S07State['phase'];
  acked: boolean;
  reveal: S07Reveal | null;
}

const diceOf = (s: S07State, i: number) => s.rolls[Math.min(s.round, s.rolls.length - 1)][i].slice(0, s.count[i]);
const totalDice = (count: number[]) => count.reduce((a, b) => a + b, 0);
const alive = (s: Pick<S07State, 'count'>) => s.count.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
const nextAlive = (count: number[], from: number) => {
  for (let k = 1; k <= count.length; k++) { const j = (from + k) % count.length; if (count[j] > 0) return j; }
  return from;
};
/** 前の宣言より上か（個数を増やす、または同じ個数で大きい目） */
export function higher(prev: S07Bid | undefined, n: number, f: number): boolean {
  if (!prev) return n >= 1;
  return n > prev.n || (n === prev.n && f > prev.f);
}
/** 宣言 n・f を上回る最小の個数（目 f で） */
export const minN = (prev: S07Bid | undefined, f: number) => (!prev ? 1 : f > prev.f ? prev.n : prev.n + 1);

/** 二項分布：見えない u 個のうち、ある目が k 個以上の確率 */
function atLeast(u: number, k: number): number {
  if (k <= 0) return 1;
  if (k > u) return 0;
  let p = 0;
  let c = 1;
  for (let j = 0; j <= u; j++) {
    if (j > 0) c = (c * (u - j + 1)) / j;
    if (j >= k) p += c * (1 / 6) ** j * (5 / 6) ** (u - j);
  }
  return p;
}

/**
 * 自分から見た「目 f が卓に n 個以上」の見込み。ほかの人が同じ目を宣言していれば、その人が持っていそうだと少し見る
 * （公開された宣言の流れだけを使う。read は読みの強さ 0〜1）
 */
export function chanceOf(v: Pick<S07View, 'mine' | 'total' | 'bids' | 'me'>, n: number, f: number, read = 0.5): number {
  const own = v.mine.filter((d) => d === f).length;
  const unknown = v.total - v.mine.length;
  const hinted = new Set(v.bids.filter((b) => b.by !== v.me && b.f === f).map((b) => b.by)).size;
  const bonus = Math.min(hinted, unknown) * 0.45 * read;
  const need = n - own - bonus;
  const lo = Math.floor(need);
  const fr = need - lo;
  return atLeast(unknown, lo) * (1 - fr) + atLeast(unknown, lo + 1) * fr;
}

function ai(v: S07View, ctx: AiCtx): S07Move {
  if (v.phase === 'show') return { t: 'ok' };
  const lg = skill(ctx.stats.logic);
  const ob = skill(ctx.stats.observation);
  const st = skill(ctx.stats.strategy);
  const prev = v.bids[v.bids.length - 1];
  const noise = 0.04 + ctx.noise * 0.12 + (1 - lg) * 0.12;
  const read = 0.25 + ob * 0.6;
  // 嘘（持っていない目の宣言）をどれくらい混ぜるか：腹黒さと戦略
  const bluff = Math.min(0.35, (ctx.personality.scheming ?? 50) / 400 + st * 0.12);
  if (prev) {
    const pTrue = chanceOf(v, prev.n, prev.f, read);
    // 疑う境目：慎重な人ほど早く疑う（risk が高いほど上げに付き合う）
    const doubt = 0.42 - ((ctx.personality.risk ?? 50) - 50) / 400;
    if (pTrue + ctx.rng.gauss(0, noise) < doubt) return { t: 'call' };
  }
  let best: { n: number; f: number; v: number } | null = null;
  for (let f = 1; f <= 6; f++) {
    const n0 = minN(prev, f);
    for (let n = n0; n <= Math.min(v.total, n0 + 1); n++) {
      const own = v.mine.filter((d) => d === f).length;
      let val = chanceOf(v, n, f, read) - (n - n0) * 0.08;
      // 嘘の宣言：持っていない目を、ときどき選ぶ（相手に読ませないため）
      if (own === 0 && ctx.rng.next() < bluff) val += 0.25;
      val += ctx.rng.gauss(0, noise);
      if (!best || val > best.v) best = { n, f, v: val };
    }
  }
  if (!best) return { t: 'call' };
  // どの上げも苦しい時は、上げずに疑う
  if (prev && best.v < 0.22) return { t: 'call' };
  return { t: 'bid', n: best.n, f: best.f };
}

export const S07: MatchEngine<S07State, S07Move, S07View> = {
  id: 's07',
  name: '嘘つきダイス',
  kind: 'sub',
  minPlayers: 2,
  maxPlayers: 4,
  summary: '伏せたサイコロの数を言い合い、嘘を見抜く。サイコロが最後まで残った人の勝ち。',
  rules: [
    '各自がサイコロ 3 個を振り、自分だけが見ます。',
    '順番に「卓の全員のサイコロのうち、○の目が N 個以上ある」と宣言します。自分のサイコロに無い目を言っても構いません（嘘）。',
    '次の人は、宣言を上げる（個数を増やすか、同じ個数で大きい目にする）か、「ダウト」で前の宣言を疑います。',
    'ダウトで全員のサイコロを開けます。宣言どおり（N 個以上）なら疑った人が、足りなければ宣言した人が、サイコロを 1 個失います。',
    'サイコロを失った人から次の回を始めます。全員が振り直します。',
    'サイコロが無くなった人は抜けます。最後まで残った 1 人の勝ちです。',
    '時間切れの場合：最初の宣言なら、自分の一番多い目を 1 個と宣言します。それ以外はダウトになります。',
  ],
  init(players, rng: Rng) {
    const rounds = players.length * S07_DICE;
    const rolls = Array.from({ length: rounds }, () => players.map(() => Array.from({ length: S07_DICE }, () => rng.int(1, 6))));
    return { players: [...players], rolls, count: players.map(() => S07_DICE), round: 0, turn: 0, bids: [], phase: 'bid', acks: players.map(() => false), reveal: null, out: [], stage: '0:0' };
  },
  pending(s) {
    if (s.phase === 'bid') return [s.players[s.turn]];
    if (s.phase === 'show') return s.players.filter((_, i) => !s.acks[i]);
    return [];
  },
  stage(s) {
    if (s.phase === 'done') return { label: '終了' };
    if (s.phase === 'show') return { label: `第 ${s.round + 1} 回の答え合わせ`, time: S07_SHOW_MS };
    return { label: `第 ${s.round + 1} 回`, time: S07_BID_MS };
  },
  validate(s, p, m) {
    const i = s.players.indexOf(p);
    if (!m || i < 0) return false;
    if (s.phase === 'show') return m.t === 'ok' && !s.acks[i];
    if (s.phase !== 'bid' || i !== s.turn) return false;
    const prev = s.bids[s.bids.length - 1];
    if (m.t === 'call') return !!prev && prev.by !== i;
    if (m.t !== 'bid') return false;
    return Number.isInteger(m.n) && Number.isInteger(m.f) && m.f >= 1 && m.f <= 6 && m.n >= 1 && m.n <= totalDice(s.count) && higher(prev, m.n, m.f);
  },
  defaultMove(s, p) {
    if (s.phase === 'show') return { t: 'ok' };
    if (s.bids.length) return { t: 'call' };
    const mine = diceOf(s, s.players.indexOf(p));
    const f = [6, 5, 4, 3, 2, 1].sort((a, b) => mine.filter((d) => d === b).length - mine.filter((d) => d === a).length)[0];
    return { t: 'bid', n: 1, f };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`s07: illegal move ${JSON.stringify(m)}`);
    const i = s.players.indexOf(p);
    if (m.t === 'ok') {
      s.acks[i] = true;
      if (!s.acks.every(Boolean)) return;
      s.acks = s.players.map(() => false);
      const loser = s.reveal!.loser;
      if (alive(s).length <= 1) { s.phase = 'done'; s.stage = 'done'; return; }
      s.round += 1;
      s.turn = s.count[loser] > 0 ? loser : nextAlive(s.count, loser);
      s.bids = [];
      s.reveal = null;
      s.phase = 'bid';
      s.stage = `${s.round}:0`;
      return;
    }
    if (m.t === 'bid') {
      s.bids.push({ by: i, n: m.n, f: m.f });
      s.turn = nextAlive(s.count, i);
      s.stage = `${s.round}:${s.bids.length}`;
      return;
    }
    // ダウト：全員のサイコロを開ける
    const bid = s.bids[s.bids.length - 1];
    const dice = s.players.map((_, k) => diceOf(s, k));
    const total = dice.flat().filter((d) => d === bid.f).length;
    const loser = total >= bid.n ? i : bid.by;
    s.count[loser] -= 1;
    if (s.count[loser] === 0) s.out.push(loser);
    s.reveal = { dice, bid, caller: i, total, loser };
    s.phase = 'show';
    // 抜けた人の分の確認は要らない（見ているだけ）。ただし画面の主人公は結果を見られるよう、確認を待つ
    s.acks = s.players.map(() => false);
    s.stage = `${s.round}:show`;
  },
  view(s, p) {
    const me = p === 'spectator' ? -1 : s.players.indexOf(p);
    return {
      self: p, me, players: s.players, mine: me >= 0 && s.phase !== 'done' ? diceOf(s, me) : [], count: [...s.count], total: totalDice(s.count),
      round: s.round, turn: s.turn, bids: s.bids.map((b) => ({ ...b })), phase: s.phase, acked: me >= 0 && s.acks[me], reveal: s.reveal,
    };
  },
  ai,
  done(s) {
    return s.phase === 'done';
  },
  scores(s) {
    // 残ったサイコロの数（勝った人だけ 1 以上）。抜けた人は、後まで残った人ほど上
    return Object.fromEntries(s.players.map((p, i) => [p, s.count[i] > 0 ? 10 + s.count[i] : s.out.indexOf(i)]));
  },
  ranking(s) {
    const sc = this.scores(s);
    return sortGroups(s.players, (p) => sc[p] ?? 0);
  },
};
