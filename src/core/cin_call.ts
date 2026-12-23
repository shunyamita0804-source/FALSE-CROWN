/**
 * インサイトの呼び出しの決め方（2026-12-19 本人の通しの直し。値はすべて仮の決め）。
 *
 * - 呼び出しに応じるか（主人公が別チームの会議室の扉をノックした時）：
 *   友好度は -100〜100 で 0、信用は 40 がふつう（初日の初期値）。前は両方 50 をふつうとして引いていて、
 *   初日は下限 8% でほぼ全員が「手が離せない」と断っていた。ふつうの関係で、相手が解いている最中なら約 3 割。
 *   断る時は一番強い理由を 1 つ選び、その人の口調で言う（信用がない・嫌い・さっきも呼ばれた・時間がない・解いている最中・ただ忙しい）。
 * - 教えてもらえるか（呼び出した相手・会った相手に「教えてもらう」）：友好度・信用・道徳心・欲・組んでいるか・このお題で主人公から何かもらったか。
 *   嘘をつくか：道徳心が低い・欲が強い・主人公を信用していない・好きでない人ほど。組んでいれば少し減る。
 * 主人公だけに効く補正は無い（同じ人柄なら誰が聞いても同じ式）。
 */
import type { Relation } from './types';

export type KnockNo = 'refuse' | 'cold' | 'again' | 'late' | 'solving' | 'busy';
export interface KnockCtx { risk: number; ally: boolean; deal: boolean; solving: boolean; n: number; late: boolean }

/** 扉のノックに出てくる確率（0.05〜0.9）と、信用がなくて最初から出ない時の印 */
export function knockOdds(r: Pick<Relation, 'like' | 'trust' | 'hostility'>, c: KnockCtx): { p: number; cold: boolean } {
  const p = 0.4 + (r.trust - 40) / 100 + r.like / 200 + (c.ally ? 0.4 : 0) + (c.deal ? 0.3 : 0) + (c.solving ? -0.1 : 0.25) + (c.risk - 50) / 250 - (c.n - 1) * 0.15 - (c.late ? 0.2 : 0);
  return { p: Math.max(0.05, Math.min(0.9, p)), cold: r.trust < 25 || r.hostility >= 40 };
}

/** 断る理由（一番強い物を 1 つ）。台詞は cin.knock.refuse・cin.knock.no.<理由>・cin.knock.busy */
export function knockNo(r: Pick<Relation, 'like'>, cold: boolean, c: KnockCtx): KnockNo {
  return cold ? 'refuse' : r.like <= -15 ? 'cold' : c.n >= 2 ? 'again' : c.late ? 'late' : c.solving ? 'solving' : 'busy';
}
export const knockNoKey = (w: KnockNo): string => (w === 'refuse' ? 'cin.knock.refuse' : w === 'busy' ? 'cin.knock.busy' : `cin.knock.no.${w}`);

export interface AskCtx { morality: number; greed: number; ally: boolean; deal: boolean; bond: number; gotFromHero: boolean; solved: boolean; scheming?: number; honesty?: number; principled?: boolean }
/** 「教えてもらう」に教える確率（0.05〜0.9）と、教える時に嘘をつく確率（0.03〜0.6。原則の人は 0） */
export function askOdds(r: Pick<Relation, 'like' | 'trust'>, c: AskCtx): { p: number; lie: number; never: boolean } {
  const p = 0.25 + r.like / 150 + (r.trust - 40) / 100 + (c.morality - 50) / 150 + (50 - c.greed) / 200 + (c.ally ? 0.35 : 0) + (c.deal ? 0.35 + (c.bond - 50) / 100 : 0) + (c.gotFromHero ? 0.3 : 0) - (c.solved ? 0.1 : 0);
  const lie = 0.15 + (50 - c.morality) / 120 + (c.greed - 50) / 200 - (r.trust - 40) / 80 - r.like / 300 - (c.deal ? 0.1 : 0);
  // 腹黒さによる下限（2026-12-23）：道徳と欲だけだと、腹黒いのに 3% しかつかない人がいた。信頼と好意で減る
  const ease = Math.max(0, Math.min(1, 1 - Math.max(0, r.trust - 40) / 40 - r.like / 150));
  const sly = (0.18 + ((c.scheming ?? 50) - 50) / 250 - ((c.honesty ?? 50) - 50) / 333) * ease - (c.deal ? 0.1 : 0);
  const floor = c.scheming === undefined ? 0 : sly;
  // 原則の人は嘘をつかない
  return { p: Math.max(0.05, Math.min(0.9, p)), lie: c.principled ? 0 : Math.max(0.03, Math.min(0.6, Math.max(lie, floor))), never: r.trust < 25 };
}
