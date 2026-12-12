/**
 * PANDEMIC ARK：脱落した主人公は探索を見られないので、10 秒数えて死亡発表まで早送りする（2026-12-11 本人）。
 * 早送りは自動対戦（ark2Simulate）と同じ歩き方。生きている主人公の探索は早送りしない。
 */
import { describe, expect, it } from "vitest";
import { NPC_IDS, type CharId } from "../src/data/characters";
import { Rng } from "../src/core/rng";
import { ARK2, ark2Assign, ark2Begin, ark2Player, ark2SkipExplore } from "../src/matches/ark_deduction";

const ids: CharId[] = ["hero", ...NPC_IDS.slice(0, 10)];
function fresh(seed: number) {
  const s = ARK2.init(ids, Rng.from(seed), { balances: Object.fromEntries(ids.map((id) => [id, 3])) });
  s.preferences = {};
  ark2Assign(s);
  s.live = true;
  ark2Begin(s);
  return s;
}

describe("ARK：脱落した主人公の探索の早送り", () => {
  it("生きている主人公の探索は早送りしない", () => {
    const s = fresh(3);
    expect(s.phase).toBe("explore");
    const t0 = s.t;
    expect(ark2SkipExplore(s)).toBe(false);
    expect(s.t).toBe(t0);
  });
  it("脱落していれば、NPC が探索して物資を集め、死亡発表まで進む", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = fresh(seed);
      const hero = ark2Player(s, "hero");
      hero.alive = false;
      hero.death = "exile";
      hero.pos = null;
      const before = s.collected;
      const t0 = s.t;
      expect(ark2SkipExplore(s)).toBe(true);
      expect(s.phase === "reveal" || s.phase === "done").toBe(true);
      expect(s.t - t0).toBeGreaterThan(60_000);
      expect(s.collected + ids.reduce((a, id) => a + ark2Player(s, id).bag, 0)).toBeGreaterThan(before);
    }
  });
});
