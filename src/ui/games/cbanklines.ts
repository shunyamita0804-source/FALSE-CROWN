/** クラウン・バンク（docs/cbank.md）の人ごとの台詞と一言の声。台詞は locales/ja/cbank_lines.json、声の割り当ては data/cbank_voice.json */
import LINES from '../../locales/ja/cbank_lines.json';
import VOICE from '../../data/cbank_voice.json';
import { playHitokoto } from '../../audio/voice';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import type { CbankCue, CbankRemark } from '../../matches/cbank';
import { heroAlt } from '../../npc/heroAlt';
import { BARE_CALLERS, callS } from '../../npc/lineCtx';

const L = LINES as unknown as Record<string, Record<string, string[]>>;
const DODGE = (LINES as unknown as { _dodge: Record<string, string> })._dodge, CUE = (LINES as unknown as { _cue: Record<CbankCue, string> })._cue;
const last = new Map<string, string>();

/** 人ごとの台詞を1つ選ぶ（同じ人・同じ場面で、続けて同じ文にしない） */
export function cbkLine(id: CharId, key: string, vars: Record<string, string | number> = {}): string {
  if (key === 'dodge0') return DODGE[id] ?? '';
  const pool = L[id]?.[key] ?? L.hero?.[key] ?? L.npc_02_kanzaki[key] ?? [];
  if (!pool.length) return '';
  const k = `${id}|${key}`, rest = pool.length > 1 ? pool.filter((x) => x !== last.get(k)) : pool, text = rest[Math.floor(Math.random() * rest.length)];
  last.set(k, text);
  // {self}＝話す人の名前（自分を名前で呼ぶ台詞）
  return heroAlt(text).replace(/\{(\w+)\}/g, (m, q: string) => String(vars[q] ?? (q === 'self' ? NPC_BY_ID[id as NpcId]?.short : undefined) ?? m));
}
/** 話す人から見た、相手の呼び方（主人公は自分の言葉なので「さん」を付けない） */
export const cbkCall = (by: CharId, name: string, me: string): string => (by === 'hero' ? name : callS(by, name, me));
export const cbkBare = (by: CharId): boolean => BARE_CALLERS.has(by);
export const cueWord = (c?: CbankCue): string => (c ? CUE[c] : '');

/** 会議の発言の、台詞の鍵と顔 */
export function remarkKey(c: CbankRemark): string {
  if (c.k === 'missing' && c.inn === false) return 'missOut';
  return ({ ok: 'okay', odd: 'odd2' } as Record<string, string>)[c.k] ?? c.k;
}
export const REMARK_FACE: Record<CbankRemark['k'], string> = { missing: 'surprise', ok: 'normal', slow: 'think', late: 'wary', rich: 'think', gone: 'surprise', clean: 'smile', odd: 'wary', cue: 'wary', defend: 'smile', accuse: 'wary', cost: 'think', bcount: 'wary', early: 'normal', none: 'normal', dodge: 'think' };
/** 声の割り当てが無い場面は、気持ちの近い場面の一言を使う */
const NEAR: Record<string, string> = { late: 'slow', rich: 'cost', cue: 'odd2', gone: 'missing', clean: 'a', okay: 'back', missOut: 'missing', seeB: 'missing', seeTake: 'odd2', scream: 'fall' };
export function cbkVoice(id: CharId, scene: string): void {
  if (id === 'hero') return;
  const V = VOICE as unknown as { base: Record<string, string[]>; who: Record<string, Record<string, string[]>> }, key = V.base[scene] || V.who[id]?.[scene] ? scene : NEAR[scene];
  const list = key ? V.who[id]?.[key] ?? V.base[key] : undefined;
  if (list?.length) playHitokoto(id, [...list], undefined, performance.now(), { force: true, any: true });
}
