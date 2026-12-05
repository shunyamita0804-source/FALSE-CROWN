// 集合移動で、主人公がもう会場にいる時の一言（2026-12-05 本人の実機：ゲームホールにいるのにエミリーが「一緒に走る？……やっぱり歩こっか」）。
// 会場に着いた後の文に、歩く・急ぐ・「会場で」などの移動中の言い方が残っていないかを見張る
import { describe, expect, it } from 'vitest';
import data from '../src/data/gather_talk.json';
import { gatherLine, type GatherMood } from '../src/core/gathertalk';
import type { GameState } from '../src/core/types';
import type { NpcId } from '../src/data/characters';

const MOVING = /行こう|行くぞ|行きましょう|行こっか|急|走る|会場で|会場に着いて|先に行|歩き|歩く|歩こ|足取り|足音/;
const MOODS: GatherMood[] = ['nervous', 'confident', 'observe', 'joke', 'lastGood', 'lastBad', 'pledge', 'close', 'wary', 'prison', 'again'];

describe('集合移動：会場に着いた後の一言', () => {
  const T = data as unknown as Record<string, Record<string, unknown>>;
  const npcs = Object.keys(T).filter((k) => k.startsWith('npc_')) as NpcId[];
  it('移動中の言い方をしない（全員・全部の気分）', () => {
    const bad: string[] = [];
    for (const npc of npcs) for (const mood of MOODS) for (let seed = 1; seed <= 3; seed++) {
      const line = gatherLine({ seed, day: 1 } as unknown as GameState, npc, mood, 'アレックス', true);
      if (MOVING.test(line)) bad.push(`${npc} ${mood}: ${line}`);
    }
    expect(bad).toEqual([]);
  });
  it('まだ向かっている時は、ふだんの文のまま', () => {
    expect(gatherLine({ seed: 1, day: 1 } as unknown as GameState, 'npc_09_asahina' as NpcId, 'joke', 'アレックス', false)).toContain('一緒に走る');
    expect(gatherLine({ seed: 1, day: 1 } as unknown as GameState, 'npc_09_asahina' as NpcId, 'joke', 'アレックス', true)).not.toContain('走る');
  });
});
