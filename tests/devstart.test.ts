import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { useNewDay1 } from '../src/core/day1proto';
import { freshState } from './helpers';

describe('開発メニューの開始地点：新しい DAY1 から DAY2 まで自動で進められる', () => {
  for (const [day, phase] of [[1, 'reward'], [1, 'house'], [1, 'prison'], [2, 'morning'], [2, 'main'], [2, 'house'], [2, 'night']] as const) {
    it(`DAY${day} ${phase}`, async () => {
      let ok = false;
      for (let seed = 1; seed < 8 && !ok; seed++) {
        const s = useNewDay1(freshState(seed));
        s.flags.introDone = true;
        s.phase = 'morning';
        ok = await autoAdvance(s, day, phase, { free: false });
        if (ok) expect(s.day).toBe(day);
      }
      expect(ok).toBe(true);
    }, 60000);
  }
});

describe('DAY1 → DAY2 の通し（自動対戦）：脱落・翌日への移行', () => {
  it('DAY2 の朝には DAY1 の脱落者がいて、生存者は翌日のクラウン・マッチまで棟の割り当てが続き、同盟から脱落者が外れている', async () => {
    const { joinAlliance, allianceOf } = await import('../src/core/bonds');
    const { rel } = await import('../src/core/state');
    for (let seed = 1; seed < 10; seed++) {
      const s = useNewDay1(freshState(seed));
      s.flags.introDone = true;
      s.phase = 'morning';
      // 全員が誰かと同盟を組んでいる状態にしておく（2 人ずつ）
      const ids = Object.keys(s.actors).filter((x) => x !== 'hero');
      for (let i = 0; i + 1 < ids.length; i += 2) { Object.assign(rel(s, ids[i + 1] as never, ids[i] as never), { trust: 90, like: 70, wary: 0, hostility: 0 }); joinAlliance(s, ids[i] as never, ids[i + 1] as never); }
      const ok = await autoAdvance(s, 2, 'morning', { free: false });
      if (!ok) continue;
      const out = Object.values(s.actors).filter((a) => !a.alive);
      expect(out.length).toBeGreaterThanOrEqual(1);
      for (const a of out) expect(allianceOf(s, a.id)).toBeUndefined();
      // 負けた人は奈落棟のまま翌日のクラウン・マッチまで過ごす（2026-12-01 本人の決定。棟は混ざらない）
      for (const a of Object.values(s.actors).filter((x) => x.alive)) expect(['living', 'prison']).toContain(a.house);
      expect(s.history[0].eliminated.length).toBe(out.length);
      return;
    }
    throw new Error('DAY2 まで進む大会が作れなかった');
  }, 60000);

  it('主人公が脱落した大会では、自動対戦が止まり（false）、主人公の同盟・依頼が片づく', async () => {
    const { joinAlliance, allianceOf, makeRequest, requests } = await import('../src/core/bonds');
    const { rel } = await import('../src/core/state');
    for (let seed = 1; seed < 60; seed++) {
      const s = useNewDay1(freshState(seed));
      s.flags.introDone = true;
      s.phase = 'morning';
      const K = 'npc_02_kanzaki';
      Object.assign(rel(s, K, 'hero'), { trust: 90, like: 70, wary: 0, hostility: 0 });
      joinAlliance(s, 'hero', K);
      makeRequest(s, 'hero', K, 'intro', 'npc_07_tachibana', 0);
      const ok = await autoAdvance(s, 2, 'night', { free: false });
      if (ok || s.actors.hero.alive) continue;
      expect(allianceOf(s, 'hero')).toBeUndefined();
      expect(requests(s).every((q) => q.status !== 'pending' || q.client !== 'hero')).toBe(true);
      return;
    }
  }, 120000);
});
