/**
 * NPC の動き（2026-12-23 本人「メインマッチの後にリビングへ来ると、全員が入り口に溜まっている」「NPC の動きがちょっと少ない」）。
 * 着いた後に入り口へ溜まらない・立ち話が起きる・個室へ誘う条件・立ち話の台詞の決まり。
 */
import { describe, expect, it } from 'vitest';
import DATA from '../src/data/smalltalk.json';
import { CLOCK, phaseDuration } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { inviteOdds, mayInvite } from '../src/core/approachChat';
import { gatherAt, moveToHouses } from '../src/core/tournament';
import { tickNpcs } from '../src/npc/brain';
import { REPLY_AFTER } from '../src/npc/chatter';
import { SMALL, SMALL_TOPICS, smallRoom, smallTalk, smallTopics, tickSmalltalk } from '../src/npc/smalltalk';
import type { NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';
import { ROOMS } from '../src/world/maps';
import { placeIn } from '../src/world/sim';
import { tickToilets } from '../src/world/toilet';
import { freshState } from './helpers';

const LANCE = 'npc_18_lance' as NpcId, CELINE = 'npc_19_celine' as NpcId, MIDO = 'npc_04_mido' as NpcId, EMILY = 'npc_09_asahina' as NpcId;

/** DAY3 のクラウン・マッチの後、棟へ歩いて戻る（主人公は先にリビングへ） */
function afterMatch(seed: number): { s: GameState; living: NpcId[] } {
  const s = freshState(seed);
  s.day = 3;
  s.phase = 'house';
  s.phaseLeft = phaseDuration('house');
  gatherAt(s, 'main_arena');
  const ids = aliveNpcs(s);
  ids.forEach((id, i) => { s.actors[id].house = i % 3 === 2 ? 'prison' : 'living'; });
  s.actors.hero.house = 'living';
  s.today.mainRanking = ['hero', ...ids];
  moveToHouses(s, true);
  // 主人公は食卓とソファの間にいる
  placeIn(s, 'hero', 'dining', { x: 24, y: 16 });
  return { s, living: ids.filter((id) => s.actors[id].house === 'living') };
}
const toDoor = (s: GameState, id: NpcId): number => {
  const p = s.actors[id].pos;
  return Math.min(...ROOMS[p.room].doors.flatMap((d) => d.tiles).map((t) => Math.abs(t.x - p.x) + Math.abs(t.y - p.y)));
};
function run(s: GameState, ms: number, each?: () => void): void {
  for (let t = 0; t < ms; t += 100) {
    s.simTime += 100;
    s.phaseLeft -= 100 * CLOCK.realRate;
    tickNpcs(s, 100, false);
    tickToilets(s, 100);
    each?.();
  }
}

describe('競技の後のリビング', () => {
  it('入り口のそばに立ち止まっている人は、いつ見ても平均 2 人まで', () => {
    const at = [30, 60, 90, 120, 180];
    const sum = at.map(() => 0);
    const seeds = [7, 14, 21, 28];
    for (const seed of seeds) {
      const { s, living } = afterMatch(seed);
      const t0 = s.simTime;
      run(s, 181_000, () => {
        const i = at.indexOf((s.simTime - t0) / 1000);
        if (i >= 0) sum[i] += living.filter((id) => s.actors[id].pos.room === 'dining' && !s.actors[id].step && toDoor(s, id) <= 4).length;
      });
    }
    for (const n of sum) expect(n / seeds.length).toBeLessThanOrEqual(2);
  });
});

describe('棟への行き先', () => {
  it('生活棟の人の半分はまずリビングへ。来てみたら誰もいない、にならない', () => {
    for (const seed of [7, 14, 21, 28, 35, 42]) {
      const { s, living } = afterMatch(seed);
      expect(living.filter((id) => s.actors[id].goal?.room === 'dining').length, `seed ${seed}`).toBeGreaterThanOrEqual(Math.floor(living.length / 2));
    }
  });
});

describe('立ち話（npc/smalltalk.ts）', () => {
  it('画面に映る所に人がいない時は、離れた所の人が 1 人ずつ移ってくる。主人公のすぐ隣は選ばない', () => {
    const { s, living } = afterMatch(7);
    const hero = s.actors.hero;
    const spots = ROOMS.dining.spots;
    const far = spots.filter((p) => Math.abs(p.x - hero.pos.x) > SMALL.view.x || Math.abs(p.y - hero.pos.y) > SMALL.view.y);
    expect(far.length).toBeGreaterThan(3);
    living.forEach((id, i) => {
      if (i < 4) placeIn(s, id, 'dining', far[i]); else placeIn(s, id, 'living_hallway');
      Object.assign(s.actors[id], { goal: undefined, path: [], route: [], busyUntil: 0, nextThink: s.simTime + 60_000, talkCd: { hero: 1e15 } });
    });
    // 話せる 2 人はいるが、映らない所なので立ち話は始めず、1 人が動き出す
    tickSmalltalk(s, false);
    const moved = living.filter((id) => s.actors[id].goal?.kind === 'wander');
    expect(moved.length).toBe(1);
    const at = (s.actors[moved[0]].goal as { spot: { x: number; y: number } }).spot;
    expect(Math.abs(at.x - hero.pos.x)).toBeLessThanOrEqual(SMALL.view.x);
    expect(Math.abs(at.y - hero.pos.y)).toBeLessThanOrEqual(SMALL.view.y);
    expect(Math.abs(at.x - hero.pos.x) + Math.abs(at.y - hero.pos.y)).toBeGreaterThanOrEqual(SMALL.driftFar);
    expect(living.some((id) => s.actors[id].bubble)).toBe(false);
  });
  it('主人公のいるリビングで、午後の間に何度か起きる。出ている間は次が始まらない', () => {
    let total = 0;
    for (const seed of [7, 14, 21]) {
      const { s, living } = afterMatch(seed);
      let last = -1e9;
      run(s, 6 * 60_000, () => {
        if (!living.some((id) => s.actors[id].bubble?.from === s.simTime + REPLY_AFTER)) return;
        total++;
        expect(s.simTime - last).toBeGreaterThanOrEqual(1000);
        last = s.simTime;
      });
    }
    expect(total / 3).toBeGreaterThanOrEqual(5);
    expect(SMALL.gap[0]).toBeGreaterThan(6000);
  });

  it('同じ相手に同じ話題を 1 日 2 度聞かない。「ここを出たら」「休みの日は」は大会で 1 度', () => {
    const { s, living } = afterMatch(7);
    const [a, b] = living.map((id) => s.actors[id]);
    placeIn(s, a.id, 'dining');
    placeIn(s, b.id, 'dining');
    const n = smallTopics(s, a, b).length;
    for (let i = 0; i < n; i++) { s.simTime += 60_000; expect(smallTalk(s, a, b)).toBe(true); }
    expect(smallTalk(s, a, b)).toBe(false);
    s.day++;
    expect(smallTopics(s, a, b)).not.toContain('out');
    expect(smallTopics(s, a, b)).not.toContain('holiday');
  });

  it('個室・水回り・ゲームホール・競技中には出ない', () => {
    const { s } = afterMatch(7);
    expect(smallRoom(s, 'dining')).toBe(true);
    for (const r of ['main_arena', 'toilet_male', 'reception']) expect(smallRoom(s, r)).toBe(false);
    s.phase = 'main';
    expect(smallRoom(s, 'dining')).toBe(false);
  });

  it('台詞：全員に全部の話題と、個室へ誘う言葉がある。吹き出しに収まる長さ', () => {
    const d = DATA as unknown as { npcs: Record<string, Record<string, string[]>>; invite: Record<string, string> };
    expect(Object.keys(d.npcs).length).toBe(18);
    for (const [id, v] of Object.entries(d.npcs)) {
      expect(Object.keys(v).sort(), id).toEqual([...SMALL_TOPICS].sort());
      for (const ls of Object.values(v)) { expect(ls.length).toBe(3); for (const x of ls) { expect(x.length, x).toBeGreaterThan(0); expect(x.length, x).toBeLessThanOrEqual(22); } }
      expect(d.invite[id], id).toBeTruthy();
    }
  });
});

describe('個室への誘い（本人 2026-12-23：友好度 20 から。性格によってはガンガン誘う人がいてもよい）', () => {
  const base = (gender: 'm' | 'f', day: number) => { const s = freshState(3); s.day = day; s.hero = { ...s.hero!, gender }; return s; };
  it('ふつうの人は友好度 20 から', () => {
    const s = base('f', 5);
    s.friend = { ...s.friend, [EMILY]: 19 };
    expect(inviteOdds(s, EMILY, true)).toBe(0);
    s.friend![EMILY] = 20;
    expect(inviteOdds(s, EMILY, true)).toBeGreaterThan(0);
  });
  it('友好度が足りていても、DAY1・DAY2 は誰も誘わない', () => {
    for (const d of [1, 2]) { const s = base('f', d); s.friend = { ...s.friend, [EMILY]: 60 }; expect(inviteOdds(s, EMILY, true)).toBe(0); expect(mayInvite(s, EMILY)).toBe(false); }
    const s = base('f', 3); s.friend = { ...s.friend, [EMILY]: 60 }; expect(mayInvite(s, EMILY)).toBe(true);
  });
  it('ランスは女性、セリーヌは男性、リチャードは誰にでも、20 の手前から誘う。DAY2 までは誘わない', () => {
    expect(inviteOdds(base('f', 3), LANCE, true)).toBeGreaterThan(0);
    expect(inviteOdds(base('m', 3), LANCE, true)).toBe(0);
    expect(inviteOdds(base('m', 3), CELINE, true)).toBeGreaterThan(0);
    expect(inviteOdds(base('f', 3), CELINE, true)).toBe(0);
    expect(inviteOdds(base('m', 3), MIDO, true)).toBeGreaterThan(0);
    for (const id of [LANCE, CELINE, MIDO]) for (const g of ['m', 'f'] as const) expect(inviteOdds(base(g, 2), id, true)).toBe(0);
  });
});
