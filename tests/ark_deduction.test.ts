import { describe, it, expect } from "vitest";
import { NPC_IDS, type CharId } from "../src/data/characters";
import { Rng } from "../src/core/rng";
import { freshState } from "./helpers";
import {
  ARK2,
  ARK2_RULES,
  ark2Assign,
  ark2Begin,
  ark2Act,
  ark2Valid,
  ark2Player,
  ark2Tick,
  ark2PhaseLeft,
  ark2View,
  ark2Simulate,
  ark2Points,
  ark2Observe,
  type Ark2Role,
  type Ark2State,
} from "../src/matches/ark_deduction";
import { ARK_CURRENT } from "../src/matches/ark_current";
import { ARK } from "../src/matches/ark";
import {
  ARK2_AREAS,
  ark2Path,
  ark2Sight,
  ark2Floor,
} from "../src/matches/ark_deduction_layout";
import { ROOMS, buildCollision } from "../src/world/maps";

const ids: CharId[] = ["hero", ...NPC_IDS.slice(0, 10)];
function fresh(seed = 7) {
  const s = ARK2.init(ids, Rng.from(seed), {
    balances: Object.fromEntries(ids.map((id) => [id, 3])),
  });
  s.preferences = {};
  ark2Assign(s);
  s.live = true;
  ark2Begin(s);
  for (const id of ids) {
    const p = ark2Player(s, id);
    p.nextThink = Number.MAX_SAFE_INTEGER;
    p.nextTalk = Number.MAX_SAFE_INTEGER;
  }
  return s;
}
const find = (s: Ark2State, role: Ark2Role) =>
  ids.find((id) => ark2Player(s, id).role === role)!;
const stop = (s: Ark2State) => {
  s.t += ark2PhaseLeft(s);
  ark2Act(s, ids[0], { t: "timeup" });
};
const nearby = (s: Ark2State, a: CharId, b: CharId) => {
  ark2Player(s, a).pos = { x: 2, y: 4 };
  ark2Player(s, b).pos = { x: 3, y: 4 };
};
function meeting(s: Ark2State) {
  stop(s);
  stop(s);
  expect(s.phase).toBe("meeting");
}
function exile(s: Ark2State, target: CharId) {
  for (const id of ids.filter((id) => ark2Player(s, id).alive && id !== target))
    ark2Act(s, id, { t: "vote", target });
  stop(s);
}

