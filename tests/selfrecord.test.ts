import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { noteNegotiation, selfRows } from '../src/core/selfrecord';
import { ALL_IDS, type CharId } from '../src/data/characters';
import type { DayRecord, GameState } from '../src/core/types';

const row = (s: GameState, k: string) => selfRows(s).find((r) => r.key === k)!;
const rec = (day: number, main: string, heroAt: number, n = ALL_IDS.length): DayRecord => {
  const others = ALL_IDS.filter((id) => id !== 'hero').slice(0, n - 1) as CharId[];
  const ranking = [...others.slice(0, heroAt), 'hero' as CharId, ...others.slice(heroAt)];
  return { day, main, mainRanking: ranking, mainScores: {}, prisonGame: null, prisonRanking: [], prisonScores: {}, eliminated: [], rewards: {} };
};

describe('手帳「自分の成績」', () => {
  it('記録が無い間は 6 項目とも未評価', () => {
    const s = freshState(1);
    expect(selfRows(s).map((r) => r.step)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(selfRows(s).map((r) => r.key)).toEqual(['logic', 'memory', 'observation', 'strategy', 'negotiation', 'luck']);
  });

  it('項目ごとに、その能力が主に効く競技の順位だけを使う（総合順位で全項目が一緒に動かない）', () => {
    const s = freshState(1);
    s.history.push(rec(1, 'm01', 0)); // 論理が主・観察が副の競技で 1 位
    expect(row(s, 'logic').step).toBe(5);
    expect(row(s, 'memory').step).toBe(0);
    // 副の競技にしか出ていない観察は未評価
    expect(row(s, 'observation').step).toBe(0);
    expect(row(s, 'strategy').step).toBe(0);
    s.history.push(rec(2, 'm04', ALL_IDS.length - 1)); // 戦略が主・論理が副の競技で最下位
    expect(row(s, 'strategy').step).toBe(1);
    // 論理は主の 1 位（重み 1）と副の最下位（重み 0.5）：2/3 → やや上位
    expect(row(s, 'logic').step).toBe(4);
    expect(row(s, 'logic').matches).toEqual(['M01', 'M04']);
  });

  it('交渉は回数では評価しない：提案の結末が 3 件そろうまで未評価、受け入れられた割合と約束の結末で決める', () => {
    const s = freshState(2);
    noteNegotiation(s, 'accepted');
    noteNegotiation(s, 'accepted');
    expect(row(s, 'negotiation').step).toBe(0);
    noteNegotiation(s, 'refused');
    // 2/3 = 0.67 → やや上位
    expect(row(s, 'negotiation').step).toBe(4);
    // たくさん断られても回数は加点にならない
    for (let i = 0; i < 9; i++) noteNegotiation(s, 'refused');
    expect(row(s, 'negotiation').step).toBe(1);
  });

  it('成立した約束が破られると、交渉の評価が下がる', () => {
    const s = freshState(3);
    for (let i = 0; i < 3; i++) noteNegotiation(s, 'accepted');
    expect(row(s, 'negotiation').step).toBe(5);
    const base = { day: 1, kind: 'alliance' as const, payNow: 0, payOnSuccess: 0, untilDay: 1, witnesses: [], createdAt: 0 };
    s.deals.push({ ...base, id: 'd1', from: 'hero', to: 'npc_02_kanzaki', status: 'broken' });
    s.deals.push({ ...base, id: 'd2', from: 'hero', to: 'npc_03_kurose', status: 'broken' });
    // 合意 1.0 と約束の結末 0 の平均 0.5 → 中位
    expect(row(s, 'negotiation').step).toBe(3);
  });

  it('運は能力値ではなく引きの記録として扱い、いまは未評価。主人公の運の能力値は表示しない', () => {
    const s = freshState(4);
    s.history.push(rec(1, 'm06', 0));
    expect(row(s, 'luck').step).toBe(0);
    expect(row(s, 'luck').n).toBe(0);
  });
});
