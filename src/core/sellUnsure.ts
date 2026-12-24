import data from '../data/sell_unsure.json';
import { lineText } from '../i18n/data';
import type { NpcId } from '../data/characters';

const LINES = data as Partial<Record<string, string>>;

/** 不確かな話を売る時の前置き。聞かされた側の言い方（「噂だけに資産を投入する気はない」）になる人は、売る側の文に替える（12-25 通し） */
export const sellUnsure = (npc: NpcId, usual: string): string => (LINES[npc] ? lineText(LINES[npc]!) : usual);
