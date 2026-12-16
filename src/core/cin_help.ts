/**
 * インサイト：別のチームの人を助けた（呼び出して答え・1 文字・ヒントを渡した）結果を、お題の答え合わせで関係に残す（2026-12-16 本人）。
 *
 * 本人の決め：
 * - 答えを教えた（自分のチームが当てた答え）／「これだと思う」と伝えた答えが合っていた ＝ 同じ値で一番上がる
 * - 1 文字ヒントを渡した ＝ その次
 * - ヒント（自分のチームのヒント）を本当に教えた ＝ その次（本人の 4 段の間に Claude が置いた段）
 * - 「これだと思う」と伝えたが外れた ＝ 誠意はあったので少し上がる
 * - 嘘（当てた答えと違う言葉・自分のチームで×だった言葉・答えに合わないヒント）＝ 信用が下がる
 * 上がるのは「受け取った人 → 渡した人」の気持ち（信頼と好意）。主人公にも NPC どうしにも同じ決まりで効く（主人公への補正は無い）。
 *
 * どの種類かは記録から決める（渡した時に自分のチームが当てていたか＝CinTip.sure、答え・ヒントの正誤）。
 * 会場（ui/games/cinhall.ts）はお題が終わるたびに呼び、休憩の「さっきはありがとう」に使う。試合の後（core/cin_social.ts）は残りを片づける。
 */
import type { CharId } from '../data/characters';
import { cinLaneQuestion, clueFits, isRight, norm, type CinState } from '../matches/cin';
import { adjustRel } from './state';
import type { GameState, Relation } from './types';

export type HelpKind = 'answer' | 'thinkHit' | 'letter' | 'hint' | 'thinkMiss' | 'lie';
/** 受け取った人から渡した人への気持ちの動き（仮の値。答え＝考えた答えの当たりは同じ値、本人の決め） */
export const CIN_HELP: Record<HelpKind, Partial<Pick<Relation, 'trust' | 'like' | 'wary'>>> = {
  answer: { trust: 8, like: 4 },
  thinkHit: { trust: 8, like: 4 },
  letter: { trust: 5, like: 3 },
  hint: { trust: 3, like: 2 },
  thinkMiss: { trust: 2, like: 1 },
  lie: { trust: -8, like: -3, wary: 5 },
};
/** 同じ 2 人・同じお題で動く上限（何度も渡して稼げないように） */
export const CIN_HELP_CAP = 12;
/** 休憩のお礼で強い方を言う順（一番大きい物を 1 つだけ言う） */
const RANK: HelpKind[] = ['lie', 'answer', 'thinkHit', 'letter', 'hint', 'thinkMiss'];

export interface CinHelp { q: number; lane: number; from: CharId; to: CharId; kind: HelpKind; text?: string }

/** 渡した言葉が、渡した人のチームで×だった言葉か（分かっていて違う物を渡した） */
function knownWrong(S: CinState, from: CharId, lane: number, text: string): boolean {
  const tm = S.teams.find((x) => x.members.includes(from));
  return (tm?.lanes[lane]?.miss ?? []).some((x) => norm(x) === norm(text));
}

/** そのお題で起きた助け（渡した順） */
export function cinHelpsOf(S: CinState, qi: number): CinHelp[] {
  const out: CinHelp[] = [];
  for (const tp of S.tips.filter((x) => x.q === qi && x.from !== x.to)) {
    const qq = cinLaneQuestion(S, tp.lane, qi);
    const ok = isRight(qq, tp.text);
    const kind: HelpKind = tp.sure ? (ok ? 'answer' : 'lie') : ok ? 'thinkHit' : knownWrong(S, tp.from, tp.lane, tp.text) ? 'lie' : 'thinkMiss';
    out.push({ q: qi, lane: tp.lane, from: tp.from, to: tp.to, kind, text: tp.text });
  }
  for (const g of (S.gifts ?? []).filter((x) => x.q === qi && x.from !== x.to)) out.push({ q: qi, lane: g.lane, from: g.from, to: g.to, kind: 'letter', text: g.ch });
  for (const x of (S.xhints ?? []).filter((y) => y.q === qi && y.from !== y.to)) {
    const qq = cinLaneQuestion(S, x.lane, qi);
    const tags = qq.cands.find((c) => norm(c.t) === norm(qq.answer))?.tags ?? [];
    out.push({ q: qi, lane: x.lane, from: x.from, to: x.to, kind: clueFits(qq.answer, tags, x.text) ? 'hint' : 'lie', text: x.text });
  }
  return out;
}

/** 2 人の間のそのお題の動き（合計して上限で切る） */
export function helpDelta(hs: CinHelp[]): Partial<Pick<Relation, 'trust' | 'like' | 'wary'>> {
  const sum = { trust: 0, like: 0, wary: 0 };
  for (const x of hs) {
    const d = CIN_HELP[x.kind];
    sum.trust += d.trust ?? 0;
    sum.like += d.like ?? 0;
    sum.wary += d.wary ?? 0;
  }
  const cap = (v: number) => Math.max(-CIN_HELP_CAP, Math.min(CIN_HELP_CAP, v));
  return { trust: cap(sum.trust), like: cap(sum.like), ...(sum.wary ? { wary: cap(sum.wary) } : {}) };
}

/** 一番大きい出来事（休憩のお礼・文句で 1 つだけ言う） */
export const topHelp = (hs: CinHelp[]): CinHelp | null => [...hs].sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind))[0] ?? null;

/** 答え合わせが済んだお題か（今のお題は、答え合わせ・休憩・終わりの時だけ） */
const topicOver = (S: CinState, qi: number) => qi < S.qi || (qi === S.qi && (S.phase === 'reveal' || S.phase === 'break' || S.phase === 'done'));

/**
 * 答え合わせの済んだお題の助けを関係へ（お題ごとに一度だけ。何度呼んでもよい）。今回反映した物を返す。
 * 渡した人・受け取った人のどちらかがもういない時は飛ばす
 */
export function applyCinHelp(game: GameState, S: CinState): CinHelp[] {
  const done = (S.helpDone ??= []);
  const fresh: CinHelp[] = [];
  for (let qi = 0; qi <= Math.min(S.qi, (S.topics?.length || 99) - 1); qi++) {
    if (done.includes(qi) || !topicOver(S, qi)) continue;
    done.push(qi);
    const hs = cinHelpsOf(S, qi);
    const pairs = new Map<string, CinHelp[]>();
    for (const x of hs) pairs.set(`${x.from}>${x.to}`, [...(pairs.get(`${x.from}>${x.to}`) ?? []), x]);
    for (const list of pairs.values()) {
      const { from, to } = list[0];
      if (!game.actors[from] || !game.actors[to]) continue;
      adjustRel(game, to, from, helpDelta(list));
    }
    fresh.push(...hs);
  }
  return fresh;
}
