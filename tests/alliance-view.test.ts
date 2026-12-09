import { describe, expect, it } from 'vitest';
import { allianceOf, joinAlliance, poachToHero, poachVerdict } from '../src/core/bonds';
import { knownAlliances, knownAllyColor } from '../src/core/relationview';
import { dayResults, selfRows } from '../src/core/selfrecord';
import { learn } from '../src/core/state';
import { freshState } from './helpers';

const K = 'npc_02_kanzaki';
const KU = 'npc_03_kurose'; // 約束を守る（何を積まれても応じない）
const M = 'npc_04_mido';
const S = 'npc_05_shiraishi';

describe('同盟の図・引き抜き', () => {
  it('知っている同盟だけが図に出る（NPC どうしの内部の同盟は見聞きするまで出ない）', () => {
    const s = freshState(5);
    const a = joinAlliance(s, M, S);
    expect(knownAlliances(s).length).toBe(0);
    expect(knownAllyColor(s, M)).toBeNull();
    learn(s, 'hero', a.infoId, 'self', 1);
    const g = knownAlliances(s);
    expect(g.length).toBe(1);
    expect(g[0].members.sort()).toEqual([M, S].sort());
    expect(knownAllyColor(s, M)).toBe(knownAllyColor(s, S));
    // 主人公の同盟は金（色 0）で先頭
    joinAlliance(s, 'hero', K);
    const g2 = knownAlliances(s);
    expect(g2[0].mine).toBe(true);
    expect(g2[0].color).toBe(0);
    expect(knownAllyColor(s, K)).not.toBe(knownAllyColor(s, M));
  });

  it('約束を守る人は、メダルを積まれても引き抜けない', () => {
    const s = freshState(5);
    joinAlliance(s, KU, S);
    s.friend![KU] = 95;
    expect(poachVerdict(s, KU, 3)).toEqual({ accept: false, reason: 'never' });
  });

  it('友好度とメダルで引き抜ける人がいる。決まれば元の同盟を抜けて主人公の同盟に入る', () => {
    const s = freshState(5);
    joinAlliance(s, M, S);
    s.friend![M] = 20;
    const low = poachVerdict(s, M, 0);
    s.friend![M] = 95;
    s.actors.hero.pieces = 10;
    const high = poachVerdict(s, M, 3);
    expect(low.accept).toBe(false);
    expect(high.accept).toBe(true);
    const before = s.actors.hero.pieces;
    poachToHero(s, M, 3);
    expect(allianceOf(s, M)?.members).toContain('hero');
    expect(allianceOf(s, S)).toBeUndefined(); // 2 人の同盟は解散
    expect(s.actors.hero.pieces).toBe(before - 3);
  });
});

describe('大会の記録・自分の成績', () => {
  it('日の締めの前でも、終わったメイン競技とパズルが自分の成績と日ごとの記録に入る', () => {
    const s = freshState(5);
    const ids = Object.keys(s.actors);
    s.tiePriority = ['hero', ...ids.filter((x) => x !== 'hero')] as never;
    s.today.mainRanking = [...ids.filter((x) => x !== 'hero'), 'hero'] as never;
    const d = dayResults(s).find((x) => x.day === s.day)!;
    expect(d.games.map((g) => g.kind)).toEqual(['asm', 'main']);
    expect(d.games[0].rank).toBe(1);
    expect(d.games[1].rank).toBe(ids.length);
    expect(selfRows(s).some((r) => r.matches.length > 0)).toBe(true);
  });
});
