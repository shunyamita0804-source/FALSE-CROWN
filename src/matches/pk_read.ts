/**
 * クラウン・ホールデムの NPC の「相手の読み」（docs/pk.md「NPC の打ち方」）。
 * 見えている物だけを使う：公開の行動の記録・見せ合った札の数・場の札・自分の手札。他人の札は渡していない。
 * 相手の行動から「どんな札で、そう打つ人か」を重みにして、自分の勝ち目と、賭けた時に降りる見込みを出す。
 */
import DATA from '../data/pk.json';
import type { CharId } from '../data/characters';
import type { Rng } from '../core/rng';
import type { PkView } from './pk';
import { CAT, handValue, type PkCard } from './pk_cards';

const R = DATA.npc.read;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/**
 * 手札 2 枚の良さの順（0＝いちばん良い、100＝いちばん弱い。全 1326 組の中の位置）。
 * [大きい数字][小さい数字]＝同じ印、[小さい][大きい]＝違う印。1 人相手と 3 人相手の勝率から作った
 */
const PRE = [
  [50, 100, 99, 96, 97, 98, 93, 89, 80, 73, 61, 50, 35], [90, 40, 95, 91, 94, 92, 91, 84, 76, 68, 58, 47, 31], [90, 82, 29, 86, 88, 87, 85, 83, 75, 66, 56, 43, 28],
  [84, 79, 72, 17, 81, 78, 78, 75, 70, 63, 53, 41, 25], [86, 82, 74, 66, 11, 72, 69, 67, 64, 59, 48, 38, 26], [87, 80, 73, 65, 57, 7, 62, 60, 55, 51, 44, 33, 21],
  [81, 77, 71, 65, 56, 49, 3, 52, 45, 42, 37, 30, 18], [74, 70, 69, 60, 54, 46, 40, 3, 37, 34, 28, 22, 15], [65, 61, 58, 55, 49, 42, 34, 26, 2, 24, 20, 14, 9],
  [57, 54, 53, 48, 45, 39, 31, 23, 16, 2, 17, 12, 8], [46, 43, 41, 39, 36, 32, 26, 19, 13, 11, 1, 10, 6], [36, 33, 31, 27, 25, 21, 19, 13, 9, 7, 5, 1, 5], [23, 20, 18, 15, 16, 13, 12, 8, 5, 4, 4, 3, 0],
];
export function preRank(hole: readonly PkCard[]): number {
  const a = hole[0] >> 2, b = hole[1] >> 2, hi = Math.max(a, b), lo = Math.min(a, b);
  return ((hole[0] & 3) === (hole[1] & 3) ? PRE[hi][lo] : PRE[lo][hi]) / 100;
}

/** その人の打ち方の癖（公開の記録から。回数が少ない間は、ふつうの人の値に寄せる） */
export interface PkHabit {
  /** 手札だけの段で上乗せする率 */ raise: number;
  /** 全部賭ける率（まだ見ていない間の見込みは、持ちチップの深さで変わる） */ shove: number;
  /** 場の札が開いた後に、自分から賭ける率 */ bet: number;
  /** 賭けられて降りる率 */ fold: number;
  /** 賭けて見せた札が弱かった率 */ weak: number;
}
export function habitOf(v: PkView, p: CharId, depth: number, believe = 0): PkHabit {
  let hands = 0, raised = 0, shoved = 0, posts = 0, bets = 0, faced = 0, folds = 0;
  let hand = -1, live = false, h = { act: false, raise: false, shove: false };
  const flush = () => { if (h.act) { hands++; raised += +h.raise; shoved += +h.shove; } h = { act: false, raise: false, shove: false }; };
  for (const l of v.log) {
    if (l.hand !== hand) { flush(); hand = l.hand; live = false; }
    if (l.who === p && l.act !== 'small' && l.act !== 'big') {
      h.act = true;
      if (l.act === 'raise') { if (l.allin) h.shove = true; if (l.street === 0) h.raise = true; }
      if (l.street > 0 && l.act !== 'fold' && l.act !== 'call') { posts++; if (l.act === 'raise') bets++; }
      if (live && (l.act === 'fold' || l.act === 'call')) { faced++; if (l.act === 'fold') folds++; }
    }
    if (l.act === 'raise' && l.who !== p) live = true;
  }
  flush();
  const r = v.record[p], first = clamp(R.shoveDeep + (R.shoveShort - R.shoveDeep) * clamp((R.deepAt - depth) / (R.deepAt - R.shortAt), 0, 1), 0, 1);
  // 差し向かいで聞いた話：札を確かめた後は本当の方、それまでは信用の分だけ
  let weakTold = 0, foldTold = 0;
  for (const f of v.faces ?? []) {
    if (f.from !== v.me || f.to !== p || !f.say || (f.say === 'hide' && f.strong === undefined)) continue;
    const strong = f.strong ?? f.say === 'strong', w = f.strong === undefined ? believe : 1;
    if (f.kind === 'steal') weakTold += (strong ? -0.5 : 1) * w * DATA.npc.face.weak; else if (strong) foldTold += w * DATA.npc.face.fold;
  }
  return {
    raise: (raised + R.raise * R.seen) / (hands + R.seen), shove: (shoved + first * R.seenShove) / (hands + R.seenShove),
    bet: (bets + R.bet * R.seen) / (posts + R.seen), fold: clamp((folds + R.fold * R.seen) / (faced + R.seen) + foldTold, 0, 0.95), weak: clamp(((r?.weak ?? 0) + R.weak * 3) / ((r?.shown ?? 0) + 3) + weakTold, 0, 0.95),
  };
}

