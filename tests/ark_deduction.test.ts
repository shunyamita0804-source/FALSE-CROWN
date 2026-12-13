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
  ARK2_POINTS,
  ark2Observe,
  ark2UpgradeMap,
  type Ark2Role,
  type Ark2State,
} from "../src/matches/ark_deduction";
import { ARK_CURRENT } from "../src/matches/ark_current";
import { ARK } from "../src/matches/ark";
import {
  ARK2_AREAS,
  ARK2_DEPOSITS,
  ark2Start,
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
  ark2Player(s, a).pos = { x: 4, y: 12 };
  ark2Player(s, b).pos = { x: 5, y: 12 };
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
    const id = ids.find(
      (id) => id !== "hero" && ark2Player(s, id).role === "spreader",
    )!;
    for (const other of ids) ark2Player(s, other).pos = null;
    const p = ark2Player(s, id);
    p.pos = { ...ARK2_DEPOSITS[0].terminal };
    p.bag = 2;
    p.nextThink = 0;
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
    ark2Player(s, a).pos = { x: 4, y: 12 };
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
    ark2Player(s, id).pos = { ...ARK2_DEPOSITS[0].terminal };
    ark2Act(s, id, { t: "deposit" });
    expect(s.collected).toBe(1);
    expect(ark2Player(s, id).contribution).toBe(5);
  });
  it("spreader and insider can genuinely deliver without becoming confirmed citizens", () => {
    const s = fresh();
    for (const role of ["spreader", "insider"] as const) {
      const id = find(s, role);
      ark2Player(s, id).pos = { ...ARK2_DEPOSITS[0].terminal };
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
    p.pos = { ...ARK2_DEPOSITS[0].terminal };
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
      b = ids.find((id) => id !== a && ark2Player(s, id).role === "spreader")!;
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
    ark2Player(s, c).pos = { x: 5, y: 11 };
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
    expect(ark2Points(s, dead).victory).toBe(ARK2_POINTS.victory);
    expect(ark2Points(s, find(s, "insider")).victory).toBe(0);
    // 2026-12-11 本人：勝利点は下げ、長く生き残ると数点。最初から死んでいた人は生存 0、2 ラウンド目まで生きた人は 2×3
    expect(ark2Points(s, dead).survival).toBe(0);
    expect(ark2Points(s, find(s, "insider")).survival).toBe(2 * ARK2_POINTS.perRound);
  });
  it("2026-12-11: a hard-working member of the losing side can outrank an idle winner", () => {
    const s = fresh(),
      idle = find(s, "citizen"),
      worker = ids.find((id) => ark2Player(s, id).role === "spreader")!;
    ark2Player(s, idle).alive = false;
    ark2Player(s, idle).deathRound = 1;
    ark2Player(s, idle).contribution = 0;
    ark2Player(s, idle).votePoints = 0;
    ark2Player(s, worker).contribution = 30;
    ark2Player(s, worker).votePoints = 10;
    s.round = 3;
    s.winner = "citizen";
    expect(ARK2_POINTS.victory).toBe(40);
    expect(ark2Points(s, idle).points).toBe(40);
    expect(ark2Points(s, worker).points).toBe(30 + 10 + 3 * ARK2_POINTS.perRound);
    expect(ark2Points(s, worker).points).toBeGreaterThan(ark2Points(s, idle).points);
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
  it("all seven rooms are physically connected and collision agrees with evidence LOS", () => {
    const map = ROOMS.ark_exploration,
      collision = buildCollision(map);
    for (const a of ARK2_AREAS) {
      expect(ark2Path(ark2Start(0), a.terminal).length).toBeGreaterThan(0);
      expect(collision[a.terminal.y][a.terminal.x]).toBe(false);
    }
    expect(ark2Floor({ x: 7, y: 14 })).toBe(false);
    expect(ark2Sight({ x: 6, y: 15 }, { x: 17, y: 15 })).toBe(false);
    expect(ark2Sight({ x: 4, y: 12 }, { x: 8, y: 12 })).toBe(true);
  });
  it("new registry states use the chase version (12-13), v2 only on request, and old saved matches still run with their original engine", () => {
    expect(ARK_CURRENT.init(ids, Rng.from(4)).protocol).toBe(3);
    const v2 = ARK_CURRENT.init(ids, Rng.from(4), { chase: false });
    expect(v2.protocol).toBe(2);
    expect(ARK_CURRENT.view(v2, "hero").phase).toBe(v2.phase);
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
    const sample: {
      winner: string;
      reason: string;
      round: number;
      collected: number;
    }[] = [];
    for (let seed = 0; seed < 12; seed++) {
      const s = ARK2.init(ids, Rng.from(seed));
      ark2Simulate(s);
      roles.add(ark2Player(s, "hero").role);
      wins.add(s.winner!);
      sample.push({
        winner: s.winner!,
        reason: s.reason!,
        round: s.round,
        collected: s.collected,
      });
      expect(s.phase).toBe("done");
      expect(s.round).toBeLessThanOrEqual(4);
      expect(ARK2.ranking(s).flat()).toHaveLength(11);
      for (const id of ids)
        expect(ark2Points(s, id).points).toBeLessThanOrEqual(150);
    }
    console.log("ARK B CPU sample", JSON.stringify(sample));
    expect(roles.size).toBeGreaterThan(1);
    expect(wins.size).toBeGreaterThan(0);
  }, 120000);
});

describe("ARK field polish", () => {
  it("cooperative caches require two active participants and award two items to each", () => {
    const s = fresh(),
      n = s.nodes.find((n) => n.people === 2 && n.stock > 0)!,
      a = ids[0],
      b = ids[1];
    ark2Player(s, a).pos = { ...n.pos };
    ark2Player(s, b).pos = { ...n.pos };
    ark2Act(s, a, { t: "collect", node: n.id });
    ark2Tick(s, 5000);
    expect(ark2Player(s, a).bag).toBe(0);
    expect(n.stock).toBe(4);
    ark2Act(s, b, { t: "collect", node: n.id });
    ark2Tick(s, 4999);
    expect(ark2Player(s, a).bag).toBe(0);
    ark2Tick(s, 1);
    expect(ark2Player(s, a).bag).toBe(2);
    expect(ark2Player(s, b).bag).toBe(2);
    expect(n.stock).toBe(0);
  });
  it("leaving a cooperative cache cancels joint progress", () => {
    const s = fresh(),
      n = s.nodes.find((n) => n.people === 2 && n.stock > 0)!,
      a = ids[0],
      b = ids[1];
    for (const id of [a, b]) {
      ark2Player(s, id).pos = { ...n.pos };
      ark2Act(s, id, { t: "collect", node: n.id });
    }
    ark2Tick(s, 1000);
    ark2Player(s, b).pos = { x: 4, y: 12 };
    ark2Tick(s, 4000);
    expect(n.stock).toBe(4);
    expect(ark2Player(s, a).bag).toBe(0);
  });
  it("medical prevention costs a supply, works before or after infection, and is limited to once per round", () => {
    const s = fresh(),
      a = find(s, "citizen"),
      carrier = find(s, "spreader"),
      med = ARK2_AREAS.find((a) => a.id === "medical")!;
    const p = ark2Player(s, a);
    p.pos = { ...med.terminal };
    p.bag = 1;
    p.pending = carrier;
    ark2Act(s, a, { t: "roomAction", room: "medical" });
    expect(p.bag).toBe(0);
    expect(p.pending).toBeUndefined();
    ark2Player(s, carrier).pos = { x: med.terminal.x + 1, y: med.terminal.y };
    ark2Act(s, carrier, { t: "infect", target: a });
    expect(p.pending).toBeUndefined();
    expect(ark2Player(s, carrier).attacks).toBe(1);
    p.bag = 1;
    expect(ark2Valid(s, a, { t: "roomAction", room: "medical" })).toBe(false);
  });
  it("power restores sabotage and laboratory yields time-stamped passage records without exposing roles", () => {
    const s = fresh(),
      a = ids[0],
      p = ark2Player(s, a);
    s.nodes[0].disabledUntil = 25000;
    p.pos = { ...ARK2_AREAS.find((a) => a.id === "power")!.terminal };
    ark2Act(s, a, { t: "roomAction", room: "power" });
    expect(s.nodes[0].disabledUntil).toBe(0);
    p.pos = { ...ARK2_AREAS.find((a) => a.id === "lab")!.terminal };
    ark2Observe(s);
    ark2Act(s, a, { t: "roomAction", room: "lab" });
    expect(p.memories.length).toBeGreaterThan(0);
    expect(ark2View(s, a).outcome).toEqual([]);
  });
  it("storage, medical and greenhouse accept delivery; the laboratory does not", () => {
    const s = fresh(),
      p = ark2Player(s, "hero");
    p.bag = 1;
    p.pos = { ...ARK2_AREAS.find((a) => a.id === "lab")!.terminal };
    expect(ark2Valid(s, "hero", { t: "deposit" })).toBe(false);
    p.pos = { ...ARK2_DEPOSITS[0].terminal };
    expect(ark2Valid(s, "hero", { t: "deposit" })).toBe(true);
  });
});

describe("ARK map save upgrade", () => {
  it("preserves progress and roles while replacing legacy geometry once", () => {
    const s = fresh();
    const hero = ark2Player(s, "hero"),
      role = hero.role;
    s.mapVersion = undefined;
    s.collected = 9;
    hero.bag = 1;
    hero.search = { node: 0, started: 0 };
    hero.goal = { x: 11, y: 11 };
    s.nodes[0].stock = 0;
    s.nodes[0].pos = { x: 2, y: 2 };
    expect(ark2UpgradeMap(s)).toBe(true);
    expect(s.collected).toBe(9);
    expect(hero.bag).toBe(1);
    expect(hero.role).toBe(role);
    expect(hero.search).toBeUndefined();
    expect(hero.goal).toBeUndefined();
    expect(s.nodes[0].stock).toBe(0);
    expect(s.mapVersion).toBe(5);
    expect(ark2UpgradeMap(s)).toBe(false);
  });
});

describe("ARK B spatial actions and evidence", () => {
  it("requires all three workers and awards three to each only after the shared duration", () => {
    const s = fresh(),
      n = s.nodes.find((n) => n.people === 3 && n.stock > 0)!,
      team = ids.slice(0, 3);
    for (const id of team) ark2Player(s, id).pos = { ...n.pos };
    for (const id of team.slice(0, 2))
      ark2Act(s, id, { t: "collect", node: n.id });
    ark2Tick(s, 9000);
    expect(n.stock).toBe(9);
    ark2Act(s, team[2], { t: "collect", node: n.id });
    ark2Tick(s, 5999);
    expect(team.map((id) => ark2Player(s, id).bag)).toEqual([0, 0, 0]);
    ark2Tick(s, 1);
    expect(team.map((id) => ark2Player(s, id).bag)).toEqual([3, 3, 3]);
    expect(n.stock).toBe(0);
  });
  it("solo long collection takes twelve seconds and requires room for both supplies", () => {
    const s = fresh(),
      n = s.nodes.find(
        (n) => n.people === 1 && n.yieldEach === 2 && n.stock > 0,
      )!,
      p = ark2Player(s, "hero");
    p.pos = { ...n.pos };
    p.bag = 3;
    expect(ark2Valid(s, "hero", { t: "collect", node: n.id })).toBe(false);
    p.bag = 2;
    expect(ark2Valid(s, "hero", { t: "collect", node: n.id })).toBe(true);
    p.bag = 0;
    ark2Act(s, "hero", { t: "collect", node: n.id });
    ark2Tick(s, 11999);
    expect(p.bag).toBe(0);
    ark2Tick(s, 1);
    expect(p.bag).toBe(2);
  });
  it("hiding expires, has a cooldown, and can be discovered without revealing roles", async () => {
    const { ARK2_HIDES } = await import("../src/matches/ark_deduction_layout");
    const s = fresh(),
      a = ids[0],
      b = ids[1],
      h = ARK2_HIDES[0];
    for (const id of [a, b]) ark2Player(s, id).pos = { ...h.pos };
    ark2Act(s, a, { t: "hide", spot: 0 });
    expect(ark2View(s, b).players.find((p) => p.id === a)?.visible).toBe(false);
    expect(ark2Valid(s, a, { t: "collect", node: 0 })).toBe(false);
    ark2Act(s, b, { t: "inspectHide", spot: 0 });
    expect(ark2View(s, b).players.find((p) => p.id === a)?.visible).toBe(true);
    expect(ark2Valid(s, a, { t: "hide", spot: 0 })).toBe(false);
    ark2Tick(s, 20000);
    ark2Act(s, a, { t: "hide", spot: 0 });
    ark2Tick(s, 6000);
    expect(ark2View(s, b).players.find((p) => p.id === a)?.visible).toBe(true);
    expect(ark2View(s, b).players.find((p) => p.id === a)).not.toHaveProperty(
      "role",
    );
  });
  it("a passage takes time, blocks carrying and actions, and only local witnesses learn its exit", async () => {
    const { ARK2_PASSAGES, ark2PassagePath } =
      await import("../src/matches/ark_deduction_layout");
    const s = fresh(),
      a = find(s, "spreader"),
      near = ids.find((id) => id !== a)!,
      far = ids.find((id) => id !== a && id !== near)!,
      r = ARK2_PASSAGES[0];
    for (const id of ids) ark2Player(s, id).pos = null;
    ark2Player(s, a).pos = { ...r.exits[0] };
    ark2Player(s, near).pos = { ...r.exits[2] };
    ark2Player(s, far).pos = { x: 8, y: 10 };
    ark2Player(s, a).bag = 1;
    expect(ark2Valid(s, a, { t: "passage", route: 0, to: 2 })).toBe(false);
    ark2Player(s, a).bag = 0;
    ark2Act(s, a, { t: "passage", route: 0, to: 2 });
    expect(ark2View(s, a).mine!.transitLeft).toBeGreaterThan(0);
    expect(ark2View(s, near).players.find((p) => p.id === a)?.pos).toBeNull();
    expect(ark2Valid(s, a, { t: "hide", spot: 0 })).toBe(false);
    ark2Tick(s, (ark2PassagePath(0, 0, 2).length - 1) * 180);
    expect(ark2Player(s, a).pos).toEqual(r.exits[2]);
    const event = ark2Player(s, near).memories.find(
      (e) => e.who === a && e.kind === "passage_exit",
    );
    expect(event).toBeDefined();
    expect(
      ark2Player(s, far).memories.some(
        (e) => e.who === a && e.kind === "passage_exit",
      ),
    ).toBe(false);
    expect(JSON.stringify(ark2View(s, near))).not.toContain('"transit"');
    meeting(s);
    ark2Act(s, near, {
      t: "say",
      statement: {
        kind: "sighting",
        target: a,
        area: event!.area,
        at: event!.at,
      },
    });
    expect(s.statements.at(-1)?.action).toBe("passage_exit");
  });
  it("every public task, hiding place and secret exit has a public approach", async () => {
    const m = await import("../src/matches/ark_deduction_layout");
    expect(m.ARK2_AREAS).toHaveLength(7);
    for (const p of [
      ...m.ARK2_TASKS.map((n) => n.pos),
      ...m.ARK2_HIDES.map((h) => h.pos),
      ...m.ARK2_PASSAGES.flatMap((r) => [...r.exits]),
    ]) {
      expect(ark2Floor(p)).toBe(true);
      expect(ark2Path(ark2Start(0), p).length).toBeGreaterThan(0);
    }
  });
});

it("NPCs stop waiting for unavailable cooperative partners", () => {
  const s = fresh(),
    id = ids.find(
      (id) => id !== "hero" && ark2Player(s, id).role === "citizen",
    )!,
    n = s.nodes.find((n) => n.people === 3 && n.stock > 0)!;
  for (const other of ids) ark2Player(s, other).pos = null;
  const p = ark2Player(s, id);
  p.pos = { ...n.pos };
  p.nextThink = 0;
  ark2Act(s, id, { t: "collect", node: n.id });
  ark2Tick(s, 17500);
  expect(p.blocked[n.id]).toBeGreaterThan(s.t);
  expect(p.search?.node).not.toBe(n.id);
});

describe("ARK public certification and meeting pacing", () => {
  it("certifies a real delivery for every team without revealing roles and persists its exact record", () => {
    const s = fresh();
    const point = ARK2_AREAS.find((a) => a.id === "library")!.terminal;
    for (const role of [
      "citizen",
      "inspector",
      "spreader",
      "insider",
    ] as const) {
      const id = find(s, role),
        p = ark2Player(s, id);
      p.pos = { ...point };
      p.bag = 0;
      expect(ark2Valid(s, id, { t: "roomAction", room: "library" })).toBe(
        false,
      );
      p.bag = 1;
      const before = s.collected;
      ark2Act(s, id, { t: "roomAction", room: "library" });
      expect(p.bag).toBe(0);
      expect(s.collected).toBe(before + 1);
      expect(ark2Valid(s, id, { t: "roomAction", room: "library" })).toBe(
        false,
      );
      expect(s.publicEvents?.at(-1)).toMatchObject({
        from: id,
        area: "library",
        amount: 1,
        at: s.t,
        round: s.round,
      });
    }
    const restored = JSON.parse(JSON.stringify(s));
    for (const id of ids) {
      const v = ark2View(restored, id);
      expect(v.publicEvents).toHaveLength(4);
      expect(JSON.stringify(v.publicEvents)).not.toContain("role");
    }
  });
  it("runs the new council (about four minutes) and closes the ballot inside it", async () => {
    const { ARK2_RULES } = await import("../src/matches/ark_deduction");
    expect(ARK2_RULES.rounds).toBe(3);
    const s = fresh();
    meeting(s);
    expect(s.council).toBeTruthy();
    expect(s.council!.phase).toBe("situation");
    ark2Tick(s, 60000);
    expect(s.phase).toBe("meeting");
    expect(s.council!.topics.length).toBeGreaterThan(0);
    for (let i = 0; i < 80 && s.phase === "meeting"; i++) ark2Tick(s, 5000);
    expect(["result", "done"]).toContain(s.phase);
    const r = s.results.at(-1)!;
    // 会議の票と ark2 の票が同じ数え方
    const total = Object.values(r.counts).reduce((a, b) => a + (b ?? 0), 0);
    expect(total).toBeGreaterThan(0);
    if (s.council!.exiled) expect(r.exiled).toBe(s.council!.exiled);
  });
});

it("council lines come from NPCs, spaced apart, without requiring a player response", () => {
  const s = fresh();
  meeting(s);
  for (let i = 0; i < 300; i++) ark2Tick(s, 500);
  const lines = s.council!.topics.flatMap((t) => t.lines);
  expect(lines.length).toBeGreaterThan(0);
  for (let i = 1; i < lines.length; i++) expect(lines[i].at).toBeGreaterThanOrEqual(lines[i - 1].at);
  // 古い会議（選択式の主張）は出ない
  expect(s.statements.filter((st) => st.round === s.round && st.kind !== "route")).toHaveLength(0);
});

describe("ARK saves from before the new council (2026-12-11)", () => {
  for (const phase of ["meeting", "vote"] as const)
    it(`an in-progress v2 save in ${phase} rebuilds the council and finishes the ballot`, () => {
      const s = fresh();
      meeting(s);
      // 前の版のセーブの形：会議の state も、探索の開始時刻も、名前も無い
      const old = JSON.parse(JSON.stringify(s)) as Ark2State;
      delete old.council;
      delete old.exploreAt;
      delete old.heroName;
      for (const id of ids) delete old.p[id]!.friend;
      old.phase = phase;
      ark2Tick(old, 200);
      expect(old.phase).toBe("meeting");
      expect(old.council).toBeTruthy();
      for (let i = 0; i < 80 && old.phase === "meeting"; i++) ark2Tick(old, 5000);
      expect(["result", "done"]).toContain(old.phase);
    });
  it("a full simulated match ends within three rounds", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = ARK2.init(ids, Rng.from(seed));
      ark2Simulate(s);
      expect(s.phase).toBe("done");
      expect(s.round).toBeLessThanOrEqual(3);
    }
  });
});
