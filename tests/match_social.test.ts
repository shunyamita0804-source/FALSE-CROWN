/**
 * 競技の中の約束・嘘を試合の後へ残す（core/match_social.ts。2026-12-04 点検：クエストとテリトリーは何も残っていなかった）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { applyCtSocial, applyQuestSocial } from '../src/core/match_social';
import { afterOf } from '../src/core/aftermath';
import { rel } from '../src/core/state';
import { MATCHES } from '../src/matches/registry';
import type { QuestState } from '../src/matches/quest';
import type { CtState } from '../src/matches/ct';

const A = 'npc_02_kanzaki', B = 'npc_03_kurose', C = 'npc_04_mido';

describe('クラウン・クエストの約束と嘘', () => {
  it('手分けの約束で嘘をついた人は「破った」として残り、守り合った組は「守った」', () => {
    const g = freshState(3);
    const q = {
      phase: 'done', pacts: [{ a: A, b: B, t: 0, ra: 'A', rb: 'B' }, { a: 'hero', b: C, t: 0, ra: 'A', rb: 'C' }],
      claims: [
        { t: 1, from: A, to: B, r: 'A', lie: true }, { t: 2, from: B, to: A, r: 'B', lie: false },
        { t: 3, from: 'hero', to: C, r: 'A', lie: false }, { t: 4, from: C, to: 'hero', r: 'C', lie: false },
      ],
    } as unknown as QuestState;
    const before = rel(g, B, A).trust;
    applyQuestSocial(g, q);
    const coop = afterOf(g).coop;
    expect(coop.find((c) => c.a === A && c.b === B)).toMatchObject({ kind: 'broke', breaker: A });
    expect(coop.find((c) => c.a === 'hero' && c.b === C)).toMatchObject({ kind: 'kept' });
    expect(rel(g, B, A).trust).toBeLessThan(before);
    // 2 回目は何もしない
    applyQuestSocial(g, q);
    expect(afterOf(g).coop.length).toBe(coop.length);
  });

  it('試合が終わるまでは何もしない。約束の外でもばれた嘘は信用を下げる', () => {
    const g = freshState(4);
    const q = { phase: 'play', pacts: [], claims: [{ t: 1, from: A, to: C, r: 'A', lie: true, caught: true }] } as unknown as QuestState;
    const before = rel(g, C, A).trust;
    applyQuestSocial(g, q);
    expect(rel(g, C, A).trust).toBe(before);
    (q as { phase: string }).phase = 'done';
    applyQuestSocial(g, q);
    expect(rel(g, C, A).trust).toBeLessThan(before);
  });

  it('登録した競技の settle から呼ばれる（名前の getter はそのまま）', () => {
    expect(MATCHES.quest.name).toBe('クラウン・クエスト');
    expect(MATCHES.ct.name).toBe('クラウン・テリトリー');
    expect(typeof MATCHES.quest.settle).toBe('function');
  });
});

describe('クラウン・テリトリーの作戦', () => {
  it('作戦の番号を守らなかった人が「破った」として残る', () => {
    const g = freshState(5);
    const s = {
      phase: 'done',
      offers: [{ id: 1, round: 1, from: A, kind: 'propose', to: [B], terms: { [A]: { num: 3 }, [B]: { num: 5 } }, replies: { [B]: 'yes' }, delivered: true, tone: {} }],
      history: [{ round: 1, gain: {}, tables: [{ members: [A, B], order: [A, B], picks: { [A]: 3, [B]: 6 }, placed: [] }] }],
    } as unknown as CtState;
    applyCtSocial(g, s);
    expect(afterOf(g).coop.find((c) => c.key.startsWith('ct:'))).toMatchObject({ kind: 'broke', breaker: B });
  });
});
