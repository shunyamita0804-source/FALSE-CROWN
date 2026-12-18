/**
 * 2026-12-19 本人の通しプレイの指摘：
 * ・DAY1 の夕方（奈落マッチの観戦中）にユリアが「おはよう」→ あいさつが朝の言い方しかない人は、時刻で絞ると何も残らず朝の文に戻っていた
 * ・DAY1 のメインマッチの後にユリアが「月、きれいだったよ。夜、窓から見た。」→ まだ夜を越していないのに前の夜の話
 */
import { describe, expect, it } from 'vitest';
import dialogue from '../src/data/dialogue.json';
import { linePool, stayFits, PAST_NIGHT, say, type LineKey } from '../src/npc/lines';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

const KEYS = [...new Set<string>((dialogue as { entries: { event: string }[] }).entries.map((e) => e.event)), 'smalltalk', 'greetAgain', 'greetWary', 'callout'] as LineKey[];
const IDS = Object.keys(NPC_BY_ID) as NpcId[];

describe('時刻に合うあいさつ', () => {
  it('全員、昼・夕方・夜に話しかけても「おはよう」と言わない', () => {
    const bad: string[] = [];
    for (const id of IDS) for (const phase of ['house', 'watch', 'night']) for (let i = 0; i < 6; i++) {
      const s = { day: 2, phase, phaseLeft: 1e12, seed: 3 + i, counter: 0, lineHist: {}, today: {} } as unknown as GameState;
      const g = say(s, id, 'greeting');
      if (/おはよう/.test(g)) bad.push(`${id} ${phase} ${g}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('DAY1 は前の日・前の夜の話をしない', () => {
  it('前の夜の話がある場面には、DAY1 に言える文も必ずある', () => {
    const bad: string[] = [];
    for (const id of IDS) for (const k of KEYS) {
      const pool = linePool(id, k);
      if (pool.length && pool.some((t) => PAST_NIGHT.test(t)) && pool.every((t) => PAST_NIGHT.test(t))) bad.push(`${id} ${k}`);
    }
    expect(bad).toEqual([]);
  });
  it('stayFits：DAY1 は前の夜の話を外し、DAY2 からは通す', () => {
    const at = (day: number) => ({ day, phase: 'house', phaseLeft: 0, clock: 0 }) as unknown as GameState;
    expect(stayFits('月、きれいだったよ。夜、窓から見た。', at(1))).toBe(false);
    expect(stayFits('昨日ほとんど寝てない。', at(1))).toBe(false);
    expect(stayFits('月、きれいだったよ。夜、窓から見た。', at(2))).toBe(true);
  });
  it('DAY1 のメインマッチ後の夕方、ユリアの雑談・あいさつに前の夜の話も「おはよう」も出ない', () => {
    for (let i = 0; i < 40; i++) {
      // 18:00（奈落マッチの速報の始まり）
      const s = { day: 1, phase: 'watch', phaseLeft: 1e12, seed: 7 + i, counter: 0, lineHist: {}, today: { mainRanking: ['hero'] } } as unknown as GameState;
      const g = say(s, 'npc_16_yulia', 'greeting');
      const t = say(s, 'npc_16_yulia', 'smalltalk');
      expect(g).not.toMatch(/おはよう/);
      expect(t).not.toMatch(PAST_NIGHT);
    }
  });
});
