/**
 * 9 日間を通した同盟の流れ（本人の要望 2026-11-30。設計は docs/alliance_arc.md）。
 *
 * 本人の要望：
 * - 初日から何もできない、はなしにする。組める人とは初日から強めの同盟が組める。
 * - 組めない人もいるが、可能性は 0% ではない。何かがあったら組める「逃げ道」がある。
 * - 8・9 日目は友好度がかなり上がっているはずなので、マンネリにしない。
 *   ガチガチに固い同盟ができていても、メダルを 10 枚払えば何とか挽回できる、という幅を持たせる。
 *
 * ここで決めること（判断は主人公と NPC で同じ関数。主人公への補正は無い。乱数は日と人で決まる派生乱数だけ）：
 * 1. NPC どうしの同盟が実際にできる（pairBond）。関係・性格の相性・日数・窮地で決まり、日がたつほど組まれていく。
 *    以前は条件（信頼＋好意−警戒 95 以上）が高すぎて、NPC どうしの同盟が 1 つもできていなかった。
 * 2. 主人公の誘いの逃げ道（escapeBoost）：恩（困りごとを解決した・頼まれた品を届けた・夜の話を重ねた）、
 *    窮地（奈落棟にいる・前日の最下位近く）、孤立（周りが同盟だらけで自分だけ一人）。原則の人にも効く。
 * 3. メダルを添えて誘い直す（invitePieceValue）：断られた時だけ。欲の強い人・合理的な人ほど効き、原則の人にはほとんど効かない。
 * 4. 終盤の揺さぶり（endgame）：残りが少なくなると「勝てるのは一人」の重みで、合理的な人・欲の強い人は同盟を抜けることがある。
 *    同盟の固さも、残りが少ないほど崩れやすくなる（10 メダルでの挽回が現実的になる）。情の深い人・原則の人は最後まで残る。
 */
