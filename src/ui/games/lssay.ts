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

/** 同じ人が同じ文を言わないでおくステージの数（仮の決め） */
export const LS_REPEAT_GAP = 4;
/** 前から順に、id がこの4ステージで言っていない台詞の鍵。全部言っていれば null */
export function lsFresh(s: Pick<LsState, 'told' | 'stage'>, id: CharId, keys: readonly string[]): string | null {
  return keys.find((k) => s.stage - (s.told?.[`${id}|${k}`] ?? -99) >= LS_REPEAT_GAP) ?? null;
}
/** 全部言っていたら、いちばん前に言った物（必ず何か言う場面で使う） */
export function lsStale(s: Pick<LsState, 'told'>, id: CharId, keys: readonly string[]): string {
  const at = (k: string) => s.told?.[`${id}|${k}`] ?? -99;
  return [...keys].sort((a, b) => at(a) - at(b))[0];
}
/** 言った事を残す（セーブにも入る） */
export function lsTold(s: Pick<LsState, 'told' | 'stage'>, id: CharId, key: string): void {
  s.told = { ...s.told, [`${id}|${key}`]: s.stage };
}
/** その場で本当に言える言い方を、強い札から順に全部（最後は札なし） */
export function lsKeys(base: string, ...tags: (string | false | null | undefined)[]): string[] {
  return [...new Set(tags.filter((x): x is string => !!x && hasKey(`ls.say.${base}.${x}`)).map((x) => `${base}.${x}`)), base];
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
