/**
 * マレーネの票読み（2026-12-09 本人 M2）と、アレン・ユリアの初対面の声かけが無いこと（2026-12-17）
 */
import { describe, expect, it } from 'vitest';
import { CLOCK, phaseDuration } from '../src/core/clock';
import { pickTopic } from '../src/core/approachChat';
import { newGame, shortName } from '../src/core/state';
import type { CharId } from '../src/data/characters';

const MARLENE = 'npc_20_marlene', ALLEN = 'npc_17_allen';
const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_15_helena', ALLEN, MARLENE];

describe('マレーネの票読み', () => {
  it('クラウン・マッチの後〜奈落マッチの前に、奈落棟へ行く人の中から「一番危ない人」を読む', () => {
    const s = newGame({ gender: 'm', name: '試験', seed: 3, cast: CAST });
    s.day = 2;
    const prison = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido'];
    for (const id of CAST) s.actors[id as 'hero'].house = prison.includes(id) ? 'prison' : 'living';
    s.actors.hero.house = 'living';
    s.today.mainRanking = [...CAST.filter((x) => !prison.includes(x)), 'hero', ...prison] as CharId[];
    s.phase = 'house';
    s.phaseLeft = (CLOCK.prison - (CLOCK.houses + 30)) * (phaseDuration('house') / (CLOCK.prison - CLOCK.houses));
    const p = pickTopic(s, MARLENE);
    expect(p?.topic.kind).toBe('vote');
    expect(prison.map((x) => shortName(s, x as CharId))).toContain(p!.vars.who);
  });
  it('アレンの「組もう」の初対面の声かけは無い（2026-12-17 本人。組むのはインサイトの中だけ）', () => {
    const s = newGame({ gender: 'f', name: '試験', seed: 3, cast: CAST });
    s.day = 2;
    s.phase = 'house';
    for (let i = 0; i < 6; i++) expect(pickTopic(s, ALLEN)?.topic.kind ?? 'none').not.toBe('meet');
    expect(s.deals.some((d) => d.kind === 'pledge')).toBe(false);
  });
});
