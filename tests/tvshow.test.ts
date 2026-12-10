import { describe, expect, it } from 'vitest';
import { aliveIds, newGame } from '../src/core/state';
import { placeIn } from '../src/world/sim';
import { startDating } from '../src/core/dating';
import {
  applyAired, applyFallout, confCandidates, falloutsFor, confQuestions, goukonSeats, highlightsFor, npcConfessions, rankingFor, recordConfession, resolveGoukon, romanceCandidates, tvOf, TV_DATA,
} from '../src/core/tvshow';
import { rel } from '../src/core/state';
import { NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

/** リアリティ番組（core/tvshow.ts、2026-12-10）：人気ランキング・告白部屋・合コンの決まり */
const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine'];
function day2(seed: number): GameState {
  const s = newGame({ gender: 'm', name: '試験 太郎', seed, cast: CAST });
  s.day = 2;
  for (const id of aliveIds(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
  return s;
}

describe('人気ランキング', () => {
  it('残っている全員（主人公を含む）に票が付き、同じ朝は同じ順位。票は多い順', () => {
    const s = day2(3);
    const a = rankingFor(s);
    const b = rankingFor(s);
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(a.length).toBe(aliveIds(s).length);
    expect(a.some((r) => r.id === 'hero')).toBe(true);
    for (let i = 1; i < a.length; i++) expect(a[i - 1].votes).toBeGreaterThanOrEqual(a[i].votes);
  });
  it('主人公の順位は固定されない（種によって上にも下にもなる）', () => {
    const ranks = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) ranks.add(rankingFor(day2(seed)).find((r) => r.id === 'hero')!.rank);
    expect(Math.min(...ranks)).toBeLessThanOrEqual(3);
    expect(Math.max(...ranks)).toBeGreaterThanOrEqual(8);
  });
});

describe('告白部屋', () => {
  it('問いは 3 つ（信用・警戒・3 つ目）。気になる人は異性で色恋のある人だけ', () => {
    const s = day2(5);
    const q = confQuestions(s);
    expect(q.slice(0, 2)).toEqual(['trust', 'wary']);
    for (const id of romanceCandidates(s)) expect(NPC_BY_ID[id].gender).not.toBe(s.hero.gender);
  });
  it('名指しの「信用」は翌朝の放送で相手の好意を上げ、「警戒」は下げる。効き目は 1 回だけ', () => {
    const s = day2(7);
    const [x, y] = aliveIds(s).filter((id) => id !== 'hero') as NpcId[];
    recordConfession(s, [{ kind: 'trust', who: x }, { kind: 'wary', who: y }]);
    const bx = rel(s, x, 'hero').like, by = rel(s, y, 'hero').like;
    s.day = 3;
    expect(highlightsFor(s).some((h) => h.kind === 'confTrust' && h.a === x)).toBe(true);
    applyAired(s);
    expect(rel(s, x, 'hero').like).toBeGreaterThan(bx);
    expect(rel(s, y, 'hero').like).toBeLessThan(by);
    const ax = rel(s, x, 'hero').like;
    applyAired(s);
    expect(rel(s, x, 'hero').like).toBe(ax);
  });
  it('NPC の本音は夜ごとに 1〜2 人', () => {
    const s = day2(9);
    const c = npcConfessions(s);
    expect(c.length).toBeGreaterThanOrEqual(1);
    expect(c.length).toBeLessThanOrEqual(2);
    expect(npcConfessions(s)).toBe(c);
  });
});

describe('合コンの夜', () => {
  it('席は 8 人まで・男女が交互。両思いだけがカップル成立。1 大会 1 回', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = day2(seed);
      const seats = goukonSeats(s);
      expect(seats.length).toBeLessThanOrEqual(8);
      const g = (id: CharId) => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId].gender);
      for (let i = 1; i < Math.min(seats.length, 6); i++) if (seats.filter((x) => g(x) === 'm').length >= 3 && seats.filter((x) => g(x) === 'f').length >= 3) expect(g(seats[i])).not.toBe(g(seats[i - 1]));
      const r = resolveGoukon(s, seats, null);
      for (const [a, b] of r.pairs) { expect(r.picks[a]).toBe(b); expect(r.picks[b]).toBe(a); }
      expect(tvOf(s).goukon).toBe(r);
    }
  });
  it('台詞の表情・話し手の鍵がそろっている', () => {
    expect(Object.keys(TV_DATA.highlights)).toEqual(expect.arrayContaining(['confTrust', 'goukon', 'elim', 'quiet']));
    expect(TV_DATA.goukon.seatTalk._default_m.length).toBeGreaterThan(0);
  });
});

