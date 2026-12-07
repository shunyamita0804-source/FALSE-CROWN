import { describe, it, expect, afterEach } from "vitest";
import { freshState } from "./helpers";
import { NPC_IDS } from "../src/data/characters";
import { resumeArkReceptionRoute } from "../src/world/ark_reception";
import {
  recState,
  QUEUE_TILES,
  RECEPTION,
  setDeskSession,
  tickReception,
} from "../src/world/reception";
import { placeIn, moveActor, speedOf } from "../src/world/sim";
import { setReceptionCounter } from "../src/world/furniture";
afterEach(() => setDeskSession(false));
describe("ARK receipt queue resumption", () => {
  for (const head of NPC_IDS.slice(0, 6))
    it(`a stale outside queue head ${head} reaches the real counter and receives the tablet`, () => {
      const s = freshState(42);
      s.day = 2;
      s.phase = "rules";
      setReceptionCounter(true);
      setDeskSession(true);
      const queued = [head, ...NPC_IDS.filter((id) => id !== head).slice(0, 2)];
      // The first reservation survives DAY1/saving, but its previous route has already ended.
      placeIn(s, head, "main_arena", { x: 20, y: 12 });
      for (const id of queued) {
        s.actors[id].goal = {
          kind: "goto",
          room: RECEPTION,
          note: "reception",
          until: s.simTime + 600000,
        };
        s.actors[id].path = [];
        s.actors[id].route = [];
      }
      placeIn(s, queued[1], RECEPTION, QUEUE_TILES[1]);
      placeIn(s, queued[2], RECEPTION, QUEUE_TILES[2]);
      recState(s).queue = [...queued];
      expect(s.actors[head].route).toEqual([]);
      for (let i = 0; i < 1800 && !s.flags[`rcp:2:${head}`]; i++) {
        s.simTime += 100;
        tickReception(s, 100);
        for (const id of queued)
          if (s.actors[id].pos.room !== RECEPTION) {
            resumeArkReceptionRoute(s, id);
            moveActor(s, s.actors[id], 100, speedOf(id));
          }
      }
      expect(s.flags[`rcp:2:${head}`]).toBe(true);
      expect(s.actors[head].pos.room).toBe(RECEPTION);
    });
});

describe("ARK single-occupancy receipt", () => {
  it("reserves the room for an incoming person and until the recipient has left", async () => {
    const { arkReceiptBusy } = await import("../src/world/ark_reception");
    const s = freshState(42),
      npc = NPC_IDS[0];
    s.day = 2;
    for (const a of Object.values(s.actors)) {
      a.goal = undefined;
      placeIn(s, a.id, "main_arena");
    }
    expect(arkReceiptBusy(s, "hero")).toBe(false);
    s.actors[npc].goal = {
      kind: "goto",
      room: "reception",
      note: "reception",
      until: 10000,
    };
    expect(arkReceiptBusy(s, "hero")).toBe(true);
    placeIn(s, npc, "reception");
    s.flags[`arkTablet:2:${npc}`] = true;
    expect(arkReceiptBusy(s, "hero")).toBe(true);
    placeIn(s, npc, "main_arena");
    expect(arkReceiptBusy(s, "hero")).toBe(false);
  });
});
