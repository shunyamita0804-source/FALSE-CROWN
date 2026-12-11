/**
 * 奈落版（M02・M03・M05 をメインから奈落・練習へ移すための派生版。docs/lineup.md）。
 * ルールの中身は元の競技と同じ。人数とラウンド数だけを奈落の少人数（2〜4 人）に合わせる。
 * 同じ大会で元の競技と奈落版の両方は出ない（lineup.json の family）。
 */
import { M02, BOOST_COST, BOOST_MAX } from './m02';
import { M03, AID_COST as M03_AID } from './m03';
import { M05, EXTRA_COST, EXTRA_MAX, ROUNDS as M05_ROUNDS } from './m05';
import { withDraft } from './pairdraft';
import type { MatchEngine } from './types';
import type { CharId } from '../data/characters';

/** 奈落版 → 元の競技（画面、説明、練習の部品を共有する） */
export const BASE_OF: Record<string, string> = { q02: 'm02', q03: 'm03', q05: 'm05' };
export const baseOf = (id: string) => BASE_OF[id] ?? id;

export const Q02: MatchEngine = {
  ...M02,
  id: 'q02',
  name: 'フラッグ・フラッシュ（奈落版）',
  kind: 'prison',
  minPlayers: 2,
  maxPlayers: 4,
  summary: '短い時間だけ見える国旗の並びを覚え、5 問に答える。全員が 2 回ずつ出題者になる。',
  rules: [
    '人数の 2 倍のラウンドを行い、全員が 2 回ずつ出題者になります。',
    ...M02.rules.slice(1, 8),
    `メダルを ${BOOST_COST} 枚支払うと、そのラウンドだけ表示時間が 2 秒延びます（この競技で ${BOOST_MAX} 回まで。同じラウンドに重ねては使えません）。`,
    '順位は合計点で決まります。同点は、正解した数、正解にかかった時間の合計が短い順で決めます。それでも同じなら共通決定戦です。最下位の 1 人が脱落します。',
  ],
  init(players, rng, opts) {
    return M02.init(players, rng, { ...opts, laps: 2 });
  },
};

const Q03_BASE: MatchEngine = {
  ...M03,
  id: 'q03',
  name: 'ツイン・リンク（奈落版）',
  kind: 'prison',
  minPlayers: 3,
  maxPlayers: 4,
  summary: '同じ記号の端点を、交差しない経路で結ぶ。始めの組み決めで選んだ相方と、3 ラウンドを戦う。',
  rules: [
    '全 3 ラウンド。4 人の時は、始めの組み決めで相方を決め、3 ラウンドとも同じ相方と組みます。3 人の時は、毎ラウンド組む相手が替わり、毎ラウンド 1 人が相手なしになり、全員が 1 回ずつ相手なしを経験します。',
    '組み決め（4 人の時、90 秒）：「組もう」と頼む・「誰と組みたい？」と聞くを 2 回までしてから、全員が同時に 1 人を指名します。両思いの組から決まり、残った 2 人が組になります。誰も両思いでなければ、指名された数が多い人が先に相方を取ります。「組む」と答えても、本当にその人を指名するかは本人しだいです。自由時間の「奈落マッチで組もう」の約束も、守るかどうかは本人しだいです。',
    ...M03.rules.slice(1, 4),
    '1 問完成で 20 点。組の 2 人がどちらも 3 問以上を完成させると、2 人に +15 点。相手なしの人は、自分が 3 問以上で +15 点。順位は個人の合計点で決まります。',
    ...M03.rules.slice(5, 7),
    `メダルを ${M03_AID} 枚支払うと、いま開いている問題の 1 本の経路の、出だし 2 辺が表示されます（この競技で 1 回だけ。条件は全員同じです）。`,
    '合計点が同じ時は、完成した問題の数、完成にかかった時間の順で決めます。それでも同じなら共通決定戦です。最下位の 1 人が脱落します。',
  ],
};
/**
 * 組み決め（matches/pairdraft.ts、2026-12-11 本人了承）：4 人の時は試合の始めに相方を決め、最後まで同じ相方（全員と 1 回ずつ組むのをやめる）。
 */
export const Q03: MatchEngine = withDraft(Q03_BASE, (s: { pairs: [CharId, CharId | null][][]; rounds: number }, pairs) => {
  s.pairs = Array.from({ length: s.rounds }, () => pairs.map(([a, b]) => [a, b] as [CharId, CharId | null]));
});

const Q05_BASE: MatchEngine = {
  ...M05,
  id: 'q05',
  name: 'ナンバー・リレー（奈落版）',
  kind: 'prison',
  minPlayers: 2,
  maxPlayers: 4,
  summary: '数字カードと四則で目標の数を作る。4 人は組み決めで選んだ 2 人ずつの組、2 人は各自が自分の出題担当。',
  rules: [
    '全 8 ラウンド。4 人の時は始めの組み決めで前半の 2 人ずつの組を決め、4 ラウンドの後にもう一度組み決めをして後半の組を決めます（前半の相方とは組めません）。2 人の時は、各自が 1 人の組です。得点と順位は個人ごとです。',
    '組み決め（4 人の時、90 秒）：「組もう」と頼む・「誰と組みたい？」と聞くを 2 回までしてから、全員が同時に 1 人を指名します。両思いの組から決まり、残った 2 人が組になります。誰も両思いでなければ、指名された数が多い人が先に相方を取ります。「組む」と答えても、本当にその人を指名するかは本人しだいです。自由時間の「奈落マッチで組もう」の約束も、守るかどうかは本人しだいです。',
    '全員に同じ数字カード 6 枚が配られます。目標の候補 3 つは公開され、組ごとの出題担当が 1 つを選びます。担当は順番に交代し、組の全員が同じ回数ずつ務めます。',
    ...M05.rules.slice(2, 8),
    `メダル ${EXTRA_COST} 枚で、そのラウンドだけ追加の数字カード 1 枚を使えます（1 ラウンド 1 回、全体で ${EXTRA_MAX} 回まで。追加の数は全員同じ）。`,
    '同点は、正解の数、解答時間の合計が短い順で決めます。それでも同じなら共通決定戦です。最下位の 1 人が脱落します。',
    M05.rules[10],
  ],
};

/**
 * 組み決め（matches/pairdraft.ts）：4 人の時は試合の始めに前半の組を、4 ラウンドの後の組替えの所でもう一度、後半の組を決める（前半の相方とは組めない）。
 */
export const Q05: MatchEngine = withDraft(
  Q05_BASE,
  (s: { halves: CharId[][][] }, pairs, n) => { s.halves[n ? 1 : 0] = pairs.map((x) => [...x]); },
  (s: { round: number; phase: string }) => s.round === M05_ROUNDS / 2 && s.phase === 'pick',
);