import { NPC_BY_ID, twinOf, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { friendOf } from './friendship';
import { aliveIds, rel } from './state';
import type { GameState } from './types';

/** 調整値（仮の値。docs/alliance_arc.md） */
export const ARC = {
  /** NPC どうしが同盟を組む目安（pairBond がこれ以上） */
  npcThreshold: 1.5,
  /** 1 晩にできる NPC どうしの同盟（加入を含む） */
  npcPerNight: 2,
  /** 日がたつほど組みやすくなる分（1 日あたり、上限） */
  dayPerDay: 0.22,
  dayMax: 1.2,
  /** 序盤（1〜3 日目）は、情の深い人・人について行く人ほど、誰かと組みたい（日ごとの倍率） */
  opening: [1.3, 0.8, 0.4],
  /** 恩 1 つ分の後押しと上限 */
  favor: 0.3,
  favorMax: 0.9,
  /** 窮地（奈落棟・前日の下位）の後押し */
  plight: 0.55,
  /** 孤立（自分以外がほぼ同盟にいる）の後押し */
  lonely: 0.3,
  /** 断られた後にメダルを添えて誘い直す：1 枚あたりの効き（欲・合理で増える）、上限 */
  invitePerPiece: 0.1,
  inviteMax: 10,
  /** 終盤とみなす残り人数（主人公を含む）。ここから同盟がゆらぐ */
  endgameAlive: 5,
  /** 終盤の 1 人減るごとの「勝てるのは一人」の重み */
  endgamePerStep: 0.3,
  /** 終盤に同盟を抜ける目安 */
  defectThreshold: 0.55,
};

const per = (id: CharId) => NPC_BY_ID[id as NpcId]?.personality;
const pct = (x: number | undefined) => (x ?? 50) / 100;

/** 原則の人：素直さ 9 以上かつ約束 8 以上、または約束を必ず守る・仲間を売らない決まりの人（core/bonds.ts と同じ見方） */
export function principled(id: CharId): boolean {
  const d = NPC_BY_ID[id as NpcId];
  if (!d) return false;
  return (d.personality.honesty >= 90 && d.personality.loyalty >= 80) || !!d.rules.keepsContracts || !!d.rules.refuseBetrayFriends;
}

/** 残り人数（主人公を含む） */
export const aliveCount = (s: GameState) => aliveIds(s).length;

/** 終盤の重み（0 = まだ終盤でない。残りが 1 人減るごとに増える） */
export function endgameWeight(s: GameState): number {
  return Math.max(0, ARC.endgameAlive - aliveCount(s) + 1) * ARC.endgamePerStep;
}

/** 前日のクラウン・マッチで下位（下から 3 人）だった、または奈落棟にいる */
export function inPlight(s: GameState, id: CharId): boolean {
  if (s.actors[id]?.house === 'prison') return true;
  const last = s.history[s.history.length - 1]?.mainRanking;
  if (!last) return false;
  const alive = last.filter((x) => s.actors[x]?.alive);
  return alive.slice(-3).includes(id);
}

/** 2 人の性格の相性（-1〜1 程度）。価値観（素直さ・倫理）が近いほど、情が深いほど合う。仕切りたがり同士は合わない */
export function compat(a: CharId, b: CharId): number {
  const x = per(a);
  const y = per(b);
  if (!x || !y) return 0;
  let v = 0.6 - Math.abs(x.honesty - y.honesty) / 70 - Math.abs(x.morality - y.morality) / 90;
  v += (pct(x.warmth) + pct(y.warmth) - 1) * 0.6;
  if (x.dominance >= 65 && y.dominance >= 65) v -= 0.5;
  if ((x.dominance >= 60 && y.followership >= 55) || (y.dominance >= 60 && x.followership >= 55)) v += 0.25;
  v -= (pct(x.suspicion) + pct(y.suspicion) - 1) * 0.4;
  return v;
}

/** NPC どうしの結びつき（両方向の関係の平均 + 相性 + 日数 + 窮地）。ARC.npcThreshold 以上なら組む */
export function pairBond(s: GameState, a: CharId, b: CharId): number {
  const r1 = rel(s, a, b);
  const r2 = rel(s, b, a);
  const relv = ((r1.trust + r2.trust) / 2 - 40) / 12 + ((r1.like + r2.like) / 2) / 15 - ((r1.wary + r2.wary) / 2 - 30) / 25;
  if (r1.hostility >= 40 || r2.hostility >= 40) return -9;
  const day = Math.min(ARC.dayMax, Math.max(0, s.day - 1) * ARC.dayPerDay);
  const need = inPlight(s, a) || inPlight(s, b) ? 0.35 : 0;
  // 終盤は、合理的な人ほど新しく組まない
  const late = endgameWeight(s) * (pct(per(a)?.rational) + pct(per(b)?.rational)) / 2;
  return relv + compat(a, b) + day + need - late;
}

/** 序盤の「誰かと組みたい」気持ち（1〜3 日目だけ）。情の深い人・人について行く人ほど大きい。誰の誘いにも同じに効く */
export function openingBoost(s: GameState, id: CharId): number {
  const p = per(id);
  const k = ARC.opening[s.day - 1] ?? 0;
  if (!p || !k) return 0;
  return k * Math.max(0, (p.warmth + p.followership) / 200 - 0.4);
}

/** 主人公がその人にしてきたこと（恩）の数：困りごとの解決、頼まれた品を届けた、夜の話を重ねた */
export function favorsFromHero(s: GameState, npc: CharId): number {
  const l = s.life;
  let n = 0;
  if (l?.scenes?.troubleSolved?.includes(npc as NpcId)) n++;
  if (l?.keptFor?.includes(npc as NpcId)) n++;
  const stem = npc.replace(/^npc_\d+_/, '');
  const nights = s.seen.filter((x) => x.startsWith(`night_${stem}_`)).length;
  if (nights >= 2) n++;
  return n;
}

/**
 * 主人公の誘い・引き抜きの逃げ道（0 以上）。原則の人にも効く（メダルでは動かない人の、何かがあったら組める道）。
 * - 恩：1 つ ARC.favor（上限 ARC.favorMax）
 * - 窮地：奈落棟にいる・前日の下位
 * - 孤立：残りが 6 人以下で、ほかの人がほとんど同盟にいて、自分だけ一人
 */
export function escapeBoost(s: GameState, npc: CharId, inAlliance: (id: CharId) => boolean): number {
  let v = Math.min(ARC.favorMax, favorsFromHero(s, npc) * ARC.favor);
  if (inPlight(s, npc)) v += ARC.plight;
  const others = aliveIds(s).filter((x) => x !== npc && x !== 'hero');
  if (aliveCount(s) <= 6 && !inAlliance(npc) && others.length && others.filter(inAlliance).length >= others.length - 1) v += ARC.lonely;
  return v;
}

/** 断られた後に添えるメダル 1 枚の効き。欲の強い人・合理的な人ほど大きく、原則の人にはほとんど効かない */
export function invitePieceValue(npc: CharId): number {
  const p = per(npc);
  const d = NPC_BY_ID[npc as NpcId];
  if (!p || !d) return 0;
  if (principled(npc)) return 0.02;
  return ARC.invitePerPiece + Math.max(0, (p.greed - 50) / 100) * 0.3 + pct(p.rational) * 0.06 + (d.rules.profitFirst ? 0.1 : 0);
}

/** 終盤に同盟を抜けるかの重み（ARC.defectThreshold 以上で抜ける）。原則の人・情の深い人は抜けない */
export function defectScore(s: GameState, id: CharId, mates: CharId[]): number {
  const p = per(id);
  if (!p || principled(id)) return -9;
  const w = endgameWeight(s);
  if (!w) return -9;
  const bond = mates.reduce((sum, m) => { const x = rel(s, id, m); return sum + (x.trust + x.like - x.wary) / 100; }, 0) / Math.max(1, mates.length);
  return w * (pct(p.rational) + pct(p.greed) + pct(p.ambition)) / 1.5 + pct(p.independence) * 0.3 - pct(p.warmth) * 0.6 - pct(p.loyalty) * 0.5 - bond * 0.6
    // 主人公と仲が良い人ほど、終盤でも主人公の同盟を抜けにくい（2026-12-24、数は仮）
    - (mates.includes('hero') ? friendOf(s, id) / 100 : 0) * 0.6;
}

/** 同盟の固さを、終盤ほどゆるめる倍率（1 = そのまま。残りが少ないほど小さい） */
export function endgameLoosen(s: GameState): number {
  return Math.max(0.4, 1 - endgameWeight(s) * 0.6);
}

/** その晩に抜ける人（終盤だけ、1 晩に 1 人まで。日と人で決まる） */
export function pickDefector(s: GameState, alliancesNow: { members: CharId[] }[]): CharId | null {
  const cands: { id: CharId; v: number }[] = [];
  for (const a of alliancesNow) {
    for (const m of a.members) {
      // 双子は、もう 1 人がいる同盟を抜けない（最初から真同盟）
      if (m === 'hero' || a.members.includes(twinOf(m) as CharId)) continue;
      const v = defectScore(s, m, a.members.filter((x) => x !== m));
      if (v >= ARC.defectThreshold) cands.push({ id: m, v });
    }
  }
  if (!cands.length) return null;
  cands.sort((x, y) => y.v - x.v || x.id.localeCompare(y.id));
  // 一番重い人でも、毎晩必ず抜けるわけではない（日と人で決まる）
  const rng = Rng.derive(s.seed, `defect:${s.day}:${cands[0].id}`);
  return rng.chance(Math.min(0.9, 0.4 + (cands[0].v - ARC.defectThreshold))) ? cands[0].id : null;
}
