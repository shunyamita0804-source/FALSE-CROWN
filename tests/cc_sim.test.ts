import { describe, it, expect } from "vitest";
import {
  CC,
  ccAi,
  ccTick,
  ccSubmit,
  ccValid,
  ccNpcMove,
  type CcState,
} from "../src/matches/cc";
import { Rng } from "../src/core/rng";
import {
  NPCS,
  NPC_BY_ID,
  POOL_IDS,
  NEUTRAL_PERSONALITY,
  type CharId,
} from "../src/data/characters";
import type { AiCtx } from "../src/matches/types";
import { writeFileSync } from "node:fs";
const context = (id: CharId, rng: Rng): AiCtx =>
  ({
    self: id,
    stats: NPC_BY_ID[id as keyof typeof NPC_BY_ID]?.stats ?? NPCS[0].stats,
    personality:
      NPC_BY_ID[id as keyof typeof NPC_BY_ID]?.personality ??
      NEUTRAL_PERSONALITY,
    rng,
    noise: 10,
    depth: 2,
    memoryLoss: 0,
    relation: () => ({
      like: 0,
      trust: 50,
      wary: 0,
      debt: 0,
      hostility: 0,
      threat: 0,
    }),
    allies: [],
    friendship: () => 40,
  }) as AiCtx;
describe("CROWN CHASE CPU integration", () => {
  it("finishes complete matches without illegal actions, duplicated points or missing ranks", () => {
    const total = Number(process.env.CC_SIM ?? 3);
    let crowns = 0,
      breaks = 0,
      devices = 0,
      downs = 0;
    const winners = new Set<CharId>();
    for (let seed = 0; seed < total; seed++) {
      const ids: CharId[] = [
        "hero",
        ...Rng.from(seed + 10)
          .shuffle([...POOL_IDS])
          .slice(0, 8),
      ];
      let s = CC.init(ids, Rng.from(seed));
      const rng = Rng.from(seed + 9000);
      let frames = 0;
      const seen = new Set<string>();
      while (!CC.done(s) && frames++ < 5000) {
        const before = s.phase;
        for (const id of ids) {
          if (CC.done(s)) break;
          const m = ccAi(s, id, context(id, rng));
          if (!ccValid(s, id, m))
            throw Error(`${seed}:${s.phase}:${JSON.stringify(m)}`);
          ccSubmit(s, id, m);
        }
        if (s.phase === "battle") for (const id of ids) ccNpcMove(s, id, 500);
        ccTick(s, before === "forming" ? 2000 : 500);
        for (const event of s.log) {
          const key = `${event.t}:${event.kind}:${event.who ?? ""}:${event.team ?? ""}`;
          if (!seen.has(key)) {
            seen.add(key);
            if (event.kind === "crystal") breaks++;
            if (event.kind === "device") devices++;
            if (event.kind === "down") downs++;
          }
        }
        if (frames % 97 === 0) s = JSON.parse(JSON.stringify(s)) as CcState;
      }
      expect(
        s.phase,
        `seed ${seed}, ${s.phase}, ${JSON.stringify(s.groups)}`,
      ).toBe("done");
      expect(s.history).toHaveLength(3);
      expect(CC.ranking(s).flat()).toHaveLength(9);
      expect(new Set(CC.ranking(s).flat()).size).toBe(9);
      expect(s.players.every((id) => Number.isInteger(s.scores[id]))).toBe(
        true,
      );
      for (const h of s.history) {
        expect(h.points.reduce((a, b) => a + b, 0) % 10).toBe(0);
        expect(h.shares.flat().reduce((a, b) => a + b, 0)).toBe(
          h.points.reduce((a, b) => a + b, 0),
        );
      }
      crowns += s.history.reduce(
        (n, h) => n + h.points.reduce((a, b) => a + b, 0) / 10,
        0,
      );
      winners.add(CC.ranking(s)[0][0]);
    }
    if (process.env.CC_REPORT)
      writeFileSync(
        process.env.CC_REPORT,
        JSON.stringify(
          {
            matches: total,
            crowns,
            breaks,
            devices,
            downs,
            winners: [...winners],
          },
          null,
          2,
        ),
      );
    if (total >= 20) expect(winners.size).toBeGreaterThan(1);
    expect(crowns).toBeGreaterThan(0);
  }, 3600000);
});
