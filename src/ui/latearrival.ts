/** DAY9〜決勝の、競技の始まりと説明（app/game.ts の rules から、競技の id で引く。docs/late_days.md） */
import type { MatchSlot } from '../core/types';
import { finBriefing } from './finarrival';
import { fortBriefing } from './fortarrival';
import { pkBriefing } from './pkarrival';

export const LATE_BRIEFING: Record<string, (slot: MatchSlot) => Promise<void>> = { pk: pkBriefing, fort: fortBriefing, fin: finBriefing };