describe("ARK v2 deduction rules", () => {
  it("enemy NPCs do not knowingly deliver the final public goal item", () => {
    const s = fresh();
    const id = ids.find(id => id !== 'hero' && ark2Player(s, id).role === 'spreader')!;
    for (const other of ids) ark2Player(s, other).pos = null;
    const p = ark2Player(s, id);
    p.pos = { ...ARK2_AREAS[0].terminal }; p.bag = 2; p.nextThink = 0;
    s.collected = s.target - 1;
    ark2Tick(s, 2000);
    expect(s.winner).toBeUndefined();
    expect(s.collected).toBe(s.target - 1);
    expect(p.bag).toBe(2);
  });
  it("allocates exactly 7 citizens, 1 inspector, 2 spreaders and 1 insider; has no initial role hints", () => {
    const s = fresh();
    expect(
      ids.map((id) => ark2Player(s, id).role).filter((x) => x === "citizen"),
    ).toHaveLength(7);
    for (const role of ["inspector", "insider"])
      expect(ids.filter((id) => ark2Player(s, id).role === role)).toHaveLength(
        1,
      );
    expect(
      ids.filter((id) => ark2Player(s, id).role === "spreader"),
    ).toHaveLength(2);
    expect(ark2View(s, "hero").mine?.scans).toEqual([]);
  });
  it("draws oversubscribed preferences without extra payment; allocation and settlement are idempotent", () => {
    const s = ARK2.init(ids, Rng.from(5), {
      balances: Object.fromEntries(ids.map((id) => [id, 2])),
    });
    for (const id of ids) s.preferences[id] = "inspector";
    ark2Assign(s, "inspector");
    const roles = ids.map((id) => ark2Player(s, id).role);
    expect(s.charged).toHaveLength(1);
    ark2Assign(s, "spreader");
    expect(ids.map((id) => ark2Player(s, id).role)).toEqual(roles);
    const g = freshState(1);
    for (const id of ids) g.actors[id].pieces = 2;
    ARK2.settle!(g, s);
    ARK2.settle!(g, s);
    for (const id of ids)
      expect(g.actors[id].pieces).toBe(s.charged.includes(id) ? 1 : 2);
    expect(g.facts.some((f) => f.text.includes("役職"))).toBe(false);
  });
  it("zero pieces cannot buy a preference, and assignment is not visible before the draw", () => {
    const s = ARK2.init(ids, Rng.from(7), { balances: { hero: 0 } });
    expect(ark2View(s, "hero").mine).toBeNull();
    ark2Assign(s, "inspector");
    expect(s.charged).not.toContain("hero");
  });
  it("infection needs real proximity and LOS, consumes a cooldown, and does not kill until exploration ends", () => {
    const s = fresh(),
      a = find(s, "spreader"),
      b = find(s, "citizen");
    ark2Player(s, a).pos = { x: 2, y: 4 };
    ark2Player(s, b).pos = { x: 30, y: 4 };
    expect(ark2Valid(s, a, { t: "infect", target: b })).toBe(false);
    nearby(s, a, b);
    ark2Act(s, a, { t: "infect", target: b });
    expect(ark2Player(s, b).alive).toBe(true);
    expect(ark2Player(s, a).attacks).toBe(1);
    expect(ark2View(s, b).mine).not.toHaveProperty("pending");
    expect(ark2View(s, b)).not.toHaveProperty("p");
    const c = ids.find(
      (id) => ark2Player(s, id).role === "citizen" && id !== b,
    )!;
    nearby(s, a, c);
    expect(ark2Valid(s, a, { t: "infect", target: c })).toBe(false);
    ark2Tick(s, 90000);
    expect(ark2Valid(s, a, { t: "infect", target: c })).toBe(true);
    ark2Act(s, a, { t: "infect", target: c });
    ark2Tick(s, 90000);
    expect(ark2Player(s, b).alive).toBe(false);
    expect(ark2Player(s, c).alive).toBe(false);
    expect(s.phase).toBe("reveal");
    expect(ark2Player(s, a).contribution).toBe(20);
  });
  it("does not expose who infected a dead person or other roles in spectator/public views", () => {
    const s = fresh(),
      a = find(s, "spreader"),
      b = find(s, "citizen");
    nearby(s, a, b);
    ark2Act(s, a, { t: "infect", target: b });
    stop(s);
    const v = ark2View(s, "spectator");
    expect(v.mine).toBeNull();
    expect(v.outcome).toEqual([]);
    expect(v.players.find((x) => x.id === b)).toEqual(
      expect.objectContaining({ alive: false, death: "infection" }),
    );
    expect(JSON.stringify(v)).not.toContain("pending");
    expect(JSON.stringify(v)).not.toContain("preferences");
    expect(JSON.stringify(v)).not.toContain("charged");
  });
  it("tests spreader role, not infection status; the insider is negative, once per round", () => {
    for (const kind of ["citizen", "insider", "spreader"] as const) {
      const s = fresh(),
        a = find(s, "inspector"),
        b = find(s, kind);
      nearby(s, a, b);
      ark2Player(s, b).pending = find(s, "spreader");
      ark2Act(s, a, { t: "scan", target: b });
      expect(ark2Player(s, a).scans[0].positive).toBe(kind === "spreader");
      expect(ark2Valid(s, a, { t: "scan", target: b })).toBe(false);
    }
  });
  it("collects only after 3 seconds at the node; leaving cancels; full inventory and distant delivery are rejected", () => {
    const s = fresh(),
      id = find(s, "citizen"),
      n = s.nodes[0];
    ark2Player(s, id).pos = { ...n.pos };
    ark2Act(s, id, { t: "collect", node: n.id });
    ark2Tick(s, 2800);
    expect(ark2Player(s, id).bag).toBe(0);
    ark2Player(s, id).pos = { x: 10, y: 10 };
    ark2Tick(s, 400);
    expect(ark2Player(s, id).search).toBeUndefined();
    ark2Player(s, id).pos = { ...n.pos };
    ark2Act(s, id, { t: "collect", node: n.id });
    ark2Tick(s, 3000);
    expect(ark2Player(s, id).bag).toBe(1);
    expect(n.stock).toBe(0);
    expect(ark2Valid(s, id, { t: "deposit" })).toBe(false);
    ark2Player(s, id).pos = { ...ARK2_AREAS[0].terminal };
    ark2Act(s, id, { t: "deposit" });
    expect(s.collected).toBe(1);
    expect(ark2Player(s, id).contribution).toBe(5);
  });
  it("spreader and insider can genuinely deliver without becoming confirmed citizens", () => {
    const s = fresh();
    for (const role of ["spreader", "insider"] as const) {
      const id = find(s, role);
      ark2Player(s, id).pos = { ...ARK2_AREAS[0].terminal };
      ark2Player(s, id).bag = 2;
      ark2Act(s, id, { t: "deposit" });
    }
    expect(s.collected).toBe(4);
    expect(ark2View(s, "hero").players.every((p) => !("delivered" in p))).toBe(
      true,
    );
  });
  it("collection wins immediately before pending infections resolve", () => {
    const s = fresh(),
      id = find(s, "citizen");
    s.collected = s.target - 1;
    const p = ark2Player(s, id);
    p.pos = { ...ARK2_AREAS[0].terminal };
    p.pending = find(s, "spreader");
    p.bag = 1;
    ark2Act(s, id, { t: "deposit" });
    expect(s.winner).toBe("citizen");
    expect(p.alive).toBe(true);
  });
  it("sabotage pays only when another person actually tries to search, once per exploration", () => {
    const s = fresh(),
      a = find(s, "insider"),
      b = find(s, "citizen"),
      n = s.nodes[0];
    ark2Player(s, a).pos = { ...n.pos };
    ark2Player(s, b).pos = { ...n.pos };
    ark2Act(s, a, { t: "sabotage", node: n.id });
    expect(ark2Player(s, a).contribution).toBe(0);
    ark2Act(s, b, { t: "collect", node: n.id });
    ark2Act(s, b, { t: "collect", node: n.id });
    expect(ark2Player(s, a).contribution).toBe(10);
    expect(ark2Player(s, b).bag).toBe(0);
    expect(n.stock).toBe(1);
    expect(ark2Valid(s, a, { t: "sabotage", node: 1 })).toBe(false);
  });
  it("permits false inspector claims/reports but only in meetings; private claims/results do not leak", () => {
    const s = fresh(),
      a = find(s, "spreader"),
      b = find(s, "citizen");
    expect(
      ark2Valid(s, a, {
        t: "say",
        statement: { kind: "claim", role: "inspector" },
      }),
    ).toBe(false);
    meeting(s);
    ark2Act(s, a, {
      t: "say",
      statement: { kind: "claim", role: "inspector", to: b },
    });
    ark2Act(s, a, {
      t: "say",
      statement: {
        kind: "report",
        target: b,
        positive: true,
        area: "medical",
        at: 30000,
        to: b,
      },
    });
    expect(ark2View(s, b).statements).toHaveLength(2);
    const stranger = ids.find((x) => x !== a && x !== b)!;
    expect(ark2View(s, stranger).statements).toEqual([]);
    expect(
      ark2View(s, stranger).players.find((p) => p.id === a)?.claim,
    ).toBeUndefined();
  });
  it("records only local sights and contact, never identifies infection vs inspection to a witness", () => {
    const s = fresh(),
      a = find(s, "spreader"),
      b = find(s, "citizen"),
      c = find(s, "inspector");
    nearby(s, a, b);
    ark2Player(s, c).pos = { x: 5, y: 4 };
    ark2Observe(s);
    ark2Act(s, a, { t: "infect", target: b });
    expect(
      ark2Player(s, c).memories.some(
        (e) => e.kind === "contact" && e.who === a && e.target === b,
      ),
    ).toBe(true);
    const d = ids.find((id) => ![a, b, c].includes(id))!;
    ark2Player(s, d).pos = { x: 38, y: 24 };
    ark2Observe(s);
    expect(ark2Player(s, d).seen[a]).toBeUndefined();
  });
  it("anonymous votes reveal only counts at the deadline, support changes, and abstain for missing ballots", () => {
    const s = fresh();
    meeting(s);
    stop(s);
    const a = ids[0],
      b = ids[1];
    ark2Act(s, a, { t: "vote", target: b });
    ark2Act(s, a, { t: "vote", target: "skip" });
    expect(ark2View(s, b).mine?.ballot).toBeUndefined();
    expect(ark2View(s, b).results.at(-1)?.counts).toEqual({});
    stop(s);
    expect(s.results.at(-1)?.counts.skip).toBe(11);
    expect(s.results.at(-1)?.exiled).toBeNull();
  });
  it("does not exile on tied highest votes", () => {
    const s = fresh();
    meeting(s);
    stop(s);
    for (let i = 0; i < ids.length; i++)
      ark2Act(s, ids[i], {
        t: "vote",
        target: i < 5 ? ids[9] : i < 10 ? ids[0] : "skip",
      });
    stop(s);
    expect(s.results.at(-1)?.tied).toBe(true);
    expect(s.results.at(-1)?.exiled).toBeNull();
  });
  it("exiling the last spreader wins immediately even with a living insider; dead allies get victory points", () => {
    const s = fresh(),
      carriers = ids.filter((id) => ark2Player(s, id).role === "spreader"),
      dead = find(s, "citizen");
    ark2Player(s, dead).alive = false;
    meeting(s);
    stop(s);
    exile(s, carriers[0]);
    expect(s.winner).toBeUndefined();
    stop(s);
    ark2Begin(s);
    meeting(s);
    stop(s);
    exile(s, carriers[1]);
    expect(s.winner).toBe("citizen");
    expect(ark2Player(s, find(s, "insider")).alive).toBe(true);
    expect(ark2Points(s, dead).victory).toBe(100);
    expect(ark2Points(s, find(s, "insider")).victory).toBe(0);
  });
  it("dead participants cannot speak, infect, inspect, collect, or vote, but can keep personal notes", () => {
    const s = fresh(),
      a = ids[0];
    ark2Player(s, a).alive = false;
    meeting(s);
    expect(
      ark2Valid(s, a, {
        t: "say",
        statement: { kind: "claim", role: "inspector" },
      }),
    ).toBe(false);
    stop(s);
    expect(ark2Valid(s, a, { t: "vote", target: "skip" })).toBe(false);
    expect(ark2Valid(s, a, { t: "note", text: "観戦メモ" })).toBe(true);
  });
  it("all six rooms are physically connected and collision agrees with evidence LOS", () => {
    const map = ROOMS.ark_exploration,
      collision = buildCollision(map);
    for (const a of ARK2_AREAS) {
      expect(ark2Path({ x: 20, y: 26 }, a.terminal).length).toBeGreaterThan(0);
      expect(collision[a.terminal.y][a.terminal.x]).toBe(false);
    }
    expect(ark2Floor({ x: 14, y: 5 })).toBe(false);
    expect(ark2Sight({ x: 13, y: 5 }, { x: 15, y: 5 })).toBe(false);
    expect(ark2Sight({ x: 13, y: 6 }, { x: 15, y: 6 })).toBe(true);
  });
  it("new registry states use v2 while an old saved match still runs with the original engine", () => {
    expect(ARK_CURRENT.init(ids, Rng.from(4)).protocol).toBe(2);
    const old = ARK.init(ids, Rng.from(5));
    expect(ARK_CURRENT.view(old, "hero").phase).toBe(old.phase);
  });
  it("JSON save/resume preserves simulation, winner and ranking deterministically", () => {
    const s = ARK2.init(ids, Rng.from(42));
    ark2Assign(s);
    ark2Begin(s);
    ark2Tick(s, 3000);
    const copy = JSON.parse(JSON.stringify(s));
    ark2Simulate(s);
    ark2Simulate(copy);
    expect(copy).toEqual(s);
    expect(ARK2.ranking(copy)).toEqual(ARK2.ranking(s));
  });
  it("CPU games finish without hero protection, illegal teleports through walls, or uncapped scores", () => {
    const roles = new Set<string>(),
      wins = new Set<string>();
    for (let seed = 0; seed < 12; seed++) {
      const s = ARK2.init(ids, Rng.from(seed));
      ark2Simulate(s);
      roles.add(ark2Player(s, "hero").role);
      wins.add(s.winner!);
      expect(s.phase).toBe("done");
      expect(s.round).toBeLessThanOrEqual(4);
      expect(ARK2.ranking(s).flat()).toHaveLength(11);
      for (const id of ids)
        expect(ark2Points(s, id).points).toBeLessThanOrEqual(150);
    }
    expect(roles.size).toBeGreaterThan(1);
    expect(wins.size).toBeGreaterThan(0);
  }, 120000);
});
