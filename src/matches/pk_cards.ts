/** クラウン・ホールデム（pk）の札と役。DOM にも状態にも依らない純粋な計算だけを置く。 */

/** 札は 0〜51。数字＝card >> 2（0 が 2、12 が A）、マーク＝card & 3（0 スペード・1 ハート・2 ダイヤ・3 クラブ） */
export type PkCard = number;
export const rankOf = (c: PkCard) => c >> 2;
export const suitOf = (c: PkCard) => c & 3;
export const RANK_TEXT = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const SUIT_TEXT = ['♠', '♥', '♦', '♣'];

/** 役の段階（0 ハイカード〜8 ストレートフラッシュ） */
export type PkCat = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const CAT = 0x100000;

/** 連続した 5 枚の一番上の数字。A は 5 の下にも使える。無ければ -1 */
function straightTop(mask: number): number {
  for (let top = 12; top >= 4; top--) if (((mask >> (top - 4)) & 31) === 31) return top;
  return (mask & 0b1111) === 0b1111 && (mask >> 12) & 1 ? 3 : -1;
}

/** 数字の大きい方から n 個を、比べられる 1 つの数にする（16 進で 1 桁ずつ） */
function topOf(mask: number, n: number): number {
  let v = 0;
  for (let r = 12; r >= 0 && n > 0; r--) if ((mask >> r) & 1) { v = v * 16 + r; n--; }
  while (n-- > 0) v *= 16;
  return v;
}
const high = (mask: number) => (mask ? 31 - Math.clz32(mask) : 0);

/** 2〜7 枚から一番強い 5 枚の強さ。大きいほど強く、同じ数なら引き分け */
export function handValue(cards: readonly PkCard[]): number {
  const suits = [0, 0, 0, 0];
  // ones＝1 枚以上ある数字、twos＝2 枚以上、threes＝3 枚以上、fours＝4 枚
  let ones = 0, twos = 0, threes = 0, fours = 0;
  for (const c of cards) {
    const b = 1 << (c >> 2);
    suits[c & 3] |= b;
    fours |= threes & b; threes |= twos & b; twos |= ones & b; ones |= b;
  }
  let flush = 0;
  for (const m of suits) {
    let n = 0;
    for (let x = m; x; x &= x - 1) n++;
    if (n >= 5) flush = m;
  }
  if (flush) { const top = straightTop(flush); if (top >= 0) return 8 * CAT + top; }
  if (fours) { const q = high(fours); return 7 * CAT + q * 16 + high(ones & ~(1 << q)); }
  if (threes) {
    const x = high(threes), rest = twos & ~(1 << x);
    if (rest) return 6 * CAT + x * 16 + high(rest);
  }
  if (flush) return 5 * CAT + topOf(flush, 5);
  const st = straightTop(ones);
  if (st >= 0) return 4 * CAT + st;
  if (threes) { const x = high(threes); return 3 * CAT + x * 256 + topOf(ones & ~(1 << x), 2); }
  if (twos) {
    const a = high(twos), rest = twos & ~(1 << a);
    if (rest) { const b = high(rest); return 2 * CAT + a * 256 + b * 16 + high(ones & ~(1 << a) & ~(1 << b)); }
    return CAT + a * 4096 + topOf(ones & ~(1 << a), 3);
  }
  return topOf(ones, 5);
}
export const catOf = (value: number): PkCat => Math.floor(value / CAT) as PkCat;

/** 役を作っている札だけ（光らせる用。ワンペアなら 2 枚、役なしなら一番大きい 1 枚） */
export function madeBy(cards: readonly PkCard[]): PkCard[] {
  const value = handValue(cards), cat = catOf(value);
  let five = [...cards];
  // 一番強い 5 枚まで、強さの変わらない札を外す
  for (let i = five.length - 1; five.length > 5 && i >= 0; i--) { const rest = five.filter((_, k) => k !== i); if (handValue(rest) === value) { five = rest; i = five.length; } }
  const count = (c: PkCard) => five.filter((x) => rankOf(x) === rankOf(c)).length;
  if (cat === 0) return [five.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a))];
  if (cat === 1 || cat === 2 || cat === 3 || cat === 7) return five.filter((c) => count(c) > 1);
  return five;
}

/** 相手 n 人がでたらめな札を持つとして、勝てる割合（引き分けは分ける）。seed が同じなら同じ答え */
export function winChance(hole: readonly PkCard[], board: readonly PkCard[], opponents: number, seed: number, samples: number): number {
  const deck: PkCard[] = [];
  for (let c = 0; c < 52; c++) if (!hole.includes(c) && !board.includes(c)) deck.push(c);
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let x = Math.imul(s ^ (s >>> 15), s | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const need = 5 - board.length, draw = need + opponents * 2;
  let won = 0;
  for (let k = 0; k < samples; k++) {
    for (let i = 0; i < draw; i++) { const j = i + Math.floor(next() * (deck.length - i)); const x = deck[i]; deck[i] = deck[j]; deck[j] = x; }
    const full = [...board, ...deck.slice(0, need)];
    const mine = handValue([...hole, ...full]);
    let same = 0, lost = false;
    for (let o = 0; o < opponents && !lost; o++) {
      const v = handValue([deck[need + o * 2], deck[need + o * 2 + 1], ...full]);
      if (v > mine) lost = true; else if (v === mine) same++;
    }
    if (!lost) won += 1 / (1 + same);
  }
  return won / samples;
}
