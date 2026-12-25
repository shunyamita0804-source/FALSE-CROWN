/**
 * ラスト・サバイバルの台詞の出し分け（12-14、会話・イベント原案500本の仕分けから）。
 *
 * 同じ場面でも、話し手と相手の間柄・その場の事実で言い方を変える。
 * 札つきの鍵 `ls.say.<元の鍵>.<札>` を前から順に探し、ある物を使う。無ければ元の鍵（今までどおり）。
 * 札は「実際にあったこと」と「その人が知っていること」だけから決める（見ていない悪意・ほかのチームの中身は使わない）。
 */
import { isTrueAlly } from '../../core/friendship';
import { isLover } from '../../core/lover';
import type { GameState } from '../../core/types';
import type { CharId } from '../../data/characters';
import { hasKey } from '../../i18n/i18n';
import { lsView, type LsState } from '../../matches/ls';
import { lsTrustOf } from '../../matches/ls_npc';
import type { AiCtx } from '../../matches/types';

/** 札つきの鍵を前から順に探す（`ls.say.` は付けずに渡す） */
export function lsKey(base: string, ...tags: (string | false | null | undefined)[]): string {
  for (const tg of tags) if (tg && hasKey(`ls.say.${base}.${tg}`)) return `${base}.${tg}`;
  return base;
}

/**
 * 話し手 id から相手 o への間柄の札（強い順）。
 * - lover：主人公の恋人（相手が主人公の時だけ）
 * - ally：主人公と真同盟
 * - distrust：この競技の信頼が低い（25未満）
 * - close：仲が良く（友好65以上）、この競技でも信頼している（45以上）
 * - grown：仲は良くない（友好25未満）のに、この競技で信頼が育った（55以上）
 * - doubt：仲は良い（友好65以上）のに、この競技では信頼が落ちた（35未満）
 * - respect：尊敬している（65以上）
 * - rival：仲が良くない（友好25未満）
 */
export function lsRelTags(s: LsState, game: GameState, ctx: (id: CharId) => AiCtx, id: CharId, o: CharId): string[] {
  if (id === 'hero' || id === o) return [];
  const c = ctx(id);
  const tr = lsTrustOf(lsView(s, id), c, o);
  const fr = c.friendship?.(o) ?? 40;
  const re = c.respect?.(o) ?? 40;
  const out: string[] = [];
  if (o === 'hero' && isLover(game, id)) out.push('lover');
  if (o === 'hero' && isTrueAlly(game, id)) out.push('ally');
  if (fr >= 65 && tr < 35) out.push('doubt');
  if (tr < 25) out.push('distrust');
  if (fr >= 65 && tr >= 45) out.push('close');
  if (fr < 25 && tr >= 55) out.push('grown');
  if (re >= 65) out.push('respect');
  if (fr < 25) out.push('rival');
  return out;
}

/** 残り2人で1枚に寝た夜の話題。first＝2人になった最初の夜、last＝最後の夜 */
export const LS_PILLOW = ['first', 'weakMe', 'weakYou', 'team', 'self', 'after', 'last'] as const;
export type LsPillow = (typeof LS_PILLOW)[number];
/** 今夜の話題：最後の夜 → 2人になった最初の夜 → 弱っている方 → 残り3つから。同じ試合で同じ話はしない（無ければ null＝つぶやきだけの夜） */
export function lsPillowTopic(o: { last: boolean; mateWeak: boolean; heroWeak: boolean; said: readonly string[]; seed: string }): LsPillow | null {
  const fresh = (x: LsPillow) => !o.said.includes(x);
  if (o.last) return fresh('last') ? 'last' : null;
  if (fresh('first')) return 'first';
  if (o.mateWeak && fresh('weakMe')) return 'weakMe';
  if (o.heroWeak && fresh('weakYou')) return 'weakYou';
  const rest = (['team', 'self', 'after'] as const).filter(fresh);
  let k = 0;
  for (const c of o.seed) k = (k * 31 + c.charCodeAt(0)) >>> 0;
  return rest.length ? rest[k % rest.length] : null;
}
