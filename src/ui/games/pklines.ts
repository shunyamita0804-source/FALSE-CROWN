/**
 * クラウン・ホールデム（pk）の卓の台詞：人 → 場面 → 候補（data/pk_lines.json）。字幕だけで、声は無い。
 * 英語は人ごとの訳がまだ無いので、訳の表（locales/en/data/pk_lines.json）の generic を先に見る。
 * どの台詞が出るかは、勝負・段・人で決まる（同じ場面を開き直しても、賭け方の記録で読み返しても、同じ台詞になる）。
 */
import LINES from '../../data/pk_lines.json';
import LINES_EN from '../../locales/en/data/pk_lines.json';
import type { CharId } from '../../data/characters';
import { getLang } from '../../i18n/i18n';
import { heroAlt } from '../../npc/heroAlt';
import type { PkLog } from '../../matches/pk';

type Table = Record<string, Partial<Record<string, string[]>>>;
const TABLE = LINES as unknown as Table;
const TR: Partial<Record<string, Table>> = { en: LINES_EN as unknown as Table };

export const pkHash = (s: string): number => {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0;
  x ^= x >>> 13;
  return Math.imul(x, 0x5bd1e995) >>> 1;
};
export function pkLine(who: CharId, key: string, seed: string): string {
  const tr = getLang() === 'ja' ? null : TR[getLang()];
  const list = tr?.[who]?.[key] ?? tr?.generic?.[key] ?? TABLE[who]?.[key] ?? TABLE.generic[key] ?? [''];
  return heroAlt(list[pkHash(`${who}|${key}|${seed}`) % list.length] ?? '');
}
/** 賭けた人への疑いの一言。「前の回も…」の台詞（doubtAgain）は、その人が前の回にも賭けていた時だけ */
export function pkDoubt(who: CharId, l: PkLog, log: PkLog[]): string {
  const again = log.some((x) => x.hand < l.hand && x.who === l.who && x.act === 'raise'), seed = `${l.hand}|${l.street}`;
  return pkLine(who, again && pkHash(`${seed}|${who}|again`) % 2 ? 'doubtAgain' : 'doubt', seed);
}
/** 賭けた・そろえた・降りた時に言う台詞。言わない時は null。弱い札の癖（habit）と強気（boast）は必ず口に出す */
export function pkSaid(l: PkLog): { key: string; text: string } | null {
  if (l.who === 'hero' || l.act === 'small' || l.act === 'big') return null;
  const seed = `${l.hand}|${l.street}|${l.act}|${l.amount}`, dice = pkHash(`${seed}|${l.who}|talk`) % 100;
  let key: string | null = null;
  if (l.act === 'raise' || l.act === 'call') key = l.tell === 'uneasy' ? 'habit' : l.tell === 'confident' ? 'boast' : l.allin ? 'allin' : l.act === 'raise' ? 'bet' : dice < 60 ? 'call' : null;
  else if (l.act === 'fold') key = dice < 45 ? 'fold' : null;
  else key = dice < 18 ? 'check' : null;
  return key ? { key, text: pkLine(l.who, key, seed) } : null;
}