/** 場の札が開いた後の、手の良さ（役の値。あと 1 枚で大きな役になる札は、ワンペアより少し上に見る） */
function madeValue(hole: readonly PkCard[], board: readonly PkCard[]): number {
  const all = [...hole, ...board], v = handValue(all);
  if (board.length >= 5) return v;
  const suits = [0, 0, 0, 0]; let ranks = 0;
  for (const c of all) { suits[c & 3]++; ranks |= 1 << (c >> 2); }
  const four = suits.some((n, s) => n === 4 && hole.some((c) => (c & 3) === s));
  let run = false;
  for (let k = 0; k <= 8 && !run; k++) { const x = (ranks >> k) & 31; run = x === 15 || x === 30; }
  const draw = four ? R.drawFlush : run ? R.drawRun : 0;
  return Math.max(v, draw * CAT);
}

export interface PkRival {
  id: CharId; habit: PkHabit;
  /** ありえる手札と、その良さの順（0＝良い）、重み（足し上げ） */
  cards: PkCard[][]; q: number[]; cum: number[];
}
/** 1 回ぶんの、ありえる結末：自分の役の値と、相手ごとの役の値・いまの手の良さ */
export interface PkTrial { mine: number; vals: number[]; q: number[] }

/** 相手 1 人の、ありえる手札を重みつきで作る。lean は様子や約束からの読み（＋で弱い札が多いと見る、−で強いと見る） */
export function readRival(v: PkView, p: CharId, rng: Rng, lean: number, size: number, believe = 0): PkRival {
  const known = new Set([...v.hole, ...v.board]), depth = Math.max(v.chips[p] + v.put[p], 1) / v.blinds[1], habit = habitOf(v, p, depth, believe);
  const cards: PkCard[][] = [];
  for (let k = 0; k < R.cands; k++) {
    let a = rng.int(0, 51); while (known.has(a)) a = rng.int(0, 51);
    let b = rng.int(0, 51); while (b === a || known.has(b)) b = rng.int(0, 51);
    cards.push([a, b]);
  }
  const pre = cards.map(preRank);
  let q = pre;
  if (v.board.length) {
    const val = cards.map((c) => madeValue(c, v.board)), order = val.map((_, i) => i).sort((x, y) => val[y] - val[x] || pre[x] - pre[y]);
    q = Array(cards.length).fill(0); order.forEach((i, at) => { q[i] = (at + 0.5) / cards.length; });
  }
  // いま続いている勝負での行動から、段ごとに重みを掛ける
  const acts = v.log.filter((l) => l.hand === v.hand && l.who === p && l.act !== 'small' && l.act !== 'big');
  const range = (rank: number, f: number, bluff: number) => { const top = f * (1 - bluff); return rank < top ? 1 : (f * bluff) / Math.max(0.05, 1 - top); };
  // 弱い札を見せた人ほど、賭けに中身の無い札が混ざると見る
  const sly = (st: number, all: boolean, over: boolean) => clamp(((st ? (all ? R.bluffPost : R.bluffBet) : R.bluff) + (habit.weak - R.weak) * R.bluffSeen) * (over ? R.overBluff : 1), 0.04, 0.7);
  // だれかが賭けた上に、さらに上乗せした段（中身のある札が多い）
  const over = [0, 1, 2, 3].map((st) => { const line = v.log.filter((l) => l.hand === v.hand && l.street === st && l.act === 'raise'); return line.some((l, k) => l.who === p && line.slice(0, k).some((x) => x.who !== p)); });
  const cum: number[] = []; let sum = 0;
  for (let i = 0; i < cards.length; i++) {
    let w = 1;
    for (let st = 0; st <= v.street; st++) {
      const mine = acts.filter((l) => l.street === st), rank = st ? q[i] : pre[i];
      if (!mine.length) continue;
      if (mine.some((l) => l.act === 'raise' && l.allin)) w *= range(rank, clamp(habit.shove * (st ? R.shovePost : 1), 0.04, 0.95) * (over[st] ? R.over : 1), sly(st, true, over[st]));
      else if (mine.some((l) => l.act === 'raise')) w *= range(rank, clamp(st ? habit.bet : habit.raise * R.open, 0.08, 0.95) * (over[st] ? R.over : 1), sly(st, false, over[st]));
      else if (mine.some((l) => l.act === 'call')) w *= rank < (mine.some((l) => l.allin || l.amount >= 8 * v.blinds[1]) ? R.callBig : R.callSmall) ? 1 : R.callRest;
    }
    w *= Math.exp(lean * (q[i] - 0.45) * 2 * (1 + size));
    sum += Math.max(1e-6, w); cum.push(sum);
  }
  return { id: p, habit, cards, q, cum };
}

