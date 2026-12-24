/**
 * 奈落マッチの画面の文を、試合の状態から決める小さな関数（2026-12-25 つじつまの点検）。
 * 画面の中に書くとテストから呼べないので、ここに置く（tests/truth_abyss.test.ts が種を変えて突き合わせる）。
 */
import { activeTruce, truceBrokenBy, type P10View, type P10Word } from '../../matches/p10';
import type { P05Log } from '../../matches/p05';

/**
 * 途中の結果を、毎ラウンドではなく何ラウンドかまとめて出す競技
 * （P01 は休憩まで、P06 は 3 ステージ、P08・P09 は 3 ラウンドごと、P05 はセットごと、P10 はゲームごと）。
 */
const LUMPED = ['p01', 'p05', 'p06', 'p08', 'p09', 'p10'];

/** 点の増え方を見せる全画面の見出し：1 ラウンド分なら「ラウンド結果」、まとめた分なら「途中経過」、最後まで終わっていれば「合計点」 */
export const standTitle = (id: string, done: boolean): string => (!LUMPED.includes(id) ? 'abyss.round' : done ? 'abyss.tally' : 'abyss.mid');

/** ラウンドの結果を出す時に、まだ「次のラウンド」へ番号が進んでいない競技（休憩の後の「次へ」で進む） */
const LATE = ['p01', 'p02', 'p03', 'q02'];
type Counted = { phase: string; round?: number; rounds?: number; stageNo?: number; stages?: number; set?: number; sets?: number };

/** この後に残っているラウンド（ステージ・セット）の数。「次が最後です」「残り N 回」に使う。出さない競技は undefined */
export function standLeft(id: string, v: Counted): number | undefined {
  if (id === 'p07' || id === 'p10') return undefined;
  const all = v.rounds ?? v.stages ?? v.sets, at = v.round ?? v.stageNo ?? v.set;
  if (all === undefined || at === undefined) return undefined;
  return Math.max(0, all - at - (LATE.includes(id) && v.phase === 'break' ? 1 : 0));
}

/** 同点の次に、正解・完成の数 → かかった時間で決める競技（ほかは次の基準が違うので、言い切らない） */
const BY_TIME = ['p01', 'p02', 'p04', 'p06', 'p08', 'p09', 'q02', 'q03', 'q05'];
export const splitKey = (id: string): string => (BY_TIME.includes(id) ? 'abyss.splitTime' : 'abyss.split');

/** 21の攻防：帯に出す「直前の 1 枚」。前のセットの最後の 1 枚は出さない（合計はもう 0 に戻っている） */
export const p05Last = (last: P05Log | undefined, set: number): P05Log | undefined => (last && last.set === set ? last : undefined);

/** 最後の一手：いま効いている「取り合わない」約束の残りの巡と、約束の間に先に駒を取った席 */
export function p10Truce(v: Pick<P10View, 'words' | 'game' | 'round' | 'log'>): { word: P10Word; left: number; broken: number | null } | null {
  const word = activeTruce(v);
  if (!word) return null;
  const first = v.log.find((l) => l.game === word.game && l.cap !== undefined && l.round >= word.start && truceBrokenBy(v, word, l.seat));
  return { word, left: word.start + (word.n ?? 0) - v.round, broken: first ? first.seat : null };
}

/** 最後の一手：いま画面に見せている所までのゲームごとの点（相手の手を順に見せている間に、先の点を出さない） */
export function p10GamePts(gamePts: number[][], points: number[], game: number): number[][] {
  const before = gamePts.slice(0, game);
  return [...before, [0, 1].map((i) => points[i] - before.reduce((n, g) => n + g[i], 0))];
}

/** ツイン・リンク：+15 の条件の文。相手のいない人（3 人の時）は、自分が 3 問以上で入る */
export const m03BonusKey = (partner: unknown): string => (partner ? 'm03.pairBonus' : 'm03.soloBonus');
