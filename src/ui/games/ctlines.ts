/**
 * クラウン・テリトリー v2（2026-12-15）の会場の台詞：人 → 場面 → 候補（data/ct_lines.json）。
 * 人物ごとの台詞が無い場面は generic。英語は訳の表（locales/en/data/ct_lines.json）を先に見る。
 */
import LINES from '../../data/ct_lines.json';
import LINES_EN from '../../locales/en/data/ct_lines.json';
import type { CharId } from '../../data/characters';
import { getLang } from '../../i18n/i18n';

type Table = Record<string, Partial<Record<string, string[]>>>;
const TABLE = LINES as unknown as Table;
const TR: Partial<Record<string, Table>> = { en: LINES_EN as unknown as Table };

export function ctLine(who: CharId, key: string, vars: Record<string, string | number> = {}, pick = 0): string {
  const tr = getLang() === 'ja' ? null : TR[getLang()];
  const list = tr?.[who]?.[key] ?? tr?.generic?.[key] ?? TABLE[who]?.[key] ?? TABLE.generic[key] ?? [''];
  const raw = list[Math.abs(pick) % list.length] ?? '';
  const txt = raw.replace(/\{(\w+)\}/g, (_, x: string) => String(vars[x] ?? ''));
  return getLang() === 'ja' ? `「${txt}」` : `"${txt}"`;
}
