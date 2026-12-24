/**
 * 全競技共通の会話の判定（設計メモ 2026-12-01 の 2.3 口調・2.4 嘘と見抜き、④）。
 * 主人公も NPC も同じ式。競技は、伝える札の中身が嘘か（`lie`）を話を置いた時に付け、聞いた人の AI は
 * `catchLie` だけを通してそれを見る（嘘でない時に「本当だ」と知るためには使わない）。
 * 見抜かれた嘘・口調の後始末は `TjEvent` に積み、競技の settle で `settleTalkJudge` が関係へ反映する。
 */
import type { CharId } from '../data/characters';
import { LEVEL_LIE } from '../data/difficulty';
import J from '../data/talk_judge.json';
import { skill, type AiCtx } from '../matches/types';
import { adjustRel } from './state';
import type { GameState } from './types';

export const TALK_JUDGE = J;
/** 頼む・組む の札の口調。丁寧に頼む／対等に持ちかける（既定）／強く押す */
export type Manner = 'polite' | 'equal' | 'push';
export const MANNERS: Manner[] = ['polite', 'equal', 'push'];

const pct = (v: number) => v / 100;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 大会の中で、その人の嘘が見抜かれた回数 */
export const liesCaughtOf = (state: GameState, who: CharId): number => Number(state.flags[`liesCaught:${who}`] ?? 0);

/**
 * 食い違いの無い嘘を見抜く確率。聞く人の疑い深さ・交渉の上手さ・警戒、話し手が前に見抜かれた回数で上がり、
 * 信頼と友好度で下がる。上限 50%（嘘が通らないゲームにしない）。
 */
export function lieCatchP(ctx: AiCtx, teller: CharId): number {
  const L = J.lie;
  const r = ctx.relation(teller);
  const caught = Math.min(L.caughtMax, ctx.liesCaught?.(teller) ?? 0);
  const fr = ctx.friendship?.(teller) ?? 40;
  const p = (L.base + pct(ctx.personality.suspicion) * L.suspicion + skill(ctx.stats.negotiation) * L.sharp + caught * L.perCaught
    + Math.max(0, r.wary - 30) / 70 * L.wary - Math.max(0, r.trust - 50) / 50 * L.trustCut - (fr >= 70 ? L.friendCut : 0)) * LEVEL_LIE[ctx.level ?? 'normal'];
  return clamp(p, L.floor, L.cap);
}

/** 嘘を見抜いたか。自分で見たことと食い違えば必ず見抜く。嘘でなければ見抜くことはない */
export function catchLie(ctx: AiCtx, teller: CharId, lie: boolean | undefined, contradicts = false): boolean {
  if (!lie) return false;
  if (contradicts) return true;
  return ctx.rng.chance(lieCatchP(ctx, teller));
}

/**
 * 口調で受けやすさがどれだけ動くか（受ける確率・点への足し算。0 は今までと同じ）。
 * 丁寧：温厚な人・関係の浅い人に効き、合理的な人には少し鈍い。強く押す：従う傾向の強い人・追い込まれた人に効き、
 * プライドの高い人には逆効果。behind は聞く人がどれだけ下位か（0..1）。
 */
export function mannerDelta(ctx: AiCtx, manner: Manner | undefined, asker: CharId, behind = 0): number {
  const P = ctx.personality;
  const M = J.manner;
  // 前に丁寧に頼んで受けてもらった相手（借りがある）からの頼みは断りにくい
  const owed = Math.min(M.owedMax, Math.max(0, ctx.relation(asker).debt) / M.owedDiv);
  if (manner === 'polite') {
    const shallow = (ctx.friendship?.(asker) ?? 40) < 50 && ctx.relation(asker).trust < 55;
    return owed + pct(P.warmth) * M.polite.warmth + (shallow ? M.polite.shallow : 0) - pct(P.rational) * M.polite.rational;
  }
  if (manner === 'push') return owed + M.push.base + pct(P.followership) * M.push.follow + clamp(behind, 0, 1) * M.push.behind - pct(P.pride) * M.push.pride;
  return owed;
}

/** NPC が自分の頼みに付ける口調（話し手の性格から。相手の性格は見えない） */
export function pickManner(ctx: AiCtx): Manner {
  const P = ctx.personality;
  const M = J.manner;
  if (ctx.rng.chance(Math.max(0, pct(P.dominance) + pct(P.pride) - 1) * M.npcPush * 2)) return 'push';
  if (ctx.rng.chance(Math.max(0, pct(P.warmth) - 0.45) * M.npcPolite * 2)) return 'polite';
  return 'equal';
}

/** 会話の後始末（a＝話し手・頼んだ人、b＝聞いた人） */
/** caught＝嘘を見抜いた・公開で分かった、polite・push＝口調、kept・broke＝約束を守った・破った（a が守った人、b が相手） */
export interface TjEvent { kind: 'caught' | 'polite' | 'push' | 'kept' | 'broke'; a: CharId; b: CharId }
export interface TjHolder { tj?: TjEvent[]; tjDone?: number }

export const noteTj = (s: TjHolder, e: TjEvent) => { (s.tj ??= []).push(e); };

/** 頼みへの返事が出た時の口調の後始末（丁寧は受けてもらえた時だけ、強く押すは返事に関わらず） */
export function noteManner(s: TjHolder, manner: Manner | undefined, asker: CharId, listener: CharId, accepted: boolean): void {
  if (manner === 'polite' && accepted) noteTj(s, { kind: 'polite', a: asker, b: listener });
  if (manner === 'push') noteTj(s, { kind: 'push', a: asker, b: listener });
}

/** 積んだ後始末を関係へ（何度呼んでも、同じ出来事は 1 回だけ） */
export function settleTalkJudge(state: GameState, s: TjHolder): void {
  const list = s.tj ?? [];
  for (let i = s.tjDone ?? 0; i < list.length; i++) {
    const e = list[i];
    if (!state.actors[e.a] || !state.actors[e.b]) continue;
    if (e.kind === 'caught') {
      adjustRel(state, e.b, e.a, J.lie.relCaught);
      state.flags[`liesCaught:${e.a}`] = liesCaughtOf(state, e.a) + 1;
    }
    if (e.kind === 'polite') adjustRel(state, e.a, e.b, J.manner.relPolite);
    if (e.kind === 'push') adjustRel(state, e.b, e.a, J.manner.relPush);
    if (e.kind === 'kept') adjustRel(state, e.b, e.a, J.promise.relKept);
    if (e.kind === 'broke') adjustRel(state, e.b, e.a, J.promise.relBroke);
  }
  s.tjDone = list.length;
}