export function trials(v: PkView, rivals: PkRival[], rng: Rng, n: number): PkTrial[] {
  const out: PkTrial[] = [], base = new Set([...v.hole, ...v.board]);
  for (let k = 0; k < n; k++) {
    const used = new Set(base), hands: PkCard[][] = [], q: number[] = [];
    for (const r of rivals) {
      let at = 0;
      for (let tryN = 0; tryN < 12; tryN++) {
        const x = rng.next() * r.cum[r.cum.length - 1];
        let lo = 0, hi = r.cum.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (r.cum[m] > x) hi = m; else lo = m + 1; }
        at = lo;
        if (!used.has(r.cards[at][0]) && !used.has(r.cards[at][1])) break;
      }
      hands.push(r.cards[at]); q.push(r.q[at]); used.add(r.cards[at][0]); used.add(r.cards[at][1]);
    }
    const board = [...v.board];
    while (board.length < 5) { const c = rng.int(0, 51); if (!used.has(c)) { used.add(c); board.push(c); } }
    out.push({ mine: handValue([...v.hole, ...board]), vals: hands.map((h) => handValue([...h, ...board])), q });
  }
  return out;
}

/** 賭けられた相手が、受ける札の割合（良い方から）。size は、受けるのに要る枚数 ÷ 場のチップ */
export function staysWith(r: PkRival, street: number, size: number): number {
  const loose = clamp((1 - r.habit.fold) / (1 - R.fold), 0.4, 1.8);
  return clamp((street ? R.stayPost / (1 + size * R.stayPostSize) : R.stayPre0 + R.stayPre / (1 + size)) * loose, 0.03, 0.97);
}

/**
 * チップの並びの値打ち（0〜1 くらい）。上の 2 人に残る見込みと、チップの割合を混ぜる。
 * 勝負が残り少ないほど、いまの順位がそのまま結果になる
 */
export function worth(stacks: number[], me: number, left: number, safe: number, sure = 0): number {
  const total = stacks.reduce((a, b) => a + b, 0);
  if (stacks[me] <= 0) return 0;
  const power = 1 + R.late * Math.max(0, 1 - left / R.lateFrom), w = stacks.map((x) => (x > 0 ? Math.pow(x / total, power) : 0)), sum = w.reduce((a, b) => a + b, 0);
  let top = w[me] / sum;
  for (let j = 0; j < w.length; j++) if (j !== me && w[j] > 0) top += (w[j] / sum) * (w[me] / Math.max(1e-9, sum - w[j]));
  // 最後の勝負（left は今の勝負も数える）では、終わった時に上の 2 人にいるかどうかが全部。sure＝それをどれだけはっきり考えるか（0〜1）
  if (left <= 1 && sure) {
    const over = stacks.filter((x, i) => i !== me && x > stacks[me]).length, even = stacks.filter((x, i) => i !== me && x === stacks[me]).length;
    top = top * (1 - sure) + sure * clamp((2 - over) / (even + 1), 0, 1);
  }
  return top * safe + (stacks[me] / total) * 2 * (1 - safe);
}