describe('告白部屋（12-10：必ず選ぶ・奈落棟・翌朝の言い分）', () => {
  it('3 つの問いはどれも人を選ぶ（優勝できる？はもう出ない）。異性の候補がいなければライバル', () => {
    for (let seed = 1; seed <= 20; seed++) expect(confQuestions(day2(seed))).not.toContain('win');
    const s = day2(2);
    for (const id of aliveIds(s)) if (id !== 'hero' && NPC_BY_ID[id as NpcId].gender === 'f') s.actors[id].alive = false;
    expect(confQuestions(s)[2]).toBe('rival');
  });
  it('奈落棟にいる時は、同じ棟の人だけを選べる。既婚の人は「気になる人」に出ない', () => {
    const s = day2(4);
    const ids = aliveIds(s).filter((x) => x !== 'hero');
    s.actors.hero.house = 'prison';
    for (const id of ids.slice(0, 3)) s.actors[id].house = 'prison';
    expect(new Set(confCandidates(s))).toEqual(new Set(ids.slice(0, 3)));
    s.actors.hero.house = 'living';
    for (const id of romanceCandidates(s)) expect(['npc_07_tachibana', 'npc_20_marlene', 'npc_12_kuze']).not.toContain(id);
  });
  it('翌朝：警戒と言われた人・気になると言われた人が話しかけてくる。恋人がいれば先に妬く', () => {
    const s = day2(6);
    const wary = 'npc_02_kanzaki' as NpcId, love = 'npc_19_celine' as NpcId;
    recordConfession(s, [{ kind: 'trust', who: 'npc_03_kurose' }, { kind: 'wary', who: wary }, { kind: 'love', who: love }]);
    s.day = 3;
    let f = falloutsFor(s);
    expect(f.map((x) => x.kind)).toEqual(['wary', 'love']);
    // 主人公がセリーヌと付き合っているのに、告白部屋で「気になる人」にロザリーを挙げた
    startDating(s, 'hero', 'npc_19_celine');
    recordConfession(s, [{ kind: 'trust', who: 'npc_03_kurose' }, { kind: 'wary', who: wary }, { kind: 'love', who: 'npc_11_kisaragi' }]);
    s.day = 4;
    f = falloutsFor(s);
    expect(f[0]).toMatchObject({ kind: 'jealous', who: 'npc_19_celine', b: 'npc_11_kisaragi' });
  });
  it('言い分で気持ちが動く：気になると言われた人に「あれは嘘」は好意が下がり、「本当」は上がる', () => {
    const s = day2(8);
    const x = 'npc_19_celine' as NpcId;
    const b0 = rel(s, x, 'hero').like;
    applyFallout(s, { kind: 'love', who: x }, 'lie');
    expect(rel(s, x, 'hero').like).toBeLessThan(b0);
    const b1 = rel(s, x, 'hero').like;
    applyFallout(s, { kind: 'love', who: x }, 'true');
    expect(rel(s, x, 'hero').like).toBeGreaterThan(b1);
  });
  it('翌朝の台詞は、恋人になれる人・名指しされうる人の分がそろっている', () => {
    const F = TV_DATA.confession.fallout;
    for (const id of ['npc_03_kurose', 'npc_11_kisaragi', 'npc_05_shiraishi', 'npc_16_yulia', 'npc_19_celine', 'npc_04_mido', 'npc_10_kujo', 'npc_06_kiryu', 'npc_17_allen', 'npc_18_lance']) {
      for (const k of ['ask', 'true', 'lie', 'forced'] as const) { expect(F.jealous[id][k][0]).toBeTruthy(); expect(F.love[id][k][0]).toBeTruthy(); }
    }
    expect(Object.keys(F.wary).length).toBe(15);
  });
});
