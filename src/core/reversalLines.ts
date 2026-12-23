/** 逆転の鍵で入れ替わった時の一言（data/reversal_lines.json）。今の言語へ直して返す */
import LINES from '../data/reversal_lines.json';
import type { CharId } from '../data/characters';
import { lineText } from '../i18n/data';
import { ME, YOU } from '../npc/speech';
import { styledText } from './aftermath';

type Family = 'swapped' | 'wasted';
type Row = Record<Family, string | string[]>;

export function reversalLine(family: Family, npc: CharId): string {
  const table = LINES as unknown as Record<string, Row>;
  const row = (table[npc] ?? table._default)[family];
  return lineText(styledText(row, npc)).split('{you}').join(YOU[npc] ?? 'あなた').split('{I}').join(ME(npc));
}
