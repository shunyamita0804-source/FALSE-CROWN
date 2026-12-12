import { it, expect } from "vitest";
import { newGame, aliveIds } from "../src/core/state";
import { newSlot, runToEndWatched } from "../src/core/runner";
import { CC, type CcState } from "../src/matches/cc";
it("completes through the shared runner, rotating actors instead of repeating the first player", () => {
  const g = newGame({
    gender: "m",
    name: "確認",
    difficulty: "normal",
    seed: 552,
  });
  g.day = 4;
  const ids = aliveIds(g).slice(0, 9);
  const slot = newSlot(g, "cc", ids, "main");
  let actions = 0;
  runToEndWatched(g, slot, () => {
    actions++;
  });
  expect(CC.done(slot.state as CcState)).toBe(true);
  expect(actions).toBeLessThan(60000);
  expect((slot.state as CcState).history).toHaveLength(3);
}, 120000);
