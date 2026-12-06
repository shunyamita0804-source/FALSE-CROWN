/**
 * ピースを分けてもらう・NPC から渡してくる（2026-12-06 本人案「ピースを優勝の鍵に」、設計案の 4 章）。
 * - 主人公が「少し分けてくれない？」と頼む：くれるかは友好度・同盟・相手の手持ちの余裕・欲・情の深さで決まる。
 *   もらっても友好度は動かない（本人案）。1 人 1 日 1 回。大会で何度も頼むと、見えない好感（like）が少しずつ下がる。
 * - 相手から「これ、使って」：友好度が高い人・同盟の仲間・真同盟の相手が、主人公の手持ちが少ない時や監獄棟に落ちた日に、自分から渡してくる。
 * 競技中（作戦時間を含む）は呼ばない（個人間のピースのやり取りは無し。12-01 の決まり）。台詞は data/piece_share.json。
 */
import shareJson from '../data/piece_share.json';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { sameAlliance } from './bonds';
import { friendOf, isTrueAlly } from './friendship';
import { Rng } from './rng';
import { adjustRel, shortName, transfer } from './state';
import { t } from '../i18n/i18n';
import type { GameState } from './types';

type LineT = [string, string];
interface ShareLines { yes: LineT; no: LineT; poor: LineT; give: LineT }
const DATA = shareJson as unknown as { people: Partial<Record<NpcId, ShareLines>>; again: LineT; tooMany: string };

/** 調整値（仮の値） */
export const SHARE = {
  /** NPC が手元に残したい数（これ以下なら「自分も余裕がない」） */
  reserve: 3,
  /** 頼んだ時に一度にくれる数の上限 */
  askMax: 2,
  /** 大会で何回目の頼みから、見えない好感が下がるか・下がる量 */
  pesterFrom: 3,
  pesterLike: -3,
  /** 自分から渡してくる：主人公の手持ちがこの数以下の時（監獄棟に落ちた日は数に関係なく） */
  giveWhenHeroAt: 2,
  /** 自分から渡してくるのに要る友好度（同盟・真同盟は要らない） */
  giveFriend: 50,
  /** 同じ人が次に自分から渡してくるまでの日数 */
  giveGapDays: 2,
} as const;

export const shareLines = (npc: NpcId): ShareLines | undefined => DATA.people[npc];
export const shareAgainLine = (): LineT => DATA.again;
export const sharePesterText = (): string => DATA.tooMany;

const per = (npc: NpcId) => NPC_BY_ID[npc]?.personality;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export type ShareAnswer = { kind: 'yes'; n: number } | { kind: 'no' | 'poor' | 'again' };

/** 頼んだ時の答え（dry＝確かめるだけ。印も受け渡しもしない） */
export function shareVerdict(s: GameState, npc: NpcId): ShareAnswer {
  if (s.flags[`shareAsk:${s.day}:${npc}`]) return { kind: 'again' };
  const A = s.actors[npc];
  if (!A || A.pieces <= SHARE.reserve) return { kind: 'poor' };
  if (isTrueAlly(s, npc)) return { kind: 'yes', n: Math.min(SHARE.askMax, A.pieces - SHARE.reserve) };
  const P = per(npc);
  const f = friendOf(s, npc);
  const ally = sameAlliance(s, 'hero', npc);
  const like = A.rel.hero?.like ?? 0;
  const asks = Number(s.flags[`shareAsks:${npc}`] ?? 0);
  const surplus = A.pieces - SHARE.reserve;
  let p = 0.08 + f / 100 * 0.45 + (ally ? 0.25 : 0) + (P?.warmth ?? 50) / 100 * 0.25 - (P?.greed ?? 50) / 100 * 0.3
    + Math.max(-0.15, Math.min(0.15, like / 400)) + Math.min(0.15, surplus * 0.03) - Math.max(0, asks - 1) * 0.08;
  // 主人公が監獄棟に落ちている時は、同じ棟の人の情が動きやすい
  if (s.actors.hero.house === 'prison' && A.house === 'prison') p += 0.1;
  const ok = Rng.derive(s.seed, `shareAsk:${s.day}:${npc}`).chance(clamp01(Math.min(0.92, p)));
  if (!ok) return { kind: 'no' };
  const n = Math.max(1, Math.min(SHARE.askMax, surplus, f >= 50 || ally ? 2 : 1));
  return { kind: 'yes', n };
}

/** 頼む。答えを返し、くれたら受け取る。頼みすぎは見えない好感が下がる（pestered） */
export function askShare(s: GameState, npc: NpcId): ShareAnswer & { pestered: boolean } {
  const v = shareVerdict(s, npc);
  if (v.kind === 'again') return { ...v, pestered: false };
  s.flags[`shareAsk:${s.day}:${npc}`] = true;
  const asks = Number(s.flags[`shareAsks:${npc}`] ?? 0) + 1;
  s.flags[`shareAsks:${npc}`] = asks;
  const pestered = asks >= SHARE.pesterFrom;
  if (pestered) adjustRel(s, npc, 'hero', { like: SHARE.pesterLike });
  if (v.kind === 'yes' && !transfer(s, npc, 'hero', v.n, t('share.got', { name: shortName(s, npc) }))) return { kind: 'poor', pestered };
  return { ...v, pestered };
}

/** 相手から自分で渡してくる数（0＝渡さない）。dry で確かめるだけ */
export function spontaneousShare(s: GameState, npc: NpcId): number {
  const A = s.actors[npc];
  const hero = s.actors.hero;
  if (!A?.alive || !DATA.people[npc]) return 0;
  // 監獄棟に落ちている間は、手持ちの数に関係なく気にかけてくれる
  const fell = hero.house === 'prison' && A.house === 'prison';
  if (hero.pieces > SHARE.giveWhenHeroAt && !fell) return 0;
  const last = Number(s.flags[`shareGave:${npc}`] ?? -99);
  if (s.day - last < SHARE.giveGapDays) return 0;
  const ta = isTrueAlly(s, npc);
  if (!ta && !sameAlliance(s, 'hero', npc) && friendOf(s, npc) < SHARE.giveFriend) return 0;
  if (A.pieces < SHARE.reserve + 2) return 0;
  const P = per(npc);
  const p = ta ? 0.9 : 0.25 + (P?.warmth ?? 50) / 100 * 0.45 - (P?.greed ?? 50) / 100 * 0.3 + (friendOf(s, npc) >= 80 ? 0.15 : 0);
  if (!Rng.derive(s.seed, `shareGive:${s.day}:${npc}`).chance(clamp01(p))) return 0;
  return ta || friendOf(s, npc) >= 80 ? 2 : 1;
}

/** 相手から渡してきたのを受け取る（その日の印をつける）。実際に渡った数 */
export function takeSpontaneous(s: GameState, npc: NpcId, n: number): number {
  if (n <= 0 || !transfer(s, npc, 'hero', n, t('share.got', { name: shortName(s, npc) }))) return 0;
  s.flags[`shareGave:${npc}`] = s.day;
  return n;
}
