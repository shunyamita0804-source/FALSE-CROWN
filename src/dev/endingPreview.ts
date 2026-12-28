/** 結末の確認（開発者メニュー【結末】、2026-12-23）。種類・相方・職業・性別を選んで、題字まで通して見る。記録は残さない */
import { G } from '../app/game';
import { END_MATES, ENDING_IDS, type EndingKind, type MateKind } from '../core/ending';
import { loverStore } from '../core/lover';
import { NPC_BY_ID, POOL_NPCS, type NpcId } from '../data/characters';
import type { GameState } from '../core/types';
import { storyEnding } from '../ui/ending';

const POOL = POOL_NPCS.map((n) => n.id);
export const ENDING_KIND_NAMES: Record<EndingKind, string> = { happy: 'ハッピー（相方なし）', happyMate: 'ハッピー＋相方', mateWon: 'ビター（相方が優勝）', bothLost: 'ビター（2人とも負け）', bad: 'バッド' };
export const ENDING_MATES: { npc: NpcId; as: MateKind }[] = POOL.flatMap((npc) => (['ally', 'lover'] as const).filter((as) => END_MATES[npc]?.[as]).map((as) => ({ npc, as })));
export const mateName = (m: { npc: NpcId; as: MateKind }): string => `${NPC_BY_ID[m.npc].short}・${m.as === 'lover' ? '恋人' : '真同盟'}`;

/** make は大会を作る関数（相方が顔ぶれに入るまで作り直す）。eliminated：決勝ではなく DAY5 で脱落した形 */
export async function previewEnding(make: (cast: NpcId[]) => GameState, kind: EndingKind, mate: { npc: NpcId; as: MateKind }, opts: { eliminated?: boolean; motive?: string } = {}): Promise<void> {
  const cast = [mate.npc, ...POOL.filter((x) => x !== mate.npc)].slice(0, 11);
  const s = make(cast);
  s.day = opts.eliminated ? 5 : 11;
  s.phase = 'ending';
  s.flags.heroMotive = opts.motive ?? 'money';
  if (kind !== 'happy' && kind !== 'bad') {
    if (mate.as === 'lover') { const l = loverStore(s); l.id = mate.npc; l.day = 4; } else s.trueAllies = [mate.npc];
  }
  if (opts.eliminated) { s.actors.hero.alive = false; s.actors.hero.eliminatedDay = 5; }
  if (kind === 'mateWon') s.flags.endWinner = mate.npc;
  else if (kind === 'bothLost' || kind === 'bad') s.flags.endWinner = cast.find((x) => x !== mate.npc)!;
  G.state = s;
  await storyEnding(ENDING_IDS[kind]);
  G.state = null;
}

export const TRUE_GATE_NAMES = { mate: '相方', friend: '仲のいい3人', rival: '決勝の相手' } as const;
export const TRUE_FROM_NAMES = { award: '授賞から', walk: '封筒を選ぶところから', choice: '選ぶところから' } as const;
/** 優勝の夜の確認：その段から始まるセーブを作る（続きは本編と同じ流れ） */
export function trueNightCase(make: (cast: NpcId[]) => GameState, from: keyof typeof TRUE_FROM_NAMES, gate: keyof typeof TRUE_GATE_NAMES, mate: { npc: NpcId; as: MateKind }): GameState {
  const cast = [mate.npc, ...POOL.filter((x) => x !== mate.npc)].slice(0, 11);
  const s = make(cast);
  s.day = 11;
  // 決勝の相手だけが残っている
  const rival = gate === 'rival' ? mate.npc : cast[1];
  for (const id of cast) if (id !== rival) { s.actors[id].alive = false; s.actors[id].eliminatedDay = 6; }
  s.today.mainRanking = ['hero', rival];
  s.flags.heroMotive = 'money';
  s.flags.betrayals_hero = 1;
  if (gate === 'mate') { if (mate.as === 'lover') { const l = loverStore(s); l.id = mate.npc; l.day = 4; } else s.trueAllies = [mate.npc]; }
  else s.friend = Object.fromEntries(cast.map((id) => [id, gate === 'friend' && cast.indexOf(id) < 3 ? 80 - cast.indexOf(id) : 10]));
  s.flags.trueNight = from;
  s.phase = from === 'walk' ? 'night' : 'ending';
  return s;
}
