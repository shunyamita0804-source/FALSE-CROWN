/**
 * 裏ゲーム 2 系統の答えの組（大会ごとに変わる。2026-12-22 本人 OK。前は全部の大会で同じ答えだった）。
 * 組は新しい大会の始めに決めて flags.bgSet に「生活棟,奈落棟,金庫」の番号で残す。印の無いセーブ（前の版）は 0 番＝今までの答えのまま。
 * 手掛かりの文（調べた時・NPC から聞いた時・手帳）と答え合わせは、どれもここから作る。DOM にも state.ts にも依存しない。
 */
import { Rng } from '../core/rng';
import { t } from '../i18n/i18n';
import { SAFE_COUNT } from './safe_puzzles';

export type BgWing = 'living' | 'prison';
export type ClueKey = 'A' | 'B' | 'C';
type Flags = Record<string, unknown>;

/** xs の並べ方の n 番目（0 番はそのまま） */
function nth<T>(xs: readonly T[], n: number): T[] {
  const rest = [...xs];
  const out: T[] = [];
  let k = n;
  for (let i = rest.length; i > 0; i--) {
    const f = Array.from({ length: i - 1 }, (_, j) => j + 1).reduce((a, b) => a * b, 1);
    out.push(rest.splice(Math.floor(k / f) % i, 1)[0]);
    k %= f;
  }
  return out;
}

const PERMS = 24;
export const BG_SETS = { living: PERMS, prison: PERMS * PERMS };

export function newBgSet(seed: number): string {
  const rng = Rng.derive(seed, 'bgset');
  return [rng.int(1, BG_SETS.living - 1), rng.int(1, BG_SETS.prison - 1), rng.int(1, SAFE_COUNT)].join(',');
}

function setOf(flags: Flags): [number, number, number] {
  const [a, b, c] = String(flags.bgSet ?? '').split(',').map((x) => Number(x) || 0);
  return [a ?? 0, b ?? 0, c ?? 0];
}

/** 金庫の問題の番号。腕試し（plays 回目）は、答えを覚えていても解けるので別の問題にする */
export function safeIndex(flags: Flags, practice = false, plays = 0): number {
  const n = setOf(flags)[2];
  return practice ? ((n + plays) % SAFE_COUNT) + 1 : n;
}

export interface BgPuzzle {
  answer: string[];
  /** 札 → 数字（奈落棟） */
  digits?: Record<string, string>;
  /** 手掛かりごとの確かめ方（並びが、その手掛かりと食い違わないか） */
  fits: Record<ClueKey, (order: string[]) => boolean>;
  /** 手掛かりの文に入れる物 */
  vars: Record<ClueKey, Record<string, string>>;
}

const ROMAN: Record<string, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
const SIGN: Record<string, string> = { '♛': 'crown', '☾': 'moon', '★': 'star', '☀': 'sun' };
const at = (o: string[], x: string) => o.indexOf(x);

export function bgPuzzle(flags: Flags, wing: BgWing): BgPuzzle {
  const [live, prison] = setOf(flags);
  if (wing === 'living') {
    const [mid, first, next, last] = nth(['♛', '☾', '★', '☀'], live);
    const name = (x: string) => t(`bgv.sign.${SIGN[x]}`);
    return {
      answer: [first, next, mid, last],
      fits: {
        A: (o) => at(o, mid) !== 0 && at(o, mid) !== o.length - 1,
        B: (o) => at(o, next) === at(o, first) + 1,
        C: (o) => o[o.length - 1] === last,
      },
      vars: { A: { x: name(mid) }, B: { x: name(first), y: name(next) }, C: { x: name(last) } },
    };
  }
  const [start, end, before, after] = nth(['●', '▲', '◆', '■'], prison % PERMS);
  const shapes = ['■', '▲', '●', '◆'];
  const nums = nth(['3', '1', '4', '2'], Math.floor(prison / PERMS));
  const digits = Object.fromEntries(shapes.map((x, i) => [x, nums[i]]));
  return {
    answer: [start, before, after, end],
    digits,
    fits: {
      // A は図形と数字の組（並びの決まりは無い）
      A: () => true,
      B: (o) => o[0] === start && o[o.length - 1] === end,
      C: (o) => at(o, before) >= 0 && at(o, before) < at(o, after),
    },
    vars: { A: { list: shapes.map((x) => `${x} ${ROMAN[digits[x]]}`).join('　') }, B: { x: start, y: end }, C: { x: before, y: after } },
  };
}

const CLUE_OF: Record<string, [BgWing, ClueKey]> = {
  bg_live_a: ['living', 'A'], bg_live_b: ['living', 'B'], bg_live_c: ['living', 'C'],
  bg_prison_a: ['prison', 'A'], bg_prison_b: ['prison', 'B'], bg_prison_c: ['prison', 'C'],
};
/** 情報として覚える文（手帳・NPC の話）。2 系統の手掛かりでなければ null */
export function bgClueText(flags: Flags, id: string): string | null {
  const c = CLUE_OF[id];
  return c ? t(`bgv.clue.${c[0]}.${c[1]}`, bgPuzzle(flags, c[0]).vars[c[1]]) : null;
}
/** その場で調べた時の 2 枚目の文 */
export const bgNoteText = (flags: Flags, wing: BgWing, key: ClueKey): string => t(`bgv.note.${wing}.${key}`, bgPuzzle(flags, wing).vars[key]);
