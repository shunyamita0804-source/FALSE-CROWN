import { describe, expect, it } from "vitest";
import { Rng } from "../src/core/rng";
import { NPC_IDS, type CharId } from "../src/data/characters";
import {
  ARK,
  ARK_DURATION_MS,
  ARK_AP,
  ARK_MOVE_END_MS,
  ARK_LOCK_START_MS,
  arkCanEnter,
  arkEnter,
  arkTick,
  arkOrder,
  type ArkState,
} from "../src/matches/ark";
import { ARK_HUB, ARK_KEYS, ARK_ROOMS } from "../src/matches/ark_places";
import { ROOMS, buildCollision, doorApproach } from "../src/world/maps";
import { findPath } from "../src/world/path";

const players: CharId[] = ["hero", ...NPC_IDS.slice(0, 10)];
const fresh = (seed = 7) =>
  ARK.init(players, Rng.from(seed), { priority: [...players].reverse() });
function movement(s: ArkState) {
  s.live = true;
  s.t = 60_000;
  s.phase = "move";
}

describe("PANDEMIC ARK", () => {
  it("starts with two carriers and one truthful, private hint for every participant", () => {
    const s = fresh();
    expect(s.players).toHaveLength(11);
    expect(players.filter((id) => s.p[id].initial)).toHaveLength(2);
    for (const id of players) {
      const v = ARK.view(s, id);
      expect(v.mine!.evidence).toHaveLength(1);
      const e = v.mine!.evidence[0];
      expect(e.who).not.toBe(id);
      expect(e.infected).toBe(s.p[e.who].infected);
      expect(v.outcome).toEqual([]);
      expect(v.ranking).toBeNull();
      expect(v).not.toHaveProperty("p");
      v.mine!.evidence.length = 0;
      expect(s.p[id].evidence).toHaveLength(1);
    }
    expect(ARK.view(s, "spectator").mine).toBeNull();
  });

  it("enforces room capacity, AP and the movement phase for all players", () => {
    const s = fresh();
    expect(arkEnter(s, "hero", "monitor")).toBe(false);
    movement(s);
    expect(arkEnter(s, "hero", "monitor")).toBe(true);
    expect(arkEnter(s, players[1], "monitor")).toBe(true);
    expect(arkCanEnter(s, players[2], "monitor")).toBe(false);
    expect(s.p.hero.ap).toBe(ARK_AP - 1);
    expect(arkEnter(s, "hero", null)).toBe(true);
    expect(s.p.hero.ap).toBe(ARK_AP - 1);
    expect(arkEnter(s, players[2], "monitor")).toBe(true);
    s.p.hero.ap = 0;
    expect(arkEnter(s, "hero", "medical")).toBe(false);
  });

  it("shelter is one round per match, including after leaving it", () => {
    const s = fresh();
    movement(s);
    expect(arkEnter(s, "hero", "shelter")).toBe(true);
    expect(arkEnter(s, "hero", null)).toBe(true);
    expect(arkEnter(s, "hero", "shelter")).toBe(false);
  });

  it("lock only prevents entry and opens during the last 15 seconds", () => {
    const s = fresh();
    movement(s);
    arkEnter(s, "hero", "medical");
    expect(ARK.validate(s, "hero", { t: "lock" })).toBe(false);
    s.t = ARK_LOCK_START_MS;
    ARK.submit(s, "hero", { t: "lock" });
    expect(arkCanEnter(s, players[1], "medical")).toBe(false);
    expect(arkEnter(s, "hero", null)).toBe(true);
    expect(ARK.validate(s, "hero", { t: "lock" })).toBe(false);
  });

  it("scan records current status privately, costs AP and cannot be repeated", () => {
    const s = fresh();
    movement(s);
    arkEnter(s, "hero", "monitor");
    ARK.submit(s, "hero", { t: "scan", target: players[1] });
    expect(s.p.hero.ap).toBe(ARK_AP - 2);
    expect(s.p.hero.evidence.at(-1)).toMatchObject({
      who: players[1],
      infected: s.p[players[1]].infected,
      source: "scan",
      round: 1,
    });
    expect(ARK.validate(s, "hero", { t: "scan", target: players[2] })).toBe(
      false,
    );
    expect(ARK.view(s, players[2]).mine!.evidence).toHaveLength(1);
  });

  it("NPC invitations never move the human player without a choice", () => {
    const s = fresh();
    s.live = true;
    ARK.submit(s, players[1], {
      t: "signal",
      kind: "invite",
      target: "hero",
      room: "medical",
    });
    expect(s.p.hero.intent).toBeNull();
    arkTick(s, 119000);
    expect(s.p.hero.room).toBeNull();
  });

  it("each medical occupant gets exactly one material at resolution", () => {
    const s = fresh();
    movement(s);
    arkEnter(s, "hero", "medical");
    arkTick(s, ARK_MOVE_END_MS - s.t);
    expect(s.p.hero.materials).toBe(1);
    arkTick(s, 9000);
    expect(s.p.hero.materials).toBe(1);
  });

  it("exposure is simultaneous, shelter is safe and new infection cannot cascade", () => {
    const s = fresh();
    movement(s);
    for (const id of players) {
      s.p[id].initial = false;
      s.p[id].infected = false;
      s.p[id].room = "isolation";
      s.p[id].nextThink = 1e9;
      s.p[id].nextTalk = 1e9;
    }
    s.p[players[1]].infected = true;
    s.p[players[1]].initial = true;
    s.p.hero.room = "shelter";
    s.openRooms = ["shelter", "isolation"];
    arkTick(s, ARK_MOVE_END_MS - s.t);
    expect(s.p.hero.infected).toBe(false);
    expect(s.p[players[1]].infections).toBeLessThanOrEqual(9);
    expect(
      players
        .filter((id) => id !== players[1])
        .every((id) => s.p[id].infections === 0),
    ).toBe(true);
  });

  it("two materials reserve isolation, consume once, and produce a final solo clear", () => {
    const s = fresh();
    movement(s);
    s.p.hero.infected = true;
    s.p.hero.materials = 2;
    ARK.submit(s, "hero", { t: "cure" });
    expect(arkCanEnter(s, "hero", "medical")).toBe(false);
    ARK.submit(s, "hero", { t: "timeup" });
    expect(s.phase).toBe("done");
    expect(s.p.hero).toMatchObject({
      success: true,
      infected: false,
      cure: true,
      materials: 0,
    });
    expect(s.p.hero.escaped).toBe(false);
    const copy = structuredClone(s);
    arkTick(s, 5000);
    expect(s).toEqual(copy);
  });

  it("material transfers are local, atomic and reject invalid amounts", () => {
    const s = fresh();
    movement(s);
    s.p.hero.materials = 2;
    s.p.hero.room = "medical";
    s.p[players[1]].room = "monitor";
    expect(
      ARK.validate(s, "hero", { t: "trade", target: players[1], amount: 1 }),
    ).toBe(false);
    s.p[players[1]].room = "medical";
    expect(
      ARK.validate(s, "hero", { t: "trade", target: players[1], amount: -1 }),
    ).toBe(false);
    ARK.submit(s, "hero", { t: "trade", target: players[1], amount: 1 });
    expect(s.p.hero.materials).toBe(1);
    expect(s.p[players[1]].materials).toBe(1);
    expect(
      ARK.validate(s, "hero", { t: "trade", target: players[1], amount: 1 }),
    ).toBe(false);
  });

  it("round closures leave two facilities and a lounge, then only pod and isolation", () => {
    const s = fresh();
    s.live = true;
    arkTick(s, 200_000);
    expect(s.round).toBe(2);
    expect(s.openRooms).toHaveLength(3);
    expect(s.results[0].closed).toHaveLength(2);
    arkTick(s, 200_000);
    expect(s.round).toBe(3);
    expect(s.openRooms).toEqual(["pod", "isolation"]);
    expect(
      s.players.every((id) => s.p[id].room === null && s.p[id].ap === ARK_AP),
    ).toBe(true);
  });

  it("JSON save/resume preserves RNG, claims, progress and final ranking", () => {
    const s = fresh();
    arkTick(s, 261_400);
    const restored: ArkState = JSON.parse(JSON.stringify(s));
    arkTick(s, ARK_DURATION_MS);
    arkTick(restored, ARK_DURATION_MS);
    expect(restored).toEqual(s);
    expect(arkOrder(s)).toEqual(arkOrder(restored));
    expect(new Set(arkOrder(s)).size).toBe(11);
  });

  it("100 CPU matches terminate with a complete ranking and bounded occupancy", () => {
    let heroCarrier = 0;
    for (let seed = 0; seed < 100; seed++) {
      const s = fresh(seed);
      if (s.p.hero.initial) heroCarrier++;
      ARK.submit(s, players[0], { t: "sim" });
      expect(s.phase).toBe("done");
      expect(s.t).toBe(600000);
      expect(ARK.ranking(s).flat()).toHaveLength(11);
      expect(ARK.scores(s)[arkOrder(s)[0]]).toBe(11);
      for (const key of ARK_KEYS)
        expect(
          s.players.filter((id) => s.p[id].room === key).length,
        ).toBeLessThanOrEqual(ARK_ROOMS[key].capacity);
    }
    expect(heroCarrier).toBeGreaterThan(0);
    expect(heroCarrier).toBeLessThan(40);
  });
});

describe("ARK physical venue", () => {
  it("reuses the reception door and has reciprocal links and walkable approach points", () => {
    const reception = ROOMS.reception.doors.find((d) => d.id === "to_ark")!;
    expect(reception.to).toBe(ARK_HUB);
    for (const id of [ARK_HUB, ...ARK_KEYS.map((key) => ARK_ROOMS[key].id)]) {
      const room = ROOMS[id];
      const grid = buildCollision(room, {});
      for (const door of room.doors) {
        const opposite = ROOMS[door.to].doors.find(
          (d) => d.id === door.toDoor,
        )!;
        expect(opposite?.to).toBe(id);
        for (const tile of doorApproach(room, door))
          expect(grid[tile.y][tile.x]).toBe(false);
      }
      const origin = doorApproach(room, room.doors[0])[0];
      for (const ins of room.inspects)
        expect(
          findPath(grid, origin, { x: ins.x, y: ins.y }, new Set()),
        ).not.toBeNull();
    }
  });
});
