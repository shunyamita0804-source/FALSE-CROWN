/**
 * 手帳「自分の成績」（本人の依頼 2026-11-29）。NPC の能力チャートと同じ 6 項目で、主人公の実績を評価として表示する。
 *
 * - 表示だけ。プレイヤーの操作、勝率、NPC の判断には一切使わない（主人公補正なし）。
 * - 単純な総合順位で全項目を上下させない。項目ごとに、その能力が主に効く競技（data/match_abilities.json の main）
 *   の順位だけを使う。副（sub）の競技は半分の重みで足す。主の競技が 1 つも無い項目は「未評価」。
 * - 交渉は回数では評価しない。自分から出した提案が受け入れられた割合（相手の対案を飲んだ時は条件が下がったので割り引く）と、
 *   成立した約束がその後どう終わったか（果たされた／破られた）の割合で決める。記録が少ない間は「未評価」。
 * - 運は「能力値」ではなく「実際の引きの記録」として別に扱う（区別の表示案は docs/self_record.md）。
 *   いまは引きの良し悪しを測る記録が無いので「未評価」。
 */
import { MATCH_ABILITIES, SHOWN_ABILITIES, type AbilityKey } from '../data/abilities';
import type { GameState } from './types';

/** 交渉の記録（主人公が自分から出した提案の結末）。古いセーブには無い */
export interface NegoRecord {
  /** そのまま受け入れられた */
  accepted: number;
  /** 相手の対案を飲んで成立した */
  countered: number;
  /** 断られた（対案を断った時も含む） */
  refused: number;
}

/** 評価の決まり（暫定。本人の確認後に調整） */
export const SELF_RULE = {
  /** 副の能力の競技の重み */
  subWeight: 0.5,
  /** 交渉：提案の結末がこの数に満たない間は、合意の割合を使わない */
  negoMinProposals: 3,
  /** 交渉：対案を飲んで成立した提案の点（そのまま通れば 1、断られれば 0） */
  counterCredit: 0.6,
  /** 段階の境目（0〜1 の評価点。未満なら下の段階） */
  cuts: [0.2, 0.4, 0.6, 0.8],
} as const;

export interface SelfRow {
  key: AbilityKey;
  /** 1〜5。0 は未評価 */
  step: 0 | 1 | 2 | 3 | 4 | 5;
  /** 評価に使った記録の数（競技の数、または提案と約束の数） */
  n: number;
  /** 評価に使った競技（大文字の ID）。交渉・運では空 */
  matches: string[];
}

const stepOf = (v: number): 1 | 2 | 3 | 4 | 5 => (1 + SELF_RULE.cuts.filter((c) => v >= c).length) as 1 | 2 | 3 | 4 | 5;

/** 順位から 0〜1 の評価点（1 位が 1、最下位が 0）。参加者が 1 人なら null */
function placeScore(ranking: string[]): number | null {
  const i = ranking.indexOf('hero');
  if (i < 0 || ranking.length < 2) return null;
  return (ranking.length - 1 - i) / (ranking.length - 1);
}

/** 主人公が出た競技の記録（メインと監獄。日の順） */
function heroMatches(s: GameState): { id: string; score: number }[] {
  const out: { id: string; score: number }[] = [];
  for (const r of s.history) {
    const m = placeScore(r.mainRanking);
    if (m !== null) out.push({ id: r.main, score: m });
    const p = r.prisonGame ? placeScore(r.prisonRanking) : null;
    if (p !== null && r.prisonGame) out.push({ id: r.prisonGame, score: p });
  }
  return out;
}

function matchRow(s: GameState, key: AbilityKey): SelfRow {
  let sum = 0;
  let w = 0;
  let primary = 0;
  const used: string[] = [];
  for (const m of heroMatches(s)) {
    const a = MATCH_ABILITIES[m.id];
    if (!a) continue;
    const wt = a.main === key ? 1 : a.sub === key ? SELF_RULE.subWeight : 0;
    if (!wt) continue;
    if (a.main === key) primary++;
    sum += m.score * wt;
    w += wt;
    used.push(m.id.toUpperCase());
  }
  if (!primary || !w) return { key, step: 0, n: used.length, matches: used };
  return { key, step: stepOf(sum / w), n: used.length, matches: used };
}

/** 交渉の評価点の材料 */
export function negoParts(s: GameState): { deal: number | null; kept: number | null; proposals: number; resolved: number } {
  const r = s.selfRecord?.nego;
  const proposals = r ? r.accepted + r.countered + r.refused : 0;
  const deal = r && proposals >= SELF_RULE.negoMinProposals ? (r.accepted + r.countered * SELF_RULE.counterCredit) / proposals : null;
  // 成立した約束の結末：主人公が当事者の約束のうち、果たされたものの割合（期限切れ・取り消しは数えない）
  const mine = s.deals.filter((d) => (d.from === 'hero' || d.to === 'hero') && (d.status === 'fulfilled' || d.status === 'broken'));
  const kept = mine.length ? mine.filter((d) => d.status === 'fulfilled').length / mine.length : null;
  return { deal, kept, proposals, resolved: mine.length };
}

function negoRow(s: GameState): SelfRow {
  const p = negoParts(s);
  const parts = [p.deal, p.kept].filter((x): x is number => x !== null);
  // 合意の割合が出せるだけの提案がない間は、約束の結末だけでは評価しない
  if (p.deal === null) return { key: 'negotiation', step: 0, n: p.proposals + p.resolved, matches: [] };
  return { key: 'negotiation', step: stepOf(parts.reduce((a, b) => a + b, 0) / parts.length), n: p.proposals + p.resolved, matches: [] };
}

/** 自分の成績の 6 項目（並びは NPC の能力チャートと同じ） */
export function selfRows(s: GameState): SelfRow[] {
  return SHOWN_ABILITIES.map((k) => {
    if (k === 'negotiation') return negoRow(s);
    // 運：実際の引きの記録はまだ取っていない（表示案は docs/self_record.md）
    if (k === 'luck') return { key: k, step: 0, n: 0, matches: [] };
    return matchRow(s, k);
  });
}

/** 主人公が自分から出した提案の結末を記録する（表示用。どの判断にも使わない） */
export function noteNegotiation(s: GameState, outcome: keyof NegoRecord): void {
  if (!s.selfRecord) s.selfRecord = { nego: { accepted: 0, countered: 0, refused: 0 } };
  s.selfRecord.nego[outcome]++;
}
